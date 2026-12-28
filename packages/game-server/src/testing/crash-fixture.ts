/**
 * @module crash-fixture
 *
 * Script spawned by telemetry-crash.test: starts telemetry, installs the
 * crash handlers, then throws from a timer.
 */

import { initTelemetry, installCrashHandlers } from '../telemetry.js';

initTelemetry();
installCrashHandlers();
setTimeout(() => { throw new Error('fixture crash'); }, 50);
