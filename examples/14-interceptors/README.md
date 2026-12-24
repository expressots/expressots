# 14-interceptors

Aspect-oriented interceptors for logging and request timing. Registers custom interceptors with `setupInterceptorsForExpress()` and applies them with `@UseInterceptors()`.

The route sends what its handler returns. An interceptor can log, measure, set headers before `next.handle()`, or refuse a request by throwing. The two here work around `next.handle()`, which waits for the handler because `/api/demo` has no guard. On a route with a guard, use the response's `finish` event for what comes after the handler.

## Documentation

- [Interceptors feature guide](https://doc.expresso-ts.com/docs/features/interceptors)

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000/api/demo` and watch the server logs for the `→` and `←` lines from `LoggingInterceptor`.

## Tests

```bash
npm test
```

## Related examples

| Example                              | Topic                                 |
| ------------------------------------ | ------------------------------------- |
| [01-starter-api](../01-starter-api/) | Application lifecycle and controllers |
| [08-events](../08-events/)           | Cross-cutting event handlers          |
