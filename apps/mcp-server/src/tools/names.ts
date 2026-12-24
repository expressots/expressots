/**
 * Names in generated code
 */

/** `user-profile`, `user profile` and `userProfile` are `UserProfile`. */
export function toPascalCase(str: string): string {
  const name = str
    .trim()
    .replace(/[-_\s]+(.)/g, (_, c: string) => c.toUpperCase())
    .replace(/^(.)/, (_, c: string) => c.toUpperCase());
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) {
    throw new Error(
      `"${str}" cannot name a class. Use letters and digits, starting with a letter: "OrderItem" or "order-item".`,
    );
  }
  return name;
}

export function toCamelCase(str: string): string {
  const pascal = toPascalCase(str);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export function toKebabCase(str: string): string {
  return str
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[-_\s]+/g, '-')
    .toLowerCase();
}

/** The prefix `setGlobalRoutePrefix()` gives in the application template. */
export const TEST_PREFIX = `// setGlobalRoutePrefix() in src/app.ts puts this before every route.
const PREFIX = "/api";`;
