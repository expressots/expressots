import { createTestApp } from "@expressots/core/testing";
import { app } from "../../src/app";
import { TokenAuthenticator } from "../../src/auth/token.authenticator";
import { HistoryRepository } from "../../src/calculator/history.repository";
import { ENV, env } from "../../src/env";

/** A caller with these roles, with no token: it replaces the sign-in. */
const signedInAs = (name: string, ...roles: string[]) => ({
    provide: TokenAuthenticator,
    useValue: { authenticate: () => ({ details: { name }, roles }) },
});

it("replaces the repository, and shows what it was given", async () => {
    const add = jest.fn();
    const test = await createTestApp(app, {
        mockProviders: [
            signedInAs("Ada"),
            { provide: HistoryRepository, useValue: { add } },
        ],
    });
    try {
        await test.request
            .post("/api/history")
            .send({ operation: "multiply", a: 4, b: 5 })
            .expectStatus(201)
            .execute();
        expect(add).toHaveBeenCalledWith({
            operation: "multiply",
            a: 4,
            b: 5,
            result: 20,
            by: "Ada",
        });
    } finally {
        await test.cleanup();
    }
});

it.each([
    ["member", 403],
    ["admin", 204],
])("answers %s with %i when they clear the history", async (role, status) => {
    const test = await createTestApp(app, {
        mockProviders: [signedInAs("Ada", role)],
    });
    try {
        await test.request
            .delete("/api/history")
            .expectStatus(status)
            .execute();
    } finally {
        await test.cleanup();
    }
});

it("runs with another value of an environment variable", async () => {
    const API_TOKEN = "another-token";
    const test = await createTestApp(app, {
        mockProviders: [{ provide: ENV, useValue: { ...env, API_TOKEN } }],
    });
    const add = (token: string) =>
        test.request
            .post("/api/history")
            .auth(token)
            .send({ operation: "add", a: 1, b: 1 });
    try {
        await add(API_TOKEN).expectStatus(201).execute();
        await add(env.API_TOKEN).expectStatus(401).execute();
    } finally {
        await test.cleanup();
    }
});
