/**
 * @module seed
 *
 * The seed command of test servers (`service.seed` in `shipwerk.yml`): QA
 * Runner runs it in the container once the lobby is up. A failure fails the
 * deployment.
 *
 * Usage: npx tsx packages/lobby-server/src/seed.ts
 */

import { seedTestAccounts, TEST_PLAYERS } from './players/test-accounts.js';

// A rejection is left unhandled: Node prints it and exits with code 1.
void seedTestAccounts().then(() => console.log(`Accounts ready: admin, ${TEST_PLAYERS.join(', ')}`));
