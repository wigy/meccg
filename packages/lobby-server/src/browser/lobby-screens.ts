/**
 * @module lobby-screens
 *
 * Lobby mode screen management, authentication forms, lobby WebSocket
 * for online presence and challenges, and the lobby initialization flow.
 * Coordinates transitions between login, register, lobby, decks, deck
 * editor, inbox, and game screens.
 */

import {
  appState, type ScreenId, type FullDeck,
  BACKGROUNDS, BG_KEY,
  EDITING_DECK_KEY, SEALED_EDITOR_ID, VIEWING_INBOX_KEY, VIEWING_DECKS_KEY, VIEWING_CREDITS_KEY,
  VIEWING_SCOREBOARD_KEY, VIEWING_SEALED_KEY, VIEWING_TOURNAMENTS_KEY, VIEWING_MY_GAMES_KEY, VIEWING_CHANGELOG_KEY, VIEWING_RULES_KEY, VIEWING_SCENARIOS_KEY, VIEWING_ADMIN_KEY,
  MAIL_TAB_KEY, MAIL_MSG_KEY,
} from './app-state.js';
import { apiGet } from './api.js';
import { restoreGameSession, saveGameSession } from './session.js';
import { openInbox, openSent, autoSelectMessage, updateMailBadge } from './inbox.js';
import { openCreditsPage, updateCreditsBadge } from './credits-page.js';
import { openScoreboardPage } from './scoreboard-page.js';
import { openSealedPage } from './sealed-page.js';
import { openTournamentsPage, onTournamentRoundReady } from './tournaments-page.js';
import { openMyGamesPage } from './my-games-page.js';
import { openChangelogPage } from './changelog-page.js';
import { openRulesPage } from './rules-page.js';
import { openScenariosPage, renderScenarioBanner } from './scenarios-page.js';
import { openAdminPage, updateAdminNavVisibility } from './admin-page.js';
import { renderLog } from './render-log.js';
import { showAlert } from './dialog.js';
import { challengeReceived, challengeWithdrawn, clearChallenges } from './challenge-queue.js';
import { trackPage, trackScreen } from './stats.js';
import { loadGameBundle, loadDeckEditorBundle } from './lazy-load.js';

/** All screen IDs in the lobby UI. */
const ALL_SCREENS: ScreenId[] = ['auth-screen', 'lobby-screen', 'decks-screen', 'deck-editor-screen', 'sealed-screen', 'tournaments-screen', 'inbox-screen', 'credits-screen', 'scoreboard-screen', 'my-games-screen', 'changelog-screen', 'rules-screen', 'scenarios-screen', 'admin-screen', 'connect-form'];

/** Make the player's saved deck `deckId` the one the game join sends. */
async function selectTournamentDeck(deckId: string): Promise<void> {
  const resp = await apiGet<{ decks: FullDeck[] }>('/api/my-decks');
  const deck = resp.ok ? resp.data.decks.find(d => d.id === deckId) : undefined;
  if (deck) appState.currentFullDeck = deck;
}

/**
 * Pick a random hero background image for the auth screen and apply it.
 * Reuses the same pool as the in-game `--visual-bg` so login and lobby
 * share visual language.
 */
export function selectRandomAuthHero(): void {
  const bg = BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)];
  document.documentElement.style.setProperty('--auth-hero-bg', `url('${bg}')`);
}

/** Forms the auth screen can show. */
type AuthTab = 'login' | 'register' | 'forgot' | 'reset';

/** First input of each auth form, focused when the form is shown. */
const AUTH_FIRST_INPUT: Record<AuthTab, string> = {
  login: 'login-name',
  register: 'register-name',
  forgot: 'forgot-login',
  reset: 'reset-password',
};

/**
 * Switch the auth screen between its forms: the Login and Register tabs,
 * plus the forgot-password and reset-password forms (no tab highlighted).
 * Toggles the `auth-screen--<tab>` class on the container; CSS handles
 * which form is visible.
 */
