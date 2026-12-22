/**
 * @module tournament-view.test
 *
 * Tests for what the Tournaments page draws: the list, the standings, the
 * matches with their buttons, bye rendering, escaping and the admin controls.
 */

import { describe, test, expect } from 'vitest';
import {
  renderDeckPicker, renderStandings, renderTournamentDetail, renderTournamentList,
  type TournamentDetails, type TournamentSummary, type Viewer,
} from './tournament-view.js';

const summary = (over: Partial<TournamentSummary> = {}): TournamentSummary => ({
  id: 't1', name: 'Spring Cup', status: 'registration', rounds: 3, currentRound: 0, maxPlayers: 8, players: 5, myEntry: null, ...over,
});

const detail = (over: Partial<TournamentDetails> = {}): TournamentDetails => ({
  id: 't1', name: 'Spring Cup', status: 'running', rounds: 3, currentRound: 1, maxPlayers: 8,
  entries: [{ player: 'alice', dropped: false }, { player: 'bob', dropped: false }, { player: 'carol', dropped: false }],
  matches: [
    { round: 1, a: 'alice', b: 'bob', winner: null, gameId: null, state: 'pending' },
    { round: 1, a: 'carol', b: null, winner: 'carol', gameId: null, state: 'done' },
  ],
  standings: [
    { name: 'carol', wins: 1, losses: 0, byes: 1, opponentWinPct: 0, rank: 1 },
    { name: 'alice', wins: 0, losses: 0, byes: 0, opponentWinPct: 0.5, rank: 2 },
    { name: 'bob', wins: 0, losses: 0, byes: 0, opponentWinPct: 0.25, rank: 3 },
  ],
  ...over,
});

const viewer = (over: Partial<Viewer> = {}): Viewer => ({ name: 'alice', isAdmin: false, online: new Set(['alice', 'bob']), ...over });

describe('renderTournamentList', () => {
  test('shows name, status, entries, round and own status', () => {
    const html = renderTournamentList([summary({ status: 'running', currentRound: 2, myEntry: { deckId: 'd', deckName: 'My Deck', dropped: false } })], false);
    expect(html).toContain('Spring Cup');
    expect(html).toContain('Running');
    expect(html).toContain('5/8');
    expect(html).toContain('2/3');
    expect(html).toContain('Registered with My Deck');
  });

  test('Register is shown to an unregistered player during registration, Withdraw to a registered one', () => {
    expect(renderTournamentList([summary()], false)).toContain('data-tournament-register="t1"');
    const registered = renderTournamentList([summary({ myEntry: { deckId: 'd', deckName: 'D', dropped: false } })], false);
    expect(registered).toContain('data-tournament-withdraw="t1"');
    expect(registered).not.toContain('data-tournament-register');
    const running = renderTournamentList([summary({ status: 'running' })], false);
    expect(running).not.toContain('data-tournament-register');
    expect(running).not.toContain('data-tournament-withdraw');
  });

  test('the create form is only for admins', () => {
    expect(renderTournamentList([summary()], true)).toContain('data-tournament-create');
    expect(renderTournamentList([summary()], false)).not.toContain('data-tournament-create');
  });

  test('escapes the name', () => {
    expect(renderTournamentList([summary({ name: '<img src=x>' })], false)).not.toContain('<img');
  });
});

describe('renderStandings', () => {
  test('lists the players in the order given with record and opponents\' win percentage', () => {
    const html = renderStandings(detail().standings);
    expect(html.indexOf('carol')).toBeLessThan(html.indexOf('alice'));
    expect(html.indexOf('alice')).toBeLessThan(html.indexOf('bob'));
    expect(html).toContain('1-0');
    expect(html).toContain('50.0%');
  });

  test('escapes player names', () => {
    const html = renderStandings([{ name: '<b>x</b>', wins: 0, losses: 0, byes: 0, opponentWinPct: 0, rank: 1 }]);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>');
  });
});

describe('renderTournamentDetail', () => {
  test('shows the Start match button for the own pending match only', () => {
    expect(renderTournamentDetail(detail(), viewer())).toContain('data-tournament-start-match="t1"');
    expect(renderTournamentDetail(detail(), viewer({ name: 'carol' }))).not.toContain('data-tournament-start-match');
    expect(renderTournamentDetail(detail(), viewer({ name: 'dave' }))).not.toContain('data-tournament-start-match');
    const playing = detail({ matches: [{ round: 1, a: 'alice', b: 'bob', winner: null, gameId: 'g', state: 'playing' }] });
    expect(renderTournamentDetail(playing, viewer())).not.toContain('data-tournament-start-match');
  });

  test('Start match is disabled with a hint when the opponent is offline', () => {
    const html = renderTournamentDetail(detail(), viewer({ online: new Set(['alice']) }));
    expect(html).toMatch(/data-tournament-start-match="t1" disabled/);
    expect(html).toContain('bob is offline');
  });

  test('renders a bye', () => {
    expect(renderTournamentDetail(detail(), viewer())).toContain('Bye');
  });

  test('admin controls are hidden for non-admins and shown to admins', () => {
    const plain = renderTournamentDetail(detail(), viewer());
    expect(plain).not.toContain('data-tournament-cancel');
    expect(plain).not.toContain('data-tournament-set-winner');
    const admin = renderTournamentDetail(detail(), viewer({ name: 'root', isAdmin: true }));
    expect(admin).toContain('data-tournament-cancel="t1"');
    expect(admin).toContain('data-winner="alice"');
    expect(admin).toContain('data-winner="bob"');
    expect(admin).not.toContain('data-tournament-start="t1"');
    const open = renderTournamentDetail(detail({ status: 'registration', currentRound: 0, matches: [] }), viewer({ isAdmin: true }));
    expect(open).toContain('data-tournament-start="t1"');
  });

  test('a finished tournament shows its winner and no buttons that change it', () => {
    const finished = detail({
      status: 'finished',
      matches: [{ round: 1, a: 'alice', b: 'bob', winner: 'alice', gameId: 'g', state: 'done' }],
    });
    const html = renderTournamentDetail(finished, viewer({ isAdmin: true }));
    expect(html).toContain('Winner: carol');
    expect(html).toContain('alice won');
    expect(html).not.toContain('data-tournament-cancel');
    expect(html).not.toContain('data-tournament-set-winner');
    expect(html).not.toContain('data-tournament-start-match');
  });
});

describe('renderDeckPicker', () => {
  test('lists decks escaped and shows the server error', () => {
    const html = renderDeckPicker('t1', [{ id: 'd1', name: '<i>Deck</i>' }], 'The deck is not legal: x');
    expect(html).toContain('&lt;i&gt;Deck&lt;/i&gt;');
    expect(html).toContain('The deck is not legal: x');
  });

  test('says so when there is no legal deck', () => {
    expect(renderDeckPicker('t1', [])).toContain('no legal constructed deck');
  });
});
