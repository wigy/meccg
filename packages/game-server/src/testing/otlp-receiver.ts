/**
 * @module otlp-receiver
 *
 * Tiny OTLP/HTTP (JSON) receiver for tests: collects bodies POSTed to
 * `/v1/traces` and `/v1/logs` on a random local port.
 */

import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

/** Loosely typed OTLP JSON node. */
interface Node {
  [key: string]: unknown;
}

/** An exported span as received. */
export interface ReceivedSpan extends Node {
  name: string;
  status: { code?: number };
  events: { name: string; attributes?: unknown }[];
}

/** An exported log record as received, with attributes as a plain object. */
export interface ReceivedLogRecord extends Node {
  attributes: Record<string, unknown>;
}

/** Items of a named array property of a node. */
function items(node: Node, key: string): Node[] {
  const v = node[key];
  return Array.isArray(v) ? (v as Node[]) : [];
}

/** Plain-object view of an OTLP key/value list. */
function attrs(list: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!Array.isArray(list)) return out;
  for (const kv of list as { key: string; value?: Record<string, unknown> }[]) {
    const v = kv.value ?? {};
    out[kv.key] = v.stringValue ?? v.intValue ?? v.doubleValue ?? v.boolValue ?? v;
  }
  return out;
}

/** A started test receiver. */
export interface OtlpTestReceiver {
  /** Base URL, e.g. `http://127.0.0.1:12345`. */
  url: string;
  /** Stop the server. */
  close(): Promise<void>;
  /** All received spans, flattened. */
  spans(): ReceivedSpan[];
  /** All received log records, flattened, with `attributes` as a plain object. */
  logRecords(): ReceivedLogRecord[];
  /** Resource attributes of every received batch (traces and logs). */
  resources(): Record<string, unknown>[];
}

/** Start an OTLP/HTTP JSON receiver on 127.0.0.1 with a random port. */
export async function startOtlpTestReceiver(): Promise<OtlpTestReceiver> {
  const traces: Node[] = [];
  const logBodies: Node[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Node;
        if (req.url === '/v1/traces') traces.push(body);
        else if (req.url === '/v1/logs') logBodies.push(body);
      } catch {
        // Ignore bodies that are not JSON.
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const resourceSpans = (): Node[] => traces.flatMap(b => items(b, 'resourceSpans'));
  const resourceLogs = (): Node[] => logBodies.flatMap(b => items(b, 'resourceLogs'));
  return {
    url,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
    spans: () => resourceSpans().flatMap(r => items(r, 'scopeSpans').flatMap(s => items(s, 'spans'))) as ReceivedSpan[],
    logRecords: () => resourceLogs().flatMap(r => items(r, 'scopeLogs').flatMap(s => items(s, 'logRecords')))
      .map(l => ({ ...l, attributes: attrs(l.attributes) })),
    resources: () => [...resourceSpans(), ...resourceLogs()]
      .map(r => attrs((r.resource as Node | undefined)?.attributes)),
  };
}
