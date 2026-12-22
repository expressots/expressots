import { type IPermissionService } from "@expressots/core";

export class UserPermissionService implements IPermissionService {
    async getPermissions(_userId: string): Promise<Array<string>> {
        return [];
    }

    async hasPermission(userId: string, permission: string): Promise<boolean> {
        return (await this.getPermissions(userId)).includes(permission);
    }
}