export function showAuthTab(tab: AuthTab): void {
  const screen = document.getElementById('auth-screen');
  if (!screen) return;
  for (const t of Object.keys(AUTH_FIRST_INPUT) as AuthTab[]) {
    screen.classList.toggle(`auth-screen--${t}`, tab === t);
  }
  document.getElementById('auth-tab-login')?.classList.toggle('auth-tab--active', tab === 'login');
  document.getElementById('auth-tab-register')?.classList.toggle('auth-tab--active', tab === 'register');
  document.getElementById('auth-tab-login')?.setAttribute('aria-selected', String(tab === 'login'));
  document.getElementById('auth-tab-register')?.setAttribute('aria-selected', String(tab === 'register'));
  // Focus the first input of the visible form for fast typing
  setTimeout(() => document.getElementById(AUTH_FIRST_INPUT[tab])?.focus(), 0);
}

/** The password-reset token from an emailed `?reset=` link, if the page was opened from one. */
export function pendingResetToken(): string | null {
  return new URLSearchParams(window.location.search).get('reset');
}

/** Screens that should show the persistent nav bar. */
const NAV_SCREENS: ScreenId[] = ['lobby-screen', 'decks-screen', 'deck-editor-screen', 'sealed-screen', 'tournaments-screen', 'inbox-screen', 'credits-screen', 'scoreboard-screen', 'my-games-screen', 'changelog-screen', 'rules-screen', 'scenarios-screen', 'admin-screen'];

/** Show one screen, hiding all others. */
export function showScreen(id: ScreenId): void {
  trackScreen(id);
  for (const screenId of ALL_SCREENS) {
    const el = document.getElementById(screenId);
    if (el) el.classList.toggle('hidden', screenId !== id);
  }
  // Show/hide the persistent nav bar
  const nav = document.getElementById('lobby-nav');
  if (nav) nav.classList.toggle('hidden', !NAV_SCREENS.includes(id));
  // Update active nav item. The sealed deck is edited under "Sealed".
  const sealedEditor = id === 'deck-editor-screen' && sessionStorage.getItem(EDITING_DECK_KEY) === SEALED_EDITOR_ID;
  document.getElementById('nav-lobby')?.classList.toggle('lobby-nav-item--active',
    id === 'lobby-screen');
  document.getElementById('nav-decks')?.classList.toggle('lobby-nav-item--active',
    id === 'decks-screen' || (id === 'deck-editor-screen' && !sealedEditor));
  document.getElementById('nav-sealed')?.classList.toggle('lobby-nav-item--active',
    id === 'sealed-screen' || sealedEditor);
  document.getElementById('nav-tournaments')?.classList.toggle('lobby-nav-item--active',
    id === 'tournaments-screen');
  document.getElementById('nav-mail')?.classList.toggle('lobby-nav-item--active',
    id === 'inbox-screen');
  document.getElementById('nav-scoreboard')?.classList.toggle('lobby-nav-item--active',
    id === 'scoreboard-screen');
  document.getElementById('nav-my-games')?.classList.toggle('lobby-nav-item--active',
    id === 'my-games-screen');
  document.getElementById('nav-changelog')?.classList.toggle('lobby-nav-item--active',
    id === 'changelog-screen');
  document.getElementById('nav-rules')?.classList.toggle('lobby-nav-item--active',
    id === 'rules-screen');
  document.getElementById('nav-scenarios')?.classList.toggle('lobby-nav-item--active',
    id === 'scenarios-screen');
  document.getElementById('nav-admin')?.classList.toggle('lobby-nav-item--active',
    id === 'admin-screen');
  // Update player name and credits on all screens
  for (const el of document.querySelectorAll('.screen-player-name')) {
    el.textContent = appState.lobbyPlayerName ?? '';
  }
  updateCreditsBadge();
  updateAdminNavVisibility();
  // Reset lobby button state when showing the lobby
  if (id === 'lobby-screen') {
    resetLobbyButtons();
    // Collapse the model picker and the tutorial chapter picker again, so
    // returning to the lobby starts from the same state as a fresh visit.
    document.getElementById('real-ai-options')?.classList.add('hidden');
    document.getElementById('tutorial-options')?.classList.add('hidden');
    void loadDeckEditorBundle().then(() => window.__meccg?.loadDecks?.());
  }
  // Load decks when showing the decks screen
  if (id === 'decks-screen') {
    void loadDeckEditorBundle().then(() => window.__meccg?.loadDecks?.());
  }
}

