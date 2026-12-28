import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "../src/app";
import { env } from "../src/env";

const LIMIT = 5 * 1024 * 1024;
const PNG = "\x89PNG\r\n\x1a\n";

/** A file with these first bytes, whatever its name and type say. */
const file = (start: string, name = "me.png", type = "image/png", size = 64) =>
    new File([Buffer.from(start.padEnd(size, "\0"), "latin1")], name, { type });

// The test client of createTestApp() sends JSON and text, no form: the
// requests go to the application itself.
async function upload(...files: Array<[field: string, file: File]>) {
    const form = new FormData();
    for (const [field, each] of files) form.append(field, each);
    const response = await app.handler(
        new Request("http://localhost/api/upload/avatar", {
            method: "POST",
            body: form,
        }),
    );
    return { status: response.status, body: await response.json() };
}

const stored = () => readdirSync(env.UPLOAD_DIR);

describe("POST /api/upload/avatar", () => {
    beforeAll(() => app.start());
    afterAll(async () => {
        await app.stop();
        rmSync(env.UPLOAD_DIR, { recursive: true });
    });

    it.each([
        ["jpg", "\xff\xd8\xff\xe0"],
        ["png", PNG],
        ["gif", "GIF89a"],
        ["webp", "RIFF\x10\0\0\0WEBP"],
    ])("stores a %s under a random name", async (extension, start) => {
        const image = file(start, "../../me", "text/plain");

        const { status, body } = await upload(["avatar", image]);

        expect(status).toBe(201);
        expect(body.originalname).toBe("../../me");
        expect(body.filename).toMatch(
            new RegExp(`^[0-9a-f-]{36}\\.${extension}$`),
        );
        expect(readFileSync(join(env.UPLOAD_DIR, body.filename))).toEqual(
            Buffer.from(await image.arrayBuffer()),
        );
    });

    const png = file(PNG);
    const large = file(PNG, "me.png", "image/png", LIMIT);
    it.each<[string, number, Array<[string, File]>]>([
        ["a form without a file", 400, []],
        ["a file in another field", 400, [["photo", png]]],
        [
            "two files",
            400,
            [
                ["avatar", png],
                ["avatar", png],
            ],
        ],
        ["a form over 5 MiB", 413, [["avatar", large]]],
        ["a page called me.png", 415, [["avatar", file("<html>")]]],
        ["an empty file", 415, [["avatar", new File([], "me.png")]]],
    ])("refuses %s with %i, and stores nothing", async (_, status, files) => {
        const before = stored();

        expect((await upload(...files)).status).toBe(status);
        expect(stored()).toEqual(before);
    });
});
