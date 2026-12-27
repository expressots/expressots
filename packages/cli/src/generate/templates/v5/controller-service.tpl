import { {{imports}} } from "{{{core}}}";
import {
{{#hasParams}}
    {{className}}ParamsSchema,
{{/hasParams}}
{{#hasBody}}
    {{className}}RequestSchema,
{{/hasBody}}
{{#hasParams}}
    type {{className}}ParamsDTO,
{{/hasParams}}
{{#hasBody}}
    type {{className}}RequestDTO,
{{/hasBody}}
{{#hasResponse}}
    type {{className}}ResponseDTO,
{{/hasResponse}}
} from "./{{fileName}}.dto";

@controller("/{{{route}}}")
export class {{className}}Controller {
{{#isGet}}
    @GET("/")
    execute(): {{className}}ResponseDTO {
        return { message: "{{className}}" };
    }
{{/isGet}}
{{#isPost}}
    @POST("/", { body: {{className}}RequestSchema, status: StatusCode.Created })
    execute({ body }: { body: {{className}}RequestDTO }): {{className}}ResponseDTO {
        return { message: "{{className}}", ...body };
    }
{{/isPost}}
{{#isUpdate}}
    @{{method}}("/:id", { params: {{className}}ParamsSchema, body: {{className}}RequestSchema })
    execute({
        params,
        body,
    }: {
        params: {{className}}ParamsDTO;
        body: {{className}}RequestDTO;
    }): {{className}}ResponseDTO {
        return { message: `{{className}} ${params.id}`, ...body };
    }
{{/isUpdate}}
{{#isDelete}}
    @DELETE("/:id", { params: {{className}}ParamsSchema })
    execute({ params }: { params: {{className}}ParamsDTO }): void {
        // Remove the record params.id. No return value: 204 No Content.
    }
{{/isDelete}}
}
