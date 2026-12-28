import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";
import { MailerProvider } from "../src/providers/mailer.provider";
import { UserService } from "../src/users/user.service";

describe("events", () => {
    // The handler runs as it is; only what it calls is replaced.
    const send = jest.fn<Promise<void>, [to: string, subject: string]>();
    let test: TestAppResult;

    beforeAll(async () => {
        test = await createTestApp(app, {
            mockProviders: [{ provide: MailerProvider, useValue: { send } }],
        });
    });
    afterAll(() => test.cleanup());
    beforeEach(() => send.mockReset().mockResolvedValue());

    const create = (body: object) => test.request.post("/api/users").send(body);

    it("creates a user, and the handler sends the welcome email", async () => {
        const { body } = await create({ email: "ada@example.com" })
            .expectStatus(201)
            .execute();

        expect(body).toEqual({
            id: expect.any(String),
            email: "ada@example.com",
        });
        expect(test.app.get(UserService).findById(body.id)).toEqual(body);
        expect(send.mock.calls).toEqual([["ada@example.com", "Welcome!"]]);
    });

    it("answers 400 without an email address of at most 254 characters, and emits nothing", async () => {
        const long = `${"a".repeat(243)}@example.com`; // 255 characters
        for (const body of [
            {},
            { email: { not: "a string" } },
            { email: long },
        ])
            await create(body).expectStatus(400).execute();

        expect(send).not.toHaveBeenCalled();
    });

    it("still answers 201 when the handler fails, and logs the error", async () => {
        const log = jest.spyOn(console, "error").mockImplementation();
        const error = new Error("The mail service is down");
        send.mockRejectedValue(error);

        await create({ email: "ada@example.com" }).expectStatus(201).execute();

        expect(log).toHaveBeenCalledWith(
            expect.stringContaining("WelcomeEmailHandler failed"),
            error,
        );
        log.mockRestore();
    });
});
