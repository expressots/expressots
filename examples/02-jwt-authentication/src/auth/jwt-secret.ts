/** Injection token for the signing secret, bound once in src/app.ts. */
export const JWT_SECRET = Symbol.for("JWT_SECRET");

/** Reads the signing secret at start, so a missing one stops the application. */
export function readJwtSecret(): string {
    const secret = process.env.JWT_SECRET ?? "";
    if (Buffer.byteLength(secret) < 32) {
        throw new Error(
            "Set JWT_SECRET to a random value of at least 32 bytes, e.g. `openssl rand -base64 48`",
        );
    }
    return secret;
}
