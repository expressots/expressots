import { type ContainerModule, CreateModule } from "@expressots/core";
import { FileController } from "./file.controller";

export const FileModule: ContainerModule = CreateModule([FileController]);
