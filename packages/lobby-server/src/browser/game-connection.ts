/**
 * @module game-connection
 *
 * Game server WebSocket connection management. Handles connecting to the
 * game server, processing incoming server messages (state updates, effects,
 * errors), reconnection logic, and the rejoin flow for when a game server
 * dies and the lobby relaunches it.
 */

import { groupEngineLog } from './why-popup.js';
import { playedCardDefIdForPopup, showPlayedCardPopup } from './played-card-popup.js';
import type { CardDefinitionId, CardInstanceId, ClientMessage, EvaluatedAction, GameAction, ServerMessage, StateMessage } from '@meccg/shared';
import { buildAgentNames, buildCompanyNames, buildInstanceLookup, canonicalActionKey, describeAction, isMetaAction } from '@meccg/shared';
import {
  appState, cardPool, LOBBY_MODE, buildJoinFromDeck,
  MAX_RECONNECT_ATTEMPTS, AUTO_PASS_KEY, VIEWING_SCENARIOS_KEY, type ScreenId,
} from './app-state.js';
import { clearGameSession, clearPlayerName, saveGameSession } from './session.js';
import { connectPseudoAi } from './pseudo-ai.js';
import { renderState, renderDraft, renderMHInfo, renderSiteInfo, renderFreeCouncilInfo, renderGameOverView, renderActions, renderLog, renderHand, renderOpponentHand, renderPlayerNames, renderPhaseMeter, renderDrafted, renderPassButton, renderDeckPiles, resetDeckPiles, showNotification, prepareSiteSelection, prepareFetchFromPile, prepareEmptyFetchNotice, prepareRevealRemoveFromDiscard, prepareArrangeDeckTop, prepareChooseRevealedCard, prepareRearrangeDefenderDeck, clearSelectionState, setTargetingInstruction, getTargetingInstruction, renderChainPanel, clearGameMessageLog } from './render.js';
import { renderCompanyViews, resetCompanyViews } from './company-view.js';
import { clearTutorialPanel, renderTutorialPanel, setExitTutorial } from './tutorial-panel.js';
import { clearPuzzleBanner, setPuzzleBannerCallbacks, setPuzzleProgress, setPuzzleResult } from './puzzle-banner.js';
import { openScenariosPage } from './scenarios-page.js';
import { renderEarlyCouncil } from './early-council.js';
import { renderWithdrawSupport } from './withdraw-support.js';
import { rollDice, clearDice, waitForDice } from './dice.js';
import { snapshotPositions, animateFromSnapshot } from './flip-animate.js';
import { setSpectators } from './spectators.js';
import { handleAiExplanation, setAskAiSender, setObserver } from './ask-ai.js';
import { queueEffectLog, flushEffectLog, clearEffectLog } from './effect-log-buffer.js';
import { diceRollCaption, diceRollLogEntries, diceRollLogLine, isLegacyDiscardedRoll } from './dice-roll-log.js';
import { recordRollHistoryLine } from './roll-history.js';
import { buildToolbarStatusText } from './render-toolbar-status.js';
import { applyTapPreview } from './tap-preview.js';
import { trackGameState, trackPage } from './stats.js';
import { queueAction, hasPending, dropPending, resetUndoAllowance, reconcilePending } from './pending-action.js';

// Forward-declared function references set by the lobby module to avoid
// circular imports. The lobby module calls setLobbyCallbacks() at startup.
let showScreenFn: ((id: ScreenId) => void) | null = null;
let connectLobbyWsFn: (() => void) | null = null;

/**
 * How long user-initiated actions are ignored after an auto-pass send (see
 * `appState.autoPassInputLockUntil`). Comfortably longer than a round-trip
 * plus render, so a stray click landing on the next-phase button reads as
 * ignored rather than as an accidental extra pass.
 */
const AUTO_PASS_INPUT_LOCK_MS = 1200;

/** Register lobby-side callbacks to break the circular dependency. */
export function setLobbyCallbacks(
  showScreen: (id: ScreenId) => void,
  connectLobbyWs: () => void,
): void {
  showScreenFn = showScreen;
  connectLobbyWsFn = connectLobbyWs;
}

/**
 * Toggle the full-screen "Loading..." cover over the game area. Shown from
 * connect() until the first complete state has been rendered, so the player
 * never sees intermediate renders (debug view, a previous game's board).
 */
export function setLoadingCover(visible: boolean, text = 'Loading...'): void {
  document.getElementById('game-loading')?.classList.toggle('hidden', !visible);
  const textEl = document.getElementById('game-loading-text');
  if (textEl) textEl.textContent = text;
  // The tutorial panel and its pointer bubbles are fixed overlays on
  // document.body — the cover cannot hide them, so clear them explicitly or
  // stale instructions float above the loading screen. They re-render from
  // the first state broadcast after the cover drops.
  if (visible) clearTutorialPanel();
}

/**
 * Teardown for the replay viewer, registered by the replay module. A replay
 * has no socket, so the toolbar's disconnect button must unwind the replay
 * instead of the (absent) connection.
 */
let replayExitFn: (() => void) | null = null;

/** Register the replay teardown. Called once when the replay module loads. */
export function setReplayExit(fn: () => void): void {
  replayExitFn = fn;
}

/** Guard flag: true while waiting for the server to respond after sending an action. */
let awaitingResponse = false;

/** Clear the awaiting-response guard (called when new state arrives). */
export function clearAwaitingResponse(): void {
  awaitingResponse = false;
}

/**
 * Ask the attached observer about the current position.
 *
 * Not routed through `sendAction`: this is not a game action, takes no
 * awaiting-response lock, and must stay askable while it is the opponent's
 * turn — which is exactly when the question is interesting.
 */
setAskAiSender((requestId: string, agent: string, mode: 'now' | 'last-move') => {
  if (!appState.ws || appState.ws.readyState !== WebSocket.OPEN) return;
  const msg: ClientMessage = { type: 'ask-ai', requestId, agent, mode };
  appState.ws.send(JSON.stringify(msg));
});

/**
 * The last state message rendered. Kept so an undo of a pending action can
 * re-render the same decision (see `pending-action.ts`).
 */
let lastStateMsg: StateMessage | null = null;

