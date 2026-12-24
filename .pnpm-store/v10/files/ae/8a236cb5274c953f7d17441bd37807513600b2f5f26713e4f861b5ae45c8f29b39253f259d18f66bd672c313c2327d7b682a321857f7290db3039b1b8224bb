import type { EventStore, StreamId } from './webStandardStreamableHttp.js';
export declare const STANDALONE_STREAM_ID = "_GET_stream";
export interface SessionEventStore extends Omit<EventStore, 'replayEventsAfter'> {
    ready(): Promise<unknown> | undefined;
    newStreamId(): StreamId;
    replayEventsAfter(...args: Parameters<EventStore['replayEventsAfter']>): Promise<StreamId | undefined>;
}
export declare function sessionEventStore(store: EventStore, getSessionId: () => string | undefined): SessionEventStore;
//# sourceMappingURL=sessionEventStore.d.ts.map