/** The port of an agent that was not told another one. */
export const DEFAULT_AGENT_PORT = 3334;

/**
 * The port of the agent that this page belongs to. The server that serves the
 * page writes it into the page (`withAgentPort()` in `src/page.ts`); the
 * development server of Vite does not.
 */
export function servedAgentPort(
  page: Pick<Document, 'querySelector'> | undefined = globalThis.document,
): number {
  const text = page
    ?.querySelector('meta[name="expressots-agent-port"]')
    ?.getAttribute('content');
  const port = text && /^\d{1,5}$/.test(text) ? Number(text) : 0;
  return port >= 1 && port <= 65535 ? port : DEFAULT_AGENT_PORT;
}

/** `ws://localhost:3334`, up to the path or the `?token=`. */
const ON_THIS_MACHINE =
  /^((?:(?:ws|http):\/\/)?(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]))(?::\d+)?(?=[/?#]|$)/i;

/**
 * The agent URL to use, given the one in the settings and the port that was
 * served when it was stored there.
 *
 * Every change of a setting stores the URL too, so a stored one need not be a
 * choice. While Studio is started with the same port it is used as it is;
 * with another port, a URL of this machine gets that port and keeps the rest,
 * such as its token. A URL of another machine always stays.
 */
export function agentUrlFor(
  stored: string,
  storedWithPort: number,
  port: number,
): string {
  if (storedWithPort === port) return stored;
  return stored.trim().replace(ON_THIS_MACHINE, `$1:${port}`);
}
