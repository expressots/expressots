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

/** The options `cookie()` of v5 has as Express has them. */
const SAME = new Set(["httpOnly", "secure", "path", "domain", "partitioned"]);

/** The `new Response()` that keeps what the handler sends, or nothing if the value says it all. */
export function asResponse(
	p: Project,
	parameter: TS.ParameterDeclaration,
	member: TS.MethodDeclaration,
	/** `POST`, and the status `@Http()` gives. */
	method: string,
	http?: number,
): string | undefined {
	const { ts, checker } = p;
	if (!member.body || !ts.isIdentifier(parameter.name)) return undefined;
	const response = parameter.name.text;
	const headers = new Map<string, string>();
	const cookies: Array<string> = [];
	let status: string | undefined;
	let body = "body";
	let isFound = false;
	/** The body is a value to send as JSON. */
	let isJson = false;
	/** Whether the handler sends a body itself, or ends without one. */
	let isSent = false;
	let isRedirect = false;
	const notes = new Set<string>();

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

	/** What Express makes of a value that is sent, or returned. */
	const send = (value: TS.Expression, other: string): void => {
		body = text(value, other);
		const type = checker.getTypeAtLocation(value);
		const parts = type.isUnion() ? type.types : [type];
		const isEvery = (test: (one: TS.Type) => boolean): boolean =>
			parts.every(test);
		isJson = false;
		if (isEvery(({ flags }) => (flags & ts.TypeFlags.StringLike) !== 0)) {
			// What Express makes of a text no type is set for.
			if (!headers.has("content-type"))
				headers.set("content-type", '"text/html; charset=utf-8"');
		} else if (
			isEvery((one) => one.getProperty("BYTES_PER_ELEMENT") !== undefined)
		) {
			if (!headers.has("content-type"))
				headers.set("content-type", '"application/octet-stream"');
		} else isJson = true;
	};

	/** Express's `cookie()` as v5's, which counts seconds and has other defaults. */
	const cookie = (
		name: TS.Expression | undefined,
		value: string,
		given: TS.Expression | undefined,
		isCleared = false,
	): void => {
		const options: Array<string> = [];
		const add = (from: TS.Expression): void => {
			const written = p.valueOf(from);
			if (!ts.isObjectLiteralExpression(written)) {
				options.push(`...${text(from, "options")}`);
				notes.add(
					"of those options v5 counts maxAge in seconds, and has no expires, signed or encode",
				);
				return;
			}
			for (const one of written.properties)
				if (ts.isSpreadAssignment(one)) add(one.expression);
				else option(one);
		};
		const option = (one: TS.ObjectLiteralElementLike): void => {
			const key = one.name!.getText().replace(/^["']|["']$/g, "");
			const own = ts.isPropertyAssignment(one)
				? one.initializer
				: undefined;
			const said = own ? text(own, "…") : key;
			const known = own && p.literal(own);
			if (SAME.has(key))
				options.push(
					!own
						? key
						: // A dot before it says nothing any more, and v5 refuses it.
							`${key}: ${key === "domain" && typeof known === "string" ? JSON.stringify(known.replace(/^\./, "")) : said}`,
				);
			else if (key === "sameSite") {
				if (known === false)
					notes.add("v5 has no cookie without SameSite: choose one");
				else
					options.push(
						`sameSite: ${known === true ? '"strict"' : typeof known === "string" ? JSON.stringify(known.toLowerCase()) : said}`,
					);
			} else if (key === "maxAge" || key === "expires") {
				if (isCleared) return;
				options.push(
					`maxAge: ${
						key === "expires"
							? `Math.floor((Number(${said}) - Date.now()) / 1000)`
							: typeof known === "number"
								? Math.floor(known / 1000)
								: `Math.floor((${said}) / 1000)`
					}`,
				);
				notes.add("v5 counts maxAge in seconds");
			} else
				notes.add(
					`cookie() has no ${key}: do that to the value yourself`,
				);
		};
		if (given) add(given);
		if (isCleared) options.push("maxAge: 0");
		cookies.push(
			`cookie(${text(name, '"name"')}, ${value}${options.length > 0 ? `, { ${options.join(", ")} }` : ""})`,
		);
	};
	/** A cookie's value is text in v5; Express makes text of it. */
	const cookieValue = (value: TS.Expression | undefined): string => {
		const said = text(value, "value");
		if (!value) return said;
		const { flags } = checker.getTypeAtLocation(value);
		if (flags & (ts.TypeFlags.StringLike | ts.TypeFlags.Any)) return said;
		return flags & ts.TypeFlags.Object
			? `"j:" + JSON.stringify(${said})`
			: `String(${said})`;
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
				isSent = true;
				body = `await readFile(${text(first, "path")})`;
				return file(second ?? first);
			case "sendFile":
				isSent = true;
				body = `await readFile(${text(first, "path")})`;
				return type(literal(first), true);
			case "cookie":
				return cookie(first, cookieValue(second), args[2]);
			case "clearCookie":
				return cookie(first, '""', second, true);
			case "location":
				headers.set("location", text(first, "url"));
				return;
			case "redirect":
				isSent = isRedirect = true;
				body = "null";
				status = second ? text(first, "302") : "302";
				headers.set("location", text(second ?? first, "url"));
				return;
			case "status":
				status = text(first, "status");
				return;
			case "send":
			case "end":
			case "json":
				isSent = true;
				if (!first) body = "null";
				else if (name === "send") send(first, "body");
				else {
					body = text(first, name === "json" ? "value" : "body");
					isJson = name === "json";
				}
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

	// v4 sends what the handler returns, with the status of the route.
	if (!isSent) {
		const returned: Array<TS.Expression> = [];
		p.walk(member.body, (node) => {
			if (ts.isFunctionLike(node)) return false;
			if (
				ts.isReturnStatement(node) &&
				node.expression &&
				!isResponse(node.expression) &&
				!(
					checker.getTypeAtLocation(node.expression).flags &
					(ts.TypeFlags.Void | ts.TypeFlags.Undefined)
				)
			)
				returned.push(node.expression);
			return true;
		});
		if (returned.length > 0) {
			send(returned[0], "value");
			if (returned.length > 1) body = "value";
		} else body = "null";
	}
	status ??=
		http !== undefined
			? String(http)
			: method === "POST"
				? "201"
				: method === "GET"
					? undefined
					: "204";
	// v4 drops the body there, and a Response refuses one.
	if (status === "204") {
		body = "null";
		isJson = false;
		headers.delete("content-type");
	}

	const all = [
		...headers,
		...cookies.map((one) => ["set-cookie", one] as const),
	];
	// An object has one value for a name, and each cookie is a header.
	const written =
		cookies.length > 1
			? `[${all.map(([name, value]) => `["${name}", ${value}]`).join(", ")}]`
			: `{ ${all
					.map(([name, value]) =>
						/^\w+$/.test(name)
							? `${name}: ${value}`
							: `"${name}": ${value}`,
					)
					.join(", ")} }`;
	const options = [
		...(status ? [`status: ${status}`] : []),
		...(all.length > 0 ? [`headers: ${written}`] : []),
	];
	const init = options.length > 0 ? `, { ${options.join(", ")} }` : "";
	const imports = [
		body.includes("readFile(") && 'readFile of "node:fs/promises"',
		cookies.length > 0 &&
			'cookie of "@expressots/core/next" (it adds HttpOnly, Secure and SameSite=Lax, each an option)',
	].filter(Boolean);
	const said = [
		...notes,
		isRedirect &&
			"v4 sent a line of text with a redirect, and this has no body",
	]
		.filter((note): note is string => Boolean(note))
		.map((note) => ` ${note[0].toUpperCase()}${note.slice(1)}.`)
		.join("");
	return `Return what it sends with its headers, which a value alone would lose: return ${isJson ? "Response.json" : "new Response"}(${body}${init})${imports.length > 0 ? `, with ${imports.join(" and ")}` : ""}.${said} Only v5 sends a Response as it is: run upgrade --write before you start the application again.`;
}
