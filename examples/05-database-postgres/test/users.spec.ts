import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";
import { PostgresProvider } from "../src/providers/postgres.provider";

const withDatabase = process.env.SKIP_DB ? describe.skip : describe;

withDatabase("the users API with PostgreSQL", () => {
    let test: TestAppResult;
    beforeAll(async () => {
        test = await createTestApp(app);
    });
    afterAll(() => test?.cleanup());

    const create = (email: string) =>
        test.request.post("/api/users").send({ email, name: "Test" });

    it("creates, reads and lists a user", async () => {
        const { body: user } = await create(`test-${Date.now()}@example.com`)
            .expectStatus(201)
            .execute();
        const read = await test.request
            .get(`/api/users/${user.id}`)
            .expectStatus(200)
            .execute();
        expect(read.body).toEqual(user);
        const list = await test.request.get("/api/users").execute();
        expect(list.body).toContainEqual(user);
    });

    it("lists the 100 newest users, newest first", async () => {
        await test.app.get(PostgresProvider).query(
            `INSERT INTO users (email, name, created_at)
             SELECT gen_random_uuid() || '@example.com', 'Test', now() - i * interval '1 second'
             FROM generate_series(1, 101) AS i`,
        );
        const { body: newest } = await create(`last-${Date.now()}@example.com`)
            .expectStatus(201)
            .execute();

        const { body } = await test.request.get("/api/users").execute();
        expect(body).toHaveLength(100);
        expect(body[0]).toEqual(newest);
        const times = body.map(
            (user: { created_at: string }) => user.created_at,
        );
        expect(times).toEqual([...times].sort().reverse());
    });

    it("answers 404 for an unknown id", async () => {
        await test.request
            .get(`/api/users/${crypto.randomUUID()}`)
            .expectStatus(404)
            .execute();
    });

    it("gives an address to one of two requests sent together, and 409 to the other", async () => {
        const email = `twice-${Date.now()}@example.com`;
        const answers = await Promise.all([
            create(email).execute(),
            create(email).execute(),
        ]);
        expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    });
});