/**
 * Idle label of every lobby button that swaps its own text and disables
 * itself while the action it starts is in flight.
 */
const LOBBY_BUTTON_LABELS: Readonly<Record<string, string>> = {
  'play-tutorial-btn': 'Play the Tutorial',
  'start-tutorial-btn': 'Start',
  'play-heuristic-ai-btn': 'Play vs Heuristic-AI',
  'play-real-ai-btn': 'Play vs Real-AI (experimental)',
  'start-real-ai-btn': 'Start',
  'play-mc-ai-btn': 'Play vs MC-AI (experimental)',
  'play-modular-ai-btn': 'Play vs Modular AI',
  'play-pseudo-ai-btn': 'Play vs Pseudo-AI',
  'resume-game-btn': 'Resume Game',
  'stop-game-btn': 'Stop Existing Game',
};

/**
 * Restore every lobby button to its idle label and enabled state. Called both
 * when the lobby screen is shown (returning from a game) and when the server
 * rejects the action a button was disabled for — otherwise a button that
 * self-disabled on click stays dimmed with nothing to re-enable it.
 *
 * "Stop Existing Game" matters most here: it is only ever visible while a
 * lingering game server still lists us in-game, and the reset in the
 * 'online-players' handler runs only once that flag drops back to false — by
 * which point the button is hidden again. Left out of this reset, a launch
 * that dimmed it (it shares the .lobby-play-btn class the launch-time disable
 * sweeps over) handed the player back a stop button they could not press.
 */
export function resetLobbyButtons(): void {
  for (const [id, label] of Object.entries(LOBBY_BUTTON_LABELS)) {
    const btn = document.getElementById(id) as HTMLButtonElement | null;
    if (btn) { btn.textContent = label; btn.disabled = false; }
  }
  // Challenge/Watch buttons carry their own disabled rules (no deck selected,
  // join already sent), so re-render them rather than blanket-enabling them.
  renderOnlineList();
}

/** Show an error message on an auth form. */
export function showAuthError(id: string, msg: string): void {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

/** Apply the saved background image. */
export function applyBackground(): void {
  const saved = localStorage.getItem(BG_KEY);
  const bg = saved && BACKGROUNDS.includes(saved) ? saved : BACKGROUNDS[0];
  document.documentElement.style.setProperty('--visual-bg', `url('${bg}')`);
}

/** Select and apply a random background image. */
export function selectRandomBackground(): void {
  const bg = BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)];
  localStorage.setItem(BG_KEY, bg);
  document.documentElement.style.setProperty('--visual-bg', `url('${bg}')`);
}

type OnlinePlayerRow = { name: string; displayName: string; credits: number; inGame: boolean; sealed?: boolean };
type OnlineGameRow = {
  port: number; player1: string; player1DisplayName: string; player2: string; player2DisplayName: string;
};

/** Last online-players snapshot, so local state changes can re-render the list. */
let lastOnline: { players: OnlinePlayerRow[]; games: OnlineGameRow[] } | null = null;

/**
 * Find the opponent name for our own in-progress game from the last
 * `games` broadcast (the same rows rendered as "p1 vs. p2" watchable
 * entries). Used by the "Resume Game" button: the lobby marks us
 * `inGame` from the server-side session the moment we closed the tab, but
 * this tab's own `appState.opponentName` was never set (see session.ts) —
 * the broadcast is the only place the opponent's name can be recovered from.
 */
export function findOwnGameOpponent(): string | null {
  if (!lastOnline) return null;
  const game = lastOnline.games.find(
    g => g.player1 === appState.lobbyPlayerName || g.player2 === appState.lobbyPlayerName,
  );
  if (!game) return null;
  return game.player1 === appState.lobbyPlayerName ? game.player2 : game.player1;
}

/**
 * Render the online-players list from the last snapshot: games in progress as
 * "p1 vs. p2" with a Watch button, then challengeable players. The per-player
 * button is Challenge or, once a challenge has been sent, Cancel — tracked in
 * appState.sentChallenges so it survives re-renders. Safe to call any time the
 * list or the sent-challenge set changes.
 */
