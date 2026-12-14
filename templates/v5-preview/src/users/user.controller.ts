import {
    Controller,
    Delete,
    Get,
    HttpError,
    Post,
    RequireAuth,
    inject,
    type Principal,
} from "@expressots/core/next";
import type { Account } from "../auth/token.auth";
import { Roles } from "../auth/roles";
import { CreateUser, UserParams, type CreateUserBody } from "./user.schemas";
import { UserService, type User } from "./user.service";

@Controller("/users")
export class UserController {
    private readonly users = inject(UserService);

    // Every route here needs a caller: createApp() denies by default.
    @Get("/")
    list(): User[] {
        return this.users.list();
    }

    @Get("/:id", { params: UserParams })
    get({ params }: { params: { id: number } }): User {
        const user = this.users.find(params.id);
        if (!user) throw new HttpError(404, `No user has id ${params.id}`);
        return user;
    }

    // The guard in the route's options types the principal.
    @Post("/", {
        body: CreateUser,
        status: 201,
        guards: [RequireAuth<Account>()],
    })
    create({
        body,
        principal,
    }: {
        body: CreateUserBody;
        principal: Principal<Account>;
    }): Promise<User> {
        return this.users.create(body, principal.details.name);
    }

    @Delete("/:id", {
        params: UserParams,
        guards: [Roles.require<Account>("admin")],
    })
    remove({ params }: { params: { id: number } }): void {
        if (!this.users.remove(params.id))
            throw new HttpError(404, `No user has id ${params.id}`);
    }
}
