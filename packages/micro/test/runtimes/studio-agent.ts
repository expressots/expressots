/** What `@expressots/studio-agent` is on Deno here: what fallback.spec.ts gave jest.mock(). */
type Mocks = Map<string, () => { StudioAgent: unknown }>;

const { jestMocks } = globalThis as unknown as { jestMocks: Mocks };
export const StudioAgent = jestMocks.get("@expressots/studio-agent")?.().StudioAgent;
