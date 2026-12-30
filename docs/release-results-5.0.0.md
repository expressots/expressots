# Results of the release candidate for 5.0.0

What [`release-conditions.json`](release-conditions.json) refers to. Everything here was measured or reviewed on the packages of 5.0.0-rc.2, commit `29cdd73e4`, from 2026-12-29 to 2026-12-30.

## Speed

Requests per second, more is better. Seven rounds of 10 s, saturated, on GitHub's `ubuntu-24.04` runners, three machines for each Node version. Each number is the median of the three. [The run of 2026-12-30](https://github.com/expressots/benchmark/actions/runs/52649747691). The noise is 2%. The baseline is v5 at commit `dfd805ef5`.

| Node | Route   | ExpressoTS v5 | Hono  | Express | NestJS | Fastify | Baseline |
| ---- | ------- | ------------- | ----- | ------- | ------ | ------- | -------- |
| 22   | plain   | 65050         | 59027 | 9736    | 8881   | 59667   | 65364    |
| 22   | guarded | 56141         | 45357 | 9656    | 7884   | 54160   | 55757    |
| 24   | plain   | 36572         | 36214 | 13201   | 12688  | 38064   | 36153    |
| 24   | guarded | 28936         | 25009 | 12301   | 11667  | 32859   | 28881    |
| 26   | plain   | 78473         | 78164 | 31834   | 30831  | 78223   | 78356    |
| 26   | guarded | 71415         | 59551 | 28907   | 26911  | 73900   | 70729    |

- On the plain route of Node 24 and 26, v5 is only level with Hono: the differences of 1.0% and 0.4% are within the noise.
- Fastify is faster than v5 on Node 24, by 4.1% on the plain and 13.6% on the guarded route, and on the guarded route of Node 26, by 3.5%. The release script counts from Fastify's number instead: v5 is 3.9%, 11.9% and 3.4% behind.
- Three of the nine jobs touched the load limit of the measuring tool, without errors.
- The machines of the Node versions differ: never compare one version with another.

### A check of the same day

[A second run](https://github.com/expressots/benchmark/actions/runs/52666707099), on seven machines with Node 24 and three each with 22 and 26, compared a small change that was then not taken (#1341) with commit `1efeb9ba3`, which runs the same code per request as the candidate. Medians on Node 24, where v5 is `1efeb9ba3`:

| Route   | ExpressoTS v5 | Hono  | Express | NestJS | Fastify |
| ------- | ------------- | ----- | ------- | ------ | ------- |
| plain   | 70554         | 70327 | 27479   | 25012  | 72768   |
| guarded | 61756         | 53302 | 24089   | 21806  | 67197   |

- On the plain route v5 is level with Hono here too. The build with the change was 0.4% behind Hono.
- Fastify's lead on the guarded route depends on the processor: 13.6% in the first run, about 9% in this one.

## Tokens

Measured on 2026-12-29. Tokens that an agent needed for a whole round of the five build tasks, fewer is better. Series `v5-gate-2` of [expressots/benchmark](https://github.com/expressots/benchmark): 100 runs, 25 for each framework, which is five for each task.

| Framework     | Tokens | Against Express | Runs passed |
| ------------- | ------ | --------------- | ----------- |
| ExpressoTS v5 | 497651 | 3.4% fewer      | 24 of 25    |
| Express 5.2   | 515411 |                 | 25 of 25    |
| Hono 5.0      | 492123 | 4.5% fewer      | 25 of 25    |
| NestJS 12.6   | 473355 | 8.2% fewer      | 25 of 25    |

- One of v5's runs did not pass. All runs of the others did.
- Hono needed 1.1% fewer tokens than v5, and NestJS 4.9% fewer.
- By task, v5 ranges from 45% fewer tokens than Express to 54% more.
- There are only five runs for each task, so chance plays a part.

## Reviews

| Review       | Date       | Commit      | Result |
| ------------ | ---------- | ----------- | ------ |
| Security     | 2026-12-29 | `29cdd73e4` | passed |
| AI awareness | 2026-12-29 | `29cdd73e4` | passed |
