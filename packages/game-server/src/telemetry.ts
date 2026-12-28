/**
 * @module telemetry
 *
 * Minimal OpenTelemetry setup and the one helper the catch clauses call.
 *
 * {@link initTelemetry} starts the SDK (traces and logs over OTLP/HTTP,
 * configured by the standard `OTEL_*` variables) only when at least one such
 * variable is set, so tests and local runs export nothing and need no
 * collector. {@link reportError} records a caught exception on the active span,
 * or as a log record outside a span, and never throws or changes behaviour.
 * {@link installCrashHandlers} reports uncaught exceptions before the process dies.
 */

// The @opentelemetry/* packages are pinned exactly in package.json as one
// release set (the versions sdk-node depends on) and must be bumped together:
// mixed lines register providers on different globals and silently drop data.
import type * as http from 'node:http';
import { SeverityNumber, SpanKind, SpanStatusCode, context, logs, trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';

let activeSdk: NodeSDK | undefined;

/** Flush and stop the SDK; resolves even on failure. Call before exiting. */
export async function shutdownTelemetry(): Promise<void> {
  const sdk = activeSdk;
  activeSdk = undefined;
  if (!sdk) return;
  try {
    await sdk.shutdown();
  } catch (err) {
    reportError(err, 'shutdownTelemetry');
  }
}

/** Start the OpenTelemetry SDK when the deployment configured it; otherwise do nothing. */
export function initTelemetry(): void {
  if (!Object.keys(process.env).some(k => k.startsWith('OTEL_'))) return;
  if (process.env.OTEL_SDK_DISABLED === 'true') return;
  if (activeSdk) return;
  try {
    const sdk = new NodeSDK({
      traceExporter: new OTLPTraceExporter(),
      logRecordProcessors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
    });
    sdk.start();
    activeSdk = sdk;
  } catch (err) {
    reportError(err, 'initTelemetry');
    // Telemetry must never stop the lobby from starting.
  }
}

/** Normalise any thrown value into the three standard exception fields. */
function describe(err: unknown): { type: string; message: string; stack: string } {
  if (err instanceof Error) {
    return { type: err.name || 'Error', message: err.message, stack: err.stack ?? '' };
  }
  let message: string;
  try { message = typeof err === 'string' ? err : JSON.stringify(err) ?? String(err); } catch { message = String(err); }
  return { type: typeof err, message, stack: '' };
}

/**
 * A copy of `err` that is safe to report when its message may carry personal
 * data (file paths contain player names): same type, a generic message (the
 * error code when there is one) and the original stack frames.
 */
export function neutralError(err: unknown): Error {
  if (!(err instanceof Error)) return new Error(`non-error thrown: ${typeof err}`);
  const code = (err as NodeJS.ErrnoException).code;
  const out = new Error(code ? `${err.name} (${code})` : `${err.name} (details withheld)`);
  out.name = err.name || 'Error';
  const frames = (err.stack ?? '').split('\n').filter(l => /^\s+at /.test(l));
  out.stack = [`${out.name}: ${out.message}`, ...frames].join('\n');
  return out;
}

/**
 * Report a caught exception. Call it first in a catch clause, then handle the
 * error as before. `fn` names the place when the stack trace does not.
 */
export function reportError(err: unknown, fn?: string): void {
  try {
    const span = trace.getActiveSpan();
    if (span) {
      span.recordException(err instanceof Error ? err : String(err));
      span.setStatus({ code: SpanStatusCode.ERROR, message: describe(err).message });
      if (fn) span.setAttribute('code.function.name', fn);
      return;
    }
    const { type, message, stack } = describe(err);
    logs.getLogger('meccg').emit({
      severityNumber: SeverityNumber.ERROR,
      severityText: 'ERROR',
      body: message,
      attributes: {
        'exception.type': type,
        'exception.message': message,
        'exception.stacktrace': stack,
        ...(fn ? { 'code.function.name': fn } : {}),
      },
    });
  } catch {
    // Reporting must never throw.
  }
}

/**
 * Emit a business event as an INFO log record named `name` (`thing.happened`).
 * Attributes must carry only ids, types and counts, never personal data.
 * Synchronous, does nothing without an SDK, and never throws.
 */
export function emitEvent(name: string, attributes?: Record<string, string | number | boolean>): void {
  try {
    logs.getLogger('meccg').emit({
      eventName: name,
      body: name,
      severityNumber: SeverityNumber.INFO,
      severityText: 'INFO',
      attributes: attributes ? { ...attributes } : {},
    });
  } catch (err) {
    reportError(err, 'emitEvent');
  }
}

let crashHandlersInstalled = false;

/**
 * Report uncaught exceptions (and unhandled rejections, which Node routes
 * here) before the process dies: report, print the stack, flush for at most
 * 2 s, then exit with code 1. A second call does nothing.
 */
export function installCrashHandlers(): void {
  if (crashHandlersInstalled) return;
  crashHandlersInstalled = true;
  process.on('uncaughtException', (err, origin) => {
    reportError(err, origin);
    try {
      process.stderr.write(`${err instanceof Error ? (err.stack ?? String(err)) : String(err)}\n`);
    } catch {
      // Nothing more to do if stderr is gone.
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => { timer = setTimeout(resolve, 2000); });
    void Promise.race([shutdownTelemetry(), timeout]).finally(() => {
      clearTimeout(timer);
      process.exit(1);
    });
  });
}

const STANDARD_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'CONNECT', 'OPTIONS', 'TRACE', 'PATCH']);

/**
 * Run `fn` inside one SERVER span for an HTTP request. The span is named
 * `<METHOD>` (and `<METHOD> <route>` once `setRoute` is called) and carries
 * only the method, route template and response status code: no path, query,
 * client details or player names. It ends once, on the response's first
 * `finish` or `close`. If `fn` rejects, the exception is recorded and rethrown.
 * Every telemetry call is guarded so it never throws or changes behaviour.
 */
export async function runServerSpan(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  fn: (setRoute: (route: string) => void) => Promise<void>,
): Promise<void> {
  let span: ReturnType<ReturnType<typeof trace.getTracer>['startSpan']> | undefined;
  let method = '_OTHER';
  try {
    const raw = (req.method ?? 'GET').toUpperCase();
    method = STANDARD_METHODS.has(raw) ? raw : '_OTHER';
    span = trace.getTracer('meccg').startSpan(method, {
      kind: SpanKind.SERVER,
      attributes: { 'http.request.method': method },
    });
    const started = span;
    let ended = false;
    const end = (): void => {
      if (ended) return;
      ended = true;
      try {
        started.setAttribute('http.response.status_code', res.statusCode);
        if (res.statusCode >= 500) started.setStatus({ code: SpanStatusCode.ERROR });
        started.end();
      } catch {
        // Reporting must never throw.
      }
    };
    res.once('finish', end);
    res.once('close', end);
  } catch {
    span = undefined;
  }
  const setRoute = (route: string): void => {
    try {
      span?.setAttribute('http.route', route);
      span?.updateName(`${method} ${route}`);
    } catch {
      // Reporting must never throw.
    }
  };
  if (!span) return fn(setRoute);
  try {
    await context.with(trace.setSpan(context.active(), span), () => fn(setRoute));
  } catch (err) {
    try {
      span.recordException(err instanceof Error ? err : String(err));
      span.setStatus({ code: SpanStatusCode.ERROR, message: describe(err).message });
    } catch {
      // Reporting must never throw.
    }
    throw err;
  }
}
