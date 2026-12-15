import { provideSingleton } from "@expressots/core/next";
{{#dtoImports}}
import type {
{{#hasBody}}
    {{className}}RequestDTO,
{{/hasBody}}
{{#hasResponse}}
    {{className}}ResponseDTO,
{{/hasResponse}}
} from "./{{fileName}}.dto";
{{/dtoImports}}

// One per application: a use case keeps no per-request state.
@provideSingleton()
export class {{className}}UseCase {
{{#isGet}}
    execute(): {{className}}ResponseDTO {
        return { message: "{{className}}" };
    }
{{/isGet}}
{{#isPost}}
    execute(payload: {{className}}RequestDTO): {{className}}ResponseDTO {
        return { message: "{{className}}", ...payload };
    }
{{/isPost}}
{{#isUpdate}}
    execute(id: number, payload: {{className}}RequestDTO): {{className}}ResponseDTO {
        return { message: `{{className}} ${id}`, ...payload };
    }
{{/isUpdate}}
{{#isDelete}}
    execute(id: number): void {
        // Remove the record with this id.
    }
{{/isDelete}}
}
