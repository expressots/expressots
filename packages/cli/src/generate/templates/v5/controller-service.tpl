import { {{imports}} } from "{{{core}}}";
import {
{{#hasParams}}
    {{className}}ParamsSchema,
{{/hasParams}}
{{#hasBody}}
    {{className}}RequestSchema,
{{/hasBody}}
{{#hasResponse}}
    type {{className}}ResponseDTO,
{{/hasResponse}}
} from "./{{fileName}}.dto";

{{#isPost}}
const Route = { body: {{className}}RequestSchema, status: StatusCode.Created };

{{/isPost}}
{{#isUpdate}}
const Route = { params: {{className}}ParamsSchema, body: {{className}}RequestSchema };

{{/isUpdate}}
{{#isDelete}}
const Route = { params: {{className}}ParamsSchema };

{{/isDelete}}
@controller("/{{{route}}}")
export class {{className}}Controller {
{{#isGet}}
    @GET("/")
    execute(): {{className}}ResponseDTO {
        return { message: "{{className}}" };
    }
{{/isGet}}
{{#isPost}}
    @POST("/", Route)
    execute({ body }: Input<typeof Route>): {{className}}ResponseDTO {
        return { message: "{{className}}", ...body };
    }
{{/isPost}}
{{#isUpdate}}
    @{{method}}("/:id", Route)
    execute({ params, body }: Input<typeof Route>): {{className}}ResponseDTO {
        return { message: `{{className}} ${params.id}`, ...body };
    }
{{/isUpdate}}
{{#isDelete}}
    @DELETE("/:id", Route)
    execute({ params }: Input<typeof Route>): void {
        // Remove the record params.id. No return value: 204 No Content.
    }
{{/isDelete}}
}
