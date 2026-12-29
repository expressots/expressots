---
"@expressots/cli": major
---

`expressots upgrade` writes for 5.0. While a project has v4 code, `package.json` asks for `npm:@expressots/compat@^5.0.0` under the name `@expressots/core`, and v5's names come from `@expressots/core/next`. The run that moves the last v4 code writes `@expressots/core` `^5.0.0`, imports from `@expressots/core`, and takes out v4's packages that nothing uses. Run the install command it prints after it: a plain `npm install` would keep compat. A project made with the 4.6 preview gets there with `expressots upgrade --write`.

`check` and `upgrade` name each class with a custom scope, which 5.0 refuses (`EXP4013`), and its fix, without a start.

`upgrade` no longer writes `cors({ origin: "*" })` for an application that named no origin: it says what to write if a page of another site calls it.
