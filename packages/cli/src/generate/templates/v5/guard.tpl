import type { Guard } from "{{{core}}}";

/**
 * List it in a route's `guards`, or in createApp()'s. `false` refuses the
 * request: 401 without a caller, 403 with one.
 */
export const {{guardName}}: Guard = {
    name: "{{guardName}}",
    check(context) {
        // TODO: it refuses all. Return true for who may pass, as in
        // context.principal?.isInRole("admin") === true.
        return false;
    },
};
