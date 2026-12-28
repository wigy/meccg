/**
 * @module instrument
 *
 * Imported first by the server entry point so the OpenTelemetry SDK starts
 * before any other module loads, and uncaught crashes are reported.
 */

import { initTelemetry, installCrashHandlers } from './telemetry.js';

initTelemetry();
installCrashHandlers();
