/**
 * A class with a custom scope gives no instance (EXP4013), whichever container
 * has it and whenever it was bound. `custom-scopes.spec.ts` has the check at
 * the start, which names all classes at once.
 *
 * The requests are real ones. Each gets a child of the application's
 * container, as adapter-express does it.
 */

import "reflect-metadata";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { CreateModule } from "../container-module/container-module";
import {
  AsyncContainerModule,
  Container,
  inject,
  injectable,
  type interfaces,
} from "../di/inversify";
import { CONTROLLER_KEY } from "../di/scope/custom-scope";
import { createLazyModule } from "../lazy-loading/lazy-module";
import { createLazyModuleLoader } from "../lazy-loading/lazy-module-loader";
import { ProviderManager } from "../provider/provider-manager";
import { AppContainer } from "./application-container";
import { refuseCustomScopes } from "./custom-scopes";

/** Keeps what a request leaves in it: the next user must not see that. */
@injectable()
class Cart {
  public readonly users: Array<string | null> = [];
}

/** What `@controller()` of adapter-express does. */
const controller = (path: string, target: object): void =>
  Reflect.defineMetadata(CONTROLLER_KEY, { path }, target);

@injectable()
class CartController extends Cart {}
controller("/cart", CartController);

/** Not a controller, although it inherits from one. */
@injectable()
class CartService extends CartController {}

@injectable()
class OrderController extends CartController {}
controller("/orders", OrderController);

/** Gives a request, whose container is `scope`, its cart. */
type Find = (scope: Container) => Cart | Promise<Cart>;
/** Binds the cart, and says how a request gets it. By default `get(Cart)`. */
type Way = (app: Container) => Find | void | Promise<Find | void>;

const refused = { code: "EXP4013" };
const custom = (container: interfaces.Container): Container => {
  container.bind(Cart).toSelf().inScope("tenant");
  return container as Container;
};

const servers: Array<Server> = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** What two users get, one after the other: their cart, or the error's code. */
async function twoRequests(app: Container, find: Find): Promise<Array<string>> {
  // Kept here and not sent: an answer repeats neither its request nor an error.
  const got: Array<string> = [];
  const answer: RequestListener = async (request, response) => {
    try {
      const cart = await find(app.createChild());
      cart.users.push(new URL(request.url!, "http://x").searchParams.get("u"));
      got.push(cart.users.join());
    } catch (error) {
      got.push((error as { code?: string }).code ?? String(error));
    }
    response.end();
  };
  const server = createServer(answer);
  servers.push(server);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  for (const user of ["ann", "ben"]) {
    await (await fetch(`http://127.0.0.1:${port}/?u=${user}`)).text();
  }
  return got;
}

