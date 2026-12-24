// The types of the v4 testing helpers, checked by the compiler. This file is
// compiled twice: by ts-jest, under `strict`, and by the test at its end, with
// the settings of the starter's tsconfig.json. Each `@ts-expect-error` must
// meet an error in both, or that compilation fails.

import path from "node:path";
import ts from "typescript";
import {
  createMock,
  createMockObject,
  mockProvider,
  spyOn,
  type CreateTestAppOptions,
  type ExtractDependencies,
  type ITestApp,
  type MockDependencies,
  type MockFunction,
  type MockOf,
  type MockProviderConfig,
  type MockProviderOptions,
  type MockProviderResult,
  type ServiceIdentifier,
} from "./index";

interface User {
  id: string;
  name: string;
}

class Database {
  query(sql: string): Promise<Array<User>> {
    return Promise.reject(new Error(sql));
  }
}

class UserRepository {
  readonly table = "users";
  constructor(private readonly db: Database) {}
  async findById(id: string): Promise<User | undefined> {
    return (await this.db.query(id))[0];
  }
  count(): number {
    return 0;
  }
}

class Mailer {
  // The same private name as UserRepository: `UserRepository & Mailer` is never.
  constructor(private readonly db: Database) {}
  send(to: string): Promise<void> {
    return this.db.query(to).then(() => undefined);
  }
}

class UserService {
  constructor(private readonly repo: UserRepository) {}
  getUser(id: string): Promise<User | undefined> {
    return this.repo.findById(id);
  }
}

class SignUp {
  constructor(
    readonly repo: UserRepository,
    readonly mailer: Mailer,
    readonly sender?: string,
  ) {}
}

class Clock {
  now(): number {
    return 0;
  }
}

class Box<T> {
  value?: T;
}

abstract class Shape {
  abstract area(): number;
}

class Locked {
  private constructor(readonly key: string) {}
  static open(): Locked {
    return new Locked("k");
  }
}

declare const app: ITestApp;
declare const user: User;

// --- What did not compile before ---------------------------------------------

export function acceptsClassesWithDependencies(): void {
  const { service, mocks } = mockProvider(UserService, {
    mocks: { UserRepository: { findById: jest.fn().mockResolvedValue(user) } },
  });
  void service.getUser("1").then((found) => found?.name);
  expect(mocks.UserRepository.findById).toHaveBeenCalledWith("1");
  mocks.UserRepository.findById.mockResolvedValue(user);

  const both = mockProvider(SignUp).mocks;
  both.UserRepository.findById.mockResolvedValue(user);
  both.Mailer.send.mockResolvedValue(undefined);

  // The type a `let` in a describe() is given.
  const result: MockProviderResult<UserService> = mockProvider(UserService);
  result.mocks.UserRepository.findById.mockResolvedValue(user);

  const repo = createMockObject(UserRepository);
  repo.findById.mockResolvedValue(user);
  repo.count.mockReturnValue(1);
  repo.table.toUpperCase();
  new UserService(repo);

  app.get(UserService).getUser("1");
  app.isBound(UserService);
  app.overrideProvider(UserService, { getUser: jest.fn() });
}

export const optionsWithDependencies: CreateTestAppOptions = {
  mockProviders: [
    { provide: UserService, useValue: { getUser: jest.fn() } },
    { provide: UserService, useClass: UserService },
    { provide: UserRepository, useFactory: () => ({ findById: jest.fn() }) },
  ],
};

// --- What compiled before, and has to go on ---------------------------------

type AnyArguments<T> = new (...args: Array<unknown>) => T;

