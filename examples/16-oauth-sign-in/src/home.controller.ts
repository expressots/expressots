import { GET, controller } from "@expressots/core/next";

const PAGE = `<!doctype html>
<title>Sign in</title>
<p><a href="/api/auth/google?returnTo=/api/me">Sign in with Google</a></p>
<p><a href="/api/auth/github?returnTo=/api/me">Sign in with GitHub</a></p>
<form method="post" action="/api/auth/logout?returnTo=/api"><button>Sign out</button></form>`;

@controller("/")
export class HomeController {
    @GET("/", { public: true })
    home(): Response {
        return new Response(PAGE, {
            headers: { "content-type": "text/html; charset=utf-8" },
        });
    }
}
