import {
  AppExpress,
  setupAuthorizationForExpress,
} from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { AuthController, GoogleOAuthClient } from "./auth/auth.controller";
import { SessionAuthProvider } from "./auth/session-auth.provider";
import { UserController } from "./users/user.controller";

export class App extends AppExpress {
  private readonly container: AppContainer = this.configContainer([
    CreateModule([
      AuthController,
      UserController,
      GoogleOAuthClient,
      SessionAuthProvider,
    ]),
  ]);

  globalConfiguration(): void {
    this.setGlobalRoutePrefix("/api");
  }

  async configureServices(): Promise<void> {
    this.Middleware.applyPreset("api");

    setupAuthorizationForExpress(
      this.container.Container,
      {
        enablePreloading: true,
        enableCaching: true,
      },
      this.Middleware,
      SessionAuthProvider,
    );
  }

  async postServerInitialization(): Promise<void> {}

  async serverShutdown(): Promise<void> {}
}