export function compiledBefore(): void {
  // A class with no parameters, and the ways around the one that has them.
  const clock = mockProvider(Clock);
  clock.service.now().toFixed(0);
  clock.container.get(Clock);
  [clock.resetAllMocks, clock.clearAllMocks, clock.verifyAllMocks].forEach(
    (run) => run(),
  );
  mockProvider<Clock>(Clock, { autoMock: false, mockFramework: "vitest" });
  mockProvider(Box).service.value;
  mockProvider(UserService as AnyArguments<UserService>).service.getUser("1");
  mockProvider(UserService as new () => UserService).service.getUser("1");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockProvider(UserService as any, {
    mocks: { UserRepository: { findById: jest.fn() }, anything: 1 },
    additionalBindings: [{ provide: "KEY", useValue: "k" }],
  });

  // What tests do to reach a mock whose type is `{}`.
  const cast = UserService as AnyArguments<UserService>;
  const all = [
    mockProvider(cast).mocks,
    mockProvider(cast as unknown as new () => UserService).mocks,
    clock.mocks,
  ];
  for (const mocks of all) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mocks.UserRepository as any).findById.mockResolvedValue(user);
    (mocks.UserRepository as UserRepository).findById("1");
    (mocks.UserRepository as jest.Mocked<UserRepository>).count.mockReset();
    (mocks.UserRepository as Record<string, jest.Mock>).findById.mockReset();
    (mocks.UserRepository as { findById: jest.Mock }).findById.mockReset();
    (mocks.UserRepository as MockOf<UserRepository>).count.mockReset();
    (mocks["UserRepository"] as unknown as UserRepository).count();
    const anything: object | undefined = mocks.UserRepository;
    const map: Record<string, unknown> = mocks;
    const named: MockDependencies<UserService> = mocks;
    expect([anything, map, named, mocks?.UserRepository]).toBeDefined();
  }

  const mockClock = createMockObject(Clock);
  (mockClock as unknown as jest.Mocked<Clock>).now.mockReset();
  (mockClock as { now?: jest.Mock }).now?.mockReset();
  const asMap: Record<string, unknown> = mockClock;
  const asObject: object = mockClock;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const asAnyMap: Record<string, any> = mockClock;
  const fromCast = createMockObject(
    UserRepository as AnyArguments<UserRepository>,
  );
  (fromCast as unknown as UserRepository).count();
  (fromCast as unknown as jest.Mocked<UserRepository>).count.mockReset();
  createMockObject<Clock>(Clock);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createMockObject(UserRepository as any);
  expect([asMap, asAnyMap, asObject]).toBeDefined();

  app.get(Clock).now();
  app.get<Clock>(Clock).now();
  app.get<Clock>("Clock").now();
  app.get<User>(Symbol.for("User")).name;
  app.get(UserService as AnyArguments<UserService>).getUser("1");
  app.isBound("Clock");
  app.isBound(Clock);
  app.overrideProvider(Clock, { now: () => 1 });
  app.overrideProvider<Clock>("Clock", {});

  const id: ServiceIdentifier = Clock;
  if (typeof id === "function") new id(1);
  const identified: ServiceIdentifier<Clock> = Clock;
  if (typeof identified === "function") new identified("a", {}).now();
  const fromUnknown = Clock as AnyArguments<Clock>;
  const back: ServiceIdentifier<Clock> = fromUnknown;
  const config: MockProviderConfig<Clock> = {
    provide: Clock,
    useValue: { now: () => 1 },
    useFactory: () => ({}),
    useClass: Clock,
  };
  if (config.useClass) new config.useClass(1, "b").now();
  const options: MockProviderOptions<Clock> = { mocks: { Any: { a: 1 } } };
  mockProvider(Clock, options);
  const kept: MockProviderResult<Clock> = mockProvider(Clock);
  const list: Array<MockProviderConfig> = [
    config as MockProviderConfig,
    { provide: "KEY", useValue: createMockObject(Clock) },
  ];
  const parameters: ExtractDependencies<typeof UserService>[0] =
    new UserRepository(new Database());
  expect([back, kept, list, parameters]).toBeDefined();

  const mock: MockFunction<[string], number> = createMock<[string], number>();
  mock.mockReturnValue(1)("a").toFixed(0);
  spyOn(new Clock(), "now").mockReturnValue(2);
}

/** A helper of a test suite around the ones here. */
export function generic<T>(type: new (...args: Array<unknown>) => T): T {
  createMockObject(type);
  app.isBound(type);
  return mockProvider(type).service ?? app.get(type);
}

// --- What has to stay refused -----------------------------------------------

export function refused(): void {
  // @ts-expect-error an abstract class cannot be made
  mockProvider(Shape);
  // @ts-expect-error an abstract class cannot be made
  createMockObject(Shape);
  // @ts-expect-error an abstract class cannot be made
  app.get(Shape);
  // @ts-expect-error a private constructor
  mockProvider(Locked);
  // @ts-expect-error a private constructor
  createMockObject(Locked);
  // @ts-expect-error a private constructor
  app.isBound(Locked);
  // @ts-expect-error an object is not a class
  mockProvider({ getUser: () => user });
  // @ts-expect-error an object is not a class
  createMockObject({ getUser: () => user });
  // @ts-expect-error an object is not a class
  app.get({ getUser: () => user });
  // @ts-expect-error a plain object does not identify a provider
  app.overrideProvider({}, {});
  // @ts-expect-error a method the class does not have
  app.overrideProvider(UserService, { getUsr: jest.fn() });
  // @ts-expect-error a method the mocked class does not have
  createMockObject(UserRepository).findByld.mockReset();
  // @ts-expect-error a method no dependency has
  mockProvider(UserService).mocks.UserRepository.findByld;
}

export const refusedOptions: Array<MockProviderConfig> = [
  // @ts-expect-error an abstract class cannot take the provider's place
  { provide: UserService, useClass: Shape },
  // @ts-expect-error an object is not a class
  { provide: { getUser: () => user }, useValue: {} },
];

describe("the types of the testing helpers", () => {
  it("compile with the settings of the starter", () => {
    const starter = path.resolve(
      __dirname,
      "../../../../templates/application/tsconfig.json",
    );
    const { config } = ts.readConfigFile(starter, ts.sys.readFile);
    const { options } = ts.convertCompilerOptionsFromJson(
      config.compilerOptions,
      path.resolve(__dirname, "../.."),
    );
    expect(options).toMatchObject({ strict: true, noImplicitAny: false });
    const program = ts.createProgram([__filename], {
      ...options,
      noEmit: true,
      incremental: false,
      tsBuildInfoFile: undefined,
    });
    const found = ts
      .getPreEmitDiagnostics(program, program.getSourceFile(__filename))
      .map(({ file, start, messageText }) => {
        const line = file?.getLineAndCharacterOfPosition(start ?? 0).line ?? -1;
        return `${line + 1}: ${ts.flattenDiagnosticMessageText(messageText, "\n")}`;
      });

    expect(found).toEqual([]);
  }, 60_000);
});
