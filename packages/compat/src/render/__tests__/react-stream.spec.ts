/** A React page that fails, for what it is piped into. */
import { PassThrough } from "node:stream";
import { ReactAdapter } from "../adapters/react-adapter";

/** The stream of a component that throws while React renders it. */
function failingPage(): NodeJS.ReadableStream {
  const adapter = Object.assign(new ReactAdapter(), {
    logger: { info() {}, error() {} },
    react: { createElement: () => ({}) },
    loadComponentSync: () => () => null,
    reactDomServer: {
      renderToPipeableStream: () => ({
        pipe: (page: PassThrough) => {
          page.on("error", () => {});
          setImmediate(() => page.destroy(new Error("the component failed")));
        },
      }),
    },
  });
  return (adapter as ReactAdapter).renderStream("home", {});
}

const pause = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 20));

it("closes the target when the page fails later", async () => {
  const target = failingPage().pipe(new PassThrough());
  await pause();
  expect(target.destroyed).toBe(true);
});

it("closes the target when the page has failed before", async () => {
  const page = failingPage();
  await pause();
  expect(page.pipe(new PassThrough()).destroyed).toBe(true);
});

it("leaves the target to a caller who listens for the error", async () => {
  const page = failingPage();
  const errors: Array<Error> = [];
  page.on("error", (error) => errors.push(error));
  await pause();
  const target = page.pipe(new PassThrough());
  expect(errors).toHaveLength(1);
  expect(target.destroyed).toBe(false);
});