/** Whether the current game may hold actions in the undo window. */
function undoWindowApplies(): boolean {
  return lastStateMsg !== null
    && !appState.replaying
    && !appState.spectating
    && appState.currentTutorialStep === null;
}

/** Guards shared by every send path. Returns `true` if sending is allowed. */
function canSendAction(): boolean {
  if (!appState.ws || appState.ws.readyState !== WebSocket.OPEN) return false;
  if (awaitingResponse) return false; // Prevent double-sends before next state
  if (hasPending()) return false; // Input is locked during the undo window
  if (Date.now() < appState.autoPassInputLockUntil) return false; // See autoPassInputLockUntil doc.
  return true;
}

/** Put an action on the wire: log line, socket send, `finished` handling. */
function doSendAction(action: GameAction): void {
  if (!appState.ws || appState.ws.readyState !== WebSocket.OPEN) return;
  if (awaitingResponse) return;
  awaitingResponse = true;

  // Snapshot log entry count before adding action log line
  const logEl = document.getElementById('log');
  if (logEl) appState.logCountStack.push(logEl.childElementCount);
  const desc = describeAction(action, cardPool, appState.lastInstanceLookup, appState.lastCompanyNames, appState.lastPlayerNames);
  renderLog(`>> ${desc}`, cardPool);
  const msg: ClientMessage = { type: 'action', action, actionId: canonicalActionKey(action) };
  appState.ws.send(JSON.stringify(msg));

  // After acknowledging game result, return to lobby
  if (action.type === 'finished') {
    disconnect();
  }
}

/**
 * Send a game action to the server. Player-chosen actions are held in the
 * undo window first (see `pending-action.ts`), unless the window does not
 * apply (replay, spectating, tutorial, setting off, exempt action, or the
 * undo for this decision has been used).
 */
export function sendAction(action: GameAction): void {
  if (!canSendAction()) return;
  if (!undoWindowApplies()) {
    doSendAction(action);
    return;
  }
  const description = describeAction(action, cardPool, appState.lastInstanceLookup, appState.lastCompanyNames, appState.lastPlayerNames);
  const result = queueAction(action, doSendAction, {
    description,
    onCancel: () => {
      if (lastStateMsg) renderBoard(lastStateMsg);
    },
  });
  // A held move must not be overtaken by an auto-pass on the same decision.
  if (result === 'queued' && appState.autoPassTimer) {
    clearTimeout(appState.autoPassTimer);
    appState.autoPassTimer = null;
  }
}

/** Send an action immediately, bypassing the undo window (auto-pass). */
function sendActionNow(action: GameAction): void {
  if (!canSendAction()) return;
  doSendAction(action);
}

/** Disconnect from the game server and return to the lobby or connect form. */
export function disconnect(): void {
  if (appState.replaying && replayExitFn) {
    replayExitFn();
    return;
  }
  appState.autoReconnect = false;
  dropPending();
  lastStateMsg = null;
  clearPlayerName();
  if (appState.ws) {
    appState.ws.close();
    appState.ws = null;
  }
  appState.playerId = null;
  appState.gamePort = null;
  appState.gameToken = null;
  appState.isPseudoAi = false;
  appState.spectating = false;
  document.body.classList.remove('spectating');
  appState.pseudoAiToken = null;
  if (appState.pseudoAiWs) { appState.pseudoAiWs.close(); appState.pseudoAiWs = null; }
  clearGameSession();
  clearPuzzleBanner();

  // Pre-arm the loading cover for the next game: `#game` is about to be
  // hidden, and when it is next shown the cover must already be up.
  setLoadingCover(true);

  // Reset game state
  document.getElementById('state')!.textContent = '';
  document.getElementById('draft')!.textContent = '';
  document.getElementById('actions')!.innerHTML = '';
  document.getElementById('log')!.innerHTML = '';
  clearEffectLog();
  clearGameMessageLog();
  // Hide pseudo-AI panel
  const pseudoPanel = document.getElementById('pseudo-ai-panel');
  if (pseudoPanel) {
    pseudoPanel.classList.add('hidden');
    pseudoPanel.classList.remove('minimized');
    document.getElementById('pseudo-ai-actions')!.innerHTML = '';
  }
  clearDice();
  clearTutorialPanel();
  resetVisualBoard();
  resetCompanyViews();
  for (const id of ['self-deck-box', 'opponent-deck-box']) {
    document.getElementById(id)?.classList.add('hidden');
  }

  document.getElementById('game')!.classList.add('hidden');

  if (LOBBY_MODE && appState.lobbyPlayerName) {
    // Return to lobby
    showScreenFn?.('lobby-screen');
    connectLobbyWsFn?.();
  } else {
    // Return to connect form
    document.getElementById('connect-form')!.style.display = '';
    (document.getElementById('name-input') as HTMLInputElement).value = '';
  }
}

// The tutorial's completion card owns the only way out of a finished
// chapter; leaving is an ordinary disconnect. Registered here (rather than
// imported there) because this module already imports the panel.
setExitTutorial(disconnect);

/** How long Retry waits for the lobby socket to reopen before giving up. */
const RETRY_WAIT_MS = 10_000;

/**
 * Retry a puzzle: leave the finished game (which reconnects the lobby socket)
 * and start the same scenario again. The lobby stops the old game server of
 * this player's own scenario when it receives `play-scenario`.
 */
function retryPuzzle(scenarioId: string): void {
  disconnect();
  const startedAt = Date.now();
  const timer = setInterval(() => {
    const ws = appState.lobbyWs;
    if (ws && ws.readyState === WebSocket.OPEN) {
      clearInterval(timer);
      ws.send(JSON.stringify({ type: 'play-scenario', scenarioId }));
    } else if (Date.now() - startedAt > RETRY_WAIT_MS) {
      clearInterval(timer);
    }
  }, 100);
}

/** Back to puzzles: leave the game and show the Scenarios page. */
function backToPuzzles(): void {
  sessionStorage.setItem(VIEWING_SCENARIOS_KEY, '1');
  disconnect();
  void openScenariosPage();
}

setPuzzleBannerCallbacks(retryPuzzle, backToPuzzles);

