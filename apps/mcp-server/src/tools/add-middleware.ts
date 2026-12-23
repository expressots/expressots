/**
 * Middleware Generator Tool
 * Writes what the framework cannot have built in: who the caller is, and
 * middleware of your own. For CORS, rate limiting, logging and validation it
 * answers with the framework's own call.
 */

import type {
  AddMiddlewareOptions,
  GeneratedCode,
  NextStep,
} from "../types/index.js";
import { toKebabCase, toPascalCase } from "./names.js";

/** Generate middleware based on type */
export function addMiddleware(options: AddMiddlewareOptions): GeneratedCode {
  const { type, route, options: settings = {}, name } = options;

  switch (type) {
    case "auth":
      return authProvider(name, String(settings.strategy ?? "jwt"));
    case "cors":
      return cors(settings);
    case "rate-limit":
      return rateLimit(route, settings);
    case "logging":
      return logging();
    case "validation":
      return validation();
    case "custom":
      return custom(name ?? "custom", route);
    default:
      throw new Error(
        `Unknown middleware type "${type}". Use auth, cors, rate-limit, logging, validation or custom.`,
      );
  }
}

/** A literal as TypeScript source, on one line */
const source = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(source).join(", ")}]`
    : JSON.stringify(value);

function authProvider(
  name: string | undefined,
  strategy: string,
): GeneratedCode {
  // "Auth" alone would be the name of the interface it implements.
  const base =
    name && toPascalCase(name) !== "Auth" ? name : `${strategy}-auth`;
  const className = `${toPascalCase(base)}Provider`;
  const file = `src/auth/${toKebabCase(base)}.provider.ts`;
  const jwt = strategy === "jwt";

  const content = `import type { AuthProvider } from "@expressots/adapter-express";
import { ${jwt ? "inject, " : ""}provide, type Principal } from "@expressots/core";
import type { Request } from "express";
${
  jwt
    ? `import * as jwt from "jsonwebtoken";

/** Injection token for the signing secret, bound once in src/app.ts. */
export const JWT_SECRET = Symbol.for("JWT_SECRET");

/** Reads the signing secret at start, so a missing one stops the application. */
export function readJwtSecret(): string {
    const secret = process.env.JWT_SECRET ?? "";
    if (Buffer.byteLength(secret) < 32) {
        throw new Error(
            "Set JWT_SECRET to a random value of at least 32 bytes, e.g. \`openssl rand -base64 48\`",
        );
    }
    return secret;
}
`
    : ""
}
export interface User {
    id: string;
    roles: Array<string>;
}

export class AppPrincipal implements Principal<User> {
    constructor(readonly details: User) {}

    async isAuthenticated(): Promise<boolean> {
        return this.details.id !== "";
    }

    async isInRole(role: string): Promise<boolean> {
        return this.details.roles.includes(role);
    }

    // Ownership is checked in the service, which has read the resource.
    async isResourceOwner(): Promise<boolean> {
        return false;
    }
}

const ANONYMOUS = new AppPrincipal({ id: "", roles: [] });

/** Says who the caller is. The guards of a route decide what that allows. */
@provide(${className})
export class ${className} implements AuthProvider {
${jwt ? "    @inject(JWT_SECRET) private readonly secret: string;\n\n" : ""}    async getUser(req: Request): Promise<AppPrincipal> {
        const header = req.headers.authorization;
        if (!header?.startsWith("Bearer ")) return ANONYMOUS;

        const user = await this.verify(header.slice(7));
        return user ? new AppPrincipal(user) : ANONYMOUS;
    }

${
  jwt
    ? `    /** The user of a token this application signed, or undefined. */
    private async verify(token: string): Promise<User | undefined> {
        try {
            // Refuses a token made for something else, or that names no audience.
            const claims = jwt.verify(token, this.secret, {
                algorithms: ["HS256"],
                audience: "access",
            }) as Partial<User>;
            return { id: claims.id ?? "", roles: claims.roles ?? [] };
        } catch {
            return undefined;
        }
    }`
    : `    /**
     * Until this is written, a request with a token is answered with 500 and
     * one without a token is anonymous: no guarded route runs.
     */
    private async verify(_token: string): Promise<User | undefined> {
        throw new Error(
            "Write ${className}.verify() in ${file}: check the token against what you issued, and return its user, or undefined when it is not valid",
        );
    }`
}
}
`;

  const setup = `import { setupAuthorizationForExpress } from "@expressots/adapter-express";
