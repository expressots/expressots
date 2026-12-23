import { controller, Get, response } from "@expressots/adapter-express";
import { CreateModule, RequireRoles } from "@expressots/core";

/** Guarded, and stays on v4. */
@controller("/files")
@RequireRoles("admin")
export class FileController {
    @Get("/")
    list(@response() res: { json(value: unknown): void }): void {
        res.json({ files: [] });
    }
}

export const FileModule = CreateModule([FileController]);
