# 03-authorization-rbac

What a caller may do: by role, by permission, and by who owns a document. The callers sign in as in [02-jwt-authentication](../02-jwt-authentication/).

## Run

Node.js 22.9.0 or newer.

```bash
npm install
cp .env.example .env
# Give JWT_SECRET and DEMO_PASSWORD random values of your own
sed -i.bak \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48)|" \
  -e "s|^DEMO_PASSWORD=.*|DEMO_PASSWORD=$(openssl rand -hex 16)|" .env && rm .env.bak
npm run dev
```

`JWT_SECRET` signs the tokens: whoever knows it can sign in as anyone. The application refuses to start while it is missing or shorter than 32 characters. Use a different value in each environment, and never commit it.

`DEMO_PASSWORD` is the password of the demo accounts, one of them an administrator. Leave it empty in production: they are then not created.

## Try it

| Account                 | Role    | Permissions                      | Owns   |
| ----------------------- | ------- | -------------------------------- | ------ |
| `admin@expressots.dev`  | `admin` | `documents:read`, `profile:read` |        |
| `viewer@expressots.dev` | `user`  | `profile:read`                   | `doc1` |

```bash
set -a; . ./.env; set +a   # DEMO_PASSWORD, for the calls below

# Prints the accessToken of an account
login() {
  curl -s -X POST http://localhost:3000/api/auth/login \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1@expressots.dev\",\"password\":\"$DEMO_PASSWORD\"}" |
    node -p 'JSON.parse(require("fs").readFileSync(0)).accessToken'
}
ADMIN=$(login admin)
VIEWER=$(login viewer)

# By role: 200 for the admin, 403 for the viewer, 401 without a token
curl -i http://localhost:3000/api/admin/dashboard -H "Authorization: Bearer $ADMIN"
curl -i http://localhost:3000/api/admin/dashboard -H "Authorization: Bearer $VIEWER"
curl -i http://localhost:3000/api/admin/dashboard

# By permission: 200 for the admin, 403 for the viewer
curl -i http://localhost:3000/api/documents -H "Authorization: Bearer $ADMIN"
curl -i http://localhost:3000/api/documents -H "Authorization: Bearer $VIEWER"

# By owner: 200 for the viewer, 404 for the admin
curl -i -X PATCH http://localhost:3000/api/documents/doc1 \
  -H "Authorization: Bearer $VIEWER" -H 'Content-Type: application/json' \
  -d '{"title":"Read me first"}'
curl -i -X PATCH http://localhost:3000/api/documents/doc1 \
  -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
  -d '{"title":"Mine now"}'
```

## How it decides

- **Closed by default.** `createApp()` asks for a caller on every route that is not marked `public: true`.
- **Roles and permissions are guards** on a controller or a route. A refusal answers 403 and does not say what was missing.
- **Ownership is checked in the service**, which has the document, after the body has been validated. Somebody else's document answers 404, as a missing one does, so that nobody can find out which ones exist.
- **Roles are read from the account at each request**, not from the token: a role that is taken away is gone at once.

## Files

| File                            | What it does                                              |
| ------------------------------- | --------------------------------------------------------- |
| `src/auth/access.ts`            | The roles, the permissions and the guard for a permission |
| `src/admin/admin.controller.ts` | A controller for one role                                 |
| `src/documents/`                | A route for a permission, and one for the owner           |
| `src/users/user.repository.ts`  | The two accounts, in memory                               |
| `src/auth/`, `src/env.ts`       | The sign-in, as in 02                                     |

## Tests

```bash
npm test
```

They make a random `JWT_SECRET` and `DEMO_PASSWORD` for each run. `npm run check` checks the wiring without a server, with the values in `.env`.

## Next

- Documentation: [guards](https://doc.expresso-ts.com/docs/v5-preview/guards), [testing](https://doc.expresso-ts.com/docs/v5-preview/testing)
- [16-oauth-sign-in](../16-oauth-sign-in/): sign in with Google or GitHub
