/** Published when a user is created. */
export class UserCreated {
    constructor(
        readonly id: number,
        readonly name: string,
        readonly by: string,
    ) {}
}
