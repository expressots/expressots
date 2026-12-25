// src/common/hex-to-binary.ts
const HEX_VALUES = /* @__PURE__ */ new Uint8Array(128);
for (let i = 0; i < 10; i++) HEX_VALUES[48 + i] = i;
for (let i = 0; i < 6; i++) {
	HEX_VALUES[65 + i] = 10 + i;
	HEX_VALUES[97 + i] = 10 + i;
}
/**
* Decodes the first `byteLength` bytes of a hex string into `buf` at
* `offset`, so a serializer can decode straight into its output buffer.
*/
function writeHexToBinary(hexStr, byteLength, buf, offset) {
	for (let i = 0; i < byteLength; i++) {
		const hi = HEX_VALUES[hexStr.charCodeAt(2 * i) & 127];
		const lo = HEX_VALUES[hexStr.charCodeAt(2 * i + 1) & 127];
		buf[offset + i] = hi << 4 | lo;
	}
}
exports.writeHexToBinary = writeHexToBinary;

//# sourceMappingURL=hex-to-binary.cjs.map