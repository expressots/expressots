import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// What one guess costs: about 32 MiB of memory, worked through three times.
// It is stored with each hash, so raising it leaves older hashes valid.
const COST = { N: 2 ** 15, r: 8, p: 3 };

// scrypt() works on another thread, so other requests go on. scryptSync()
// would stop them all.
const derive = (
    password: string,
    salt: Buffer,
    { N, r, p }: typeof COST,
): Promise<Buffer> =>
    new Promise((resolve, reject) =>
        scrypt(
            password,
            salt,
            32,
            // Node allows 32 MiB unless told otherwise, just too little here.
            { N, r, p, maxmem: 256 * N * r },
            (error, key) => (error ? reject(error) : resolve(key)),
        ),
    );

const format = (salt: Buffer, key: Buffer): string =>
    [COST.N, COST.r, COST.p, salt.toString("hex"), key.toString("hex")].join(
        "$",
    );

/** Nobody's hash: compare with it when the address is unknown, for the same work. */
export const NO_USER_HASH = format(randomBytes(16), randomBytes(32));

/** Returns `N$r$p$salt$key`, with a new salt each time. */
export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    return format(salt, await derive(password, salt, COST));
}

export async function verifyPassword(
    password: string,
    hash: string,
): Promise<boolean> {
    const [N, r, p, salt, key] = hash.split("$");
    const actual = await derive(password, Buffer.from(salt, "hex"), {
        N: Number(N),
        r: Number(r),
        p: Number(p),
    });
    return timingSafeEqual(actual, Buffer.from(key, "hex"));
}
