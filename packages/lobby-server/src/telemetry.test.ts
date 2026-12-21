/**
 * @module telemetry.test
 *
 * {@link reportError} records on an active span, falls back to a log record,
 * and never throws.
 */

import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { logs } from '@opentelemetry/api-logs';
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { reportError } from './telemetry.js';

const spans = new InMemorySpanExporter();
const records = new InMemoryLogRecordExporter();
const tracerProvider = new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] });
const loggerProvider = new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: records })] });

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(tracerProvider);
  logs.setGlobalLoggerProvider(loggerProvider);
});

afterAll(() => { context.disable(); });

describe('reportError', () => {
  test('never throws, whatever was thrown', () => {
    for (const value of [undefined, null, 'text', 42, { a: 1 }, Symbol('s'), (() => { const o: Record<string, unknown> = {}; o.self = o; return o; })()]) {
      expect(() => reportError(value, 'fn')).not.toThrow();
    }
  });

  test('records the exception on the active span and marks it errored', () => {
    spans.reset();
    const tracer = tracerProvider.getTracer('test');
    tracer.startActiveSpan('work', (span) => {
      reportError(new TypeError('boom'), 'work');
      span.end();
    });
    const [done] = spans.getFinishedSpans();
    expect(done.status.code).toBe(2);
    expect(done.events[0].name).toBe('exception');
    expect(done.events[0].attributes).toMatchObject({ 'exception.type': 'TypeError', 'exception.message': 'boom' });
    expect(String(done.events[0].attributes?.['exception.stacktrace'])).toContain('TypeError');
  });

  test('without a span emits a log record with the exception attributes', async () => {
    records.reset();
    reportError(new RangeError('out'), 'parseMeta');
    await loggerProvider.forceFlush();
    const [record] = records.getFinishedLogRecords();
    expect(record.attributes).toMatchObject({
      'exception.type': 'RangeError',
      'exception.message': 'out',
      'code.function.name': 'parseMeta',
    });
    expect(String(record.attributes['exception.stacktrace'])).toContain('RangeError');
  });
});
