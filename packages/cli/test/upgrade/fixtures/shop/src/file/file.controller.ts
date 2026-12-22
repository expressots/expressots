import { controller, Get, response } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { UserRepository } from "../user/user.repository";

@controller("/files")
export class FileController {
    @inject(UserRepository) private users: UserRepository;

    @Get("/export")
    download(@response() res: { send(value: unknown): void }) {
        res.send(this.users.find("u1"));
        return "sent";
    }
}
