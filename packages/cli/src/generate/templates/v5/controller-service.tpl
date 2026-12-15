import { {{imports}} } from "@expressots/core/next";
import { {{className}}UseCase } from "./{{fileName}}.usecase";
{{#dtoImports}}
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
{{/dtoImports}}

@controller("/{{{route}}}")
export class {{className}}Controller {
    private readonly {{useCase}} = inject({{className}}UseCase);

{{#isGet}}
    @GET("/")
    execute(): {{className}}ResponseDTO {
        return this.{{useCase}}.execute();
    }
{{/isGet}}
{{#isPost}}
    @POST("/", { body: {{className}}RequestSchema, status: StatusCode.Created })
    execute({ body }: { body: {{className}}RequestDTO }): {{className}}ResponseDTO {
        return this.{{useCase}}.execute(body);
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
        return this.{{useCase}}.execute(params.id, body);
    }
{{/isUpdate}}
{{#isDelete}}
    // Returns nothing, so the response is 204 No Content.
    @DELETE("/:id", { params: {{className}}ParamsSchema })
    execute({ params }: { params: {{className}}ParamsDTO }): void {
        this.{{useCase}}.execute(params.id);
    }
{{/isDelete}}
}
