import {
    AppError,
    controller,
    inject,
    POST,
    StatusCode,
} from "@expressots/core";
import { rateLimit } from "@expressots/micro/node";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { UserRepository } from "../users/user.repository";
import { JwtAuthenticator } from "./jwt.authenticator";

// The hash of a value nobody knows, with the cost UserRepository uses. An
// unknown address is compared with it, so it takes as long as a wrong password.
const NO_USER_HASH =
    "$2b$10$kiqZ6ZWjJwte3jxC6SuQrOu7Eimitr8938xV9/Hh2fvijX.LoAc4q";

// Any other body is answered with 400, before the handler looks for a user. A
// login has no other rules: any wrong password gets the 401 of an unknown address.
const Credentials = z.object({ email: z.string(), password: z.string() });
type Credentials = z.infer<typeof Credentials>;

// Stricter for a new account. bcrypt ignores what comes after 72 bytes, so a
// longer password is refused: bytes, because "é" is one character and two bytes.
const Registration = z.object({
    email: z.email(),
    password: z
        .string()
        .min(12)
        .refine((password) => Buffer.byteLength(password) <= 72, {
            error: "Must be at most 72 bytes",
        }),
});
type Registration = z.infer<typeof Registration>;

@controller("/auth")
export class AuthController {
    private readonly users = inject(UserRepository);
    private readonly tokens = inject(JwtAuthenticator);

    // 20 requests a minute for each client, then 429.
    @POST("/register", {
        public: true,
        middleware: [rateLimit({ max: 20 })],
        body: Registration,
        status: StatusCode.Created,
    })
    async register(input: {
        body: Registration;
    }): Promise<{ id: string; email: string }> {
        const { email, password } = input.body;
        const { id } = await this.users.create(email, password);
        return { id, email };
    }

    @POST("/login", {
        public: true,
        middleware: [rateLimit({ max: 20 })],
        body: Credentials,
    })
    async login(input: {
        body: Credentials;
    }): Promise<{ accessToken: string }> {
        const { email, password } = input.body;
        const user = this.users.findByEmail(email);
        const matches = await bcrypt.compare(
            password,
            user?.passwordHash ?? NO_USER_HASH,
        );
        if (!user || !matches)
            throw new AppError("Invalid credentials", StatusCode.Unauthorized);
        return { accessToken: this.tokens.sign(user) };
    }
}