/**
 * Clear the visual board and restore its skeleton child elements
 * (drafted rows, set-aside) so that subsequent renderDrafted() calls
 * can find them.
 */
export function resetVisualBoard(): void {
  const board = document.getElementById('visual-board')!;
  board.innerHTML = '';
  for (const [id, cls] of [
    ['drafted-opponent', 'drafted-row'],
    ['set-aside', ''],
    ['drafted-self', 'drafted-row'],
  ] as const) {
    const el = document.createElement('div');
    el.id = id;
    if (cls) el.className = cls;
    board.appendChild(el);
  }
}

/**
 * Ask the lobby to relaunch the game server after it died. Opens a lobby
 * WebSocket, sends a `rejoin-game` message, and waits for `game-starting`.
 * Retries if the lobby itself is still restarting. Falls back to the lobby
 * screen after MAX_REJOIN_ATTEMPTS failures.
 */
const MAX_REJOIN_ATTEMPTS = 10;
const REJOIN_RETRY_DELAY = 2000;

function requestRejoin(): void {
  appState.autoReconnect = false;
  if (appState.ws) { appState.ws.close(); appState.ws = null; }

  const opponent = appState.opponentName;
  if (!opponent) {
    renderLog('Cannot rejoin -- opponent unknown. Returning to lobby.');
    disconnect();
    return;
  }

  let attempts = 0;

  function tryRejoin(): void {
    attempts++;
    if (attempts > MAX_REJOIN_ATTEMPTS) {
      renderLog('Lobby unreachable -- returning to lobby.');
      showNotification('Lobby unreachable -- returning to lobby.', true);
      disconnect();
      return;
    }
    renderLog(`Requesting game relaunch... (attempt ${attempts}/${MAX_REJOIN_ATTEMPTS})`);

    // Close any stale lobby WS
    if (appState.lobbyWs) { appState.lobbyWs.close(); appState.lobbyWs = null; }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const rejoinWs = new WebSocket(`${protocol}//${window.location.host}`);

    const cleanup = () => { rejoinWs.onopen = null; rejoinWs.onclose = null; rejoinWs.onmessage = null; };

    rejoinWs.onopen = () => {
      rejoinWs.send(JSON.stringify({ type: 'rejoin-game', opponent }));
    };

    rejoinWs.onmessage = (event) => {
      const msg = JSON.parse(event.data as string) as { type: string; [key: string]: unknown };
      if (msg.type === 'game-starting') {
        cleanup();
        // Hand off to the normal game-starting flow
        appState.gamePort = msg.port as number;
        appState.gameToken = msg.token as string;
        appState.opponentName = (msg.opponent as string) ?? opponent;
        appState.isPseudoAi = (msg.pseudoAi as boolean) ?? false;
        appState.pseudoAiToken = (msg.aiToken as string) ?? null;
        saveGameSession();
        // Keep this WS as the lobby WS (it's authenticated)
        appState.lobbyWs = rejoinWs;
        appState.lobbyWs.onclose = () => { appState.lobbyWs = null; };
        // Close lobby WS during game
        appState.lobbyWs.close();
        appState.lobbyWs = null;
        appState.autoReconnect = true;
        renderLog(`Game relaunched on port ${appState.gamePort}. Connecting...`);
        connect(appState.lobbyPlayerName!);
        if (appState.isPseudoAi && appState.opponentName) {
          connectPseudoAi(appState.opponentName);
        }
      } else if (msg.type === 'error') {
        renderLog(`Lobby: ${msg.message as string}`);
        cleanup();
        rejoinWs.close();
        showNotification(msg.message as string, true);
        disconnect();
      }
      // Ignore other lobby messages (online-players, etc.) during rejoin
    };

    rejoinWs.onclose = () => {
      cleanup();
      // Lobby not ready yet -- retry after delay
      setTimeout(tryRejoin, REJOIN_RETRY_DELAY);
    };
  }

  tryRejoin();
}

/**
 * Return to our live game against `opponent` after leaving it on purpose —
 * used when the in-game replay viewer is closed. The game server may have
 * exited meanwhile (it shuts down after a minute with no human connected),
 * so this goes through the same lobby `rejoin-game` flow as a lost
 * connection: the lobby hands back the running server or relaunches it from
 * the autosave.
 */
export function rejoinGame(opponent: string): void {
  appState.opponentName = opponent;
  setLoadingCover(true, 'Returning to game...');
  requestRejoin();
}

/**
 * Describe an opponent action for the game log, masking information that
 * should not be visible to the player at this point in the game.
 *
 * For `plan-movement`, the destination site is secret until the M/H phase
 * reveals it. Even if the site instance happens to be resolvable via the
 * instance lookup (e.g. because it is another company's current site), we
 * must not expose the destination during the organization phase.
 */
