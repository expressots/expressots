import { Container, inject, injectable, Scope } from "../../di/inversify.js";
import { ProviderManager } from "../provider-manager.js";
import { BaseRepository, InMemoryDBProvider } from "./db.provider.js";
import type { IEntity } from "./schema/entity.interface.js";

interface User extends IEntity {
  name: string;
}

// Both classes as the documentation of the in-memory database writes them.
@injectable()
class UserService {
  constructor(
    @inject(InMemoryDBProvider) readonly database: InMemoryDBProvider,
  ) {}
}

@injectable()
class UserRepository extends BaseRepository<User> {
  constructor(@inject(InMemoryDBProvider) db: InMemoryDBProvider) {
    super(db, "users");
  }
}

describe("the in-memory database from the container", () => {
  let container: Container;
  let providers: ProviderManager;
  beforeEach(() => {
    container = new Container();
    providers = new ProviderManager(container);
    providers.register(InMemoryDBProvider, Scope.Singleton);
  });

  it("is injected after Provider.register()", () => {
    container.bind(UserService).toSelf();
    expect(container.get(UserService).database).toBe(
      providers.get(InMemoryDBProvider),
    );
  });

  it("is injected into a repository that extends BaseRepository", async () => {
    container.bind(UserRepository).toSelf();
    const ada = await container
      .get(UserRepository)
      .create({ data: { name: "Ada" } });
    expect(
      await providers.get(InMemoryDBProvider).table<User>("users").findMany(),
    ).toEqual([ada]);
  });
});
