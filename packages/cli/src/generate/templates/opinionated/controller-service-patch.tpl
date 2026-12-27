{{#validated}}
import { controller, {{method}}, validatedBody } from "@expressots/adapter-express";
{{/validated}}
{{#noValidator}}
import { body, controller, {{method}} } from "@expressots/adapter-express";
{{/noValidator}}
import { inject } from "@expressots/core";
import { {{className}}UseCase } from "./{{fileName}}.usecase";
{{#schema}}
import {
    type I{{className}}RequestDTO,
    {{className}}RequestSchema,
} from "./{{fileName}}.dto";
{{/schema}}
{{#classValidator}}
import { {{className}}RequestDTO } from "./{{fileName}}.dto";
{{/classValidator}}
{{#noValidator}}
import type { I{{className}}RequestDTO } from "./{{fileName}}.dto";
{{/noValidator}}

@controller("/{{{route}}}")
export class {{className}}Controller {
    @inject({{className}}UseCase) private {{useCase}}UseCase: {{className}}UseCase;

    @{{method}}("/")
{{#schema}}
    execute(
        @validatedBody({{className}}RequestSchema)
        payload: I{{className}}RequestDTO,
    ) {
{{/schema}}
{{#classValidator}}
    execute(
        @validatedBody({{className}}RequestDTO)
        payload: {{className}}RequestDTO,
    ) {
{{/classValidator}}
{{#noValidator}}
    execute(@body() payload: I{{className}}RequestDTO) {
{{/noValidator}}
        return this.{{useCase}}UseCase.execute(payload);
    }
}
