import {
    AppError,
    DELETE,
    GET,
    POST,
    StatusCode,
    controller,
    inject,
    requireAuth,
    type Principal,
} from "@expressots/core/next";
import type { Account } from "../auth/token.authenticator";
import { Roles } from "../auth/roles";
import { CreateUserUseCase } from "./create-user.usecase";
import {
    CreateUserRequestSchema,
    UserParamsSchema,
    type CreateUserRequestDTO,
    type UserParamsDTO,
} from "./user.dto";
import { UserRepository, type User } from "./user.repository";

const noUser = (id: number): AppError =>
    new AppError(`No user has id ${id}`, StatusCode.NotFound);

@controller("/users")
export class UserController {
    private readonly users = inject(UserRepository);
    private readonly createUser = inject(CreateUserUseCase);

    // Every route here needs a caller: createApp() denies by default.
    @GET("/")
    list(): User[] {
        return this.users.list();
    }

    @GET("/:id", { params: UserParamsSchema })
    get({ params }: { params: UserParamsDTO }): User {
        const user = this.users.find(params.id);
        if (!user) throw noUser(params.id);
        return user;
    }

    // The guard in the route's options types the principal.
    @POST("/", {
        body: CreateUserRequestSchema,
        status: StatusCode.Created,
        guards: [requireAuth<Account>()],
    })
    create({
        body,
        principal,
    }: {
        body: CreateUserRequestDTO;
        principal: Principal<Account>;
    }): Promise<User> {
        return this.createUser.execute(body, principal.details.name);
    }

    @DELETE("/:id", {
        params: UserParamsSchema,
        guards: [Roles.require<Account>("admin")],
    })
    remove({ params }: { params: UserParamsDTO }): void {
        if (!this.users.remove(params.id)) throw noUser(params.id);
    }
}
