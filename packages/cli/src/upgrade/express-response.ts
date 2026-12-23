/**
 * What a handler sends through Express's response besides its value. The
 * finding on `@response()` says how to keep it: "return the value" alone would
 * lose a content type, a file's name, a cookie or a redirect.
 */

import type TS from "typescript";
import type { Project } from "./project";

/** What Express makes of a short type, or of a file's extension, for the common ones. */
const TYPES: Readonly<Record<string, string>> = {
	csv: "text/csv",
	html: "text/html",
	json: "application/json",
	pdf: "application/pdf",
	txt: "text/plain",
	text: "text/plain",
	xml: "application/xml",
	zip: "application/zip",
};
/** Of Express's response, what a returned value alone does not have. */
const BESIDES = new Set(
	"set setHeader header append writeHead type contentType attachment download sendFile cookie clearCookie redirect location".split(
		" ",
	),
);
const SHOWN = 60;

/** The `new Response()` that keeps what the handler sends, or nothing if the value says it all. */
export function asResponse(
	p: Project,
	parameter: TS.ParameterDeclaration,
	member: TS.MethodDeclaration,
): string | undefined {
	const { ts } = p;
	if (!member.body || !ts.isIdentifier(parameter.name)) return undefined;
	const response = parameter.name.text;
	const headers = new Map<string, string>();
	const cookies: Array<string> = [];
	let status: string | undefined;
	let body = "body";
	let isFound = false;

	const text = (node: TS.Expression | undefined, other: string): string => {
		const written = node?.getText();
		return written && written.length <= SHOWN && !written.includes("\n")
			? written
			: other;
	};
	const literal = (node: TS.Expression | undefined): string | undefined => {
		const value = p.literal(node);
		return typeof value === "string" ? value : undefined;
	};
	/** `"csv"`, `"text/csv"`, or the name of a file. */
	const type = (value: string | undefined, isFile = false): void => {
		if (value === undefined) return;
		const full =
			!isFile && value.includes("/")
				? value
				: TYPES[value.split(".").pop()!.toLowerCase()];
		// Express adds the charset to text; a Response is sent as written.
		if (full)
			headers.set(
				"content-type",
				JSON.stringify(
					full.startsWith("text/") && !full.includes("charset")
						? `${full}; charset=utf-8`
						: full,
				),
			);
	};
	const set = (name: string, value: TS.Expression | undefined): void => {
		const key = name.toLowerCase();
		if (key === "content-type" && literal(value) !== undefined)
			type(literal(value));
		else headers.set(key, text(value, '"…"'));
	};
	const file = (name: TS.Expression | undefined): void => {
		const written = literal(name);
		headers.set(
			"content-disposition",
			written === undefined
				? name
					? `\`attachment; filename="\${${text(name, "name")}}"\``
					: '"attachment"'
				: `'attachment; filename="${written.split("/").pop()}"'`,
		);
		if (!headers.has("content-type")) type(written, true);
	};

	const read = (name: string, args: ReadonlyArray<TS.Expression>): void => {
		const [first, second] = args;
		if (BESIDES.has(name)) isFound = true;
		switch (name) {
			case "set":
			case "setHeader":
			case "header":
			case "append": {
				const key = literal(first);
				if (key !== undefined) set(key, second);
				else if (first && ts.isObjectLiteralExpression(first))
					for (const one of first.properties)
						if (ts.isPropertyAssignment(one))
							set(
								one.name.getText().replace(/^["']|["']$/g, ""),
								one.initializer,
							);
				return;
			}
			case "type":
			case "contentType":
				return type(literal(first));
			case "attachment":
				return file(first);
			case "download":
				body = `await readFile(${text(first, "path")})`;
				return file(second ?? first);
			case "sendFile":
				body = `await readFile(${text(first, "path")})`;
				return type(literal(first), true);
			case "cookie":
				cookies.push(
					`cookie(${text(first, '"name"')}, ${text(second, "value")})`,
				);
				return;
			case "clearCookie":
				cookies.push(
					`cookie(${text(first, '"name"')}, "", { maxAge: 0 })`,
				);
				return;
			case "location":
				headers.set("location", text(first, "url"));
				return;
			case "redirect":
				body = "null";
				status = second ? text(first, "302") : "302";
				headers.set("location", text(second ?? first, "url"));
				return;
			case "status":
				status = text(first, "status");
				return;
			case "send":
			case "end":
				if (!first) return;
				body = text(first, "body");
				// What Express makes of a text no type is set for.
				if (
					name === "send" &&
					!headers.has("content-type") &&
					p.checker.getTypeAtLocation(first).flags &
						ts.TypeFlags.StringLike
				)
					type("html");
				return;
			case "json":
				if (first) body = `JSON.stringify(${text(first, "value")})`;
				if (!headers.has("content-type")) type("json");
		}
	};

	/** `response`, or a chain on it: `response.status(201).type("csv")`. */
	const isResponse = (node: TS.Expression): boolean => {
		for (let at = p.unwrap(node); ;) {
			if (ts.isIdentifier(at)) return at.text === response;
			if (!ts.isCallExpression(at)) return false;
			const callee = p.unwrap(at.expression);
			if (!ts.isPropertyAccessExpression(callee)) return false;
			at = p.unwrap(callee.expression);
		}
	};
	// In the order they run: the calls of a chain from its start.
	const visit = (node: TS.Node): void => {
		ts.forEachChild(node, visit);
		if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			isResponse(node.expression.expression)
		)
			read(node.expression.name.text, node.arguments);
	};
	visit(member.body);
	if (!isFound) return undefined;

	const all = [
		...headers,
		...cookies.map((one) => ["set-cookie", one] as const),
	];
	// An object has one value for a name, and each cookie is a header.
	const written =
		cookies.length > 1
			? `[${all.map(([name, value]) => `["${name}", ${value}]`).join(", ")}]`
			: `{ ${
					all
						.map(([name, value]) =>
							/^\w+$/.test(name)
								? `${name}: ${value}`
								: `"${name}": ${value}`,
						)
						.join(", ") || '"name": "value"'
				} }`;
	const options = [
		...(status ? [`status: ${status}`] : []),
		`headers: ${written}`,
	];
	const imports = [
		body.includes("readFile(") && 'readFile of "node:fs/promises"',
		cookies.length > 0 &&
			'cookie of "@expressots/core/next" (it adds HttpOnly, Secure and SameSite=Lax, each an option)',
	].filter(Boolean);
	return `Return what it sends with its headers, which a value alone would lose: return new Response(${body}, { ${options.join(", ")} })${imports.length > 0 ? `, with ${imports.join(" and ")}` : ""}. Only v5 sends a Response as it is, so do this last, with upgrade --write right after it.`;
}
