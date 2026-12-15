import { {{method}}, controller } from "@expressots/core/next";

@controller("/{{{route}}}")
export class {{className}}Controller {
    @{{method}}("/")
    execute(): { message: string } {
        return { message: "{{className}}" };
    }
}
