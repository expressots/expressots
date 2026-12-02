import { FrameworkError, Logger } from "@expressots/core";
import { interfaces } from "@expressots/core";
import { METADATA_KEY, NO_CONTROLLERS_FOUND, TYPE } from "./constants.js";
import type {
  BaseController,
  ControllerMetadata,
  ControllerMethodMetadata,
  ControllerParameterMetadata,
  DecoratorTarget,
  IHttpActionResult,
} from "./interfaces.js";

export function getControllersFromContainer(
  container: interfaces.Container,
  forceControllers: boolean,
): Array<BaseController> {
  if (container.isBound(TYPE.Controller)) {
    return container.getAll<BaseController>(TYPE.Controller);
  }
  if (forceControllers) {
    const logger: Logger = new Logger();
    logger.error(NO_CONTROLLERS_FOUND, "adapter-express");
    throw new Error(NO_CONTROLLERS_FOUND);
  } else {
    return [];
  }
}

export function getControllersFromMetadata(): Array<DecoratorTarget> {
  const arrayOfControllerMetadata: Array<ControllerMetadata> =
    (Reflect.getMetadata(METADATA_KEY.controller, Reflect) as Array<ControllerMetadata>) || [];
  return arrayOfControllerMetadata.map((metadata) => metadata.target);
}

/**
 * Which controllers an application serves.
 *
 * - `"listed"`: the controllers its modules list, and only those. A
 *   controller that is loaded and listed nowhere is left out.
 * - `"discovered"`: every controller that is loaded, listed or not. This
 *   is what every application did until 4.3.
 */
export type ControllerSource = "listed" | "discovered";

/** What decides which controllers are served. */
export interface ControllerSelection {
  /** The controllers the application's modules list. */
  listed: ReadonlySet<NewableFunction>;
  /** `undefined` when the application did not say. */
  source?: ControllerSource;
}

/**
 * Pick the controllers to serve from those that are loaded.
 *
 * An application serves the controllers its modules list. When it did
 * not say otherwise and a controller is loaded that no module lists, the
 * start is refused: until 4.3 that controller was served, and leaving it
 * out without a word would turn its routes into 404s.
 *
 * @param discovered - Every controller class whose decorator has run.
 * @param selection - The listed controllers and what the application
 *   asked for. Without it, every discovered controller is served.
 * @returns The controllers to serve, in the order they were discovered.
 * @throws FrameworkError EXP4002 when a controller is in no module and
 *   the application did not say which controllers it serves.
 */
export function selectControllers(
  discovered: Array<DecoratorTarget>,
  selection?: ControllerSelection,
): Array<DecoratorTarget> {
  if (!selection || selection.source === "discovered") return discovered;

  const isListed = (target: DecoratorTarget): boolean =>
    selection.listed.has(target as unknown as NewableFunction);
  const unlisted = discovered.filter((target) => !isListed(target));

  if (unlisted.length > 0 && selection.source !== "listed") {
    const names = unlisted.map((target) => (target as { name?: string }).name || "(anonymous)");
    const one = names.length === 1;
    throw new FrameworkError(
      one
        ? `${names[0]} is decorated with @controller, and no module given to configContainer() lists it.`
        : `${names.length} classes are decorated with @controller, and no module given to configContainer() lists them: ${names.join(", ")}.`,
      "EXP4002",
      {
        why: `an application serves the controllers its modules list. Until 4.3 every controller that was loaded was served, so ${one ? "this one's" : "their"} routes would now answer 404.`,
        fix: `add ${one ? "it" : "them"} to a module, as in CreateModule([${names[0]}]), and give that module to configContainer(). If ${one ? "it is" : "they are"} loaded but not meant to be served here, say so with configContainer(modules, { controllers: "listed" }). To serve every loaded controller as before, use { controllers: "discovered" }.`,
      },
    );
  }

  return discovered.filter(isListed);
}

export function getControllerMetadata(constructor: NewableFunction): ControllerMetadata {
  const controllerMetadata: ControllerMetadata = Reflect.getOwnMetadata(
    METADATA_KEY.controller,
    constructor,
  ) as ControllerMetadata;
  return controllerMetadata;
}

export function getControllerMethodMetadata(
  constructor: NewableFunction,
): Array<ControllerMethodMetadata> {
  const methodMetadata = Reflect.getOwnMetadata(
    METADATA_KEY.controllerMethod,
    constructor,
  ) as Array<ControllerMethodMetadata>;

  const genericMetadata = Reflect.getMetadata(
    METADATA_KEY.controllerMethod,
    Reflect.getPrototypeOf(constructor) as NewableFunction,
  ) as Array<ControllerMethodMetadata>;

  if (genericMetadata !== undefined && methodMetadata !== undefined) {
    return methodMetadata.concat(genericMetadata);
  }
  if (genericMetadata !== undefined) {
    return genericMetadata;
  }
  return methodMetadata;
}

export function getControllerParameterMetadata(
  constructor: NewableFunction,
): ControllerParameterMetadata {
  const parameterMetadata: ControllerParameterMetadata = Reflect.getOwnMetadata(
    METADATA_KEY.controllerParameter,
    constructor,
  ) as ControllerParameterMetadata;

  const genericMetadata: ControllerParameterMetadata = Reflect.getMetadata(
    METADATA_KEY.controllerParameter,
    Reflect.getPrototypeOf(constructor) as NewableFunction,
  ) as ControllerParameterMetadata;

  if (genericMetadata !== undefined && parameterMetadata !== undefined) {
    return { ...parameterMetadata, ...genericMetadata };
  }
  if (genericMetadata !== undefined) {
    return genericMetadata;
  }
  return parameterMetadata;
}

export function cleanUpMetadata(): void {
  Reflect.defineMetadata(METADATA_KEY.controller, [], Reflect);
}

export function instanceOfIHttpActionResult(value: unknown): value is IHttpActionResult {
  return value != null && typeof (value as IHttpActionResult).executeAsync === "function";
}

/**
 * Gets content negotiation metadata from a controller method.
 * @param target - Controller instance
 * @param propertyKey - Method name
 * @returns Content negotiation metadata
 */
export function getContentNegotiationMetadata(
  target: object,
  propertyKey: string | symbol,
): {
  accept?: Array<string>;
  consumes?: Array<string>;
  produces?: Array<string>;
  csvOptions?: import("@expressots/core").CsvFormatOptions;
  xmlOptions?: import("@expressots/core").XmlFormatOptions;
  yamlOptions?: import("@expressots/core").YamlFormatOptions;
  streamResponse?: boolean;
} {
  return {
    accept: Reflect.getMetadata(METADATA_KEY.accept, target, propertyKey),
    consumes: Reflect.getMetadata(METADATA_KEY.consumes, target, propertyKey),
    produces: Reflect.getMetadata(METADATA_KEY.produces, target, propertyKey),
    csvOptions: Reflect.getMetadata(METADATA_KEY.csvOptions, target, propertyKey),
    xmlOptions: Reflect.getMetadata(METADATA_KEY.xmlOptions, target, propertyKey),
    yamlOptions: Reflect.getMetadata(METADATA_KEY.yamlOptions, target, propertyKey),
    streamResponse: Reflect.getMetadata(METADATA_KEY.streamResponse, target, propertyKey),
  };
}
