import {
    AppError,
    DELETE,
    GET,
    POST,
    PUT,
    StatusCode,
    controller,
    inject,
} from "@expressots/core";
import {
    UserBodySchema,
    UserParamsSchema,
    type UserBodyDTO,
    type UserParamsDTO,
} from "./user.dto";
import { UserRepository, type User } from "./user.repository";

const noUser = (id: string): AppError =>
    new AppError(`No user has id ${id}`, StatusCode.NotFound);

@controller("/users")
export class UserController {
    private readonly users = inject(UserRepository);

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

    @POST("/", { body: UserBodySchema, status: StatusCode.Created })
    create({ body }: { body: UserBodyDTO }): User {
        return this.users.create(body);
    }

    @PUT("/:id", { params: UserParamsSchema, body: UserBodySchema })
    update(input: { params: UserParamsDTO; body: UserBodyDTO }): User {
        const { params, body } = input;
        const user = this.users.update(params.id, body);
        if (!user) throw noUser(params.id);
        return user;
    }

    // Nothing returned is a 204.
    @DELETE("/:id", { params: UserParamsSchema })
    remove({ params }: { params: UserParamsDTO }): void {
        if (!this.users.remove(params.id)) throw noUser(params.id);
    }
}
