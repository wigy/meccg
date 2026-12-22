/**
 * @module scenarios-page
 *
 * The "Scenarios" page: a card per playable scenario (title, difficulty,
 * description, goal) fetched from `GET /api/scenarios`, each with a **Play**
 * button that sends `play-scenario` over the lobby socket. Also renders the
 * goal banner shown at the top of the game screen while a scenario is played
 * ({@link renderScenarioBanner}).
 */

import { appState, type ScreenId } from './app-state.js';
import { apiGet } from './api.js';
import { escapeHtml } from './html-utils.js';

/** A scenario as returned by `GET /api/scenarios`. */
interface ScenarioEntry {
  id: string;
  title: string;
  description: string;
  goal: string;
  difficulty: string;
  /** Present on puzzles. */
  puzzle?: boolean;
  /** Puzzles: the action budget, if any. */
  maxActions?: number;
  /** Puzzles: whether this player has solved it. */
  solved?: boolean;
  /** Puzzles: the fewest actions of a solving attempt (0 while unsolved). */
  bestActions?: number;
  /** Puzzles: finished attempts. */
  attempts?: number;
}

let showScreenFn: ((id: ScreenId) => void) | null = null;

/** Register the showScreen callback. Called once during app init. */
export function setScenariosPageCallbacks(showScreen: (id: ScreenId) => void): void {
  showScreenFn = showScreen;
}

/** The solved mark and attempts count of a puzzle card; empty for other scenarios. */
function renderPuzzleStatus(s: ScenarioEntry): string {
  if (!s.puzzle) return '';
  const best = s.bestActions ?? 0;
  const solved = s.solved ? `<span class="scenario-card-solved">\u2714 Solved in ${best} action${best === 1 ? '' : 's'}</span> ` : '';
  const attempts = s.attempts ?? 0;
  return `<p class="scenario-card-puzzle-status">${solved}<span class="scenario-card-attempts">Attempts: ${attempts}</span></p>`;
}

/** Render one scenario card. */
function renderCard(s: ScenarioEntry): string {
  return `<div class="scenario-card" data-scenario-id="${escapeHtml(s.id)}">`
    + `<div class="scenario-card-head"><strong class="scenario-card-title">${escapeHtml(s.title)}</strong>`
    + ` <span class="scenario-card-difficulty scenario-difficulty-${escapeHtml(s.difficulty)}">${escapeHtml(s.difficulty)}</span></div>`
    + `<p class="scenario-card-description">${escapeHtml(s.description)}</p>`
    + `<p class="scenario-card-goal"><strong>Goal:</strong> ${escapeHtml(s.goal)}`
    + `${s.puzzle && s.maxActions !== undefined ? ` (at most ${s.maxActions} actions)` : ''}</p>`
    + renderPuzzleStatus(s)
    + `<button class="scenario-play-btn" data-scenario-id="${escapeHtml(s.id)}">Play</button></div>`;
}

/** The plain scenarios first, then a "Puzzles" group of the scenarios with a checked goal. */
function renderGroups(scenarios: ScenarioEntry[]): string {
  const plain = scenarios.filter(s => !s.puzzle);
  const puzzles = scenarios.filter(s => s.puzzle);
  return plain.map(renderCard).join('')
    + (puzzles.length > 0 ? `<h3 class="scenario-group-title">Puzzles</h3>${puzzles.map(renderCard).join('')}` : '');
}

/** Ask the lobby to start a scenario. */
function playScenario(id: string): void {
  appState.lobbyWs?.send(JSON.stringify({ type: 'play-scenario', scenarioId: id }));
}

/** Show the scenarios page and load the list from the server. */
export async function openScenariosPage(): Promise<void> {
  showScreenFn?.('scenarios-screen');

  const listEl = document.getElementById('scenarios-page-list');
  if (!listEl) return;
  listEl.innerHTML = '<p class="lobby-empty">Loading...</p>';

  const r = await apiGet<{ scenarios: ScenarioEntry[] }>('/api/scenarios');
  if (!r.ok) {
    listEl.innerHTML = `<p class="lobby-empty">${escapeHtml(r.error ?? 'Failed to load scenarios')}</p>`;
    return;
  }
  listEl.innerHTML = r.data.scenarios.length === 0
    ? '<p class="lobby-empty">No scenarios available.</p>'
    : renderGroups(r.data.scenarios);
  for (const btn of listEl.querySelectorAll<HTMLElement>('.scenario-play-btn')) {
    btn.addEventListener('click', () => playScenario(btn.dataset.scenarioId ?? ''));
  }
}

/**
 * Show or hide the goal banner at the top of the game screen from
 * {@link appState}.scenario: visible with the scenario's title and goal
 * while a scenario is played, hidden otherwise.
 */
export function renderScenarioBanner(): void {
  const el = document.getElementById('scenario-banner');
  if (!el) return;
  const s = appState.scenario;
  if (!s) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.innerHTML = `<strong>${escapeHtml(s.title)}</strong> — ${escapeHtml(s.goal)}`;
  el.classList.remove('hidden');
}
