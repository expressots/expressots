import { provideSingleton } from "@expressots/core/next";

/** Calls and time per route, kept in memory, once per application. */
@provideSingleton()
export class MetricsProvider {
    private readonly routes = new Map<
        string,
        { calls: number; totalMs: number }
    >();

    record(route: string, ms: number): void {
        const entry = this.routes.get(route) ?? { calls: 0, totalMs: 0 };
        entry.calls++;
        entry.totalMs += ms;
        this.routes.set(route, entry);
    }

    report(): Array<{ route: string; calls: number; averageMs: number }> {
        return [...this.routes].map(([route, { calls, totalMs }]) => ({
            route,
            calls,
            averageMs: Math.round((totalMs / calls) * 1000) / 1000,
        }));
    }
}
