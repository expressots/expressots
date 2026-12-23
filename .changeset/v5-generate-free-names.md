---
"@expressots/cli": minor
---

`expressots generate` in a v5 preview project no longer gives two features the same class name. After `g s user-create`, `g s invoice-create` writes `InvoiceCreateController`, `InvoiceCreateUseCase` and their DTOs; it wrote a second `CreateController`. The first feature keeps the short name. v4 projects get v4's names, unchanged.
