/**
 * @example Service for Several Tenants
 * @description One instance for all tenants, with the tenant's id as an argument
 * @runnable true
 */

import { provideSingleton } from "../../scope-binding.js";

interface TenantSettings {
  theme: string;
}

// A custom scope, as in @provideInScope(X, "tenant"), would have one instance
// for the whole application too and keep no tenants apart, so it refuses the
// start (EXP4013). What belongs to one
// tenant is looked up by its id in each call, and is never kept in a field
// such as `currentTenant`.
@provideSingleton(TenantSettingsService)
class TenantSettingsService {
  private readonly settings = new Map<string, TenantSettings>([
    ["acme", { theme: "dark" }],
    ["globex", { theme: "light" }],
  ]);

  find(tenantId: string): TenantSettings | undefined {
    return this.settings.get(tenantId);
  }
}

/**
 * Example usage
 */
function runExample() {
  const service = new TenantSettingsService();
  console.log("📘 Example: Service for Several Tenants");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("acme:", service.find("acme"));
  console.log("globex:", service.find("globex"));
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

if (require.main === module) {
  runExample();
}

export { runExample, TenantSettingsService };
