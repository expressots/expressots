import {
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
import { DeleteUserUseCase } from "./delete-user.usecase";
import { FindUserUseCase } from "./find-user.usecase";
import { ListUsersUseCase } from "./list-users.usecase";
import {
    CreateUserRequestSchema,
    UserParamsSchema,
    type CreateUserRequestDTO,
    type UserParamsDTO,
} from "./user.dto";
import type { User } from "./user.entity";

@controller("/users")
export class UserController {
    private readonly listUsers = inject(ListUsersUseCase);
    private readonly findUser = inject(FindUserUseCase);
    private readonly createUser = inject(CreateUserUseCase);
    private readonly deleteUser = inject(DeleteUserUseCase);

    // Every route here needs a caller: createApp() denies by default.
    @GET("/")
    list(): User[] {
        return this.listUsers.execute();
    }

    @GET("/:id", { params: UserParamsSchema })
    get({ params }: { params: UserParamsDTO }): User {
        return this.findUser.execute(params.id);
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
        this.deleteUser.execute(params.id);
    }
}
