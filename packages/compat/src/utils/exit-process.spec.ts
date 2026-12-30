import { exitCanHang, exitProcess } from "./exit-process";

// How it ends a process is tested with the adapter's copy.
it.each([
  ["22.24.0", false],
  ["24.0.0", true],
  ["26.15.0", true],
  ["26.15.1", false],
  ["27.0.0", false],
])("is right about Node %s", (node, expected) => {
  expect(exitCanHang({ node })).toBe(expected);
  expect(exitCanHang({ node, bun: "1.5.0" })).toBe(false);
});

it("exits with the code it gets", () => {
  const exit = jest
    .spyOn(process, "exit")
    .mockImplementation((() => {}) as () => never);
  exitProcess(3);
  expect(exit).toHaveBeenCalledWith(3);
  exit.mockRestore();
});