function renderOnlineList(): void {
  if (!lastOnline) return;
  const { players, games } = lastOnline;

  // Drop sent-challenge markers for anyone no longer challengeable (gone
  // offline or now in a game), so a stale "Cancel" button never lingers.
  for (const n of [...appState.sentChallenges]) {
    if (!players.some(p => p.name === n && !p.inGame)) appState.sentChallenges.delete(n);
  }

  // Players already shown as part of a "p1 vs p2" game must not also appear as
  // individual entries.
  const inListedGame = new Set<string>();
  for (const g of games) { inListedGame.add(g.player1); inListedGame.add(g.player2); }

  const others = players.filter(p => p.name !== appState.lobbyPlayerName && !inListedGame.has(p.name));
  const container = document.getElementById('online-players')!;
  container.innerHTML = '';

  // Ongoing games first: shown as "p1 vs. p2" with a Watch button.
  for (const game of games) {
    const item = document.createElement('div');
    item.className = 'lobby-player-item lobby-game-item';
    const span = document.createElement('span');
    span.textContent = `${game.player1DisplayName} vs. ${game.player2DisplayName}`;
    item.appendChild(span);
    // You cannot watch a game you are playing in (the server rejects it), so
    // offer Watch only to non-participants.
    const isParticipant = game.player1 === appState.lobbyPlayerName || game.player2 === appState.lobbyPlayerName;
    if (!isParticipant) {
      const btn = document.createElement('button');
      btn.textContent = 'Watch';
      btn.addEventListener('click', () => {
        appState.lobbyWs?.send(JSON.stringify({ type: 'watch-game', port: game.port }));
        btn.textContent = 'Joining...';
        btn.disabled = true;
      });
      item.appendChild(btn);
    }
    container.appendChild(item);
  }

  // Then individual players not in a listed game.
  for (const player of others) {
    const item = document.createElement('div');
    item.className = 'lobby-player-item';
    const span = document.createElement('span');
    span.textContent = player.displayName;
    if (player.sealed) {
      const badge = document.createElement('span');
      badge.className = 'lobby-sealed-badge';
      badge.textContent = 'Sealed';
      badge.title = 'Has a sealed deck selected, which only plays other sealed decks';
      span.appendChild(badge);
    }
    item.appendChild(span);
    if (player.inGame) {
      // In a game that is not (yet) in the broadcast games list — e.g. the
      // game server is still launching. Show a muted status, no Challenge.
      const status = document.createElement('span');
      status.className = 'lobby-player-status';
      status.textContent = 'In game';
      item.appendChild(status);
    } else {
      const btn = document.createElement('button');
      if (appState.sentChallenges.has(player.name)) {
        // Challenge already sent — offer to withdraw it.
        btn.textContent = 'Cancel';
        btn.className = 'lobby-cancel-btn';
        btn.addEventListener('click', () => {
          appState.lobbyWs?.send(JSON.stringify({ type: 'cancel-challenge', opponentName: player.name }));
          appState.sentChallenges.delete(player.name);
          renderOnlineList();
        });
      } else {
        btn.textContent = 'Challenge';
        if (!appState.currentDeckId) btn.disabled = true;
        else if ((player.sealed ?? false) !== (appState.currentFullDeck?.sealed !== undefined)) {
          btn.disabled = true;
          btn.title = player.sealed
            ? 'This player has a sealed deck selected. Select your own sealed deck to challenge them.'
            : 'Sealed decks only play each other, and this player has another deck selected.';
        }
        btn.addEventListener('click', () => {
          appState.lobbyWs?.send(JSON.stringify({ type: 'challenge', opponentName: player.name }));
          appState.sentChallenges.add(player.name);
          renderOnlineList();
        });
      }
      item.appendChild(btn);
    }
    container.appendChild(item);
  }

  if (container.childElementCount === 0) {
    container.innerHTML = '<p class="lobby-empty">No other players online</p>';
  }
}

/** Show a message in a reddish box centered on the screen until it is dismissed with its \u2715. */
function showYell(message: string): void {
  const container = document.getElementById('yell-container');
  if (!container) return;
  const box = document.createElement('div');
  box.className = 'yell-box';
  box.textContent = message;
  const closeBtn = document.createElement('span');
  closeBtn.className = 'yell-close';
  closeBtn.title = 'Dismiss';
  closeBtn.textContent = '\u2715';
  closeBtn.addEventListener('click', () => box.remove());
  box.appendChild(closeBtn);
  container.appendChild(box);
}

