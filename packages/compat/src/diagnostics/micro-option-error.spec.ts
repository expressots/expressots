// micro's own copy, from its source: the package exports none of these.
import { optionError } from "../../../micro/src/middleware/option-error";
import { frameworkErrorCodes } from "@expressots/core-v5/diagnostics";
import { FrameworkError } from "@expressots/core-v5/diagnostics";

// @expressots/micro cannot import core, which depends on it, so its
// middleware builds the error for a wrong option itself. These tests keep
// that error equal to core's FrameworkError in all a tool reads.
describe("a middleware option error, compared with FrameworkError", () => {
  it.each([[undefined], ["every site could act as the user."]])(
    "has the same name, message, code and details (why: %s)",
    (why) => {
      const fix = "Name the origins.";
      const requestedBy = "cors({ origin })";
      const built = optionError("cors", "origin", true, fix, why);
      const core = new FrameworkError(
        "cors() cannot use true as origin.",
        "EXP4006",
        { requestedBy, ...(why && { why }), fix },
      );

      expect(built).toBeInstanceOf(Error);
      expect({ ...built, message: built.message }).toEqual({
        ...core,
        message: core.message,
      });
      expect(frameworkErrorCodes).toHaveProperty(core.code);
    },
  );
});
