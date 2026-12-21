/**
 * @module qa-runner-config.test
 * Checks that `qa-runner.yml` matches the v1 schema and the lobby defaults.
 */

import { describe, expect, test } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { parseSimpleYaml, type YamlValue } from './test-helpers.js';

const root = path.resolve(__dirname, '../../..');
const config = parseSimpleYaml(fs.readFileSync(path.join(root, 'qa-runner.yml'), 'utf8'));
const service = config.service as { [key: string]: YamlValue };
const build = service.build as { [key: string]: YamlValue };

function unknownKeys(obj: object, allowed: string[]): string[] {
  return Object.keys(obj).filter(k => !allowed.includes(k));
}

describe('qa-runner.yml', () => {
  test('version is 1', () => {
    expect(config.version).toBe(1);
  });

  test('service.port equals the default LOBBY_PORT', () => {
    expect(service.port).toBe(8080);
  });

  test('service.build.dockerfile exists', () => {
    expect(fs.existsSync(path.join(root, build.dockerfile as string))).toBe(true);
  });

  test('has no keys outside the v1 schema', () => {
    expect(unknownKeys(config, ['version', 'service'])).toEqual([]);
    expect(unknownKeys(service, ['build', 'port', 'env', 'ready', 'dependencies'])).toEqual([]);
    expect(unknownKeys(build, ['context', 'dockerfile'])).toEqual([]);
    expect(unknownKeys(service.ready as object, ['path', 'timeout'])).toEqual([]);
    expect(unknownKeys(service.dependencies as object, ['embedded'])).toEqual([]);
  });
});