import {${
    jwt
      ? `
    JWT_SECRET,
    ${className},
    readJwtSecret,
`
      : ` ${className} `
  }} from "./auth/${toKebabCase(base)}.provider";

// in configureServices()
const di = this.container.Container;
${jwt ? "di.bind(JWT_SECRET).toConstantValue(readJwtSecret());\n" : ""}setupAuthorizationForExpress(di, {}, this.Middleware, ${className});`;

  const nextSteps: NextStep[] = [];
  if (jwt) {
    nextSteps.push({
      text: "Run `npm install jsonwebtoken` and `npm install -D @types/jsonwebtoken`, and give JWT_SECRET in .env a random value of at least 32 bytes. The start is refused without one.",
    });
  } else {
    nextSteps.push({
      text: `Write verify() in ${file}. Until then every request that carries a token is refused.`,
    });
  }
  nextSteps.push(
    { text: "Set it up in src/app.ts.", code: setup },
    {
      text: 'Put a guard on each controller or route that is not public, from "@expressots/core". A caller who is not signed in gets 401 with WWW-Authenticate, one without the role 403, both with Cache-Control: no-store.',
      code: `@controller("/orders")
@RequireAuthentication()
export class OrderController {
    @Delete("/:id")
    @RequireRoles("admin")`,
    },
  );
  if (jwt) {
    nextSteps.push({
      text: "Where you sign a user in, after checking the password, sign the token with the audience the provider asks for.",
      code: `jwt.sign({ id: user.id, roles: user.roles }, secret, {
    algorithm: "HS256",
    audience: "access",
    expiresIn: "15m",
});`,
    });
  }

  return {
    files: [{ path: file, content, action: "create" }],
    summary: jwt
      ? `Generated ${className}: verifies the JWT of the Authorization header`
      : `Generated ${className}: refuses every token until you write verify()`,
    nextSteps,
  };
}

const PACKAGES: NextStep = {
  text: 'Run `npm install cors helmet express-rate-limit`. The start only warns "not installed" about a missing one, and goes on without what it does.',
};

/** The `security` of a preset is replaced as a whole, so this names all of it. */
function securityStep(
  text: string,
  corsOptions: string[],
  windowMs: number,
  max: number,
): NextStep {
  return {
    text: `${text} An app that already gives applyPreset() overrides keeps them: a \`security\` there replaces the preset's as a whole, so it names the CORS and the rate limit both (EXP4010).`,
    code: `// in configureServices(), in place of the applyPreset() there
this.Middleware.applyPreset("api", {
    security: {
        headers: "helmet",
        cors: {
            ${corsOptions.join(",\n            ")},
        },
        rateLimit: { windowMs: ${windowMs}, max: ${max} },
    },
});`,
  };
}

const ORIGIN = '["https://app.example.com"]';

function cors(settings: Record<string, unknown>): GeneratedCode {
  const { origin, methods, headers, credentials } = settings;
  if (credentials === true && (origin === "*" || origin === true)) {
    throw new Error(
      'CORS with credentials needs the allowed origins by name, and the start is refused without (EXP4005): options { "origin": ["https://app.example.com"], "credentials": true }.',
    );
  }

  const corsOptions = [
    `origin: ${origin === undefined ? ORIGIN : source(origin)}`,
  ];
  if (methods) corsOptions.push(`methods: ${source(methods)}`);
  if (headers) corsOptions.push(`allowedHeaders: ${source(headers)}`);
  if (credentials === true) corsOptions.push("credentials: true");

  return {
    files: [],
    summary: "CORS is built in: no file to write",
    nextSteps: [
      PACKAGES,
      securityStep(
        origin === undefined
          ? "Put your own origins in place of the example."
          : "Set it in src/app.ts.",
        corsOptions,
        60_000,
        100,
      ),
    ],
  };
}

