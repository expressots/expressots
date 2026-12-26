// Stands in for `node:diagnostics_channel` in a spec about startupWarning():
//
//   jest.mock("node:diagnostics_channel", () =>
//     jest.requireActual("../../test/support/own-channels"),
//   );
//
// With NODE_ENV=test a startup warning is logged once per process, and Node's
// channels tell the test files of a process that it was. Such a spec would
// find a warning logged already if a file before it in the same Jest worker
// caused it. Here the channels are still Node's, under names of this test file.

// Not an import: that would ask for the mock, which is this file.
const node = jest.requireActual<typeof import("node:diagnostics_channel")>(
  "node:diagnostics_channel",
);

const own = (name: string | symbol): string =>
  `${expect.getState().testPath}:${String(name)}`;

export const hasSubscribers: typeof node.hasSubscribers = (name) =>
  node.hasSubscribers(own(name));

export const subscribe: typeof node.subscribe = (name, onMessage) =>
  node.subscribe(own(name), onMessage);

export const unsubscribe: typeof node.unsubscribe = (name, onMessage) =>
  node.unsubscribe(own(name), onMessage);