/** Connect the lobby WebSocket for online presence and challenges. */
export function connectLobbyWs(): void {
  if (appState.lobbyWs && appState.lobbyWs.readyState === WebSocket.OPEN) return;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  appState.lobbyWs = new WebSocket(`${protocol}//${window.location.host}`);

  appState.lobbyWs.onmessage = (event) => {
    const msg = JSON.parse(event.data as string) as { type: string; [key: string]: unknown };
    switch (msg.type) {
      case 'online-players': {
        const players = (msg.players as OnlinePlayerRow[]);
        appState.onlinePlayerNames = players.map(p => p.name);
        const games = (msg.games as OnlineGameRow[] | undefined) ?? [];
        // Update own credits from the broadcast
        const self = players.find(p => p.name === appState.lobbyPlayerName);
        if (self) {
          appState.lobbyPlayerCredits = self.credits;
          updateCreditsBadge();
        }
        // Show "Stop Existing Game" only while a lingering game server still
        // has us marked in-game (e.g. after a crashed tab or lost session) —
        // it clears the stuck "You are already in a game" block without
        // waiting out the idle-exit grace period. Reset its label/disabled
        // state once the stop completes and inGame drops back to false.
        const stopGameBtn = document.getElementById('stop-game-btn') as HTMLButtonElement | null;
        if (stopGameBtn) {
          stopGameBtn.classList.toggle('hidden', !self?.inGame);
          if (!self?.inGame) {
            stopGameBtn.textContent = 'Stop Existing Game';
            stopGameBtn.disabled = false;
          }
        }
        // "Resume Game" covers the closed-tab case: the lobby still has us
        // marked in-game (a live game server holds our seat) but this fresh
        // tab has no local session to auto-restore (see session.ts and
        // initLobby's restoreGameSession check) — otherwise we would not be
        // looking at the lobby screen at all. Reuses the same `rejoin-game`
        // protocol as an in-game socket drop (game-connection.ts), just
        // dispatched from here instead of from within a live game screen.
        lastOnline = { players, games };
        const resumeGameBtn = document.getElementById('resume-game-btn') as HTMLButtonElement | null;
        if (resumeGameBtn) {
          const canResume = !!self?.inGame && appState.gamePort === null && findOwnGameOpponent() !== null;
          resumeGameBtn.classList.toggle('hidden', !canResume);
          if (!canResume) {
            resumeGameBtn.textContent = 'Resume Game';
            resumeGameBtn.disabled = false;
          }
        }
        renderOnlineList();
        break;
      }
      case 'challenge-received': {
        const from = msg.from as string;
        challengeReceived(from, (msg.fromDisplayName as string) ?? from);
        break;
      }
      case 'challenge-declined': {
        const byDisplay = (msg.byDisplayName as string) ?? (msg.by as string);
        appState.sentChallenges.delete(msg.by as string);
        renderOnlineList();
        renderLog(`${byDisplay} declined your challenge.`);
        break;
      }
      case 'challenge-cancelled': {
        // The challenger withdrew (or entered a game): drop their challenge —
        // shown or still queued — and reveal the next waiting one, if any.
        challengeWithdrawn(msg.from as string);
        break;
      }
      case 'game-starting': {
        // Entering a game withdraws every challenge we sent (the server does the
        // same), so forget them rather than show stale "Cancel" buttons later.
        // Incoming challenges are cancelled server-side too — clear the queue.
        appState.sentChallenges.clear();
        clearChallenges();
        appState.gamePort = msg.port as number;
        appState.gameToken = msg.token as string;
        appState.opponentName = (msg.opponent as string) ?? null;
        appState.isPseudoAi = (msg.pseudoAi as boolean) ?? false;
        appState.scenario = (msg.scenario as typeof appState.scenario) ?? null;
        appState.pseudoAiToken = (msg.aiToken as string) ?? null;
        const opponentDisplay = (msg.opponentDisplayName as string) ?? (msg.opponent as string);
        saveGameSession();
        renderScenarioBanner();
        // Close lobby WS during game
        if (appState.lobbyWs) { appState.lobbyWs.close(); appState.lobbyWs = null; }
        // Hide lobby, show game
        showScreen('auth-screen'); // hide all screens
        document.getElementById('auth-screen')!.classList.add('hidden');
        document.getElementById('game')!.classList.remove('hidden');
        trackPage('/game');
        selectRandomBackground();
        appState.autoReconnect = true;
        renderLog(`Game starting vs ${opponentDisplay} on port ${appState.gamePort}...`);
        // Load the game bundle lazily, then connect.
        // A tournament game names the registered deck to join with, whatever
        // deck is selected now.
        const tournamentDeckId = typeof msg.deckId === 'string' ? msg.deckId : null;
        void Promise.all([loadGameBundle(), tournamentDeckId ? selectTournamentDeck(tournamentDeckId) : undefined]).then(() => {
          window.__meccg!.connect!(appState.lobbyPlayerName!);
          if (appState.isPseudoAi && appState.opponentName) {
            window.__meccg!.connectPseudoAi!(appState.opponentName, appState.pendingAiDeck);
            appState.pendingAiDeck = null;
          }
        });
        break;
      }
      case 'game-watching': {
        appState.gamePort = msg.port as number;
        appState.gameToken = msg.token as string;
        // A spectator sees two players, not a single opponent; leaving null
        // keeps the rejoin-as-player path from ever running (see onclose).
        appState.opponentName = null;
        appState.spectating = true;
        appState.isPseudoAi = false;
        appState.pseudoAiToken = null;
        const p1 = (msg.player1DisplayName as string) ?? 'Player 1';
        const p2 = (msg.player2DisplayName as string) ?? 'Player 2';
        // Do not persist a spectator session: watching is ephemeral, so a page
        // refresh returns to the lobby rather than silently re-joining.
        // Close lobby WS during the game
        if (appState.lobbyWs) { appState.lobbyWs.close(); appState.lobbyWs = null; }
        showScreen('auth-screen'); // hide all screens
        document.getElementById('auth-screen')!.classList.add('hidden');
        document.getElementById('game')!.classList.remove('hidden');
        trackPage('/watch');
        selectRandomBackground();
        appState.autoReconnect = true;
        renderLog(`Watching ${p1} vs. ${p2} on port ${appState.gamePort}...`);
        void loadGameBundle().then(() => {
          window.__meccg!.connect!(appState.lobbyPlayerName!);
        });
        break;
      }
      case 'error': {
        renderLog(`Lobby: ${msg.message as string}`);
        // The log belongs to the game screen, which is hidden in the lobby.
        void showAlert(msg.message as string);
        // The rejected action ("You are already in a game", "You are not in a
        // game", "A game is already restarting") is never followed by the
        // state change its button waits on, so undo the click-time disable
        // here rather than strand the player on a dimmed lobby.
        resetLobbyButtons();
        break;
      }
      case 'mail-notification': {
        updateMailBadge(msg.unreadCount as number, (msg.unreadAnnouncements as number | undefined) ?? 0);
        break;
      }
      case 'tournament-round-ready': {
        const opponent = msg.opponent as string | null;
        showYell(`${msg.tournamentName as string}: round ${msg.round as number} is ready. ${
          opponent ? `Your opponent is ${opponent}.` : 'You have a bye.'}`);
        onTournamentRoundReady();
        break;
      }
      case 'system-notification': {
        // Server announcements (admin yells, update warnings) go into a
        // reddish box centered on the screen, not the game-log toasts, so
        // they cannot be missed. Each stays until dismissed with its \u2715.
        showYell(msg.message as string);
        break;
      }
      case 'force-reload': {
        location.reload();
        break;
      }
    }
  };

  appState.lobbyWs.onclose = () => {
    appState.lobbyWs = null;
    // Auto-reconnect after 3s so we receive force-reload after a server reboot
    setTimeout(() => connectLobbyWs(), 3000);
  };
}

