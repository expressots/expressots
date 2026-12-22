import { createAuth, github, google } from "@expressots/auth";
import { AccountSignInHandler } from "./account.sign-in";

// A missing setting stops the start and is named: nothing here has a default.
export const auth = createAuth({
    origin: process.env.APP_ORIGIN,
    secret: process.env.AUTH_SECRET,
    providers: [
        google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        }),
        github({
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
        }),
    ],
    onSignIn: AccountSignInHandler,
});
