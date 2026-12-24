import { controller{{#method}}, {{method}}{{/method}} } from "@expressots/adapter-express";

@controller("/{{{route}}}")
{{^method}}
export class {{className}}{{schematic}} {}
{{/method}}
{{#method}}
export class {{className}}{{schematic}} {
    @{{method}}("/")
    execute() {
        return "Ok";
    }
}
{{/method}}
