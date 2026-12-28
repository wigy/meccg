/**
 * @module telemetry.test
 *
 * {@link reportError} records on an active span, falls back to a log record,
 * and never throws.
 */

import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import { context, logs, trace, type Span } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { TracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { EventEmitter } from 'node:events';
import type * as http from 'node:http';
import { emitEvent, reportError, runServerSpan } from './telemetry.js';

const spans = new InMemorySpanExporter();
const records = new InMemoryLogRecordExporter();
const tracerProvider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] });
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
    tracer.startActiveSpan('work', (span: Span) => {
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

function fakeHttp(method: string): { req: http.IncomingMessage; res: http.ServerResponse & EventEmitter } {
  const req = { method } as http.IncomingMessage;
  const res = Object.assign(new EventEmitter(), { statusCode: 200 }) as unknown as http.ServerResponse & EventEmitter;
  return { req, res };
}

describe('runServerSpan', () => {
  test('records a SERVER span named by method, then by route, with status code', async () => {
    spans.reset();
    const { req, res } = fakeHttp('GET');
    await runServerSpan(req, res, (setRoute) => {
      expect(trace.getActiveSpan()).toBeDefined();
      setRoute('/api/rules/{id}');
      res.statusCode = 401;
      res.emit('finish');
      return Promise.resolve();
    });
    const [span] = spans.getFinishedSpans();
    expect(span.kind).toBe(1);
    expect(span.name).toBe('GET /api/rules/{id}');
    expect(span.attributes).toMatchObject({
      'http.request.method': 'GET',
      'http.route': '/api/rules/{id}',
      'http.response.status_code': 401,
    });
    expect(span.status.code).toBe(0);
  });

  test('keeps the bare method name without a route and maps unknown methods to _OTHER', async () => {
    spans.reset();
    const { req, res } = fakeHttp('BREW');
    await runServerSpan(req, res, () => { res.emit('close'); return Promise.resolve(); });
    const [span] = spans.getFinishedSpans();
    expect(span.name).toBe('_OTHER');
    expect(span.attributes['http.request.method']).toBe('_OTHER');
    expect(span.attributes['http.route']).toBeUndefined();
  });

  test('marks 503 as an error and ends once for finish and close', async () => {
    spans.reset();
    const { req, res } = fakeHttp('POST');
    await runServerSpan(req, res, () => {
      res.statusCode = 503;
      res.emit('finish');
      res.emit('close');
      return Promise.resolve();
    });
    const finished = spans.getFinishedSpans();
    expect(finished).toHaveLength(1);
    expect(finished[0].status.code).toBe(2);
  });

  test('records and rethrows a rejection from fn', async () => {
    spans.reset();
    const { req, res } = fakeHttp('GET');
    await expect(runServerSpan(req, res, () => Promise.reject(new RangeError('bad')))).rejects.toThrow('bad');
    res.statusCode = 500;
    res.emit('close');
    const [span] = spans.getFinishedSpans();
    expect(span.events[0].name).toBe('exception');
    expect(span.status.code).toBe(2);
  });
});

describe('emitEvent', () => {
  test('emits an INFO log record named after the event, with its attributes', async () => {
    records.reset();
    emitEvent('game.started', { 'game.kind': 'ai' });
    await loggerProvider.forceFlush();
    const [record] = records.getFinishedLogRecords();
    expect(record.eventName).toBe('game.started');
    expect(record.body).toBe('game.started');
    expect(record.severityText).toBe('INFO');
    expect(record.severityNumber).toBe(9);
    expect(record.attributes).toEqual({ 'game.kind': 'ai' });
  });

  test('never throws, even with odd attribute values', () => {
    const odd = [undefined, null, NaN, Symbol('s'), () => 1, { a: 1 }, 10n] as unknown as string[];
    for (const value of odd) {
      expect(() => emitEvent('odd.thing', { v: value })).not.toThrow();
    }
    expect(() => emitEvent(undefined as unknown as string)).not.toThrow();
    expect(() => emitEvent('x', null as unknown as undefined)).not.toThrow();
  });
});