/** Describe the outcome of a dice-roll action. Returns labelled log lines with isSelf flag. */
function describeRollOutcome(
  action: GameAction,
  view: import('@meccg/shared').PlayerView,
  prevSelfDice: import('@meccg/shared').TwoDiceSix | null,
  prevOppDice: import('@meccg/shared').TwoDiceSix | null,
  prevResolvedCount: number,
  prevCombatAttackingPlayerId: import('@meccg/shared').PlayerId | null,
  instanceToName: (id: import('@meccg/shared').CardInstanceId) => string,
): { line: string; isSelf: boolean; kind: 'cvcc-result' | 'combat-roll' }[] {
  const isSelf = action.player === view.self.id;
  const newSelfDice = view.self.lastDiceRoll;
  const newOppDice = view.opponent.lastDiceRoll;
  const fmtDice = (d: import('@meccg/shared').TwoDiceSix) => `[${d.die1},${d.die2}]=${d.die1 + d.die2}`;
  const diceChanged = (a: import('@meccg/shared').TwoDiceSix | null, b: import('@meccg/shared').TwoDiceSix | null) =>
    !a || !b || a.die1 !== b.die1 || a.die2 !== b.die2;

  // Body-check outcomes are no longer derived here: the engine emits a
  // `text-notification` effect describing the result (see handleBodyCheckRoll).
  // Deriving it client-side failed when the body check finalized combat —
  // `view.combat` becomes null, so the resolved strike assignment is gone and
  // the outcome line was silently dropped from the text log.
  if (action.type !== 'resolve-strike' && action.type !== 'agent-strike-roll') {
    return [];
  }

  // Skip CvCC sub-step 1 (tap declaration — no dice rolled, only attacker's side fires)
  const combat = view.combat;
  if (combat?.isCvCC && action.type === 'resolve-strike' && isSelf && view.self.id === combat.attackingPlayerId) {
    return []; // attacker's tap declaration, no roll yet
  }

  // Detect whether any new dice were rolled (either player)
  const selfChanged = diceChanged(newSelfDice, prevSelfDice);
  const oppChanged = diceChanged(newOppDice, prevOppDice);
  if (!selfChanged && !oppChanged) return [];

  const newResolved = combat?.strikeAssignments.filter(sa => sa.resolved).length ?? 0;
  const just = (combat && newResolved > prevResolvedCount)
    ? combat.strikeAssignments.filter(sa => sa.resolved).at(-1)
    : undefined;

  // CvCC resolve-strike: both dice changed — produce only the result line.
  // The roll lines already came from the effect notifications.
  // When combat ends on a tie (view.combat null), result is always Tie.
  // When body check is pending, result/attackerResult are already set on the current
  // strike assignment even though resolved=false — read them directly.
  const isCvCCResolve = combat?.isCvCC
    || (!combat && selfChanged && oppChanged && prevCombatAttackingPlayerId !== null);
  if (isCvCCResolve && (selfChanged || oppChanged)) {
    let resultLine: string;
    if (!combat) {
      resultLine = 'Tie';
    } else {
      const sa = combat.strikeAssignments[combat.currentStrikeIndex];
      if (!sa) return [];
      if (sa.result === 'wounded' || sa.result === 'eliminated') {
        resultLine = `${instanceToName(sa.characterId)} ${sa.result}`;
      } else if (sa.attackerResult === 'wounded' || sa.attackerResult === 'eliminated') {
        resultLine = `${instanceToName(sa.attackingCharacterId!)} ${sa.attackerResult}`;
      } else {
        resultLine = 'Tie';
      }
    }
    return [{ line: resultLine, isSelf: false, kind: 'cvcc-result' }];
  }

  // Regular combat
  const actorDice = isSelf ? newSelfDice : newOppDice;
  if (!actorDice) return [];
  const need = (action as { need?: number }).need;
  const needStr = need !== undefined ? ` (needed ${need})` : '';
  const resultStr = just ? ` → ${just.result ?? '?'}` : '';
  return [{ line: `Rolled ${fmtDice(actorDice)}${needStr}${resultStr}`, isSelf, kind: 'combat-roll' }];
}

function describeOpponentAction(
  action: GameAction,
  pool: Readonly<Record<string, import('@meccg/shared').CardDefinition>>,
  lookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  companyNames: Readonly<Record<string, string>>,
  playerNames: Readonly<Record<string, string>>,
): string {
  if (action.type === 'plan-movement') {
    const name = companyNames[action.companyId as string] ?? 'a company';
    return `Move ${name} to a site`;
  }
  return describeAction(action, pool, lookup, companyNames, playerNames);
}

/** True for roll-type actions, which auto-pass must never fire (see {@link getAutoPassAction}). */
function isRollAction(t: string): boolean {
  return t === 'roll-initiative' || t.endsWith('-roll');
}

/**
 * The action auto-pass should fire, or `null` if it should stay idle.
 *
 * `legalActions` always includes an always-viable `concede` entry
 * (`withConcedeAction` in `@meccg/shared`), so on a player's idle turns —
 * already passed, waiting on the opponent — `concede` is often the *only*
 * viable-looking entry. Counting it as "the one thing to auto-fire" silently
 * conceded the game out from under waiting players; it must be excluded from
 * the "nothing else to do" tally the same way `keyboard-shortcuts.ts` already
 * excludes it from its own auto-fire button list. The same applies to the
 * other human-only meta-actions (the early Free Council handshake, see
 * `isMetaAction`) — auto-pass must never propose, accept or decline one.
 * Nor does it ever fire `finished` at game over: that disconnects to the
 * lobby, taking the final scoring table with it.
 */
export function getAutoPassAction(legalActions: readonly EvaluatedAction[]): GameAction | null {
  const viable = legalActions.filter(a => a.viable && !isMetaAction(a.action.type));
  if (viable.length !== 1) return null;
  const type = viable[0].action.type;
  if (isRollAction(type) || VOLUNTARY_ACTION_TYPES.has(type)) return null;
  // `finished` acknowledges the result and leaves the game, so firing it
  // would tear the Game Over scoring table down 1.5s after it appears —
  // too fast to read (bug report 6575bb9978749a2e). Leaving is the
  // player's call.
  if (type === 'finished') return null;
  return viable[0].action;
}

/**
 * A Free Council corruption check that cannot fail whatever the roll
 * (flagged `cannotFail` by the engine), or `null` if none is on offer.
 *
 * Such a check carries no decision — support taps and reactive plays cannot
 * change its outcome and the engine resolves it without a support window —
 * so the client declares it on the player's behalf, independent of the
 * auto-pass toggle, sparing a click per safe character when wrapping up
 * many companies (bug report a4886a38a7166660). Checks that can fail are
 * always left to the player.
 */
export function getAutoCorruptionCheckAction(legalActions: readonly EvaluatedAction[]): GameAction | null {
  const safe = legalActions.find(a => a.viable && a.action.type === 'corruption-check' && a.action.cannotFail === true);
  return safe ? safe.action : null;
}

/**
 * Optional card plays / ability uses that auto-pass must never fire, even
 * when one is the player's lone viable action. Such a play is never forced:
 * when it is offered without a `pass` alongside, the game is waiting on the
 * opponent (e.g. the attacker assigning strikes while the defender may still
 * tap Lore of the Ages for +1 prowess), not on this player. Firing it would
 * spend the card on the player's behalf (bug report ed2f27e91cfb36a1).
 */
