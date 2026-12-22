import { randomBytes } from "node:crypto";

// New values for each run, set before the application is imported.
process.env.APP_ORIGIN = "https://app.test";
process.env.AUTH_SECRET = randomBytes(32).toString("hex");
for (const name of ["GOOGLE", "GITHUB"]) {
    process.env[`${name}_CLIENT_ID`] = `${name}-client`;
    process.env[`${name}_CLIENT_SECRET`] = randomBytes(16).toString("hex");
}
