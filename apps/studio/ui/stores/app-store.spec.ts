// A trace follows its exchange by about a second, or comes first when the
// body of a response takes longer to end. Either way the two are joined.

import { beforeEach, describe, expect, it } from 'vitest';
import type { RecordedExchange, TraceInfo } from '../types';
import { useAppStore } from './app-store';

function exchange(id: string, traceId: string): RecordedExchange {
  return {
    id,
    request: {
      id,
      traceId,
      timestamp: 1,
      method: 'GET',
      path: '/items',
      url: '/items',
      headers: {},
      query: {},
    },
    response: {
      id: '',
      requestId: id,
      traceId,
      timestamp: 2,
      statusCode: 200,
      statusMessage: 'OK',
      headers: {},
      duration: 1,
    },
  };
}

function trace(traceId: string): TraceInfo {
  const rootSpan = {
    traceId,
    spanId: `span-${traceId}`,
    name: 'GET /items',
    kind: 'SERVER' as const,
    startTime: 1,
    endTime: 2,
    duration: 1,
    status: 'UNSET' as const,
    attributes: {},
    events: [],
  };
  return { traceId, rootSpan, spans: [rootSpan], startTime: 1, endTime: 2, duration: 1 };
}

const tracesById = () =>
  useAppStore.getState().exchanges.map((e) => [e.id, e.trace?.traceId]);

describe('the trace of a live request', () => {
  beforeEach(() => useAppStore.getState().reset());

  it('joins its exchange when it arrives, and no other', () => {
    const { addExchange, addTrace } = useAppStore.getState();
    addExchange(exchange('a', 't1'));
    addExchange(exchange('b', 't2'));
    const [untouched] = useAppStore.getState().exchanges;

    addTrace(trace('t1'));

    expect(tracesById()).toEqual([['b', undefined], ['a', 't1']]);
    expect(useAppStore.getState().exchanges[0]).toBe(untouched);
  });

  it('is found when it arrived before the exchange', () => {
    const { addExchange, addTrace } = useAppStore.getState();
    addTrace(trace('t1'));
    addExchange(exchange('a', 't1'));

    expect(tracesById()).toEqual([['a', 't1']]);
  });

  it('stays when the list is fetched again without it', () => {
    const { setExchanges, addTrace } = useAppStore.getState();
    addTrace(trace('t1'));
    setExchanges([exchange('a', 't1'), exchange('b', 't2')]);

    expect(tracesById()).toEqual([['a', 't1'], ['b', undefined]]);
  });

  it('never joins exchanges that have no trace id', () => {
    const { addExchange, addTrace } = useAppStore.getState();
    addExchange(exchange('a', ''));
    addTrace(trace('t1'));
    addExchange(exchange('b', ''));

    expect(tracesById()).toEqual([['b', undefined], ['a', undefined]]);
  });
});
