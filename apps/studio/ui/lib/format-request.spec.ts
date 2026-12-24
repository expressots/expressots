import { describe, expect, it } from 'vitest';
import type { RecordedExchange } from '../types';
import { toCurl } from './format-request';
import { buildSnapshot } from './snapshot';

const exchange = (url: string) =>
  ({
    id: 'a',
    request: { method: 'GET', path: '/r', url, headers: { host: 'app.test' } },
    response: { statusCode: 200 },
  }) as unknown as RecordedExchange;

describe('toCurl', () => {
  it('keeps a blanked parameter visible, and curl from reading its brackets', () => {
    expect(toCurl(exchange('/r?token=[REDACTED]&page=2'))).toBe(
      "curl \\\n  --globoff \\\n  -X \\\n  GET \\\n  'http://app.test/r?token=[REDACTED]&page=2'",
    );
    expect(toCurl(exchange('/r?page=2'))).not.toContain('--globoff');
  });
});

describe('buildSnapshot', () => {
  it('leaves the query of the agent address out', () => {
    const snapshot = buildSnapshot({
      exchange: exchange('/r'),
      logs: [],
      resolvedBindings: [],
      agentUrl: 'ws://localhost:3334?token=abc',
    });
    expect(snapshot.agentUrl).toBe('ws://localhost:3334');
  });
});