/** Initialize lobby mode on page load. */
export async function initLobby(): Promise<void> {
  // Register lobby callbacks on window.__meccg so game and deck-editor bundles can call back.
  window.__meccg!.showScreen = showScreen;
  window.__meccg!.connectLobbyWs = connectLobbyWs;
  window.__meccg!.renderOnlineList = renderOnlineList;

  // Opened from a password-reset email: ask for the new password first.
  if (pendingResetToken()) {
    selectRandomAuthHero();
    showAuthTab('reset');
    showScreen('auth-screen');
    return;
  }

  try {
    const resp = await fetch('/api/me');
    if (resp.ok) {
      const data = await resp.json() as { name: string; isReviewer?: boolean; isAdmin?: boolean; credits?: number };
      appState.lobbyPlayerName = data.name;
      appState.lobbyPlayerIsReviewer = data.isReviewer ?? false;
      appState.lobbyPlayerIsAdmin = data.isAdmin ?? false;
      appState.lobbyPlayerCredits = data.credits ?? 0;

      // Rejoin active game if session was saved (e.g. page refresh)
      if (restoreGameSession()) {
        showScreen('auth-screen');
        document.getElementById('auth-screen')!.classList.add('hidden');
        document.getElementById('game')!.classList.remove('hidden');
        trackPage('/game');
        selectRandomBackground();
        appState.autoReconnect = true;
        renderLog(`Reconnecting to game on port ${appState.gamePort}...`);
        void loadGameBundle().then(() => {
          window.__meccg!.connect!(appState.lobbyPlayerName!);
          if (appState.isPseudoAi && appState.opponentName) {
            window.__meccg!.connectPseudoAi!(appState.opponentName);
          }
        });
        return;
      }

      // Restore deck editor if we were editing before reload
      const editingDeck = sessionStorage.getItem(EDITING_DECK_KEY);
      if (editingDeck) {
        connectLobbyWs();
        void loadDeckEditorBundle().then(() => window.__meccg!.openDeckEditor!(editingDeck));
        return;
      }

      // Restore inbox if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_INBOX_KEY)) {
        connectLobbyWs();
        const savedTab = sessionStorage.getItem(MAIL_TAB_KEY);
        const savedMsg = sessionStorage.getItem(MAIL_MSG_KEY);
        if (savedTab === 'sent') {
          void openSent().then(() => { if (savedMsg) autoSelectMessage(savedMsg); });
        } else {
          void openInbox().then(() => { if (savedMsg) autoSelectMessage(savedMsg); });
        }
        return;
      }

      // Restore decks screen if we were browsing decks before reload
      if (sessionStorage.getItem(VIEWING_DECKS_KEY)) {
        connectLobbyWs();
        showScreen('decks-screen');
        return;
      }

      // Restore credits page if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_CREDITS_KEY)) {
        connectLobbyWs();
        void openCreditsPage();
        return;
      }

      // Restore scoreboard if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_SCOREBOARD_KEY)) {
        connectLobbyWs();
        void openScoreboardPage();
        return;
      }

      // Restore the sealed page if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_SEALED_KEY)) {
        connectLobbyWs();
        void openSealedPage();
        return;
      }

      // Restore the tournaments page if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_TOURNAMENTS_KEY)) {
        connectLobbyWs();
        void openTournamentsPage();
        return;
      }

      // Restore the My Games page if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_MY_GAMES_KEY)) {
        connectLobbyWs();
        void openMyGamesPage();
        return;
      }

      // Restore the changelog if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_CHANGELOG_KEY)) {
        connectLobbyWs();
        void openChangelogPage();
        return;
      }

      // Restore the rules page if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_RULES_KEY)) {
        connectLobbyWs();
        void openRulesPage();
        return;
      }

      // Restore the scenarios page if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_SCENARIOS_KEY)) {
        connectLobbyWs();
        void openScenariosPage();
        return;
      }

      // Restore the admin screen if we were viewing it before reload
      if (sessionStorage.getItem(VIEWING_ADMIN_KEY) && appState.lobbyPlayerIsAdmin) {
        connectLobbyWs();
        void openAdminPage();
        return;
      }

      showScreen('lobby-screen');
      connectLobbyWs();
    } else {
      selectRandomAuthHero();
      showAuthTab('login');
      showScreen('auth-screen');
    }
  } catch {
    selectRandomAuthHero();
    showAuthTab('login');
    showScreen('auth-screen');
  }
}
