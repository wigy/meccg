/**
 * @module instrument
 *
 * Imported first by the game-server entry point so the OpenTelemetry SDK
 * starts before any other module loads, and uncaught crashes are reported.
 * Configured by the `OTEL_*` variables the lobby passes on to the child.
 */

import { initTelemetry, installCrashHandlers } from '../telemetry.js';

initTelemetry();
installCrashHandlers();
