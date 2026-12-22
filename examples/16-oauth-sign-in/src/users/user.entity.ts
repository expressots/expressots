export interface User {
    id: number;
    /** `"<provider>:<subject>"`, from the sign-in's `profile.id`. */
    accountId: string;
    name: string;
}
