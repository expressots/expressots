# @expressots/mcp-server

MCP (Model Context Protocol) server for ExpressoTS v4 projects. It gives a coding agent generators and checks that follow the framework: what they write compiles under `strict` in a project from `expressots new <name> --compat`.

> **Not published yet.** `npm install @expressots/mcp-server` finds nothing. Build it from this repository, as below.

## Usage

```bash
git clone https://github.com/expressots/expressots.git && cd expressots
pnpm install --frozen-lockfile
pnpm --filter @expressots/mcp-server build
node apps/mcp-server/dist/cli.js /path/to/your/project
```

It speaks MCP over standard input and output. For Claude Desktop, add it to the configuration with absolute paths:

```json
{
  "mcpServers": {
    "expressots": {
      "command": "node",
      "args": [
        "/path/to/expressots/apps/mcp-server/dist/cli.js",
        "/path/to/your/project"
      ]
    }
  }
}
```

## Available Tools

The `generate_*` tools and `add_middleware` write no file. They return the code, and under "Next steps" what is left to do, such as the lines for `src/app.ts`.

### generate_crud

Controller, use case, zod schemas, module and Jest test for an entity:

```json
{
  "entity": "OrderItem",
  "entityPlural": "OrderItems",
  "basePath": "/order-items",
  "withTests": true
}
```

- Every body is validated with `@validatedBody(Schema)`: one that breaks the schema is answered with 400.
- An id that does not exist is answered with 404. A `DELETE` answers 204.
- The data is kept in memory. Replace it with your repository.
- The routes are open to everybody until you put a guard on the controller.
- Add the module to `configContainer()`, or the start is refused (EXP4002).

### generate_dto

A zod schema and the type of what it accepts:

```json
{
  "name": "CreateUser",
  "fields": [
    { "name": "email", "type": "string", "validation": { "email": true } },
    { "name": "password", "type": "string", "validation": { "minLength": 12 } },
    { "name": "born", "type": "date", "required": false }
  ]
}
```

This gives `CreateUserSchema` and `CreateUserDTO`. A `date` is an ISO 8601 string in the body and a `Date` in the handler. With `"validation": false` you get an interface, which checks nothing at runtime.

### add_middleware

```json
{
  "type": "auth",
  "options": { "strategy": "jwt" }
}
```

| Type         | What you get                                                                                                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`       | An `AuthProvider` for `@RequireAuthentication()` and `@RequireRoles()`. It reads the `Authorization` header only. `jwt` verifies the signature; any other strategy refuses every token until you write `verify()` |
| `custom`     | A middleware class that refuses every request until you write `use()`                                                                                                                                             |
| `cors`       | No file: the `applyPreset()` call. Options: `origin`, `methods`, `headers`, `credentials`                                                                                                                         |
| `rate-limit` | No file: the `applyPreset()` call, or with `route` a limit for one controller. Options: `window` in milliseconds, `requests`                                                                                      |
| `logging`    | No file: `this.Middleware.logger()` and `Logger`                                                                                                                                                                  |
| `validation` | No file: `@validatedBody(Schema)`, and `validateBody(Schema)` for a `micro()` application                                                                                                                         |

### generate_test

A Jest test for the class of a file:

```json
{
  "targetFile": "src/useCases/user/user.controller.ts",
  "testType": "e2e"
}
```

`unit` mocks the dependencies with `mockProvider()`. `integration` takes the class from the application. `e2e` sends requests to the routes of a controller. The test has what follows from the source, such as a 401 for a guarded route, and an `it.todo()` for each method or route that needs your knowledge.

### analyze_code

Checks a file by text patterns:

```json
{
  "filePath": "src/useCases/user/user.controller.ts"
}
```

It looks for secrets in the code, SQL built from strings, unchecked bodies, queries in loops, lists without a limit, unused imports, `any`, `console.log`, and statuses and services a controller makes by hand. No findings does not mean the code is secure. `npx expressots check` starts the application and tells whether it is wired right.

### get_project_context

The controllers, use cases, entities, DTOs, middleware and dependencies of the project, found by file name:

```json
{}
```

### read_file / write_file / list_files

Read a file, write a file (one that exists is replaced), and list the files that match a pattern.

## Programmatic Usage

```typescript
import {
  addMiddleware,
  analyzeCode,
  generateCrud,
  generateDto,
  generateTest,
} from "@expressots/mcp-server";

const { files, nextSteps } = generateCrud(
  { entity: "Product" },
  "/path/to/your/project",
);

const dto = generateDto({
  name: "CreateProduct",
  fields: [
    { name: "name", type: "string" },
    { name: "price", type: "number", validation: { min: 0 } },
  ],
});

// The second argument is the project, or else the current directory.
const test = generateTest(
  { targetFile: "src/app.controller.ts", testType: "e2e" },
  "/path/to/your/project",
);

const analysis = analyzeCode("src/app.controller.ts");
```

## Security

The tools take paths inside the project root and refuse any other, also one that a link leads outside, such as a package that a workspace links into `node_modules`. A link that stays inside is followed. Inside the root they read and write every file, `.env` included, so give the server the root of a project and nothing above it.

## License

MIT © ExpressoTS
