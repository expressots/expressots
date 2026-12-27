/**
 * Which variables `openapi` takes for secrets, and where it finds them.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	isSecretName,
	projectVariables,
	secretsOf,
} from "../../src/openapi/v5-secrets";

const at = (path: string, body?: object) => [
	{ method: "POST", path, ...(body && { schemas: { body } }) },
];

describe("a variable's name", () => {
	it.each([
		..."API_KEY APIKEY apiKey S3KEY1 KEYS SECRETKEY BOT_TOKEN accessToken".split(
			" ",
		),
		..."AUTHTOKEN DB_PASS DBPASS PGPASSWORD MYSQL_PWD HTPASSWD".split(" "),
		..."GCP_CREDENTIALS PRIVATE_PEM SENTRY_DSN CLIENT_SECRET_2".split(" "),
		..."PASSWORD_SALT SALT HASH_SEED WEBHOOK_SIGNING JWT_SIGNATURE".split(
			" ",
		),
		..."AUTH BASIC_AUTH AUTH_VALUE BEARER API_BEARER STRIPE_SK sk_live".split(
			" ",
		),
	])("says secret: %s", (name) => {
		expect(isSecretName(name)).toBe(true);
	});

	it.each([
		..."AUTHOR AUTHORITY GIT_AUTHOR_NAME DESIGN DESIGN_SYSTEM TASK".split(
			" ",
		),
		..."TASK_QUEUE DISK RISK_LEVEL SKIP ASSIGNEE SIGN_IN_PATH".split(" "),
		..."KEYBOARD MONKEY KEYCLOAK_REALM COMPASS PASSENGER BYPASS".split(" "),
		..."TOKENIZER SECRETARY SEEDLING BASALT FORBEARERS".split(" "),
		..."AUTH_URL AUTH_ISSUER AUTH_HEADER AUTH_MODE SSH_AUTH_SOCK".split(
			" ",
		),
		..."PWD OLDPWD REGION NODE_ENV".split(" "),
	])("does not: %s", (name) => {
		expect(isSecretName(name)).toBe(false);
	});
});

describe("a secret's value", () => {
	it.each(["true", "3000", "required", "disabled", "production"])(
		"is passed over when it is an everyday one: %s",
		(value) => {
			const { find } = secretsOf([["API_KEY", value]]);
			expect(
				find(at(`/${value}`, { required: [value], default: value })),
			).toBeUndefined();
		},
	);

	it("is found in a path as the router writes it, and not shown", () => {
		const { find } = secretsOf([
			["BOT_TOKEN", " /17:Ab//cd-9876/ "],
			["SHORT_TOKEN", "17:Ab"],
		]);
		const said = find(at("/hook/17:Ab/cd-9876"));
		expect(said).toContain("The path of POST /hook/<BOT_TOKEN> holds");
		expect(said).toContain("Fix: ");
		expect(said).not.toContain("cd-9876");
		expect(find(at("/hook/:id"))).toBeUndefined();
	});

	it("is found in a path that was encoded for it", () => {
		const { find } = secretsOf([["HOOK_SALT", "a+b/c=d é"]]);
		expect(find(at(`/${encodeURIComponent("a+b/c=d é")}`))).toContain(
			"HOOK_SALT",
		);
	});

	it("is found in a schema's texts and names, not in its numbers", () => {
		const { find } = secretsOf([
			["STRIPE_SK", 'sk"live\\12345'],
			["TOKEN_TTL", "86400000"],
			["DATABASE", "postgres://app:hunter2@db/app"],
		]);
		const inBody = (body: object) => find(at("/a", body));
		expect(inBody({ default: 'x sk"live\\12345' })).toContain(
			"The body schema of POST /a holds the value of STRIPE_SK",
		);
		expect(inBody({ properties: { 'sk"live\\12345': {} } })).toContain(
			"STRIPE_SK",
		);
		expect(inBody({ enum: ["postgres://app:hunter2@db/app"] })).toContain(
			"DATABASE",
		);
		expect(inBody({ default: 86400000 })).toBeUndefined();
	});

	it("is replaced whole where one secret holds another", () => {
		const { redact } = secretsOf([
			["A_TOKEN", "12345678"],
			["B_TOKEN", "12345678-90"],
		]);
		expect(redact("/12345678-90/12345678")).toBe("/<B_TOKEN>/<A_TOKEN>");
	});
});

it("reads the project's .env files beside the shell's variables", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-secrets-"));
	// Not PATH: Windows lists it as `Path`.
	process.env.EX_TEST_SHELL = "three";
	try {
		fs.writeFileSync(path.join(root, ".env"), 'A_SALT="one"\n');
		fs.writeFileSync(path.join(root, ".env.local"), "A_SALT=two\n");
		const variables = projectVariables(root);
		expect(variables).toContainEqual(["A_SALT", "one"]);
		expect(variables).toContainEqual(["A_SALT", "two"]);
		expect(variables).toContainEqual(["EX_TEST_SHELL", "three"]);
	} finally {
		delete process.env.EX_TEST_SHELL;
		fs.rmSync(root, { recursive: true, force: true });
	}
});
