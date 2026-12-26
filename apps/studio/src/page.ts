/** Whether a value is a port a server can be reached on. */
export function isPort(value: unknown): value is number {
  return (
    Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 65535
  );
}

/**
 * Studio's page, with the port of the agent written into it. The page reads
 * it in `ui/lib/agent-url.ts`.
 *
 * @throws When it is not a port: nothing else may get into the page.
 */
export function withAgentPort(html: string, port: number): string {
  if (!isPort(port)) throw new RangeError("The agent's port is not a port.");
  return html.replace(
    "</head>",
    `<meta name="expressots-agent-port" content="${port}" />\n  </head>`,
  );
}
