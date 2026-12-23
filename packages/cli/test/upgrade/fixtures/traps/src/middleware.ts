interface Request {
    headers: Record<string, unknown>;
}
interface Response {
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
