/**
 * @module requests/shipwerk
 *
 * Players' requests (bug reports, wishes, card and certification requests) are
 * worked on in Shipwerk, which plans, builds, tests and releases the changes.
 * {@link fileRequest} sends one there with the guide for its kind
 * (`docs/requests/`), and {@link followRequests} asks how the open ones are
 * doing, tells the players and charges their credits once the change is
 * released. {@link listAdminRequests} lists the open ones for the admin screen.
 *
 * Each request also stays in the mail store: in the ai inbox, with the
 * Shipwerk id in its keywords, and in the player's sent folder. It never has
 * status 'new' there, which is what the older queue of `bin/run-ai` picks up.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { MailMessage, MailStatus, MailTopic, UnhandledRequest } from '@meccg/shared';
import { shipwerkApi } from '../config.js';
import { lobbyLog } from '../lobby-log.js';
import { listShipwerkRequests, listUnhandledRequests, peekMessage, sendMail, updateMessageStatus, writeSentCopy } from '../mail/store.js';
import { getDisplayName, updateCredits } from '../players/store.js';
import { reportError } from '../telemetry.js';
import { gameFiles } from './game-files.js';

const GUIDES_DIR = path.join(__dirname, '../../../../docs/requests');

/** How often open requests are looked up in Shipwerk. */
const FOLLOW_INTERVAL_MS = 60_000;

/** Flat price of an added card. Other work costs a credit per cent of agent use. */
const CARD_REQUEST_CREDITS = 5;

/** Accounts that are never charged. */
const FREE_PLAYERS: readonly string[] = ['ai', 'admin', 'server'];

/** A player's request, as the lobby takes it. */
export interface PlayerRequest {
  readonly player: string;
  readonly topic: MailTopic;
  readonly subject: string;
  readonly body: string;
  readonly keywords: Readonly<Record<string, string>>;
  /** The opponent, who gets a copy of a bug report. */
  readonly otherPlayer?: string;
}

/** What Shipwerk tells about a request. */
interface RequestStatus {
  readonly id: number;
  readonly status: 'waiting' | 'working' | 'done' | 'cancelled';
  readonly changes?: readonly string[];
  readonly version?: string;
  readonly reason?: string;
  readonly cost_usd: number;
}

/** A request in Shipwerk's list, which also tells what it is and who asked for it. */
interface ListedRequest extends RequestStatus {
  readonly type: 'bug' | 'feature';
  readonly title: string;
  readonly requester: string;
  readonly stage: string;
  readonly state: string;
  readonly created_at: string;
  readonly url?: string;
}

/** Most requests Shipwerk lists at once. */
const LIST_LIMIT = 200;

/** The kind of a request: its Shipwerk type, guide and the topic of the reply. */
function kindOf(topic: MailTopic, keywords: Readonly<Record<string, string>>): { type: 'bug' | 'feature'; guide: string; reply: MailTopic } {
  switch (topic) {
    case 'card-request':
      return { type: 'feature', guide: 'card.md', reply: 'card-reply' };
    case 'certification-request':
      return { type: 'feature', guide: 'certification.md', reply: 'certification-reply' };
    case 'bug-report':
      if (keywords.category !== 'improvement') return { type: 'bug', guide: 'bug-report.md', reply: 'bug-reply' };
      return { type: 'feature', guide: 'feature.md', reply: 'bug-reply' };
    default:
      return { type: 'feature', guide: 'feature.md', reply: 'feature-reply' };
  }
}

