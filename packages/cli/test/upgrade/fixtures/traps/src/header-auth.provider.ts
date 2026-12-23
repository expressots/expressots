import type { AuthProvider } from "@expressots/adapter-express";
import { AppError, type Principal, provide } from "@expressots/core";

interface Account {
    id: string;
    roles: Array<string>;
    isSuspended: boolean;
    isLocked: boolean;
}

@provide(HeaderAuthProvider)
export class HeaderAuthProvider implements AuthProvider {
    async getUser(req: { headers: Record<string, unknown> }): Promise<Principal<Account>> {
        const id = String(req.headers["x-user"] ?? "");
        if (id === "mallory") throw new AppError("Banned", 401);
        const details = {
            id,
            roles: id === "admin" || id === "eve" ? ["admin"] : [],
            isSuspended: id === "eve",
            isLocked: id === "sue",
        };
        return {
            details,
            isAuthenticated: async () => id !== "" && !details.isLocked,
            isInRole: async (role) => !details.isSuspended && details.roles.includes(role),
            isResourceOwner: async () => false,
        };
    }
}
