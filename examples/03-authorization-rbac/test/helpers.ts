import { randomBytes } from "node:crypto";
import * as jwt from "jsonwebtoken";
import { UserDetails } from "../src/auth/app-principal";

/** A new secret for each run; the specs pass it to createTestApp(). */
export const TEST_JWT_SECRET = randomBytes(48).toString("base64");

export function signTestToken(
    details: Partial<UserDetails> & { id: string },
): string {
    const payload: UserDetails = {
        id: details.id,
        email: details.email ?? "test@expressots.dev",
        roles: details.roles ?? ["user"],
        permissions: details.permissions ?? ["profile:read"],
    };

    return jwt.sign(payload, TEST_JWT_SECRET, { expiresIn: "15m" });
}
