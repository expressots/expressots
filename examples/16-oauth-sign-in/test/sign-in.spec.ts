import { app } from "../src/app";

const cookies = new Map<string, string>();

/** Call the application as a browser would, keeping its cookies. */
async function browse(url: string, init: RequestInit = {}): Promise<Response> {
    const response = await app.handler(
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

/** What GitHub answers to the application's own requests. */
const GITHUB: Record<string, unknown> = {
    "https://github.com/login/oauth/access_token": { access_token: "t0ken" },
    "https://api.github.com/user": { id: 583231, login: "octocat" },
    "https://api.github.com/user/emails": [
        { email: "octocat@github.com", primary: true, verified: true },
    ],
};

beforeAll(() => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
        Response.json(GITHUB[String(url)]),
    );
});
beforeEach(() => cookies.clear());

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
    const first = await (await browse("/api/me")).json();
    expect(first).toEqual({ userId: 1, name: "octocat" });
    await signIn();
    expect(await (await browse("/api/me")).json()).toEqual(first);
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
