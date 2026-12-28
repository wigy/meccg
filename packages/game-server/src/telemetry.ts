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
import { SeverityNumber, SpanStatusCode, logs, trace } from '@opentelemetry/api';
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
