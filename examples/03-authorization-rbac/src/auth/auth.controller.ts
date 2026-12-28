import {
    AppError,
    controller,
    inject,
    POST,
    StatusCode,
} from "@expressots/core";
import { rateLimit } from "@expressots/micro/node";
import { z } from "zod";
import { UserRepository } from "../users/user.repository";
import { JwtAuthenticator } from "./jwt.authenticator";
import { NO_USER_HASH, verifyPassword } from "./password";

// Addresses are kept in small letters: Me@… and me@… are one account.
// Any other body is answered with 400, before the handler looks for a user.
const Credentials = z.object({
    email: z.string().max(254).toLowerCase(),
    password: z.string(),
});
type Credentials = z.infer<typeof Credentials>;

@controller("/auth")
export class AuthController {
    private readonly users = inject(UserRepository);
    private readonly tokens = inject(JwtAuthenticator);

    // 20 requests a minute for each client, then 429.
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
        // An unknown address takes as long as a wrong password.
        const matches = await verifyPassword(
            password,
            user?.passwordHash ?? NO_USER_HASH,
        );
        if (!user || !matches)
            throw new AppError("Invalid credentials", StatusCode.Unauthorized);
        return { accessToken: this.tokens.sign(user) };
    }
}
