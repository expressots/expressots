import {
    controller,
    Http,
    Post,
    validatedBody,
} from "@expressots/adapter-express";
import { AppError, inject, StatusCode } from "@expressots/core";
import * as bcrypt from "bcryptjs";
import * as jwt from "jsonwebtoken";
import { z } from "zod";
import { UserRepository } from "../users/user.repository";
import { JWT_SECRET } from "./jwt-secret";

// The hash of a value nobody knows, with the cost UserRepository uses. An
// unknown address is compared with it, so it takes as long as a wrong password.
const NO_USER_HASH =
    "$2b$10$kiqZ6ZWjJwte3jxC6SuQrOu7Eimitr8938xV9/Hh2fvijX.LoAc4q";

// Any other body is answered with 400, before the handler looks for a user.
const CredentialsSchema = z.object({
    email: z.string(),
    password: z.string(),
});

type Credentials = z.infer<typeof CredentialsSchema>;

@controller("/auth")
export class AuthController {
    constructor(
        @inject(UserRepository) private readonly users: UserRepository,
        @inject(JWT_SECRET) private readonly secret: string,
    ) {}

    @Post("/register")
    async register(@validatedBody(CredentialsSchema) dto: Credentials) {
        const user = await this.users.create(dto);
        return { id: user.id, email: user.email };
    }

    @Post("/login")
    @Http(StatusCode.OK)
    async login(@validatedBody(CredentialsSchema) dto: Credentials) {
        const user = this.users.findByEmail(dto.email);
        const matches = await bcrypt.compare(
            dto.password,
            user?.passwordHash ?? NO_USER_HASH,
        );
        if (!user || !matches) {
            throw new AppError("Invalid credentials", StatusCode.Unauthorized);
        }

        // The audience says what a token is for: JwtAuthProvider accepts "access".
        const accessToken = jwt.sign(
            {
                id: user.id,
                email: user.email,
                roles: user.roles,
                permissions: user.permissions,
            },
            this.secret,
            { audience: "access", expiresIn: "15m" },
        );

        return { accessToken };
    }
}
