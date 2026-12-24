import "reflect-metadata";
import { AppContainer, createTestApp, CreateModule, inject, injectable, Interceptor, LoggingInterceptor, PerformanceInterceptor, TimeoutInterceptor, UseGuards, UseInterceptors, whenInterceptor, pipeInterceptors, combineInterceptors, Logger, type IGuard } from "@expressots/core";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import { setupInterceptorsForExpress } from "./express-utils/setup-interceptors";
const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let steps: string[] = [];
const mk = (n: string) => { steps.push(n); };
@Interceptor({ priority: 1 }) @injectable()
class First { async intercept(_c: any, n: any) { mk("first"); return n.handle(); } }
@Interceptor({ priority: 2 }) @injectable()
class Second { async intercept(_c: any, n: any) { mk("second"); return n.handle(); } }
@injectable() class Dep { x() { return 1; } }
@injectable() class Needs { constructor(@inject(Dep) private d: Dep) {} async intercept(_c: any, n: any) { this.d.x(); return n.handle(); } }
const guard = { canActivate: async () => { await later(10); return true; } } as unknown as IGuard;
@injectable() class R {
  @UseInterceptors(LoggingInterceptor) @Get("/log") log() { return { ok: 1 }; }
  @UseInterceptors(PerformanceInterceptor) @Get("/perf") perf() { return { ok: 1 }; }
  @UseInterceptors(TimeoutInterceptor) @Get("/timeout") async timeout() { await later(150); return { ok: 1 }; }
  @UseInterceptors(Needs) @Get("/needs") needs() { return { ok: 1 }; }
  @UseInterceptors(Second, First) @Get("/order") order() { return { ok: 1 }; }
  @UseInterceptors(pipeInterceptors(Second, First)) @Get("/pipe") pipe() { return { ok: 1 }; }
  @UseInterceptors(combineInterceptors(Second, First)) @Get("/combine") combine() { return { ok: 1 }; }
}
@controller("/open") class Open extends R {}
@UseGuards(guard) @controller("/guarded") class Guarded extends R {}
@injectable() class NoUser { async getUser() { return { details: null, isAuthenticated: async () => false, isInRole: async () => false, isResourceOwner: async () => false }; } }
const make = (opts?: any) => class App extends AppExpress {
  modules: AppContainer = this.configContainer([CreateModule([Open, Guarded])], { controllers: "listed" });
  async configureServices() {
    setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, NoUser as any);
    if (opts) setupInterceptorsForExpress(this.modules.Container, opts);
  }
};
it.each([["none", undefined], ["empty", {}], ["timeout", { builtIn: { timeout: { defaultTimeout: 20 } } }], ["custom", { customInterceptors: [First, Second, Needs] }], ["noauto", { autoDiscover: false, customInterceptors: [First, Second, Needs] }]])("%s", async (name, opts) => {
  const out: string[] = [];
  for (const l of ["warn", "error"] as const) jest.spyOn(Logger.prototype, l).mockImplementation((...[m]: any[]) => { out.push(l + ": " + String(m).slice(0, 160)); });
  const app = await createTestApp(make(opts) as any, { autoCleanup: false });
  for (const c of ["open", "guarded"]) for (const p of ["log", "perf", "timeout", "needs", "order", "pipe", "combine"]) {
    steps = [];
    const r = await fetch(`${app.baseUrl}/${c}/${p}`);
    out.push(`${c}/${p} ${r.status} ${(await r.text()).slice(0, 60)} ${steps}`);
    await later(20);
  }
  await app.cleanup();
  require("fs").appendFileSync("/tmp/w/repro.txt", `\n== ${name}\n${out.join("\n")}\n`);
});
