// src/platform/browser/utf8.ts
function utf8ByteLength(str) {
	let length = 0;
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i);
		if (code < 128) length++;
		else if (code < 2048) length += 2;
		else if (code >= 55296 && code <= 56319 && str.charCodeAt(i + 1) >= 56320 && str.charCodeAt(i + 1) <= 57343) {
			length += 4;
			i++;
		} else length += 3;
	}
	return length;
}
exports.utf8ByteLength = utf8ByteLength;

//# sourceMappingURL=utf8.cjs.map