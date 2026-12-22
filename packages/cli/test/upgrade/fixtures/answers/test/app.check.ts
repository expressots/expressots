import { createTestApp } from "@expressots/core/testing";
import { App } from "../src/app";

export const start = async () => {
    const app = await createTestApp(App);
    return app;
};