const VOLUNTARY_ACTION_TYPES: ReadonlySet<string> = new Set([
  'tap-ally-combat-boost',
  'modify-attack',
  'play-short-event',
  'play-strike-event',
  'play-hazard',
  'play-permanent-event',
  'play-long-event',
  'play-hero-resource',
  'play-character',
  'play-minor-item',
  'cancel-attack',
  'cancel-strike',
  'cancel-by-tap',
  'dodge-strike',
  'halve-strikes',
  'enable-multi-strike-option',
  'convert-creature-to-ally',
  'activate-granted-action',
]);

/**
 * Render a full state message onto the board: toasts and log lines for the
 * action that produced it, then every board renderer, then the follow-up
 * selection modes the new legal actions call for.
 *
 * Split out of the WebSocket handler so the replay viewer can drive the same
 * pipeline from recorded frames — a replay is exactly a sequence of state
 * messages that arrive from disk instead of from a socket.
 */
export async function renderStateMessage(msg: StateMessage): Promise<void> {
  // Wait for any dice animation to finish before rendering the new
  // state, so the outcome isn't spoiled while dice are still rolling.
  await waitForDice();
  clearAwaitingResponse();
  // A new decision point: a held move survives only while it is still
  // legal, and the player gets a fresh undo.
  if (reconcilePending(msg.view.legalActions)) {
    showNotification('Move no longer available', true);
  }
  resetUndoAllowance();
  lastStateMsg = msg;
  appState.currentStateSeq = msg.view.stateSeq;
  appState.currentTurnNumber = msg.view.turnNumber;
  appState.currentPhase = msg.view.phaseState.phase;
  { const statusEl = document.getElementById('toolbar-status');
    if (statusEl) {
      statusEl.textContent = buildToolbarStatusText(
        appState.currentGameId, appState.currentTurnNumber, msg.view.phaseState.phase,
      );
    }
  }
  appState.currentTutorialStep = msg.view.tutorial
    ? `step ${msg.view.tutorial.stepIndex + 1}/${msg.view.tutorial.stepCount} (${msg.view.tutorial.stepId})`
    : null;
  // Body marker for tutorial games (mirrors the 'spectating' class):
  // e.g. keyboard-shortcut hint overlays are suppressed in the tutorial.
  document.body.classList.toggle('in-tutorial', msg.view.tutorial !== undefined);
  // Sticky: an undo can briefly broadcast a pre-cheat state, but a
  // game once marked cheated never becomes clean again.
  if (msg.view.cheated) appState.gameCheated = true;
  // Update heading to show game ID + seq
  const h = document.getElementById('state-heading');
  if (h && appState.currentGameId) {
    h.childNodes[0].textContent = `Game State \u2014 ${appState.currentGameId} seq ${appState.currentStateSeq}`;
  }
  // Capture previous lookup so opponent toast uses pre-action visibility
  const prevInstanceLookup = appState.lastInstanceLookup;
  const prevCompanyNames = appState.lastCompanyNames;
  appState.lastInstanceLookup = buildInstanceLookup(msg.view);
  appState.lastCompanyNames = {
    ...buildCompanyNames(msg.view.self.companies, msg.view.self.characters, cardPool),
    ...buildCompanyNames(msg.view.opponent.companies as never, msg.view.opponent.characters, cardPool),
    ...buildAgentNames(msg.view.self.agents, msg.view.opponent.agents, cardPool),
  };
  appState.lastPlayerNames = {
    [msg.view.self.id as string]: msg.view.self.name,
    [msg.view.opponent.id as string]: msg.view.opponent.name,
  };
  // Merge in action-referenced card defs from the server. A played
  // card's identity is public via the action itself even when the
  // card now sits in a redacted pile (e.g. short event sent to the
  // opponent's face-down discard), so the prev/next view lookups
  // alone would render "a card" in the toast.
  const actionLookup = (id: CardInstanceId): CardDefinitionId | undefined =>
    msg.lastActionCardDefs?.[id] ?? prevInstanceLookup(id);
  renderLog(`State update: turn ${msg.view.turnNumber}, phase ${msg.view.phaseState.phase}`);
  // Announce what a player just did *before* replaying the effects that
  // action produced — a roll result must never precede the line telling
  // about the roll.
  if (msg.lastAction) {
    const desc = describeOpponentAction(msg.lastAction, cardPool, actionLookup, prevCompanyNames, appState.lastPlayerNames);
    const isSelf = msg.lastAction.player === msg.view.self.id;
    // Log opponent actions so the text log captures what the other player did
    if (!isSelf) renderLog(`<< ${desc}`, cardPool);
    if (msg.lastAction.type !== 'pass' && msg.lastAction.type !== 'pass-chain-priority') {
      if (isSelf) {
        showNotification(desc, { cardPool, self: msg.view.self.name });
      } else {
        showNotification(desc, { cardPool, opponent: msg.view.opponent.name });
      }
    }
    // Pop up the face of a card the opponent just played (e.g. a strike
    // event such as Risky Blow) so its effect on the board is obvious.
    const popupDefId = playedCardDefIdForPopup(msg.lastAction, msg.view.self.id as string, actionLookup, cardPool);
    if (popupDefId) showPlayedCardPopup(popupDefId, cardPool);
    // A dedicated entry when a player picks a creature race (e.g. Two or
    // Three Tribes Present), so the opponent can see the choice clearly.
    if (msg.lastAction.type === 'play-hazard' && msg.lastAction.chosenCreatureRace) {
      showNotification(`Chosen creature race: ${msg.lastAction.chosenCreatureRace}`,
        isSelf ? { self: msg.view.self.name } : { opponent: msg.view.opponent.name });
    }
  }
  // Now the deferred dice rolls and text notifications of that action.
  appState.rollResultLogged = false;
  flushEffectLog();
  // Log roll outcomes (dice result + strike/body-check result) for both players
  if (msg.lastAction) {
    const instanceToName = (id: import('@meccg/shared').CardInstanceId): string => {
      const defId = appState.lastInstanceLookup(id);
      const def = defId ? cardPool[defId as string] : undefined;
      return def?.name ?? (id as string);
    };
    const rollLines = describeRollOutcome(msg.lastAction, msg.view, appState.prevSelfDice, appState.prevOpponentDice, appState.prevResolvedCount, appState.prevCombatAttackingPlayerId, instanceToName);
    for (const { line, isSelf, kind } of rollLines) {
      renderLog(`${isSelf ? '>>' : '<<'} ${line}`, cardPool);
      if (kind === 'cvcc-result') {
        showNotification(`RESULT — ${line}`, { tone: 'roll-neutral' });
      } else if (!appState.rollResultLogged) {
        // The breakdown's result line already closed this roll in the panel.
        showNotification(line);
      }
    }
  }
  appState.prevSelfDice = msg.view.self.lastDiceRoll;
  appState.prevOpponentDice = msg.view.opponent.lastDiceRoll;
  appState.prevResolvedCount = msg.view.combat?.strikeAssignments.filter(sa => sa.resolved).length ?? 0;
  // Keep the last CvCC attacker ID so the final-strike roll log can show
  // both rolls even after view.combat becomes null (combat ended).
  if (msg.view.combat?.isCvCC) {
    appState.prevCombatAttackingPlayerId = msg.view.combat.attackingPlayerId;
  }
  renderBoard(msg);
  // Auto-pass: if exactly one real viable action, send it after a delay.
  // A Free Council corruption check that cannot fail is declared the same
  // way even with the toggle off (see getAutoCorruptionCheckAction).
  // Roll actions are excluded — the player must press Roll themselves
  // so the dice-roll moment is a deliberate choice.
  if (appState.autoPassTimer) { clearTimeout(appState.autoPassTimer); appState.autoPassTimer = null; }
  // A replay has no socket to act on, and its own transport drives the
  // frames — an auto-pass timer here would only fight the playback clock.
  if (!appState.replaying) {
    const autoPassAction = getAutoCorruptionCheckAction(msg.view.legalActions)
      ?? (localStorage.getItem(AUTO_PASS_KEY) === 'true' ? getAutoPassAction(msg.view.legalActions) : null);
    if (autoPassAction) {
      appState.autoPassTimer = setTimeout(() => {
        appState.autoPassTimer = null;
        sendActionNow(autoPassAction);
        // A click already in flight toward the button auto-pass just
        // pressed on the player's behalf would otherwise land on the
        // freshly re-rendered next-phase button in the same screen
        // position once the response arrives, silently skipping a phase.
        // Hold off accepting further input for a beat so the player has
        // time to see the board change before it reacts to their click.
        appState.autoPassInputLockUntil = Date.now() + AUTO_PASS_INPUT_LOCK_MS;
      }, 1500);
    }
  }
}

