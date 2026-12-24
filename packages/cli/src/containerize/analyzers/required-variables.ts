import {
	optionOf,
	partsAt,
	readSource,
	textOf,
	type SourceText,
} from "./source-reader";

/**
 * The environment variables that the application does not start without, as
 * its source names them. Nothing of the project runs, and no value is read.
 */
export interface RequiredVariables {
	names: Array<string>;
	/** What may name more, and is not written in the source as a list. */
	unread: Array<string>;
}

/** Schemas of a string that a variable without a value does not pass. */
const REQUIRED =
	/^\w+\.(coerce\.(number|bigint|date)|iso\.\w+|string|stringbool|number|int|bigint|boolean|date|enum|nativeEnum|literal|templateLiteral|url|httpUrl|hostname|email|uuid|uuidv[467]|guid|nanoid|cuid2?|ulid|xid|ksuid|jwt|ipv[46]|cidrv[46]|mac|base64|base64url|hex|hash|e164)$/;
/** What lets a variable be missing. */
const OPTIONAL =
	/^(optional|exactOptional|nullish|default|_default|prefault|catch)$/;
/** What may let it be missing, or take that back. */
const UNSURE = /^(or|unwrap|nonoptional|removeDefault|apply)$/;
/** What changes nothing about the fields of an object. */
const KEEPS_FIELDS =
	/^(strict|strip|loose|passthrough|catchall|refine|superRefine|check|describe|meta|brand|readonly|transform|pipe)$/;

