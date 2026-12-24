---
"@expressots/core": patch
---

`loadTest()` and `stressTest()` no longer report a run that measured nothing as a success. When the process paused for longer than `duration` before the first request, nothing was sent, `errorRate` was 0 and `maxErrorRate` passed.

- Every worker whose ramp-up delay ends within `duration` sends at least one request, and the first worker always sends one.
- `concurrent` below 1 is refused with an error that says what to set. It gave a result with 0 requests that passed.
- `stressTest()` with `startConcurrent: 0` begins at `stepSize`. The step with 0 workers passed without a request and is no longer in `results`.
- `maxP95`, `maxP99` and `maxAverage` fail when no request succeeded, with `actual: "no successful request"`. They passed, because the response times are 0 then. The summary says that there are none and no longer prints 0 ms.
- `stressTest()` gives `breakingPoint: Infinity` when every step passed, and prints "not reached". It named `maxConcurrent`, a load that had passed or was never tried. The type is still `number`; `JSON.stringify()` writes `Infinity` as `null`.
