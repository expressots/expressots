import {
    AppError,
    StatusCode,
    inject,
    provideSingleton,
    type Bootstrap,
} from "@expressots/core";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ENV } from "../env";

/** How each type we accept begins, and the extension it is stored with. */
const IMAGE_TYPES: ReadonlyArray<[start: RegExp, extension: string]> = [
    [/^\xff\xd8\xff/, "jpg"],
    [/^\x89PNG\r\n/, "png"],
    [/^GIF8[79]a/, "gif"],
    [/^RIFF[^]{4}WEBP/, "webp"],
];

/** Stores images in UPLOAD_DIR. */
@provideSingleton()
export class ImageStorage implements Bootstrap {
    private readonly directory = inject(ENV).UPLOAD_DIR;

    async bootstrap(): Promise<void> {
        await mkdir(this.directory, { recursive: true });
    }

    /** Returns the name the image is stored under. */
    async save(file: File): Promise<string> {
        const bytes = Buffer.from(await file.arrayBuffer());
        // The caller writes `file.type` and `file.name`: neither is used here.
        const start = bytes.toString("latin1", 0, 12);
        const type = IMAGE_TYPES.find(([pattern]) => pattern.test(start));
        if (!type)
            throw new AppError(
                "Send a JPEG, PNG, GIF or WebP image",
                StatusCode.UnsupportedMediaType,
            );
        const filename = `${randomUUID()}.${type[1]}`;
        await writeFile(join(this.directory, filename), bytes, { flag: "wx" });
        return filename;
    }
}
