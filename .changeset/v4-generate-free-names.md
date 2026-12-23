---
"@expressots/cli": minor
---

`expressots generate` in a v4 project no longer gives two features the same class name. After `g s user-create`, `g s invoice-create` wrote a second `CreateController`, and the application did not start: "Two controllers cannot have the same name". It now writes `InvoiceCreateController`, `InvoiceCreateUseCase` and their DTOs, and says so. The first feature keeps the short name, and nothing changes while no name is taken.
