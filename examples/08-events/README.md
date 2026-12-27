# 08-events

A service publishes an event, and an `@onEvent` handler reacts to it: a new user gets a welcome email.

## Run

Node.js 22.9.0 or newer.

```sh
npm install
npm run dev          # http://localhost:3000/api
```

## Try it

```sh
curl -i localhost:3000/api/users -H 'content-type: application/json' -d '{"email":"ada@example.com"}'   # 201, and the log shows the email
curl -i localhost:3000/api/users -H 'content-type: application/json' -d '{"email":"nope"}'              # 400, and no event
```

## How it works

- **An event is a class.** `inject(EventEmitter).emit(new UserCreatedEvent(...))` runs each handler marked `@onEvent(UserCreatedEvent)`. List the handler in a module, or it never runs.
- **`await emit()` waits for the handlers**, one after another, the lowest `priority` first. With `emit(event, { defer: true })` the caller does not wait, and they run after the response.
- **When a handler throws**, the error is logged and the other handlers still run. `emit()` does not reject: here the user is created and the answer is 201.
- **Events live in this process.** They are not stored or tried again. For work that must not be lost, use a queue: [09-message-queue](../09-message-queue/).
- **The routes are open.** For a sign-in, see [02-jwt-authentication](../02-jwt-authentication/).

## Files

| File                                  | What it shows                                      |
| ------------------------------------- | -------------------------------------------------- |
| `src/events/user-created.event.ts`    | The event                                          |
| `src/users/user.service.ts`           | Stores the user, then emits                        |
| `src/events/welcome-email.handler.ts` | The handler                                        |
| `src/providers/mailer.provider.ts`    | What the handler calls: a demo that writes a line  |
| `src/app.module.ts`                   | The controllers and the handler, listed            |
| `test/events.spec.ts`                 | What the handler did, seen through a mocked mailer |

## Tests

`npm test` checks the wiring, then the event: the mailer is replaced with `mockProviders`, so the tests see what the handler sent, and what happens when it fails.

## Next

- [Events](https://doc.expresso-ts.com/docs/v5-preview/interceptors-events#events)
- [Replace a provider in a test](https://doc.expresso-ts.com/docs/v5-preview/testing#replace-a-provider)
