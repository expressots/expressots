# OpenTelemetry socket.io Instrumentation for Node.js

[![NPM Published Version][npm-img]][npm-url]
[![Apache License][license-image]][license-image]

This module provides automatic instrumentation for the [`socket.io`](https://github.com/socketio/socket.io) module.

If total installation size is not constrained, it is recommended to use the [`@opentelemetry/auto-instrumentations-node`](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node) bundle with [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node) for the most seamless instrumentation experience.

Compatible with OpenTelemetry JS API and SDK `1.0+`.

## Installation

```bash
npm install --save @opentelemetry/instrumentation-socket.io
```

## Supported Versions

- [socket.io](https://www.npmjs.com/package/socket.io) versions `>=2.0.0 <5`

## Usage

To enable a specific instrumentation, pass it to `registerInstrumentations()`.
This is commonly done via `NodeSDK` for fully setting up all OpenTelemetry SDK components:

```js
const { NodeSDK } = require('@opentelemetry/sdk-node');
const { SocketIoInstrumentation } = require("@opentelemetry/instrumentation-socket.io");

const sdk = new NodeSDK({
  instrumentations: [
    new SocketIoInstrumentation(),
  ],
});
sdk.start();
process.once('beforeExit', async () => { await sdk.shutdown(); });
```

## Optional Parameters

| Option | Type | Default | Description |
| ------ | ---- | ------- | ----------- |
| `emitHook` | `SocketIoHookFunction` | `undefined` | hook for adding custom attributes before socket.io emits the event |
| `emitIgnoreEventList` | `string[]` | `[]` | names of emitted events to ignore tracing for |
| `onHook` | `SocketIoHookFunction` | `undefined` | hook for adding custom attributes before the event listener (callback) is invoked |
| `onIgnoreEventList` | `string[]` | `[]` | names of listened events to ignore tracing for |
| `traceReserved` | `boolean` | `false` | set to true if you want to trace socket.io reserved events (see [docs](https://socket.io/docs/v4/emit-cheatsheet/#Reserved-events)) |

## Filter Http Transport

If you do not want to trace the socket.io HTTP polling requests, use the
`ignoreIncomingRequestHook` option from `@opentelemetry/instrumentation-http`
to filter out requests on the default socket.io route:

```js
const { HttpInstrumentation } = require("@opentelemetry/instrumentation-http");
const {
  SocketIoInstrumentation,
} = require("@opentelemetry/instrumentation-socket.io");
const { registerInstrumentations } = require("@opentelemetry/instrumentation");

registerInstrumentations({
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook(req) {
        // Ignore socket.io HTTP polling transport requests
        return !!req.url?.startsWith("/socket.io/");
      },
    }),
    new SocketIoInstrumentation(),
  ],
});
```

## Semantic Conventions

This package uses `@opentelemetry/semantic-conventions` version `1.22+`, which implements Semantic Convention [Version 1.7.0](https://github.com/open-telemetry/opentelemetry-specification/blob/v1.7.0/semantic_conventions/README.md)

Attributes collected:

| Attribute                    | Short Description                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `messaging.destination`      | The message destination name. This might be equal to the span name but is required nevertheless. |
| `messaging.destination_kind` | The kind of message destination.                                                                 |
| `messaging.operation`        | A string identifying the kind of message consumption.                                            |
| `messaging.system`           | A string identifying the messaging system.                                                       |

## Useful links

- For more information on OpenTelemetry, visit: <https://opentelemetry.io/>
- For more about OpenTelemetry JavaScript: <https://github.com/open-telemetry/opentelemetry-js>
- For help or feedback on this project, join us in [GitHub Discussions][discussions-url]

## License

Apache 2.0 - See [LICENSE][license-url] for more information.

[discussions-url]: https://github.com/open-telemetry/opentelemetry-js/discussions
[license-url]: https://github.com/open-telemetry/opentelemetry-js-contrib/blob/main/LICENSE
[license-image]: https://img.shields.io/badge/license-Apache_2.0-green.svg?style=flat
[npm-url]: https://www.npmjs.com/package/@opentelemetry/instrumentation-socket.io
[npm-img]: https://img.shields.io/npm/v/%40opentelemetry%2Finstrumentation-socket.io.svg
