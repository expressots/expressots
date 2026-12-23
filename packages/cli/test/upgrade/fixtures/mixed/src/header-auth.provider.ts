import type { AuthProvider } from "@expressots/adapter-express";
import { type Principal, provide } from "@expressots/core";

export interface Account {
    id: string;
}

@provide(HeaderAuthProvider)
export class HeaderAuthProvider implements AuthProvider {
    async getUser(req: { headers: Record<string, unknown> }): Promise<Principal<Account>> {
        const id = String(req.headers["x-user"] ?? "");
        return {
            details: { id },
            isAuthenticated: async () => id !== "",
            isInRole: async (role) => role === "admin" && id === "admin",
            isResourceOwner: async (resource) => resource === id,
        };
    }
}