/** Call the requests API; throws unless it answers with success. */
async function call<T = RequestStatus>(method: 'GET' | 'POST', route: string, body?: unknown): Promise<T> {
  const api = shipwerkApi();
  if (!api) throw new Error('Shipwerk is not configured');
  const res = await fetch(api.url + route, {
    method,
    headers: { authorization: `Bearer ${api.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const { error } = await res.json().catch((err: unknown) => { reportError(err, 'shipwerk-call'); return {}; }) as { error?: string };
    throw new Error(`Shipwerk answered ${res.status}: ${error ?? res.statusText}`);
  }
  return await res.json() as T;
}

/** The mail status that shows a request's state in Shipwerk. */
const MAIL_STATUS: Readonly<Record<RequestStatus['status'], MailStatus>> = {
  waiting: 'waiting', working: 'processing', done: 'success', cancelled: 'declined',
};

/**
 * Send a player's request to Shipwerk and keep a copy in the player's sent
 * folder. Throws, keeping nothing, when Shipwerk doesn't take it, so the
 * player can send it again.
 *
 * @returns The message id.
 */
export async function fileRequest(req: PlayerRequest): Promise<string> {
  const kind = kindOf(req.topic, req.keywords);
  const instructions = `The app's guide for this kind of request, also in the repository as docs/requests/${kind.guide}:\n\n`
    + fs.readFileSync(path.join(GUIDES_DIR, kind.guide), 'utf-8');
  const seq = /^Sequence number: (\d+)$/m.exec(req.body);
  const filed = await call('POST', '/requests', {
    type: kind.type,
    title: req.subject.replace(/^(Bug Report|Improvement|Feature Request): /, '').slice(0, 200),
    description: req.body,
    instructions,
    requester: getDisplayName(req.player),
    ref: crypto.randomBytes(8).toString('hex'),
    attachments: req.keywords.gameId ? gameFiles(req.keywords.gameId, seq ? Number(seq[1]) : null) : [],
  });
  const id = sendMail(['ai'], {
    from: getDisplayName(req.player),
    sender: 'player',
    topic: req.topic,
    subject: req.subject,
    body: req.body,
    keywords: { ...req.keywords, requester: req.player, shipwerkId: String(filed.id) },
    sentBy: req.player,
    status: MAIL_STATUS[filed.status],
  });
  if (req.otherPlayer && req.otherPlayer !== req.player) {
    const message = peekMessage('ai', id);
    if (message) writeSentCopy(req.otherPlayer, message);
  }
  lobbyLog.log('request-filed', { id, shipwerkId: filed.id, player: req.player, topic: req.topic });
  return id;
}

/** Credits a finished request costs its player. */
function price(msg: MailMessage, costUsd: number): number {
  if (FREE_PLAYERS.includes(msg.keywords.requester.toLowerCase())) return 0;
  return msg.topic === 'card-request' ? CARD_REQUEST_CREDITS : Math.round(costUsd * 100);
}

/** Close a request: record the outcome, charge the player and tell them. */
function finish(msg: MailMessage, st: RequestStatus): void {
  const done = st.status === 'done';
  const player = msg.keywords.requester;
  const credits = done ? price(msg, st.cost_usd) : 0;
  // The status first: whatever fails below, nobody is charged twice.
  updateMessageStatus('ai', msg.id, MAIL_STATUS[st.status], done);
  if (credits > 0) updateCredits(player, 'add', -credits, `Request done: ${msg.subject}`);

  const lines = done
    ? [`Your request is done${st.version ? ` and released in version ${st.version}` : ''}. Thank you for it!`,
      ...(st.changes?.length ? ['**What changed:**', st.changes.map(c => `- ${c.replace(/\s+/g, ' ')}`).join('\n')] : [])]
    : ['Thank you for your request. Nothing will be changed for it.', ...(st.reason ? [st.reason] : [])];
  lines.push(`> ${msg.body.split('\n').join('\n> ')}`);
  if (credits > 0) lines.push(`*Charged ${credits} credits.*`);
  const { requester: _requester, shipwerkId: _shipwerkId, ...keywords } = msg.keywords;
  sendMail([player], {
    from: getDisplayName('ai'),
    sender: 'ai',
    topic: kindOf(msg.topic, msg.keywords).reply,
    subject: `${done ? 'Done' : 'Not changed'}: ${msg.subject}`,
    body: lines.join('\n\n'),
    keywords: { ...keywords, originalMessageId: msg.id },
    replyTo: msg.id,
    sentBy: 'ai',
  });
  lobbyLog.log('request-finished', { id: msg.id, player, status: st.status, credits });
}

/**
 * Every open request for the admin screen, oldest first: those of the older
 * mail queue and those handled in Shipwerk, with their progress there. One
 * without a copy in the mail store has an empty id and inbox. When Shipwerk
 * can't be asked, its requests are listed from their copies and `warning`
 * says so.
 */
export async function listAdminRequests(inboxes: readonly string[]): Promise<{ requests: UnhandledRequest[]; warning?: string }> {
  const requests = listUnhandledRequests(inboxes);
  const copies = new Map(listShipwerkRequests().map(m => [m.keywords.shipwerkId, m]));
  const fromCopy = (m: MailMessage): UnhandledRequest => ({
    id: m.id, timestamp: m.timestamp, topic: m.topic, status: m.status, subject: m.subject, from: m.from, keywords: m.keywords, inbox: 'ai',
  });
  let warning: string | undefined;
  if (shipwerkApi()) {
    try {
      const { requests: listed } = await call<{ requests: ListedRequest[] }>('GET', `/requests?status=open&limit=${LIST_LIMIT}`);
      for (const r of listed) {
        const copy = copies.get(String(r.id));
        copies.delete(String(r.id));
        requests.push({
          ...(copy ? fromCopy(copy) : {
            id: '', timestamp: r.created_at, topic: r.type === 'bug' ? 'bug-report' : 'feature-request',
            subject: r.title, from: r.requester, keywords: {}, inbox: '',
          }),
          status: MAIL_STATUS[r.status],
          shipwerk: { id: r.id, stage: r.stage, state: r.state, ...(r.url ? { url: r.url } : {}) },
        });
      }
    } catch (err) {
      reportError(err, 'list-requests');
      lobbyLog.log('error', { context: 'list-requests', error: String(err) });
      warning = 'Shipwerk could not be asked, so the progress of its requests is missing.';
    }
  }
  requests.push(...[...copies.values()].map(fromCopy));
  requests.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return { requests, ...(warning ? { warning } : {}) };
}

/** Look up every open request once. One that can't be read is left for the next time. */
export async function checkRequests(): Promise<void> {
  for (const msg of listShipwerkRequests()) {
    try {
      const st = await call('GET', `/requests/${msg.keywords.shipwerkId}`);
      if (st.status === 'done' || st.status === 'cancelled') finish(msg, st);
      else if (MAIL_STATUS[st.status] !== msg.status) updateMessageStatus('ai', msg.id, MAIL_STATUS[st.status]);
    } catch (err) {
      reportError(err, 'follow-request');
      lobbyLog.log('error', { context: 'follow-request', id: msg.id, error: String(err) });
    }
  }
}

/** Follow open requests until the process ends. Does nothing without Shipwerk. */
export function followRequests(): void {
  if (!shipwerkApi()) return;
  const next = (): void => {
    void checkRequests().finally(() => setTimeout(next, FOLLOW_INTERVAL_MS).unref());
  };
  next();
}
