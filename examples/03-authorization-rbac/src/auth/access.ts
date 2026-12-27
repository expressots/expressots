import { defineRoles, type Guard } from "@expressots/core";
import type { Account } from "./jwt.authenticator";

/** The roles of this application. Roles.require("admni") does not compile. */
export const Roles = defineRoles(["admin", "user"] as const);

export type Permission = "documents:read" | "profile:read";

/** A guard for callers who hold the permission, whatever their role. */
export const requirePermission = (permission: Permission): Guard<Account> => ({
    name: `requirePermission(${permission})`,
    check: ({ principal }) =>
        principal?.details.permissions.includes(permission) === true,
});
