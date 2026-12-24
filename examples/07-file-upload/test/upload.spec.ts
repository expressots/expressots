import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { App } from "../src/app";

setupExpressoTSMatchers();

const LIMIT = 5 * 1024 * 1024;
const NOT_AN_IMAGE = "Send a JPEG, PNG, GIF or WebP image";
const stored = () => (existsSync("uploads") ? readdirSync("uploads") : []);

describe("Upload API", () => {
    let testApp: TestAppResult;

    beforeAll(async () => {
        testApp = await createTestApp(App, {
            env: { NODE_ENV: "test" },
            autoCleanup: false,
        });
    });

    afterAll(async () => {
        await testApp.cleanup();
    });

    it("GET /api/health returns ok", async () => {
        const response = await testApp.request
            .get("/api/health")
            .expectStatus(200)
            .execute();
        expect(response.body).toMatchObject({ status: "ok" });
    });

    it("POST /api/upload/avatar answers 400 when no file is sent", async () => {
        const response = await testApp.request
            .post("/api/upload/avatar")
            .expectStatus(400)
            .execute();
        expect(response.body).toMatchObject({
            title: "Bad Request",
            detail: "Send a file in the form field `avatar`",
        });
    });

    it.each(["image/jpeg", "image/png", "image/gif", "image/webp"])(
        "stores an image of 5 MB: %s",
        async (type) => {
            const { status, body } = await upload(file(type, LIMIT));

            expect(status).toBe(201);
            expect(body.originalname).toBe("me");
            expect(stored()).toContain(body.filename);
            rmSync(`uploads/${body.filename}`);
        },
    );

    it.each([
        [
            "an image over 5 MB",
            [file("image/png", LIMIT + 1)],
            "File too large",
        ],
        ["a text file", [file("text/plain")], NOT_AN_IMAGE],
        ["an SVG", [file("image/svg+xml")], NOT_AN_IMAGE],
        ["two files", [file("image/png"), file("image/png")], "Too many files"],
    ])("answers 400 to %s, and stores nothing", async (_, files, error) => {
        const before = stored();

        expect(await upload(...files)).toEqual({
            status: 400,
            body: { error },
        });
        expect(stored()).toEqual(before);
    });

    function file(type: string, size = 10) {
        return new File([new Uint8Array(size)], "me", { type });
    }

    async function upload(...files: Array<File>) {
        const form = new FormData();
        files.forEach((each) => form.append("avatar", each));
        const response = await fetch(`${testApp.baseUrl}/api/upload/avatar`, {
            method: "POST",
            body: form,
        });
        const body = (await response.json()) as Record<string, string>;
        return { status: response.status, body };
    }
});
