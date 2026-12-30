import { failure } from "../failure.js";

/**
 * What `serve()` rejects with when it cannot listen: EXP4001 for a port that
 * is taken, EXP4006 for a `hostname` that no address is found for or that is
 * another machine's, and any other error as it is.
 */
export function listenError(error: unknown, port: number, hostname?: string): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  // The second is what a machine without a name server says of every name.
  const unknown = code === "ENOTFOUND" || code === "EAI_AGAIN";
  if (unknown || code === "EADDRNOTAVAIL") {
    return failure(
      `serve({ hostname: ${JSON.stringify(hostname)} })`,
      `cannot listen: ${unknown ? "no address was found for that name" : "that address is not one of this machine"} (${code})`,
      "hostname is an address of this machine, or a name that leads to one, and no URL.",
      'Give "127.0.0.1" to be reached from this machine alone, or leave hostname out to listen on every address.',
    );
  }
  if (code !== "EADDRINUSE") return error;
  return failure(
    `serve({ port: ${port} })`,
    `cannot listen${hostname ? ` on ${hostname}` : ""}: port ${port} is in use by another process`,
    "two processes cannot listen on one port: often it is this application, started before.",
    "Stop that process, or start on another port: PORT=<n>, where the application passes it to serve(app, { port }).",
    "EXP4001",
  );
}
