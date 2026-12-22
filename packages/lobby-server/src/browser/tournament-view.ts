/**
 * @module tournament-view
 *
 * What the Tournaments page shows: pure functions from the JSON of the
 * tournament API to HTML strings. Every name that comes from a player or
 * the server is escaped. Free of DOM access so that it can be tested directly.
 */

import { escapeHtml } from './html-utils.js';

/** One row of `GET /api/tournaments`. */
export interface TournamentSummary {
  readonly id: string;
  readonly name: string;
  readonly status: 'registration' | 'running' | 'finished' | 'cancelled';
  readonly rounds: number;
  readonly currentRound: number;
  readonly maxPlayers: number;
  readonly players: number;
  readonly myEntry: { readonly deckId: string; readonly deckName: string; readonly dropped: boolean } | null;
}

/** A pairing of a tournament as the API returns it. */
export interface TournamentMatchView {
  readonly round: number;
  readonly a: string;
  readonly b: string | null;
  readonly winner: string | null;
  readonly gameId: string | null;
  readonly state: 'pending' | 'playing' | 'done';
  readonly note?: string;
}

/** One row of the standings. */
export interface StandingView {
  readonly name: string;
  readonly wins: number;
  readonly losses: number;
  readonly byes: number;
  readonly opponentWinPct: number;
  readonly rank: number;
}

/** `GET /api/tournaments/:id`. */
export interface TournamentDetails {
  readonly id: string;
  readonly name: string;
  readonly status: TournamentSummary['status'];
  readonly rounds: number;
  readonly currentRound: number;
  readonly maxPlayers: number;
  readonly entries: readonly { readonly player: string; readonly dropped: boolean }[];
  readonly matches: readonly TournamentMatchView[];
  readonly standings: readonly StandingView[];
}

/** Who looks at the page. */
export interface Viewer {
  readonly name: string;
  readonly isAdmin: boolean;
  /** Names of the players online now, for the Start match button. */
  readonly online: ReadonlySet<string>;
}

const STATUS_LABELS: Readonly<Record<TournamentSummary['status'], string>> = {
  registration: 'Open for registration', running: 'Running', finished: 'Finished', cancelled: 'Cancelled',
};

/** The round counter `n/rounds`; the number of rounds is unknown (0) before the start. */
export function roundLabel(t: { rounds: number; currentRound: number }): string {
  return t.rounds > 0 ? `${t.currentRound}/${t.rounds}` : `${t.currentRound}/?`;
}

/** The viewer's own standing in a tournament, for the list. */
export function ownStatus(t: TournamentSummary): string {
  if (!t.myEntry) return 'Not registered';
  if (t.myEntry.dropped) return 'Dropped out';
  return `Registered with ${t.myEntry.deckName}`;
}

/** The form with which an admin creates a tournament. */
export function renderCreateForm(): string {
  return `<div class="tournament-create">
    <input type="text" data-tournament-name maxlength="80" placeholder="Tournament name">
    <input type="number" data-tournament-rounds min="1" max="20" placeholder="Rounds (optional)">
    <button type="button" class="lobby-play-btn" data-tournament-create>Create tournament</button>
  </div>`;
}

