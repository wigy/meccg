/**
 * @module server-telemetry.test
 *
 * The game-server process starts the OpenTelemetry SDK from the inherited
 * `OTEL_*` variables and exits cleanly (code 0, within 5 s) on SIGTERM after
 * flushing. A malformed WebSocket message is invalid user input and is not
 * reported, so there is no session catch to provoke from outside the process;
 * the report path is covered by game-session-report.test.ts.
 */

import { test, expect } from 'vitest';
import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { startOtlpTestReceiver } from '../testing/otlp-receiver.js';

test('SIGTERM shuts the game server down cleanly with telemetry configured', async () => {
  const receiver = await startOtlpTestReceiver();
  const child = spawn(process.execPath, ['--import', 'tsx', path.join(__dirname, 'server.ts'), 'Alice', 'Bob'], {
    env: {
      ...process.env,
      PORT: '0',
      OTEL_EXPORTER_OTLP_ENDPOINT: receiver.url,
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
      OTEL_SERVICE_NAME: 'meccg-server-test',
      HOME: path.join(process.env.TMPDIR ?? '/tmp', 'meccg-server-telemetry-test'),
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await new Promise<void>((resolve, reject) => {
      child.on('error', reject);
      child.on('exit', () => reject(new Error('server exited before listening')));
      child.stdout.on('data', (d: Buffer) => { if (d.toString().includes('listening')) resolve(); });
    });
    const started = Date.now();
    const code = await new Promise<number | null>((resolve) => {
      child.on('exit', resolve);
      child.kill('SIGTERM');
    });
    expect(code).toBe(0);
    expect(Date.now() - started).toBeLessThan(5000);
  } finally {
    child.kill('SIGKILL');
    await receiver.close();
  }
}, 60_000);
