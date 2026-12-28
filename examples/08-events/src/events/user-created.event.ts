/** Published when a user is created. */
export class UserCreatedEvent {
    constructor(
        readonly userId: string,
        readonly email: string,
        readonly createdAt: Date = new Date(),
    ) {}
}
