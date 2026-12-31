/**
 * Read the body of an answer whole. The request is aborted, with the error of
 * a timeout before the headers, when nothing arrives for `timeout` ms. A long
 * body that keeps coming is read to its end.
 */
export async function readBody(
  response: Response,
  controller: AbortController,
  timeout: number,
): Promise<Buffer> {
  const chunks: Array<Uint8Array> = [];
  const reader = response.body?.getReader();
  while (reader) {
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    try {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    } finally {
      clearTimeout(timeoutId);
    }
  }
  return Buffer.concat(chunks);
}
