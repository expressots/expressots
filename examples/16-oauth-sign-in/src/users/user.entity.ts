export interface User {
    id: string;
    /** `"<provider>:<subject>"`, from the sign-in's `profile.id`. */
    accountId: string;
    name: string;
}
