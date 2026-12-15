import { onEvent, type EventHandler } from "@expressots/core/next";
import { {{eventName}} } from "{{{eventPath}}}";

/** Handles {{eventName}}. List it in a module's createModule([...]). */
@onEvent({{eventName}}, { priority: {{priority}} })
export class {{className}}Handler implements EventHandler<{{eventName}}> {
    handle(event: {{eventName}}): void {
        console.log("{{eventName}}", event);
    }
}
