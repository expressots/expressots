import type { Guard } from "@expressots/core/next";

/**
 * List it in a route's `guards`, or in createApp()'s. `false` refuses the
 * request: 401 without a caller, 403 with one.
 */
export const {{guardName}}: Guard = {
    name: "{{guardName}}",
    check(context) {
        return context.principal !== undefined;
    },
};