/**
 * Render the board and action affordances for a state message. Split out of
 * `renderStateMessage` so an undo can redraw the same decision without
 * repeating the log lines and notifications of the state update.
 */
function renderBoard(msg: StateMessage): void {
  // Snapshot card positions before clearing DOM for FLIP animation
  snapshotPositions();
  // The tutorial panel renders FIRST: it depends only on the view, and
  // rendering it before the board keeps the instructions current even
  // if a later renderer throws mid-pass (its bubbles position in a rAF
  // after the pass, so anchor elements are final by then).
  renderTutorialPanel(msg.view, cardPool);
  renderState(msg.view, cardPool);
  renderDraft(msg.view, cardPool);
  renderMHInfo(msg.view, cardPool, appState.lastCompanyNames);
  renderSiteInfo(msg.view, cardPool, appState.lastCompanyNames);
  renderFreeCouncilInfo(msg.view, cardPool);
  renderActions(msg.view.legalActions, cardPool, sendAction, appState.lastInstanceLookup, appState.lastCompanyNames, appState.lastPlayerNames);
  renderEarlyCouncil(msg.view, sendAction);
  renderHand(msg.view, cardPool, sendAction);
  renderOpponentHand(msg.view, cardPool);
  renderPlayerNames(msg.view, cardPool);
  renderPhaseMeter(msg.view, appState.lastCompanyNames);
  renderDrafted(msg.view, cardPool, sendAction);
  renderPassButton(msg.view, sendAction);
  renderDeckPiles(msg.view, cardPool, sendAction);
  renderCompanyViews(msg.view, cardPool, sendAction);
  renderGameOverView(msg.view, cardPool);
  renderChainPanel(msg.view, cardPool, sendAction);
  // After the board and combat overlay so the "↶" badges find the supporters' cards.
  renderWithdrawSupport(msg.view, (id) => {
    const defId = appState.lastInstanceLookup(id);
    const def = defId ? cardPool[defId as string] : undefined;
    return def?.name ?? (id as string);
  }, sendAction);
  // Animate cards from old positions to new positions
  animateFromSnapshot();
  // The full state is now rendered — reveal the board.
  setLoadingCover(false);
  // Show turn notification when entering Untap phase
  if (msg.view.phaseState.phase === 'untap' && appState.lastPhase !== 'untap') {
    const isMine = msg.view.activePlayer === msg.view.self.id;
    showNotification(
      isMine ? 'Your turn' : `${msg.view.opponent.name}'s turn`,
      isMine ? undefined : { opponent: '' },
    );
  }
  appState.lastPhase = msg.view.phaseState.phase;
  // Prepare/clear site selection or fetch-from-pile based on legal actions
  const HIDDEN_HAVEN_PAIR_HINT = 'Click a Ruins & Lairs in your site deck to pair with Hidden Haven';
  const hiddenHavenPairing = msg.view.legalActions.some(ea => ea.viable && ea.action.type === 'select-stage-resource-site');
  // The Hidden Haven pairing hint must not outlive the pairing state (e.g.
  // once paired or after the draft ends) — clear it when no longer offered.
  if (!hiddenHavenPairing && getTargetingInstruction() === HIDDEN_HAVEN_PAIR_HINT) {
    setTargetingInstruction(null);
  }
  const ARRANGE_DECK_TOP_HINT = 'Click your play deck\'s set-aside cards in the order you want them drawn — your first pick becomes the very top card';
  const arrangingDeckTop = msg.view.legalActions.some(ea => ea.viable && ea.action.type === 'arrange-deck-top-card');
  // Same lifecycle as the Hidden Haven hint above — clear it once the
  // arrange-deck-top resolution finishes.
  if (!arrangingDeckTop && getTargetingInstruction() === ARRANGE_DECK_TOP_HINT) {
    setTargetingInstruction(null);
  }
  const CHOOSE_REVEALED_CARD_HINT = 'Click one of the revealed cards atop your play deck to add it to your hand';
  const choosingRevealedCard = msg.view.legalActions.some(ea => ea.viable && ea.action.type === 'choose-revealed-card');
  // Same lifecycle as the Hidden Haven / arrange-deck-top hints above — clear
  // it once the reveal-choose (hand) resolution finishes.
  if (!choosingRevealedCard && getTargetingInstruction() === CHOOSE_REVEALED_CARD_HINT) {
    setTargetingInstruction(null);
  }
  const REARRANGE_DEFENDER_DECK_HINT = 'Click the opponent\'s play deck to look at the cards and place each on its top or bottom';
  const rearrangingDefenderDeck = msg.view.legalActions.some(ea => ea.viable && ea.action.type === 'rearrange-defender-deck-card');
  // Same lifecycle as the Hidden Haven / arrange-deck-top hints above — clear
  // it once the Goblin-faces rearrange-defender-deck resolution finishes.
  if (!rearrangingDefenderDeck && getTargetingInstruction() === REARRANGE_DEFENDER_DECK_HINT) {
    setTargetingInstruction(null);
  }
  if (msg.view.legalActions.some(ea => ea.action.type === 'select-starting-site')) {
    prepareSiteSelection(msg.view, cardPool, sendAction);
  } else if (hiddenHavenPairing) {
    // Character-draft: a Fallen-wizard who drafted Hidden Haven (wh-75)
    // must pair it with a Ruins & Lairs site from their own site deck.
    // Reuses the same site-deck picker as starting-site-selection.
    prepareSiteSelection(msg.view, cardPool, sendAction);
    setTargetingInstruction(HIDDEN_HAVEN_PAIR_HINT);
  } else if (msg.view.legalActions.some(ea => ea.viable && ea.action.type === 'fetch-from-pile')) {
    prepareFetchFromPile(msg.view, cardPool, sendAction);
  } else if (prepareEmptyFetchNotice(msg.view)) {
    // Fetch effect with nothing eligible — only the notice, no pile sub-flow.
  } else if (msg.view.legalActions.some(ea => ea.viable && ea.action.type === 'remove-revealed-card')) {
    prepareRevealRemoveFromDiscard(msg.view, cardPool, sendAction);
  } else if (arrangingDeckTop) {
    prepareArrangeDeckTop(msg.view, cardPool, sendAction);
    setTargetingInstruction(ARRANGE_DECK_TOP_HINT);
  } else if (rearrangingDefenderDeck) {
    prepareRearrangeDefenderDeck(msg.view, cardPool, sendAction);
    setTargetingInstruction(REARRANGE_DEFENDER_DECK_HINT);
  } else if (choosingRevealedCard) {
    prepareChooseRevealedCard(msg.view, cardPool, sendAction);
    setTargetingInstruction(CHOOSE_REVEALED_CARD_HINT);
  } else {
    clearSelectionState();
  }
}

