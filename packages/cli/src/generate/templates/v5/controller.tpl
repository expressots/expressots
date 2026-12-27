import { {{method}}, controller } from "{{{core}}}";

@controller("/{{{route}}}")
export class {{className}}Controller {
    @{{method}}("/")
    execute(): { message: string } {
        return { message: "{{className}}" };
    }
}
