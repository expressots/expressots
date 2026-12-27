import {
    AppError,
    GET,
    POST,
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

@controller("/users")
export class UserController {
    private readonly users = inject(UserRepository);

    @GET("/")
    list(): Promise<User[]> {
        return this.users.list();
    }

    @GET("/:id", { params: UserParamsSchema })
    async get({ params }: { params: UserParamsDTO }): Promise<User> {
        const user = await this.users.find(params.id);
        if (!user)
            throw new AppError(
                `No user has id ${params.id}`,
                StatusCode.NotFound,
            );
        return user;
    }

    @POST("/", { body: UserBodySchema, status: StatusCode.Created })
    create({ body }: { body: UserBodyDTO }): Promise<User> {
        return this.users.create(body);
    }
}