/** Connect to the game server via WebSocket. */
export function connect(name: string): void {
  trackPage(appState.spectating ? '/watch' : '/game');
  // Cover the game area until the first full state renders. In the
  // second-and-later games of a browser session this also hides the previous
  // game's still-rendered board (nothing clears it while `#game` is hidden).
  setLoadingCover(true);
  // A fresh connection starts clean; a restored cheated game re-flags via
  // the first 'state' message.
  appState.gameCheated = false;
  // Re-apply dev-mode UI: a spectator connection forces the debug menu and
  // debug-view toggle off; a player connection restores them per setting.
  window.__meccg?.refreshDevMode?.();
  // Mark spectator mode on the body so spectator-only CSS applies (e.g. the
  // hand arc must not lift on hover).
  document.body.classList.toggle('spectating', appState.spectating);
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  let url: string;
  if (LOBBY_MODE && appState.gamePort) {
    // Proxied through the lobby at /game/<port> so a single-port TLS
    // terminator (e.g. nginx-proxy) can front the whole deployment.
    url = `${protocol}//${window.location.host}/game/${appState.gamePort}`;
  } else {
    // Proxy through the web-client server (standalone mode)
    url = `${protocol}//${window.location.host}`;
  }

  renderLog(`Connecting to ${url} as "${name}"...`);
  appState.ws = new WebSocket(url);

  appState.ws.onopen = () => {
    renderLog('Connected. Sending join...');
    if (!appState.currentFullDeck || appState.spectating) {
      // Reconnecting to an existing game (e.g. page refresh) -- the server
      // already has the deck, so send a minimal join with just the name.
      // A spectator never has a deck in the game either way, so the same
      // minimal join seats them (their name is not one of the two players).
      const minimalJoin = {
        type: 'join' as const,
        name,
        alignment: 0,
        draftPool: [] as string[],
        playDeck: [] as string[],
        siteDeck: [] as string[],
        sideboard: [] as string[],
      };
      const msg = appState.gameToken ? { ...minimalJoin, token: appState.gameToken } : minimalJoin;
      appState.ws!.send(JSON.stringify(msg));
      return;
    }
    const joinMsg = buildJoinFromDeck(appState.currentFullDeck, name);
    // In lobby mode, attach the game token for authentication
    const msg = appState.gameToken ? { ...joinMsg, token: appState.gameToken } : joinMsg;
    appState.ws!.send(JSON.stringify(msg));
  };

  appState.ws.onmessage = async (event) => {
    const raw = event.data instanceof Blob ? await event.data.text() : event.data as string;
    const msg: ServerMessage = JSON.parse(raw) as ServerMessage;

    switch (msg.type) {
      case 'assigned':
        appState.reconnectAttempts = 0;
        appState.playerId = msg.playerId;
        appState.currentGameId = msg.gameId;
        appState.currentTurnNumber = null;
        appState.currentPhase = null;
        clearEffectLog();
        clearGameMessageLog();
        renderLog(`Game ${msg.gameId} -- assigned player ID: ${appState.playerId}`);
        { const statusEl = document.getElementById('toolbar-status');
          if (statusEl) {
            const text = buildToolbarStatusText(appState.currentGameId, null, undefined);
            statusEl.textContent = text;
            statusEl.onclick = () => {
              void navigator.clipboard.writeText(statusEl.textContent ?? '').then(() => showNotification('Copied!'));
            };
          }
        }
        { const h = document.getElementById('state-heading');
          if (h) {
            // Set text without destroying the copy button child
            h.childNodes[0].textContent = `Game State \u2014 ${msg.gameId}`;
            const copyBtn = document.getElementById('copy-game-code-btn');
            if (copyBtn) {
              copyBtn.classList.remove('hidden');
              copyBtn.onclick = () => {
                void navigator.clipboard.writeText(`game ${msg.gameId} seq ${appState.currentStateSeq}`).then(() => showNotification('Copied!'));
              };
            }
          }
        }
        break;

      case 'waiting':
        renderLog('Waiting for opponent to connect...');
        showNotification('Waiting for opponent to connect...');
        setLoadingCover(true, 'Waiting for opponent to connect...');
        break;

      case 'state':
        if (!appState.spectating && appState.currentGameId) trackGameState(appState.currentGameId, msg.view);
        await renderStateMessage(msg);
        break;

      case 'draft-reveal': {
        const p1 = msg.player1Pick ? (cardPool[msg.player1Pick as string]?.name ?? msg.player1Pick) : 'stopped';
        const p2 = msg.player2Pick ? (cardPool[msg.player2Pick as string]?.name ?? msg.player2Pick) : 'stopped';
        renderLog(`Draft reveal: ${msg.player1Name} \u2192 ${p1}, ${msg.player2Name} \u2192 ${p2}`, cardPool);
        if (msg.collision) {
          renderLog(`  Collision! ${p1} is set aside.`, cardPool);
        }
        break;
      }

      case 'effect':
        // Effects arrive before the state message of the action that caused
        // them, so their log lines are deferred until that action has been
        // announced (see effect-log-buffer). The dice animation is not.
        if (msg.effect.effect === 'dice-roll') {
          const rollEffect = msg.effect;
          queueEffectLog(() => {
            const line = diceRollLogLine(rollEffect);
            renderLog(line);
            recordRollHistoryLine(line);
            // Header, roll line and (for strike rolls and body checks) the
            // coloured result line. CvCC strikes carry a prowess total — their
            // result line is shown later via describeRollOutcome.
            for (const entry of diceRollLogEntries(rollEffect, name, appState.opponentName)) {
              showNotification(entry.message, entry.opts);
              const tone = entry.opts.tone;
              if (tone === 'roll-success' || tone === 'roll-failure' || tone === 'roll-neutral') {
                appState.rollResultLogged = true;
              }
            }
          });
          const visualView = document.getElementById('visual-view');
          if (visualView && !visualView.classList.contains('hidden')) {
            if (rollEffect.tappedCharacterId) applyTapPreview(rollEffect.tappedCharacterId);
            const variant = rollEffect.playerName === name ? 'black' : 'red';
            // A two-roll strike animates both pairs and marks the discarded
            // one; the discarded half of an old-format replay is log-only.
            if (!isLegacyDiscardedRoll(rollEffect)) {
              rollDice(rollEffect.die1, rollEffect.die2, variant, rollEffect.alternateRoll, diceRollCaption(rollEffect));
            }
          }
        } else if (msg.effect.effect === 'text-notification') {
          const { message } = msg.effect;
          queueEffectLog(() => {
            renderLog(message, cardPool);
            showNotification(message, { cardPool });
          });
        }
        break;

      case 'info':
        renderLog(msg.message);
        // An empty `self` renders the success tone green without a name prefix.
        showNotification(msg.message,
          msg.tone === 'error' ? { error: true } : msg.tone === 'success' ? { self: '' } : undefined);
        break;

      case 'error':
        clearAwaitingResponse();
        renderLog(`ERROR: ${msg.message}`);
        showNotification(msg.message, true);
        break;

      case 'disconnected':
        renderLog(msg.message);
        showNotification(msg.message);
        break;

      case 'log':
        for (const g of groupEngineLog(msg.lines)) {
          renderLog(g.heading, undefined, { details: g.details });
          for (const d of g.details) renderLog(`  ${d}`);
        }
        break;

      case 'spectators':
        setSpectators(msg.names);
        break;

      case 'observer':
        // An observer attaching or leaving is what makes the Ask AI control
        // appear or vanish (specs/2026-08-17-ask-ai-observer.md).
        setObserver({ attached: msg.attached, agents: msg.agents });
        break;

      case 'ai-explanation':
        handleAiExplanation(msg);
        break;

      case 'puzzle-progress':
        setPuzzleProgress(msg);
        break;

      case 'puzzle-result':
        setPuzzleResult(msg);
        break;

      case 'restart':
        clearEffectLog();
        renderLog(msg.message);
        showNotification(msg.message);
        setLoadingCover(true);
        resetVisualBoard();
        resetCompanyViews();
        resetDeckPiles();
        clearDice();
        break;
    }
  };

  appState.ws.onclose = () => {
    // A held move was never sent; drop it rather than send it to a new socket.
    dropPending();
    if (appState.autoReconnect) {
      if (appState.spectating) {
        // A spectator has no player slot to rejoin: the game ended (server
        // exited) or the connection dropped. Either way, return to the lobby.
        renderLog('Stopped watching -- returning to lobby.');
        showNotification('Stopped watching.');
        disconnect();
        return;
      }
      if (LOBBY_MODE && appState.opponentName) {
        // Ask the lobby to relaunch a fresh game server
        renderLog('Game server lost. Asking lobby to relaunch...');
        showNotification('Game server lost. Relaunching...');
        requestRejoin();
      } else {
        // Standalone mode: retry connecting to the same server
        appState.reconnectAttempts++;
        if (appState.reconnectAttempts > MAX_RECONNECT_ATTEMPTS) {
          renderLog('Game server unreachable -- returning to lobby.');
          showNotification('Game server unreachable -- returning to lobby.', true);
          disconnect();
          return;
        }
        renderLog(`Disconnected. Reconnecting in 2s... (attempt ${appState.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
        setTimeout(() => connect(name), 2000);
      }
    }
  };

  appState.ws.onerror = () => {
    // Will trigger onclose
  };
}
