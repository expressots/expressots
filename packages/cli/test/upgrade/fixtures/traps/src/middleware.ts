interface Request {
    headers: Record<string, unknown>;
}
interface Response {
    redirect(url: string): void;
    sendStatus(status: number): void;
}
type Next = () => void;

const refuse = (res: Response): void => res.sendStatus(401);

/** Nothing in its name says that it keeps callers out. */
export function workspace(req: Request, res: Response, next: Next): void {
    if (req.headers["x-user"]) next();
    else refuse(res);
}

/** One way to sign in: a key. */
export function deskKey(req: Request, res: Response, next: Next): void {
    if (req.headers["x-user"]) next();
    else res.sendStatus(401);
}

/** Another: a session. */
export function lounge(req: Request, res: Response, next: Next): void {
    if (req.headers["x-session"]) next();
    else res.sendStatus(401);
}

export function vault(req: Request, res: Response, next: Next): void {
    if (req.headers["x-user"]) next();
    else res.sendStatus(403);
}

export function stamp(_req: Request, _res: Response, next: Next): void {
    next();
}

/** Says that there is nothing here. */
export function hidden(req: Request, res: Response, next: Next): void {
    if (!req.headers["x-user"]) {
        res.sendStatus(404);
        return;
    }
    next();
}

/** Sends the caller away. */
export const moved = (req: Request, res: Response, next: Next): void =>
    req.headers["x-user"] ? next() : res.redirect("/welcome");

export function unpaid(req: Request, res: Response, next: Next): void {
    if (!req.headers["x-user"]) return res.sendStatus(402);
    next();
}
