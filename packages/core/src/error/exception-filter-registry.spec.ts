// The order in which the registry gives an error's filters: the
// application's before the framework's, the closest type first in each.
import "reflect-metadata";
import { Container } from "../di/inversify";
import { Logger } from "../provider/logger/logger.provider";
import {
  AppError,
  AppErrorFilter,
  Catch,
  EXCEPTION_FILTER_METADATA_KEY,
  ExceptionFilterRegistry,
  GlobalExceptionFilter,
  NotFoundError,
  NotFoundFilter,
  UseFilters,
} from "./index";

const key = EXCEPTION_FILTER_METADATA_KEY.exceptionFilter;
const frameworkFilters = Reflect.getMetadata(key, Reflect);
const framework = [NotFoundFilter, AppErrorFilter, GlobalExceptionFilter];

class PaymentError extends Error {}

/** The classes of the filters for an error, in the order they are asked. */
function order(
  error: Error,
  fill?: (registry: ExceptionFilterRegistry) => void,
): Array<unknown> {
  const container = new Container();
  container.bind(Logger).toConstantValue(new Logger());
  const registry = new ExceptionFilterRegistry(container, new Logger());
  registry.initialize();
  fill?.(registry);
  return registry.getFilters(error).map((filter) => filter.constructor);
}

describe("ExceptionFilterRegistry order", () => {
  beforeEach(() => Reflect.defineMetadata(key, frameworkFilters, Reflect));
  afterAll(() => Reflect.defineMetadata(key, frameworkFilters, Reflect));

  it("is the framework's own when the application has none", () => {
    expect(order(new NotFoundError("User"))).toEqual(framework);
  });

  it("puts the application's first, though the framework's name closer types", () => {
    @Catch()
    class Everything {
      catch(): void {}
    }
    @Catch(NotFoundError, AppError)
    class Refusals {
      catch(): void {}
    }

    expect(order(new NotFoundError("User"))).toEqual([
      Refusals,
      Everything,
      ...framework,
    ]);
    expect(order(new PaymentError())).toEqual([
      Everything,
      GlobalExceptionFilter,
    ]);
  });

  it("leaves a route's filter behind the framework's, where that has one", () => {
    @Catch(PaymentError, AppError)
    class RouteFilter {
      catch(): void {}
    }
    @UseFilters(RouteFilter)
    class Controller {}

    expect(Controller).toBeDefined();
    expect(order(new AppError("no"))).toEqual([
      AppErrorFilter,
      RouteFilter,
      GlobalExceptionFilter,
    ]);
    expect(order(new PaymentError())).toEqual([
      RouteFilter,
      GlobalExceptionFilter,
    ]);
  });

  it("counts a filter registered by hand as the application's", () => {
    class ByHand {
      catch(): void {}
    }

    expect(
      order(new AppError("no"), (registry) =>
        registry.registerFilter([Error], new ByHand()),
      ),
    ).toEqual([ByHand, AppErrorFilter, GlobalExceptionFilter]);
  });

  it("knows the class of a filter it found, not of one registered by hand", () => {
    class ByHand {
      catch(): void {}
    }
    const byHand = new ByHand();
    let classes: Array<unknown> = [];
    order(new AppError("no"), (registry) => {
      registry.registerFilter([Error], byHand);
      const filters = registry.getFilters(new AppError("no"));
      classes = filters.map((filter) => registry.classOf(filter));
    });

    expect(classes).toEqual([undefined, AppErrorFilter, GlobalExceptionFilter]);
  });

  it.each(["text", 42, null, undefined, Object.create(null)])(
    "gives the catch-all filter for a thrown value that is no Error (%#)",
    (thrown) => {
      expect(order(thrown as Error)).toEqual([GlobalExceptionFilter]);
    },
  );
});
