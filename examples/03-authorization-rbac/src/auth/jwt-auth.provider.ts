import type { AuthProvider } from "@expressots/adapter-express";
import { inject, provide } from "@expressots/core";
import type { NextFunction, Request, Response } from "express";
import * as jwt from "jsonwebtoken";
import { AppPrincipal, UserDetails } from "./app-principal";
import { JWT_SECRET } from "./jwt-secret";

const ANONYMOUS = new AppPrincipal({
    id: "",
    email: "",
    roles: [],
    permissions: [],
});

@provide(JwtAuthProvider)
export class JwtAuthProvider implements AuthProvider {
    @inject(JWT_SECRET) private readonly secret: string;

    async getUser(req: Request, _res: Response, _next: NextFunction) {
        const header = req.headers.authorization;
        if (!header?.startsWith("Bearer ")) {
            return ANONYMOUS;
        }

        try {
            // Refuses a token made for something else, or that names no audience.
            const payload = jwt.verify(header.slice(7), this.secret, {
                algorithms: ["HS256"],
                audience: "access",
            }) as UserDetails;
            return new AppPrincipal(payload);
        } catch {
            return ANONYMOUS;
        }
    }
}
