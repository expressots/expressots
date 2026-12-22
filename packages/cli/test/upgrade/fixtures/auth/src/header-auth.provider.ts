import type { AuthProvider } from "@expressots/adapter-express";
import { type Principal, provide } from "@expressots/core";

const principalOf = (id: string): Principal<{ id: string }> => ({
    details: { id },
    isAuthenticated: async () => id !== "",
    isInRole: async (role) => role === "admin" && id === "admin",
    isResourceOwner: async (resource) => resource === id,
});

@provide(HeaderAuthProvider)
export class HeaderAuthProvider implements AuthProvider {
    // An anonymous caller gets a principal here: v5 would take it for a signed-in one.
    async getUser(req: { headers: Record<string, unknown> }) {
        return principalOf(String(req.headers["x-user"] ?? ""));
    }
}
