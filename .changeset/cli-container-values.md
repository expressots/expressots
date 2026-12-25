---
"@expressots/cli": patch
---

`containerize`, `cicd` and `migrate` write the values of a project's own files so that the generated file can be read:

- The production image copies the `outDir` of the project's tsconfig, not always `dist`. The name may have spaces and letters of any language, as may env files and workspace folders.
- A value that cannot be written stops the command before the first file: it names the value, the file that has it and what to change. This is for `outDir`, `sourceRoot`, `entryPoint`, workspace folders and the version of pnpm. An env file with such a name is left out, with a warning.
- The image name in `Jenkinsfile`, `azure-pipelines.yml` and the `docker:build` script is always one that Docker takes.