/** The list of tournaments, newest first as the API gives them; admins get the create form. */
export function renderTournamentList(list: readonly TournamentSummary[], isAdmin: boolean): string {
  const rows = list.map(t => {
    const open = t.status === 'registration';
    const actions = [
      `<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-open="${escapeHtml(t.id)}">View</button>`,
      open && !t.myEntry
        ? `<button type="button" class="lobby-play-btn" data-tournament-register="${escapeHtml(t.id)}">Register</button>` : '',
      open && t.myEntry && !t.myEntry.dropped
        ? `<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-withdraw="${escapeHtml(t.id)}">Withdraw</button>` : '',
    ].join('');
    return `<tr data-tournament-id="${escapeHtml(t.id)}">
      <td>${escapeHtml(t.name)}</td><td>${STATUS_LABELS[t.status]}</td>
      <td>${t.players}/${t.maxPlayers}</td><td>${roundLabel(t)}</td>
      <td>${escapeHtml(ownStatus(t))}</td><td>${actions}</td></tr>`;
  }).join('');
  const table = list.length === 0
    ? '<p class="lobby-empty">No tournaments yet</p>'
    : `<table class="tournament-table"><thead><tr><th>Name</th><th>Status</th><th>Players</th><th>Round</th><th>You</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  return `${isAdmin ? renderCreateForm() : ''}${table}`;
}

/** The deck picker of the Register button: the player's legal constructed decks. */
export function renderDeckPicker(
  tournamentId: string,
  decks: readonly { readonly id: string; readonly name: string }[],
  error?: string,
): string {
  const err = error ? `<p class="tournament-error" role="alert">${escapeHtml(error)}</p>` : '';
  if (decks.length === 0) {
    return `<div class="tournament-picker"><p class="lobby-empty">You have no legal constructed deck to register.</p>${err}
      <button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-picker-cancel>Back</button></div>`;
  }
  const options = decks.map(d => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join('');
  return `<div class="tournament-picker"><h3>Choose the deck to register. It is locked until the tournament ends.</h3>
    <select data-tournament-deck>${options}</select>
    <button type="button" class="lobby-play-btn" data-tournament-confirm="${escapeHtml(tournamentId)}">Register</button>
    <button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-picker-cancel>Cancel</button>${err}</div>`;
}

/** The standings table. */
export function renderStandings(standings: readonly StandingView[]): string {
  if (standings.length === 0) return '<p class="lobby-empty">No players yet</p>';
  const rows = standings.map(s => `<tr><td>${s.rank}</td><td>${escapeHtml(s.name)}</td>
    <td>${s.wins}-${s.losses}</td><td>${(s.opponentWinPct * 100).toFixed(1)}%</td></tr>`).join('');
  return `<table class="tournament-table tournament-standings"><thead><tr><th>#</th><th>Player</th><th>W-L</th><th>Opp. win %</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** The result column of one match. */
function matchResult(m: TournamentMatchView): string {
  if (m.b === null) return 'Bye';
  if (m.winner) return `${escapeHtml(m.winner)} won`;
  const note = m.note ? ` (${escapeHtml(m.note)})` : '';
  return (m.state === 'playing' ? 'Playing' : 'Pending') + note;
}

/** The buttons of one match for the viewer. */
function matchActions(t: TournamentDetails, m: TournamentMatchView, viewer: Viewer): string {
  if (m.b === null || m.winner) return '';
  const out: string[] = [];
  const own = m.a === viewer.name || m.b === viewer.name;
  if (own && m.state === 'pending' && t.status === 'running' && m.round === t.currentRound) {
    const opponent = m.a === viewer.name ? m.b : m.a;
    const offline = !viewer.online.has(opponent);
    out.push(`<button type="button" class="lobby-play-btn" data-tournament-start-match="${escapeHtml(t.id)}"${offline ? ' disabled' : ''}>Start match</button>`);
    if (offline) out.push(`<span class="tournament-hint">${escapeHtml(opponent)} is offline</span>`);
  }
  if (viewer.isAdmin && (m.state === 'pending' || m.state === 'playing')) {
    for (const player of [m.a, m.b]) {
      out.push(`<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-set-winner="${escapeHtml(t.id)}" data-round="${m.round}" data-match-player="${escapeHtml(m.a)}" data-winner="${escapeHtml(player)}">Set winner: ${escapeHtml(player)}</button>`);
    }
  }
  return out.join(' ');
}

/** The matches of one round. */
export function renderMatches(t: TournamentDetails, round: number, viewer: Viewer): string {
  const matches = t.matches.filter(m => m.round === round);
  if (matches.length === 0) return '<p class="lobby-empty">No matches yet</p>';
  const rows = matches.map(m => `<tr><td>${escapeHtml(m.a)}</td><td>${m.b === null ? '—' : escapeHtml(m.b)}</td>
    <td>${matchResult(m)}</td><td>${matchActions(t, m, viewer)}</td></tr>`).join('');
  return `<table class="tournament-table tournament-matches"><thead><tr><th>Player</th><th>Opponent</th><th>Result</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** The detail view of one tournament. */
export function renderTournamentDetail(t: TournamentDetails, viewer: Viewer): string {
  const admin = viewer.isAdmin && (t.status === 'registration' || t.status === 'running')
    ? `<p class="tournament-admin">${t.status === 'registration'
      ? `<button type="button" class="lobby-play-btn" data-tournament-start="${escapeHtml(t.id)}">Start tournament</button> ` : ''
    }<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-cancel="${escapeHtml(t.id)}">Cancel tournament</button></p>`
    : '';
  const round = t.currentRound > 0
    ? `<h3>Round ${t.currentRound}</h3>${renderMatches(t, t.currentRound, viewer)}`
    : '';
  const done = t.status === 'finished' && t.standings[0]
    ? `<p class="tournament-winner">Winner: ${escapeHtml(t.standings[0].name)}</p>` : '';
  return `<p><button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-back>Back to the list</button></p>
    <h2>${escapeHtml(t.name)}</h2>
    <p>${STATUS_LABELS[t.status]} · ${t.entries.length}/${t.maxPlayers} players · Round ${roundLabel(t)}</p>
    ${done}${admin}<h3>Standings</h3>${renderStandings(t.standings)}${round}`;
}
