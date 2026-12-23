import { controller, Get, param } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

function NotSecret(): MethodDecorator {
    return (_target, _key, descriptor: PropertyDescriptor) => {
        const run = descriptor.value;
        descriptor.value = function (...args: Array<unknown>) {
            if (args[0] === "secret") throw Object.assign(new Error("Not for you"), { statusCode: 451 });
            return run.apply(this, args);
        };
    };
}

@controller("/secret")
export class SecretController {
    @Get("/:name")
    @NotSecret()
    read(@param("name") name: string) {
        return { name };
    }

    @Get("/secret/copy")
    copy() {
        return { from: "copy" };
    }
}

export const SecretModule = CreateModule([SecretController]);
