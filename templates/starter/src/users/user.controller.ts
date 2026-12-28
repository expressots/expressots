import {
    AppError,
    DELETE,
    GET,
    POST,
    StatusCode,
    controller,
    inject,
    requireAuth,
    type Input,
} from "@expressots/core";
import type { Account } from "../auth/token.authenticator";
import { Roles } from "../auth/roles";
import { CreateUserUseCase } from "./create-user.usecase";
import { CreateUserRequestSchema, UserParamsSchema } from "./user.dto";
import { UserRepository, type User } from "./user.repository";

const noUser = (id: number): AppError =>
    new AppError(`No user has id ${id}`, StatusCode.NotFound);

// A route's options in a const: Input<typeof One> is the handler's type.
const One = { params: UserParamsSchema };
const Create = {
    body: CreateUserRequestSchema,
    status: StatusCode.Created,
    guards: [requireAuth<Account>()],
};

@controller("/users")
export class UserController {
    private readonly users = inject(UserRepository);
    private readonly createUser = inject(CreateUserUseCase);

    // Every route here needs a caller: createApp() denies by default.
    @GET("/")
    list(): User[] {
        return this.users.list();
    }

    @GET("/:id", One)
    get({ params }: Input<typeof One>): User {
        const user = this.users.find(params.id);
        if (!user) throw noUser(params.id);
        return user;
    }

    // The guard in the route's options types the principal.
    @POST("/", Create)
    create({ body, principal }: Input<typeof Create>): Promise<User> {
        return this.createUser.execute(body, principal.details.name);
    }

    @DELETE("/:id", { ...One, guards: [Roles.require("admin")] })
    remove({ params }: Input<typeof One>): void {
        if (!this.users.remove(params.id)) throw noUser(params.id);
    }
}
