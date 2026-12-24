import { describe, expect, it } from 'vitest';
import type { RecordedExchange } from '../types';
import { TRACE_WAIT_MS, traceWaitLeft } from './trace-state';

const answered = (timestamp: number, traceId = 't1', trace?: unknown) =>
  ({ request: { traceId }, response: { timestamp }, trace }) as RecordedExchange;

describe('traceWaitLeft', () => {
  it('waits a while after the response, then no longer', () => {
    expect(traceWaitLeft(answered(1000), 2000)).toBe(TRACE_WAIT_MS - 1000);
    expect(traceWaitLeft(answered(1000), 1000 + TRACE_WAIT_MS)).toBe(0);
    expect(traceWaitLeft(answered(0), 1_000_000)).toBe(0);
  });

  it('waits no longer than that when the agent clock is ahead', () => {
    expect(traceWaitLeft(answered(9_000_000), 1000)).toBe(TRACE_WAIT_MS);
  });

  it('does not wait when the trace is there or none will come', () => {
    expect(traceWaitLeft(answered(1000, 't1', {}), 1000)).toBe(0);
    expect(traceWaitLeft(answered(1000, ''), 1000)).toBe(0);
  });
});
