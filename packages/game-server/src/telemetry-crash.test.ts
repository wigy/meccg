/**
 * @module telemetry-crash.test
 *
 * An uncaught exception is reported and flushed, and the process exits 1.
 */

import { test, expect } from 'vitest';
import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { startOtlpTestReceiver } from './testing/otlp-receiver.js';

test('uncaught exception is reported and the process exits with code 1', async () => {
  const receiver = await startOtlpTestReceiver();
  const fixture = path.join(__dirname, 'testing', 'crash-fixture.ts');
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = spawn('npx', ['tsx', fixture], {
      env: {
        ...process.env,
        OTEL_EXPORTER_OTLP_ENDPOINT: receiver.url,
        OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
        OTEL_SERVICE_NAME: 'meccg-crash-test',
      },
      stdio: 'ignore',
    });
    child.on('error', reject);
    child.on('exit', resolve);
  });
  try {
    expect(code).toBe(1);
    const messages = receiver.logRecords().map(r => r.attributes['exception.message']);
    expect(messages).toContain('fixture crash');
  } finally {
    await receiver.close();
  }
}, 60_000);
