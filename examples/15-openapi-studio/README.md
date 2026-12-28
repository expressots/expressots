# 15-openapi-studio

An OpenAPI document made from the schemas the routes already check requests with, and the same application in ExpressoTS Studio.

## Run

Node.js 22.9.0 or newer.

```bash
npm install
npm run dev          # http://localhost:3000/api, with the Studio agent
npm run studio       # in a second terminal: Studio on http://localhost:3333
npm run openapi      # writes openapi.json; needs no running server
```

No setting is needed. For another port, copy `.env.example` to `.env` and set `PORT`.

## Try it

```bash
curl -i localhost:3000/api                              # 200
curl -i localhost:3000/api/health                       # 200
curl -i 'localhost:3000/api/greetings/Ada?language=pt'  # 200: Olá, Ada!
curl -i 'localhost:3000/api/greetings/Ada?language=xx'  # 400: names the field
curl -i localhost:3000/api/echo -H 'content-type: application/json' -d '{"message":"hello"}'  # 201
curl -i localhost:3000/api/echo -H 'content-type: application/json' -d '{"text":"hello"}'     # 400
```

In Studio, **Status** shows the routes and **Requests** each call you made.

## How it works

- The schemas of `body`, `params` and `query` check the request and describe it in the document, so the two cannot differ.
- v5 takes no schema for the answer: the document says its status, not its fields.
- Writing the document is a build step, not a route: nobody can read your API from the running server. Publish the file yourself if it is meant to be public.
- In an application with guards, the document marks the routes that need a caller, with 401 and 403. It leaves out the guards' names, which hold roles, and the command stops when the value of a secret in `.env` would be in it.
- To keep a committed document true, run `npx expressots openapi --fail-on-drift openapi.json` in CI.
- The Studio agent runs only with `NODE_ENV=development`, which `npm run dev` sets, and never in `npm run prod`.
- `public: true` says that a route is meant to be open to everyone. [16-oauth-sign-in](../16-oauth-sign-in/) shows a sign-in.

## Files

| File                    | What it does                                            |
| ----------------------- | ------------------------------------------------------- |
| `src/app.dto.ts`        | The schemas, and the types they give                    |
| `src/app.controller.ts` | The routes, which name their schemas                    |
| `src/app.ts`            | The application, which `expressots openapi` loads       |
| `src/main.ts`           | Starts the server                                       |
| `test/app.spec.ts`      | Calls the routes, and checks that the document has them |

## Tests

```bash
npm test
```

## Next

- [Routes](https://doc.expresso-ts.com/docs/v5-preview/routes): schemas and the handler's object
- [Guards](https://doc.expresso-ts.com/docs/v5-preview/guards): routes that need a caller
- [Studio](https://doc.expresso-ts.com/docs/studio/overview)