describe("a request gets no shared instance from", () => {
  const before: Record<string, Way> = {
    "a child container of one's own": (app) => {
      const child = custom(app.createChild());
      return () => child.get(Cart);
    },
    "a child container that is bound in the root": (app) => {
      app.bind("child").toConstantValue(custom(app.createChild()));
      return (scope) => scope.get<Container>("child").get(Cart);
    },
    "a child container made anew for each request": () => (scope) =>
      custom(scope.createChild()).get(Cart),
    "a parent container": (app) => {
      app.parent = custom(new Container());
    },
    "a container of one's own": () => {
      const own = custom(new Container());
      return () => own.get(Cart);
    },
    "two containers merged": () => {
      const merged = Container.merge(custom(new Container()), new Container());
      return () => (merged as Container).get(Cart);
    },
    "getAsync() of a container of one's own": () => {
      const own = custom(new Container());
      return () => own.getAsync(Cart);
    },
    "getAll() of a container of one's own": () => {
      const own = custom(new Container());
      return () => own.getAll(Cart)[0];
    },
    "a factory for a container of one's own": () => {
      const own = custom(new Container());
      own.bind("factory").toAutoFactory(Cart);
      return () => own.get<() => Cart>("factory")();
    },
    "a service that has it as a dependency": () => {
      @injectable()
      class Checkout {
        constructor(@inject(Cart) public readonly cart: Cart) {}
      }
      const own = custom(new Container());
      own.bind(Checkout).toSelf();
      return () => own.get(Checkout).cart;
    },
    "a dynamic value": () => {
      const own = new Container();
      own
        .bind(Cart)
        .toDynamicValue(() => new Cart())
        .inScope("tenant");
      return () => own.get(Cart);
    },
    "an async dynamic value": () => {
      const own = new Container();
      own
        .bind(Cart)
        .toDynamicValue(async () => new Cart())
        .inScope("tenant");
      return () => own.getAsync(Cart);
    },
    "a scope set while the instance is made": () => {
      const own = new Container();
      const later = own.bind(Cart).toDynamicValue(() => {
        later.inScope("tenant");
        return new Cart();
      });
      return () => own.get(Cart);
    },
    "a module's binding of a controller, asked for as a service": (app) => {
      app.load(CreateModule([CartController], "tenant"));
      return (scope) => scope.get(Symbol.for("CartController"));
    },
    "a second AppContainer": () => {
      const second = new AppContainer();
      second.create([CreateModule([Cart], "tenant")]);
      return () => second.Container.get(Symbol.for("Cart"));
    },
  };

  it.each(Object.entries(before))("%s", async (_name, way) => {
    const app = new Container();
    const find = (await way(app)) ?? ((scope: Container) => scope.get(Cart));
    refuseCustomScopes(app, "App");

    expect(await twoRequests(app, find)).toEqual(["EXP4013", "EXP4013"]);
  });

  const after: Record<string, Way> = {
    "a binding made in a handler": () => (scope) => custom(scope).get(Cart),
    "a binding that a handler makes in the application's container":
      (app) => () => {
        if (!app.isBound(Cart)) custom(app);
        return app.get(Cart);
      },
  };

  it.each(Object.entries(after))("%s", async (_name, way) => {
    const app = new Container();
    refuseCustomScopes(app, "App");
    const find = (await way(app)) as Find;

    expect((await twoRequests(app, find))[0]).toBe("EXP4013");
  });

  it("a binding syntax kept from before the start", async () => {
    const app = new Container();
    const kept = app.bind(Cart).toSelf();
    refuseCustomScopes(app, "App");
    kept.inScope("tenant");

    expect(await twoRequests(app, (scope) => scope.get(Cart))).toEqual([
      "EXP4013",
      "EXP4013",
    ]);
  });

  it("a snapshot from before the start, restored after it", async () => {
    const app = custom(new Container());
    app.snapshot();
    app.rebind(Cart).toSelf().inTransientScope();
    refuseCustomScopes(app, "App");
    app.restore();

    expect(await twoRequests(app, (scope) => scope.get(Cart))).toEqual([
      "EXP4013",
      "EXP4013",
    ]);
  });
});