/** A name with nothing after it that makes it part of an expression. */
const NAME_ALONE = /^\s*([A-Za-z_]\w*)(?!\w|\s*[.(?&|+[]|[^\S\n]+\w)/;

/** Where a name is looked up. */
interface Scope {
	source: Array<SourceText>;
	/** What follows the `=` of each constant, one text for each of a name. */
	constants: Map<string, Array<string>>;
	/** The constants that are being read, which are not read again. */
	open: Array<string>;
}

function scopeOf(source: Array<SourceText>): Scope {
	const constants: Scope["constants"] = new Map();
	for (const { text } of source) {
		const found = text.matchAll(/\bconst\s+(\w+)\s*(?::[^=;]+)?=\s*/g);
		for (const { 0: start, 1: name, index } of found) {
			const value = text.slice(index! + start.length);
			constants.set(name, [...(constants.get(name) ?? []), value]);
		}
	}
	return { source, constants, open: [] };
}

/** Whether exactly one constant has that name, and is not being read. */
const isConstant = (name: string, { constants, open }: Scope): boolean =>
	constants.get(name)?.length === 1 && !open.includes(name);

/** An expression, or the one that the constant it names has. */
function resolve(
	expression: string,
	scope: Scope,
): { text: string; scope: Scope } | undefined {
	const name = NAME_ALONE.exec(expression)?.[1];
	if (!name) return { text: expression.trimStart(), scope };
	if (!isConstant(name, scope)) return undefined;
	return resolve(scope.constants.get(name)![0], {
		...scope,
		open: [...scope.open, name],
	});
}

/** The name of a part of the source, without a value that may be in it. */
const nameOf = (part: string): string => part.split(/[:(]/)[0].trim();

interface Call {
	name: string;
	parts: Array<string>;
}

/** The calls of a chain such as `z.string().min(32)`, if it is no more. */
function callsOf(chain: string): Array<Call> | undefined {
	const calls: Array<Call> = [];
	let rest = chain;
	do {
		const call = /^\s*\.?\s*(\w+(?:\s*\.\s*\w+)*)\s*\(/.exec(rest);
		if (!call) return undefined;
		const { parts, end } = partsAt(rest, call[0].length - 1);
		calls.push({ name: call[1].replace(/\s/g, ""), parts });
		rest = rest.slice(end);
	} while (/^\s*\./.test(rest));
	return calls;
}

/** Whether a field of a schema needs a value; `undefined` when unsure. */
function isRequired(schema: string, outer: Scope): boolean | undefined {
	const { text = "", scope = outer } = resolve(schema, outer) ?? {};
	const calls = callsOf(text);
	if (!calls) return undefined;
	const names = calls.map(({ name }) => name.split(".").at(-1)!);
	if (names.some((name) => UNSURE.test(name))) return undefined;
	if (names.some((name) => OPTIONAL.test(name))) return false;

	const [{ name, parts }] = calls;
	if (REQUIRED.test(name)) return true;
	if (names[0] === "pipe" && parts[0]) return isRequired(parts[0], scope);
	// `port.max(9000)`, where `port` is a constant.
	const [owner, ...method] = name.split(".");
	return method.length === 1 && isConstant(owner, scope)
		? isRequired(owner, scope)
		: undefined;
}

/** Whether each field needs a value; for one that is not read, `undefined`. */
type Fields = Map<string, boolean | undefined>;

/** The fields of an object that is written with `{ }`. */
function fieldsOf(shape: string, outer: Scope): Fields | undefined {
	const { text = "", scope = outer } = resolve(shape, outer) ?? {};
	if (!text.startsWith("{")) return undefined;
	const { parts } = partsAt(text, 0);
	if (parts.length === 0 && !/^\{\s*\}/.test(text)) return undefined;

	const fields: Fields = new Map();
	for (const part of parts) {
		const [, key, value] =
			/^["']?([A-Za-z_]\w*)["']?(?:\s*:\s*([\s\S]+))?$/.exec(part) ?? [];
		if (key) {
			fields.set(key, isRequired(value ?? key, scope));
			continue;
		}
		const [, spread = "", isSchema] =
			/^\.\.\.\s*(\w+)(\.shape)?$/.exec(part) ?? [];
		const more = isSchema
			? schemaFields(spread, scope)
			: fieldsOf(spread, scope);
		if (more) more.forEach((needed, name) => fields.set(name, needed));
		else fields.set(nameOf(part), undefined);
	}
	return fields;
}

/** The fields of a schema such as `z.object({ ... })`. */
function schemaFields(schema: string, outer: Scope): Fields | undefined {
	const { text = "", scope = outer } = resolve(schema, outer) ?? {};
	const calls = callsOf(text);
	if (!calls) return undefined;
	const [{ name, parts }, ...rest] = calls;
	const [owner, method, ...more] = name.split(".");
	if (!method || more.length > 0) return undefined;

	let fields: Fields | undefined;
	if (/^(object|looseObject|strictObject)$/.test(method)) {
		fields = fieldsOf(parts[0] ?? "", scope);
	} else if (isConstant(owner, scope)) {
		// `common.extend({ ... })`, where `common` is a constant.
		fields = schemaFields(owner, scope);
		rest.unshift({ name: method, parts });
	}
	for (const call of rest) {
		if (KEEPS_FIELDS.test(call.name)) continue;
		const added = /^(extend|safeExtend)$/.test(call.name)
			? fieldsOf(call.parts[0] ?? "", scope)
			: undefined;
		if (!fields || !added) return undefined;
		added.forEach((needed, key) => fields!.set(key, needed));
	}
	return fields;
}

/** The parts of each call of `name`, a function of @expressots/core. */
function callsTo(name: string, { source }: Scope) {
	return source
		.filter(({ text }) => text.includes("@expressots/core"))
		.flatMap(({ file, text }) =>
			[...text.matchAll(/(?<![\w.])(\w+)\s*(?:<[^()]*>)?\s*\(/g)]
				.filter((call) => call[1] === name)
				.map((call) => ({
					file,
					parts: partsAt(text, call.index! + call[0].length - 1)
						.parts,
				})),
		);
}

/** An option of an object; `null` when it is not sure whether it has it. */
function readOption(
	object: string | undefined,
	name: string,
	scope: Scope,
): string | null | undefined {
	if (!object?.startsWith("{")) return null;
	const value = optionOf(object, name);
	if (value) return resolve(value, scope)?.text ?? null;
	return partsAt(object, 0).parts.some((part) => part.startsWith("..."))
		? null
		: undefined;
}

/** `envFileConfig.required` of the options of `bootstrap()`, part by part. */
function requiredOption(
	options: string,
	scope: Scope,
): Array<string> | null | undefined {
	const config = readOption(
		resolve(options, scope)?.text,
		"envFileConfig",
		scope,
	);
	if (!config) return config as null | undefined;
	const required = readOption(config, "required", scope);
	if (!required) return required as null | undefined;
	return required.startsWith("[") ? partsAt(required, 0).parts : null;
}

/**
 * Find what `defineEnv()` of v5, and `envFileConfig.required` of v4's
 * `bootstrap()`, need in the project in `cwd`.
 */
export function findRequiredVariables(
	cwd: string = process.cwd(),
): RequiredVariables {
	const scope = scopeOf(readSource(cwd));
	const names = new Set<string>();
	const unread = new Set<string>();

	for (const { file, parts } of callsTo("defineEnv", scope)) {
		const [schema, from = "process.env"] = parts;
		if (!schema) continue;
		const fields =
			from === "process.env" ? schemaFields(schema, scope) : undefined;
		if (!fields) unread.add(`the schema of defineEnv() in ${file}`);
		fields?.forEach((needed, name) => {
			if (needed) names.add(name);
			else if (needed === undefined) unread.add(`${name} in ${file}`);
		});
	}

	for (const { file, parts } of callsTo("bootstrap", scope)) {
		if (!parts[1]) continue;
		const required = requiredOption(parts[1], scope);
		if (required === null)
			unread.add(`envFileConfig of bootstrap() in ${file}`);
		for (const part of required ?? []) {
			const name = textOf(part, scope.source);
			if (name && /^[A-Za-z_]\w*$/.test(name)) names.add(name);
			else unread.add(`${nameOf(part)} in ${file}`);
		}
	}
	return { names: [...names], unread: [...unread] };
}
