import type { AuthProvider } from "@expressots/adapter-express";
import { type Principal, provide } from "@expressots/core";

interface Account {
    id: string;
    roles: Array<string>;
    isSuspended: boolean;
}

@provide(HeaderAuthProvider)
export class HeaderAuthProvider implements AuthProvider {
    async getUser(req: { headers: Record<string, unknown> }): Promise<Principal<Account>> {
        const id = String(req.headers["x-user"] ?? "");
        const details = { id, roles: id === "admin" || id === "eve" ? ["admin"] : [], isSuspended: id === "eve" };
        return {
            details,
            isAuthenticated: async () => id !== "",
            isInRole: async (role) => !details.isSuspended && details.roles.includes(role),
            isResourceOwner: async () => false,
        };
    }
}
