import { controller, Post, body } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import * as bcrypt from "bcryptjs";
import * as jwt from "jsonwebtoken";
import { UserRepository } from "../users/user.repository";
import { JWT_SECRET } from "./jwt-secret";

interface Credentials {
    email: string;
    password: string;
}

@controller("/auth")
export class AuthController {
    constructor(
        @inject(UserRepository) private readonly users: UserRepository,
        @inject(JWT_SECRET) private readonly secret: string,
    ) {}

    @Post("/register")
    async register(@body() dto: Credentials) {
        const user = await this.users.create(dto);
        return { id: user.id, email: user.email };
    }

    @Post("/login")
    async login(@body() dto: Credentials) {
        const user = await this.users.findByEmail(dto.email);
        if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
            return { error: "Invalid credentials" };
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

        const refreshToken = jwt.sign({ id: user.id }, this.secret, {
            audience: "refresh",
            expiresIn: "7d",
        });

        return { accessToken, refreshToken };
    }
}
