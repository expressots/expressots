/**
 * What `serve()` rejects with when it cannot listen: EXP4001 for a port that
 * is taken, and any other error as it is.
 *
 * It reads as core's `FrameworkError`, which cannot be imported here: see
 * `optionError()` in ../middleware/option-error.ts, which is part of what a
 * Worker loads and so does not carry this.
 */
export function listenError(error: unknown, port: number, hostname?: string): unknown {
  if ((error as { code?: unknown } | null)?.code !== "EADDRINUSE") return error;
  const code = "EXP4001";
  const requestedBy = `serve({ port: ${port} })`;
  const fix =
    "Stop that process, or start on another port: PORT=<n>, where the application passes it to serve(app, { port }).";
  return Object.assign(
    new Error(
      `Port ${port}${hostname ? ` on ${hostname}` : ""} is in use by another process.\n  Requested by: ${requestedBy}\n  Fix: ${fix}\n  Code: ${code}`,
    ),
    { name: "FrameworkError", code, details: { requestedBy, fix } },
  );
}
