/**
 * @module telemetry-export.test
 *
 * End to end: with OTEL_* pointing at a local receiver, reportError delivers
 * a log record (outside a span) and a span event (inside one); with no OTEL_*
 * variable nothing is sent.
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { trace } from '@opentelemetry/api';
import { startOtlpTestReceiver, type OtlpTestReceiver } from './testing/otlp-receiver.js';

let receiver: OtlpTestReceiver;
const saved = { ...process.env };

beforeEach(async () => {
  vi.resetModules();
  receiver = await startOtlpTestReceiver();
});

afterEach(async () => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await receiver.close();
});

describe('telemetry export', () => {
  test('delivers a log record, a business event and a span with the exception', async () => {
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = receiver.url;
    process.env.OTEL_EXPORTER_OTLP_PROTOCOL = 'http/json';
    process.env.OTEL_SERVICE_NAME = 'meccg-test';
    const { initTelemetry, reportError, emitEvent, shutdownTelemetry } = await import('./telemetry.js');
    initTelemetry();
    emitEvent('player.registered');
    reportError(new RangeError('out'), 'probe');
    trace.getTracer('meccg').startActiveSpan('work', (span) => {
      reportError(new TypeError('in span'), 'work');
      span.end();
    });
    await shutdownTelemetry();

    expect(receiver.logRecords().map(r => r.eventName)).toContain('player.registered');
    const record = receiver.logRecords().find(r => r.attributes['exception.type'] === 'RangeError')!;
    expect(record.attributes).toMatchObject({
      'exception.type': 'RangeError',
      'exception.message': 'out',
      'code.function.name': 'probe',
    });
    expect(String(record.attributes['exception.stacktrace'])).toContain('RangeError');
    const [span] = receiver.spans();
    expect(span.status.code).toBe(2);
    expect(span.events[0].name).toBe('exception');
    expect(receiver.resources().some(r => r['service.name'] === 'meccg-test')).toBe(true);
  });

  test('exports nothing without OTEL_* variables', async () => {
    for (const k of Object.keys(process.env)) if (k.startsWith('OTEL_')) delete process.env[k];
    const { initTelemetry, reportError, shutdownTelemetry } = await import('./telemetry.js');
    initTelemetry();
    reportError(new Error('quiet'), 'probe');
    await shutdownTelemetry();
    expect(receiver.logRecords()).toEqual([]);
    expect(receiver.spans()).toEqual([]);
  });
});
