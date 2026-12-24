---
"@expressots/studio-agent": patch
---

Recording a request costs the same however many are stored: a median of about 0.13 ms at 1000 and at 5000 stored exchanges, where it was 0.4 ms and 4.8 ms. The database has an index for the trace of a request, added to an existing one at start, and old exchanges are deleted in batches: up to 50 more than `maxRecordedExchanges`, or 5 % of it when that is less, are stored in between. The trace of a request that is no longer stored is not kept.
