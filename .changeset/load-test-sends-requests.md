---
"@expressots/core": patch
---

`loadTest()` never reports a run without requests as a success. When the process paused for longer than `duration` before the first request, nothing was sent, `errorRate` was 0 and `maxErrorRate` passed.

- Every worker whose ramp-up delay ends within `duration` sends at least one request, and the first worker always sends one.
- `concurrent` below 1 is refused with an error that says what to set. It gave a result with 0 requests that passed.
- `stressTest()` with `startConcurrent: 0` begins at `stepSize`. The step with 0 workers passed without a request and is no longer in `results`.
