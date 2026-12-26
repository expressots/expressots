/**
 * Whether a body still is in the coding its `Content-Encoding` names.
 * `fetch()` unpacks what it can and leaves the header, with the length of
 * what came, so an answer that is passed on would name a coding it is not in.
 */

import { brotliDecompressSync, constants, inflateRawSync, inflateSync } from "node:zlib";

const { bun, deno } = process.versions as Partial<Record<string, string>>;

/** What `fetch()` of this runtime unpacks in every version. Node does so for a list, too. */
const UNPACKED = new Set(deno ? ["gzip", "br"] : ["gzip", "x-gzip", "deflate", "br"]);

const codingsOf = (header: string): Array<string> =>
  header
    .toLowerCase()
    .split(",")
    .map((coding) => coding.trim());

/** Whether `fetch()` has unpacked an answer with this header. `false` leaves it to its bytes. */
export function unpackedByFetch(header: string): boolean {
  const codings = codingsOf(header);
  return (codings.length === 1 || !(bun || deno)) && codings.every((one) => UNPACKED.has(one));
}

/** Enough to tell, and little to unpack. */
const SAMPLE = 256;

/** Whether `unpack` takes the bytes for the beginning of what it reads. */
function begins(unpack: (sample: Uint8Array) => unknown, sample: Uint8Array): boolean {
  try {
    unpack(sample);
    return true;
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    // Anything else, such as more output than asked for, came after it had
    // begun. Deno says it for Brotli in the message alone.
    return !/Z_DATA_ERROR|ERROR_FORMAT/.test(`${code} ${message}`);
  }
}

/**
 * Whether a body that begins with `first` can be in the coding applied last.
 * `false` is certain. `true` is not: a few bytes of text pass for Brotli, and
 * nothing is known of a coding of the application's own.
 */
export function packed(header: string, first: Uint8Array): boolean {
  const coding = codingsOf(header).pop();
  const startsWith = (...bytes: Array<number>): boolean =>
    bytes.every((byte, at) => at >= first.length || first[at] === byte);
  const sample = first.subarray(0, SAMPLE);
  const maxOutputLength = 64 * 1024;
  switch (coding) {
    case "gzip":
    case "x-gzip":
      return startsWith(0x1f, 0x8b);
    case "zstd":
      return startsWith(0x28, 0xb5, 0x2f, 0xfd);
    case "deflate": {
      const options = { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength };
      return (
        begins((bytes) => inflateSync(bytes, options), sample) ||
        begins((bytes) => inflateRawSync(bytes, options), sample)
      );
    }
    case "br": {
      const options = { finishFlush: constants.BROTLI_OPERATION_FLUSH, maxOutputLength };
      return begins((bytes) => brotliDecompressSync(bytes, options), sample);
    }
    default:
      return true;
  }
}