function rateLimit(
  route: string | undefined,
  settings: Record<string, unknown>,
): GeneratedCode {
  const windowMs = Number(settings.window ?? 60_000);
  const max = Number(settings.requests ?? 100);
  if (!(windowMs > 0 && max > 0)) {
    throw new Error(
      "options.window (milliseconds) and options.requests are numbers above 0.",
    );
  }

  return {
    files: [],
    summary: route
      ? `Rate limit of ${max} requests per ${windowMs} ms on ${route}: no file to write`
      : `Rate limiting is built in: ${max} requests per ${windowMs} ms, no file to write`,
    nextSteps: [
      route ? { text: "Run `npm install express-rate-limit`." } : PACKAGES,
      route
        ? {
            text: "Put it on the controller, or on one route as the second argument of @Post().",
            code: `import { rateLimit } from "express-rate-limit";

@controller(${JSON.stringify(route)}, rateLimit({ windowMs: ${windowMs}, limit: ${max} }))`,
          }
        : securityStep(
            "Set it in src/app.ts, with your own origins in place of the example.",
            [`origin: ${ORIGIN}`],
            windowMs,
            max,
          ),
      {
        text: "It counts by client address, in the memory of one process. Behind a proxy all clients have the address of the proxy: set the limit there.",
      },
    ],
  };
}

function logging(): GeneratedCode {
  return {
    files: [],
    summary: "Request logging is built in: no file to write",
    nextSteps: [
      {
        text: 'applyPreset("api") logs each request already. Without a preset, call this in configureServices(). It uses pino-http, express-winston or morgan, the first that is installed, or else the console.',
        code: "this.Middleware.logger();",
      },
      {
        text: 'For your own lines, use Logger from "@expressots/core" and not console.log. EXPRESSOTS_LOG=json prints one JSON object per line. Never log a password or a token.',
        code: `private readonly logger = new Logger().withContext("OrderService");

this.logger.info("Order created");`,
      },
    ],
  };
}

function validation(): GeneratedCode {
  return {
    files: [],
    summary: "Validation is built in: no file to write",
    nextSteps: [
      {
        text: 'Name a zod schema in the handler, with validatedBody from "@expressots/adapter-express". A body that breaks it is answered with 400 (EXP3003), and properties it does not list are removed. validatedQuery, validatedParam and validatedHeaders do the same for the rest of the request. generate_dto writes the schema.',
        code: `@Post("/")
create(@validatedBody(CreateOrderSchema) data: CreateOrder) {`,
      },
      {
        text: "A route without a controller, as in a micro() application, takes the same schema as middleware.",
        code: 'app.post("/orders", validateBody(CreateOrderSchema), (req) => create(req.body));',
      },
    ],
  };
}

function custom(name: string, route: string | undefined): GeneratedCode {
  const className = `${toPascalCase(name)}Middleware`;
  const kebab = toKebabCase(name);

  return {
    files: [
      {
        path: `src/middleware/${kebab}.middleware.ts`,
        content: `import { ExpressoMiddleware, provide } from "@expressots/core";
import type { NextFunction, Request, Response } from "express";

@provide(${className})
export class ${className} extends ExpressoMiddleware {
    use(_req: Request, _res: Response, _next: NextFunction): void {
        // Refuses every request until it is written.
        throw new Error(
            "Write ${className}.use(): call next() to let the request through, or throw new AppError(message, status) to refuse it",
        );
    }
}
`,
        action: "create",
      },
    ],
    summary: `Generated ${className}: refuses every request until you write use()`,
    nextSteps: [
      {
        text: route
          ? "Put it on the controller, or on one route as the second argument of @Get(). The container creates it."
          : "Add it to every request in src/app.ts.",
        code: route
          ? `import { ${className} } from "../middleware/${kebab}.middleware";

@controller(${JSON.stringify(route)}, ${className})`
          : `import { ${className} } from "./middleware/${kebab}.middleware";

// in configureServices()
this.Middleware.add(new ${className}());`,
      },
      {
        text: 'To say who the caller is, use the type "auth" and a guard: a guard knows the route and answers 401 and 403 as the framework does.',
      },
    ],
  };
}
