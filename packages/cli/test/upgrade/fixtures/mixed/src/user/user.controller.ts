import { controller, Delete, Get, param, Patch, Post, validatedBody } from "@expressots/adapter-express";
import { AppError, EventEmitter, inject, type IShutdown, provideSingleton, StatusCode } from "@expressots/core";
import { z } from "zod";
import { UserCreated } from "./user-created";

const NewUser = z.object({ name: z.string().min(1) });

@provideSingleton(Users)
export class Users implements IShutdown {
    private readonly names = new Map([["1", "Ada"]]);

    find(id: string): string | undefined {
        return this.names.get(id);
    }

    shutdown(): void {
        console.log("Users stopped");
    }
}

@controller("/users")
export class UserController {
    @inject(Users) private users: Users;
    @inject(EventEmitter) private events: EventEmitter;

    @Get("/:id")
    find(@param("id") id: string) {
        const name = this.users.find(id);
        if (!name) throw new AppError("No such user", StatusCode.NotFound);
        return { id, name };
    }

    @Post("/")
    async create(@validatedBody(NewUser) user: z.infer<typeof NewUser>) {
        const created = new UserCreated(user.name);
        await this.events.emit(created);
        return { name: user.name, heard: created.heard };
    }

    /** v4 drops the value. */
    @Patch("/:id")
    rename(@param("id") id: string) {
        return { id };
    }

    @Delete("/:id")
    remove(@param("id") id: string) {
        return this.users.find(id) ? null : null;
    }
}
