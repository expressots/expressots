import { BindingCount } from "../bindings/binding_count.js";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import { BindingTypeEnum, TargetTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { isStackOverflowExeption } from "../utils/exceptions.js";
import {
  circularDependencyToException,
  getServiceIdentifierAsString,
  listMetadataForTarget,
  listRegisteredBindingsForServiceIdentifier,
} from "../utils/serialization.js";
import { FrameworkError } from "../../diagnostics/framework-error.js";
import { getClassName } from "./class_info.js";
import { Context } from "./context.js";
import {
  describeDependencyChain,
  describeInjectionSite,
  describeRequester,
  describeRequestOwner,
} from "./describe_request.js";
import { Metadata } from "./metadata.js";
import { Plan } from "./plan.js";
import { getDependencies } from "./reflection_utils.js";
import { Request } from "./request.js";
import { Target } from "./target.js";
import { warnUndecoratedParameter } from "./undecorated_parameter.js";

function getBindingDictionary(
  cntnr: interfaces.Container,
): interfaces.Lookup<interfaces.Binding<unknown>> {
  return (
    cntnr as unknown as {
      _bindingDictionary: interfaces.Lookup<interfaces.Binding<unknown>>;
    }
  )._bindingDictionary;
}

function _createTarget(
  isMultiInject: boolean,
  targetType: interfaces.TargetType,
  serviceIdentifier: interfaces.ServiceIdentifier,
  name: string,
  key?: string | number | symbol,
  value?: unknown,
): interfaces.Target {
  const metadataKey = isMultiInject
    ? METADATA_KEY.MULTI_INJECT_TAG
    : METADATA_KEY.INJECT_TAG;
  const injectMetadata = new Metadata(metadataKey, serviceIdentifier);
  const target = new Target(
    targetType,
    name,
    serviceIdentifier,
    injectMetadata,
  );

  if (key !== undefined) {
    const tagMetadata = new Metadata(key, value);
    target.metadata.push(tagMetadata);
  }

  return target;
}

function _getActiveBindings(
  metadataReader: interfaces.MetadataReader,
  avoidConstraints: boolean,
  context: interfaces.Context,
  parentRequest: interfaces.Request | null,
  target: interfaces.Target,
): Array<interfaces.Binding<unknown>> {
  let bindings = getBindings(context.container, target.serviceIdentifier);
  let activeBindings: Array<interfaces.Binding<unknown>> = [];

  // automatic binding
  if (
    bindings.length === BindingCount.NoBindingsAvailable &&
    context.container.options.autoBindInjectable &&
    typeof target.serviceIdentifier === "function" &&
    metadataReader.getConstructorMetadata(target.serviceIdentifier)
      .compilerGeneratedMetadata
  ) {
    context.container.bind(target.serviceIdentifier).toSelf();
    bindings = getBindings(context.container, target.serviceIdentifier);
  }

  // multiple bindings available
  if (!avoidConstraints) {
    // apply constraints if available to reduce the number of active bindings
    activeBindings = bindings.filter((binding) => {
      const request = new Request(
        binding.serviceIdentifier,
        context,
        parentRequest,
        binding,
        target,
      );

      return binding.constraint(request);
    });
  } else {
    // simple injection or multi-injection without constraints
    activeBindings = bindings;
  }

  // validate active bindings
  _validateActiveBindingCount(
    target.serviceIdentifier,
    activeBindings,
    target,
    context.container,
    parentRequest,
  );

  return activeBindings;
}

// A chain of two (the requester and what it asked for) says nothing the
// "Requested by" line does not; show it when it is longer.
function _getChainToShow(
  parentRequest: interfaces.Request | null,
  serviceIdentifier: string,
): Array<string> | undefined {
  const chain = [...describeDependencyChain(parentRequest), serviceIdentifier];
  return chain.length > 2 ? chain : undefined;
}

/** What a binding gives, for a list of candidates. */
function _describeBinding(binding: interfaces.Binding<unknown>): string {
  if (binding.implementationType !== null) {
    return getClassName(binding.implementationType as NewableFunction);
  }
  // `ConstantValue` reads as "a constant value".
  const words = binding.type.replace(/\B[A-Z]/g, " $&").toLowerCase();
  return `${words.startsWith("i") ? "an" : "a"} ${words}`;
}

function _ambiguousMatchError(
  serviceIdentifier: interfaces.ServiceIdentifier,
  bindings: Array<interfaces.Binding<unknown>>,
  target: interfaces.Target,
  container: interfaces.Container,
  parentRequest: interfaces.Request | null,
): FrameworkError {
  const name = getServiceIdentifierAsString(serviceIdentifier);
  // As it is written in the code: "cache", but Cache for a class.
  const token = typeof serviceIdentifier === "string" ? `"${name}"` : name;
  const candidates = bindings.map(_describeBinding);
  const implementation = bindings[0]?.implementationType;
  const isOneClass =
    implementation !== null &&
    bindings.every((b) => b.implementationType === implementation);

  return new FrameworkError(
    `${ERROR_MSGS.AMBIGUOUS_MATCH} ${name}` +
      listRegisteredBindingsForServiceIdentifier(container, name, getBindings),
    "EXP1013",
    {
      requestedBy: describeRequester(parentRequest, target),
      dependencyChain: _getChainToShow(parentRequest, name),
      why: isOneClass
        ? `${token} is bound ${bindings.length} times to the same class${
            candidates[0] === name ? "" : `, ${candidates[0]}`
          }.`
        : `${bindings.length} bindings match, and one is needed: ${candidates.join(", ")}.`,
      fix: isOneClass
        ? "remove all but one of the bindings. A class with @provide() needs no bind() in a module."
        : `remove all but one of the bindings, or give each a name of its own with .whenTargetNamed("<name>") and ask for it with ${
            parentRequest === null
              ? `container.getNamed(${token}, "<name>")`
              : `@named("<name>") on ${describeInjectionSite(target)} of ${describeRequestOwner(parentRequest)}`
          }.`,
    },
  );
}

function _validateActiveBindingCount(
  serviceIdentifier: interfaces.ServiceIdentifier,
  bindings: Array<interfaces.Binding<unknown>>,
  target: interfaces.Target,
  container: interfaces.Container,
  parentRequest: interfaces.Request | null = null,
): Array<interfaces.Binding<unknown>> {
  switch (bindings.length) {
    case BindingCount.NoBindingsAvailable:
      if (target.isOptional()) {
        return bindings;
      } else {
        const serviceIdentifierString =
          getServiceIdentifierAsString(serviceIdentifier);
        let msg = ERROR_MSGS.NOT_REGISTERED;
        msg += listMetadataForTarget(serviceIdentifierString, target);
        msg += listRegisteredBindingsForServiceIdentifier(
          container,
          serviceIdentifierString,
          getBindings,
        );

        const isClass = typeof serviceIdentifier === "function";
        throw new FrameworkError(msg, "EXP1001", {
          requestedBy: describeRequester(parentRequest, target),
          dependencyChain: _getChainToShow(
            parentRequest,
            serviceIdentifierString,
          ),
          fix: isClass
            ? `add @provide(${serviceIdentifierString}) to the ${serviceIdentifierString} class, or bind it in a module. If it already has @provide, make sure its file is imported before the application starts.`
            : `put @provide(${serviceIdentifierString}) on the class that implements it, or bind ${serviceIdentifierString} in a module. If a class already provides it, make sure its file is imported before the application starts.`,
        });
      }

    case BindingCount.OnlyOneBindingAvailable:
      return bindings;
    case BindingCount.MultipleBindingsAvailable:
    default:
      if (!target.isArray()) {
        throw _ambiguousMatchError(
          serviceIdentifier,
          bindings,
          target,
          container,
          parentRequest,
        );
      } else {
        return bindings;
      }
  }
}

// How many undecorated parameters the plan is inside of.
let undecoratedDepth = 0;

/**
 * Stop at a class that is being built already, before it fills the stack:
 * it was `undefined` in the parameter that closes the cycle.
 */
function _refuseCycle(
  binding: interfaces.Binding<unknown>,
  request: interfaces.Request,
): void {
  for (let r = request.parentRequest; r !== null; r = r.parentRequest) {
    // A request for many has all their bindings, and builds one at a time.
    if (r.bindings.length === 1 && r.bindings[0] === binding) {
      throw new Error(
        `${ERROR_MSGS.CIRCULAR_DEPENDENCY} ${describeDependencyChain(request).join(" --> ")}`,
      );
    }
  }
}

/**
 * Plan a parameter that was `undefined` until 4.6.0. Nothing that goes wrong
 * with it may stop what was built without it.
 */
function _createUndecoratedSubRequests(
  metadataReader: interfaces.MetadataReader,
  context: interfaces.Context,
  parentRequest: interfaces.Request,
  target: interfaces.Target,
): void {
  const siblings = parentRequest.childRequests;
  const position = siblings.length;
  let reason: unknown;

  undecoratedDepth++;
  try {
    _createSubRequests(
      metadataReader,
      false,
      target.serviceIdentifier,
      context,
      parentRequest,
      target,
    );
  } catch (error) {
    // A cycle that was there without this parameter.
    if (isStackOverflowExeption(error)) {
      throw error;
    }
    reason = error;
    siblings.length = position;
    parentRequest.addChildRequest(target.serviceIdentifier, [], target);
  } finally {
    undecoratedDepth--;
  }

  const request = siblings[position] as interfaces.Request;
  if (request.bindings.length > 0) {
    return;
  }
  const instead = target.undecorated?.instead;
  if (instead !== undefined) {
    siblings.length = position;
    _createSubRequests(
      metadataReader,
      false,
      instead.serviceIdentifier,
      context,
      parentRequest,
      instead,
    );
  } else {
    warnUndecoratedParameter(request, reason);
  }
}

function _createSubRequests(
  metadataReader: interfaces.MetadataReader,
  avoidConstraints: boolean,
  serviceIdentifier: interfaces.ServiceIdentifier,
  context: interfaces.Context,
  parentRequest: interfaces.Request | null,
  target: interfaces.Target,
): void {
  let activeBindings: Array<interfaces.Binding<unknown>>;
  let childRequest: interfaces.Request;

  if (parentRequest === null) {
    activeBindings = _getActiveBindings(
      metadataReader,
      avoidConstraints,
      context,
      null,
      target,
    );

    childRequest = new Request(
      serviceIdentifier,
      context,
      null,
      activeBindings,
      target,
    );

    const thePlan = new Plan(context, childRequest);
    context.addPlan(thePlan);
  } else {
    activeBindings = _getActiveBindings(
      metadataReader,
      avoidConstraints,
      context,
      parentRequest,
      target,
    );
    childRequest = parentRequest.addChildRequest(
      target.serviceIdentifier,
      activeBindings,
      target,
    );
  }

  activeBindings.forEach((binding) => {
    let subChildRequest: interfaces.Request | null = null;

    if (target.isArray()) {
      subChildRequest = childRequest.addChildRequest(
        binding.serviceIdentifier,
        binding,
        target,
      );
    } else {
      if (binding.cache) {
        return;
      }
      subChildRequest = childRequest;
    }

    if (
      binding.type === BindingTypeEnum.Instance &&
      binding.implementationType !== null
    ) {
      if (undecoratedDepth > 0) {
        _refuseCycle(binding, childRequest);
      }

      const dependencies = getDependencies(
        metadataReader,
        binding.implementationType as NewableFunction,
        childRequest,
        !context.container.options.skipBaseClassChecks,
      );

      dependencies.forEach((dependency: interfaces.Target) => {
        if (dependency.undecorated !== undefined) {
          _createUndecoratedSubRequests(
            metadataReader,
            context,
            subChildRequest as interfaces.Request,
            dependency,
          );
          return;
        }
        _createSubRequests(
          metadataReader,
          false,
          dependency.serviceIdentifier,
          context,
          subChildRequest,
          dependency,
        );
      });
    }
  });
}

function getBindings<T>(
  container: interfaces.Container,
  serviceIdentifier: interfaces.ServiceIdentifier<T>,
): Array<interfaces.Binding<T>> {
  let bindings: Array<interfaces.Binding<T>> = [];
  const bindingDictionary = getBindingDictionary(container);

  if (bindingDictionary.hasKey(serviceIdentifier)) {
    bindings = bindingDictionary.get(serviceIdentifier) as Array<
      interfaces.Binding<T>
    >;
  } else if (container.parent !== null) {
    // recursively try to get bindings from parent container
    bindings = getBindings<T>(container.parent, serviceIdentifier);
  }

  return bindings;
}

function plan(
  metadataReader: interfaces.MetadataReader,
  container: interfaces.Container,
  isMultiInject: boolean,
  targetType: interfaces.TargetType,
  serviceIdentifier: interfaces.ServiceIdentifier,
  key?: string | number | symbol,
  value?: unknown,
  avoidConstraints = false,
): interfaces.Context {
  const context = new Context(container);
  const target = _createTarget(
    isMultiInject,
    targetType,
    serviceIdentifier,
    "",
    key,
    value,
  );

  try {
    _createSubRequests(
      metadataReader,
      avoidConstraints,
      serviceIdentifier,
      context,
      null,
      target,
    );
    return context;
  } catch (error) {
    if (isStackOverflowExeption(error)) {
      circularDependencyToException(context.plan.rootRequest);
    }
    throw error;
  }
}

function createMockRequest(
  container: interfaces.Container,
  serviceIdentifier: interfaces.ServiceIdentifier,
  key: string | number | symbol,
  value: unknown,
): interfaces.Request {
  const target = new Target(
    TargetTypeEnum.Variable,
    "",
    serviceIdentifier,
    new Metadata(key, value),
  );
  const context = new Context(container);
  const request = new Request(serviceIdentifier, context, null, [], target);
  return request;
}

export { plan, createMockRequest, getBindingDictionary };
