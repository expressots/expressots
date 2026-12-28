import { app } from "../src/app";

/** The application `browse()` calls: another one after a restart. */
let running = app;
const cookies = new Map<string, string>();

/** Call the application as a browser would, keeping its cookies. */
async function browse(url: string, init: RequestInit = {}): Promise<Response> {
    const response = await running.handler(
        new Request(new URL(url, "https://app.test"), {
            ...init,
            headers: {
                cookie: [...cookies].map((pair) => pair.join("=")).join("; "),
            },
        }),
    );
    for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
        if (cookie.includes("Max-Age=0;")) cookies.delete(name);
        else cookies.set(name, value);
    }
    return response;
}

const USER = "https://api.github.com/user";

/** What GitHub answers to the application's own requests. */
const GITHUB: Record<string, unknown> = {
    "https://github.com/login/oauth/access_token": { access_token: "t0ken" },
    "https://api.github.com/user/emails": [
        { email: "octocat@github.com", primary: true, verified: true },
    ],
};

beforeAll(() => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
        Response.json(GITHUB[String(url)]),
    );
});
beforeEach(() => {
    GITHUB[USER] = { id: 583231, login: "octocat" };
    cookies.clear();
    running = app;
});

/** Start the application again: no users, and a new rate limit. */
function restart(): void {
    jest.isolateModules(() => {
        running = (require("../src/app") as { app: typeof app }).app;
    });
}

/** Go to GitHub, and come back with a code. */
async function signIn(): Promise<Response> {
    const start = await browse("/api/auth/github?returnTo=/api/me");
    const github = new URL(start.headers.get("location")!);
    const state = github.searchParams.get("state");
    return browse(`/api/auth/github/callback?code=c0de&state=${state}`);
}

it("denies /me to a caller who has not signed in", async () => {
    expect((await browse("/api/me")).status).toBe(401);
    expect((await browse("/api")).status).toBe(200);
});

it("signs in, and knows the same user the next time", async () => {
    const back = await signIn();
    expect(back.headers.get("location")).toBe("https://app.test/api/me");
    const me = await browse("/api/me");
    expect(me.headers.get("cache-control")).toBe("no-store");
    const first = await me.json();
    expect(first).toEqual({
        userId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: "octocat",
    });
    await signIn();
    expect(await (await browse("/api/me")).json()).toEqual(first);
});

it("signs in a user whose name is too long for a cookie, or empty", async () => {
    GITHUB[USER] = { id: 1, name: "\u{1f600}".repeat(900) };
    await signIn();
    expect((await (await browse("/api/me")).json()).name).toHaveLength(100);
    GITHUB[USER] = { id: 2, name: "" };
    await signIn();
    expect((await (await browse("/api/me")).json()).name).toBe("Anonymous");
});

it("takes a cookie from before a restart for nobody", async () => {
    await signIn();
    const old = await (await browse("/api/me")).json();
    restart();
    // The first new user is not who the old cookie names, and it still is no caller.
    const before = [...cookies];
    cookies.clear();
    await signIn();
    expect((await (await browse("/api/me")).json()).userId).not.toBe(
        old.userId,
    );
    cookies.clear();
    for (const [name, value] of before) cookies.set(name, value);
    const response = await browse("/api/me");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Cookie");
});

it("signs out", async () => {
    await signIn();
    await browse("/api/auth/logout?returnTo=/api", { method: "POST" });
    expect((await browse("/api/me")).status).toBe(401);
});

it("refuses a callback this browser did not start", async () => {
    const response = await browse("/api/auth/github/callback?code=c&state=s");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ errorCode: "EXP2007" });
});

it("answers 429 to the 101st callback in a minute, and still serves /api", async () => {
    restart();
    // The clock stands still: a slow machine would earn requests back.
    const clock = jest.spyOn(performance, "now").mockReturnValue(1);
    const callback = "/api/auth/github/callback?code=c&state=s";
    for (let i = 0; i < 100; i++)
        expect((await browse(callback)).status).toBe(400);
    const refused = await browse(callback);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("1");
    // Routes match in any case, and so does the limit.
    expect((await browse("/API/Auth/github")).status).toBe(429);
    expect((await browse("/api")).status).toBe(200);
    clock.mockRestore();
});
