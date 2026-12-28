import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";

const NOBODY = "/api/users/00000000-0000-4000-8000-000000000000";

describe("the users API, in memory", () => {
    let test: TestAppResult;
    beforeAll(async () => {
        test = await createTestApp(app);
    });
    afterAll(() => test.cleanup());

    const create = (body: object) => test.request.post("/api/users").send(body);

    it("creates, reads, changes and removes a user", async () => {
        const { body: user } = await create({
            email: "alice@example.com",
            name: "Alice",
        })
            .expectStatus(201)
            .execute();
        const path = `/api/users/${user.id}`;

        const read = await test.request.get(path).expectStatus(200).execute();
        expect(read.body).toEqual(user);

        // Keeping the address is no conflict with oneself.
        await test.request
            .put(path)
            .send({ email: "alice@example.com", name: "Alice B." })
            .expectStatus(200)
            .expectBody({ id: user.id, name: "Alice B." })
            .execute();

        await test.request.delete(path).expectStatus(204).execute();
        await test.request.get(path).expectStatus(404).execute();
    });

    it("lists the newest user first", async () => {
        await create({ email: "first@example.com", name: "First" }).execute();
        await create({ email: "second@example.com", name: "Second" }).execute();
        const { body } = await test.request.get("/api/users").execute();
        expect(
            body.slice(0, 2).map(({ name }: { name: string }) => name),
        ).toEqual(["Second", "First"]);
    });

    it("answers 404 for an unknown id, and 400 for what is no id", async () => {
        const body = { email: "nobody@example.com", name: "Nobody" };
        await test.request.get(NOBODY).expectStatus(404).execute();
        await test.request.put(NOBODY).send(body).expectStatus(404).execute();
        await test.request.delete(NOBODY).expectStatus(404).execute();
        await test.request.get("/api/users/1").expectStatus(400).execute();
    });

    it("answers 409 for an address another user has", async () => {
        const taken = { email: "taken@example.com", name: "Taken" };
        await create(taken).expectStatus(201).execute();
        await create(taken)
            .expectStatus(409)
            .expectBodyPath("detail", "Email already registered")
            .execute();

        const { body: other } = await create({
            email: "other@example.com",
            name: "Other",
        }).execute();
        await test.request
            .put(`/api/users/${other.id}`)
            .send(taken)
            .expectStatus(409)
            .execute();
    });

    it("keeps the fields of the schema only", async () => {
        const { body } = await create({
            email: "eve@example.com",
            name: "Eve",
            id: "chosen-by-the-caller",
            role: "admin",
        })
            .expectStatus(201)
            .execute();
        expect(body.id).not.toBe("chosen-by-the-caller");
        expect(body).not.toHaveProperty("role");
    });

    it("answers 400 and names each field that breaks the schema", async () => {
        const { body } = await create({ email: "not-an-email" })
            .expectStatus(400)
            .execute();
        expect(
            body.errors.map((error: { field: string }) => error.field).sort(),
        ).toEqual(["email", "name"]);
    });
});
