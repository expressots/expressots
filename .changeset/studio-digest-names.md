---
"@expressots/studio-agent": patch
---

Studio blanks a signature whose name ends in its digest, such as `X-Shopify-Hmac-Sha256` or `signatureSha512`, as it does `X-Hub-Signature-256`. A plain `sha256` or `contentSha256` stays readable. What an earlier version has recorded is cleaned when the agent starts.