describe("once the application has started, the line itself is refused:", () => {
  const module = (): interfaces.ContainerModule =>
    CreateModule([Cart], "tenant");
  const lines: Record<string, (app: Container) => unknown> = {
    "bind().inScope()": custom,
    "a module": (app) => app.load(module()),
    "Provider.register()": (app) =>
      new ProviderManager(app).register(Cart, "tenant"),
    "rebind().inScope()": (app) => {
      app.bind(Cart).toSelf();
      app.rebind(Cart).toSelf().inScope("tenant");
    },
    "unload and load": (app) => {
      const empty = CreateModule([]);
      app.load(empty);
      app.unload(empty);
      app.load(module());
    },
    "a child container": (app) => custom(app.createChild()),
    "a child of a child": (app) => custom(app.createChild().createChild()),
    "a binding after a snapshot was restored": (app) => {
      app.snapshot();
      app.restore();
      custom(app);
    },
    "a service that extends a controller": (app) =>
      app.bind(CartService).toSelf().inScope("tenant"),
  };

  it.each(Object.entries(lines))("%s", (_name, line) => {
    const app = new Container();
    refuseCustomScopes(app, "App");

    expect(() => line(app)).toThrow(expect.objectContaining(refused));
  });

  it("loadAsync() that nobody awaited", async () => {
    const app = new Container();
    const loading = app.loadAsync(
      new AsyncContainerModule(async (bind) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        bind(Cart).toSelf().inScope("tenant");
      }),
    );
    refuseCustomScopes(app, "App");

    await expect(loading).rejects.toMatchObject(refused);
    // Bound, with the scope that it had before the line that failed.
    expect(app.get(Cart)).not.toBe(app.get(Cart));
  });

  it("but not the scope of a controller, which requests do not use", () => {
    const app = new Container();
    refuseCustomScopes(app, "App");

    expect(() =>
      app.load(CreateModule([CartController, OrderController], "tenant")),
    ).not.toThrow();
  });

  it("a lazy module names every class at once, and stays out", async () => {
    @injectable()
    class Wishlist {}
    const app = new Container();
    const loader = createLazyModuleLoader(app);
    loader.register(
      createLazyModule(() => CreateModule([Cart, Wishlist], "tenant"), {
        name: "Shop",
      }),
    );
    refuseCustomScopes(app, "App");

    await expect(loader.load("Shop")).rejects.toMatchObject({
      ...refused,
      message: expect.stringMatching(
        /^Cart and Wishlist \(scope "tenant"\) have [^]*Requested by: Shop\n/,
      ),
    });
    expect(app.isBound(Cart)).toBe(false);
    // The load has not switched the refusal off.
    expect(() => custom(app)).toThrow(expect.objectContaining(refused));
  });
});

describe("the check at the start", () => {
  it("accepts a scope that was corrected before it", () => {
    const app = new Container();
    const kept = app.bind(Cart).toSelf();
    kept.inScope("tenant");
    kept.inSingletonScope();
    refuseCustomScopes(app, "App");

    expect(app.get(Cart)).toBe(app.get(Cart));
  });

  it("refuses a service that extends a controller", () => {
    const app = new Container();
    app.load(CreateModule([CartService, OrderController], "tenant"));

    expect(() => refuseCustomScopes(app, "App")).toThrow(
      /^CartService \(scope "tenant"\) has one instance/,
    );
  });
});

it("names the class, its scope, who asked, why and the fix", () => {
  @injectable()
  class Checkout {
    constructor(@inject(Cart) public readonly cart: Cart) {}
  }
  const own = custom(new Container());
  own.bind(Checkout).toSelf();

  expect(() => own.get(Checkout)).toThrow(
    expect.objectContaining({
      ...refused,
      message: [
        'Cart (scope "tenant") has one instance, shared by all requests and all users.',
        "  Requested by: Checkout (constructor argument 0)",
        "  Why: a custom scope has one instance for its name, not one for each value such as each tenant.",
        "  Fix: register it with @provideSingleton(), or bind(X).to(X).inSingletonScope(), and pass the tenant's or user's id in each call. Keep no user's or customer's data in a field.",
        "  Code: EXP4013",
      ].join("\n"),
    }),
  );
});

describe("a built-in scope is as it was, before and after the start:", () => {
  @injectable()
  class Pair {
    constructor(
      @inject(Cart) public readonly one: Cart,
      @inject(Cart) public readonly two: Cart,
    ) {}
  }
  const scopes = [
    ["singleton", "inSingletonScope", true, true],
    ["request", "inRequestScope", true, false],
    ["transient", "inTransientScope", false, false],
  ] as const;

  it.each(scopes)("%s", async (_name, set, inOneGet, inTwo) => {
    for (const started of [false, true]) {
      for (const isAsync of [false, true]) {
        const app = new Container();
        if (started) refuseCustomScopes(app, "App");
        app.bind(Pair).toSelf();
        const to = app.bind(Cart);
        const bound = isAsync
          ? to.toDynamicValue(async () => new Cart())
          : to.toSelf();
        bound[set]();

        const first = await app.getAsync(Pair);
        const second = await app.createChild().getAsync(Pair);
        expect(first.one === first.two).toBe(inOneGet);
        expect(first.one === second.one).toBe(inTwo);
      }
    }
  });
});
