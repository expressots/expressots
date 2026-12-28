---
"@expressots/core": major
---

For those who used the v5 preview of 4.6: `authenticate` takes a class again, and no plain function, which releases 4.6.1 to 4.6.4 took. A function stops the start with `EXP1007`, whether a route has guards or not, and is never called. So does a class with no `authenticate()` method.

Move the function's body into a class. It can now `inject()` what it needs:

```ts
// before
createApp([UserModule], {
  authenticate: (request) => {
    const user = USERS.get(request.headers.get("x-api-key") ?? "");
    return user && { details: user, roles: user.roles };
  },
});

// after
@provideSingleton()
class KeyAuth implements Authenticator {
  authenticate(request: Request) {
    const user = USERS.get(request.headers.get("x-api-key") ?? "");
    return user && { details: user, roles: user.roles };
  }
}
createApp([UserModule], { authenticate: KeyAuth });
```
