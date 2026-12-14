import { defineRoles } from "@expressots/core/next";

/** The roles of this application. Roles.require("admni") does not compile. */
export const Roles = defineRoles(["admin", "member"] as const);
