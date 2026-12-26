/**
 * `expressots llms` in a v5 preview project on 4.6. That core has one llms.txt
 * for both APIs, and it opens with v4's: an agent that reads it writes v4
 * code. Here the v5 basics come first, then the file's own v5 sections; the
 * v4 ones are left out.
 */

/** The heading that starts each v5 section of core's llms.txt. */
const V5_SECTION = "## v5 preview";

const BASICS = `# @expressots/core, v5 preview

> This project uses the v5 API, from \`@expressots/core/next\`. Do not write v4 code
> (\`AppExpress\`, \`CreateModule\`, \`@body()\`, \`@inject\`, \`@Get\`) in it, nor NestJS's names.

\`\`\`ts
import {
  GET, controller, createApp, createModule, inject, provideSingleton, requireAuth,
} from "@expressots/core/next";
import { z } from "zod";

@provideSingleton()
export class UserRepository {
  find(id: string) { return { id }; }
}

@controller("/users")
export class UserController {
  private readonly users = inject(UserRepository);

  @GET("/:id", { params: z.object({ id: z.string() }), public: true })
  find({ params }: { params: { id: string } }) { return this.users.find(params.id); }
}

export const UserModule = createModule([UserController]);
export const app = createApp([UserModule], { guards: [requireAuth()] });
\`\`\`

- \`src/app.ts\` exports \`app\`; \`src/main.ts\` calls \`serve(app, { port })\` from \`@expressots/micro/node\`.
- A handler takes one object: \`{ body, params, query, headers, cookies, principal, request, env }\`.
  What it returns is the response. A failure you expect: \`throw new AppError(message, StatusCode.NotFound)\`.
- A module lists controllers and \`@onEvent\` handlers. A \`@provideSingleton()\` class needs none.
- With \`requireAuth()\` in \`createApp()\`, a route needs a caller unless it is \`public: true\`.
- \`npx expressots g s order-create post\` writes a route with its use case, DTO and module.
- After a change, \`npm test\` checks the wiring first; if it does not, \`npx expressots check\`.
  Unresolved wiring fails, a controller in no module warns, a bad secret or database passes.
  \`npx expressots inspect --json\` prints routes, guards and providers.
- Every framework error ends with \`Fix:\` and \`Code: EXPnnnn\`.
`;

/**
 * What to print for a v5 project, from core's llms.txt; `undefined` when
 * the file has no such sections: since 5.0 core's llms.txt is v5's alone.
 */
export function v5Guidance(llms: string, file: string): string | undefined {
	const sections = llms.replace(/\r\n/g, "\n").split(/^(?=## )/m);
	const v5 = sections.filter((one) => one.startsWith(V5_SECTION));
	if (v5.length === 0) return undefined;
	return [
		BASICS,
		...v5.map((one) => `${one.trimEnd()}\n`),
		"Guides: https://doc.expresso-ts.com/docs/category/v5-preview",
		`For modules still on v4, and v4's error codes: ${file}\n`,
	].join("\n");
}
