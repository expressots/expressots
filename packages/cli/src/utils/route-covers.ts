/** Which requests two routes share: for `generate` and `upgrade`. */

const NAME = /:[a-z_$][\w$]*/g;

/**
 * Whether every path of `other` is one `path` answers: `/users/:id` covers
 * `/users/export`. As `createApp()` decides it for EXP1009.
 */
export function covers(path: string, other: string): boolean {
	const parts = path.toLowerCase().split("/").filter(Boolean);
	const others = other.toLowerCase().split("/").filter(Boolean);
	for (const [index, part] of parts.entries()) {
		if (part.startsWith("*")) return others.length > index;
		const against = others[index];
		if (against === undefined || against.startsWith("*")) return false;
		if (part === against) continue;
		if (!part.includes(":")) return false;
		// `:id` matches any one segment; `v:id` what starts with `v`.
		const pattern = part
			.split(NAME)
			.map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
			.join("[^/]+");
		// The other's parameter can be one character: `:a:b` needs two.
		if (!new RegExp(`^${pattern}$`).test(against.replace(NAME, " ")))
			return false;
	}
	return parts.length === others.length;
}
