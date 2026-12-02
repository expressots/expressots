// When the request-path development warnings fire, and what they say.
//
// `devWarning` is replaced here, so each case is judged on its own: the
// real one prints a warning once per process. `dev-warnings-request.spec.ts`
// covers the real thing in a running application.

import "reflect-metadata";
import type { Request } from "express";
import { devWarning } from "@expressots/core";
import { PARAMETER_TYPE } from "./constants";
import { body, controller, Post } from "./decorators";
import { warnIfBodyNotParsed, warnIfBodyTypeUnknown } from "./dev-warnings";
import type { ParameterMetadata } from "./interfaces";

jest.mock("@expressots/core", () => ({
  ...jest.requireActual("@expressots/core"),
  devWarning: jest.fn(),
}));

const devWarningMock = devWarning as jest.MockedFunction<typeof devWarning>;

/** The code and text of the only warning raised. */
function raised(): { code: string; summary: string; why?: string; fix?: string } {
  expect(devWarningMock).toHaveBeenCalledTimes(1);
  const [code, describe] = devWarningMock.mock.calls[0];
  const text = describe();
  return { code, summary: text.summary, why: text.details?.why, fix: text.details?.fix };
}

function request(headers: Record<string, string>, parsedBody?: unknown): Request {
  return { headers, body: parsedBody } as unknown as Request;
}

const bodyParameter: Array<ParameterMetadata> = [
  { index: 0, injectRoot: false, type: PARAMETER_TYPE.BODY },
];
const queryParameter: Array<ParameterMetadata> = [
  { index: 0, injectRoot: false, type: PARAMETER_TYPE.QUERY },
];

beforeEach(() => {
  devWarningMock.mockReset();
});

describe("warnIfBodyNotParsed", () => {
  const json = { "content-type": "application/json; charset=utf-8", "content-length": "17" };

  it("warns when the handler takes the body, the request had one, and it is undefined", () => {
    warnIfBodyNotParsed(request(json), bodyParameter, "UserController.create");

    const warning = raised();
    expect(warning.code).toBe("EXP2001");
    expect(warning.summary).toBe(
      "@body() is undefined in UserController.create, but the request carried a body.",
    );
    expect(warning.why).toContain('none accepts the content type "application/json"');
    expect(warning.fix).toContain("this.Middleware.parse()");
  });

  it("counts a chunked request as carrying a body", () => {
    warnIfBodyNotParsed(
      request({ "content-type": "application/json", "transfer-encoding": "chunked" }),
      bodyParameter,
      "UserController.create",
    );

    expect(raised().code).toBe("EXP2001");
  });

  it("says so when the request names no content type", () => {
    warnIfBodyNotParsed(request({ "content-length": "5" }), bodyParameter, "UserController.create");

    expect(raised().why).toContain("the request has no Content-Type");
  });

  it("keeps only media-type characters from the client's header", () => {
    warnIfBodyNotParsed(
      request({ "content-type": 'text/"pl ain\u001b[31m; x=y', "content-length": "5" }),
      bodyParameter,
      "UserController.create",
    );

    expect(raised().why).toContain('the content type "text/plain31m"');
  });

  it("is quiet when the body was parsed", () => {
    warnIfBodyNotParsed(request(json, { name: "ada" }), bodyParameter, "UserController.create");

    expect(devWarningMock).not.toHaveBeenCalled();
  });

  it("is quiet when a parser ran and found the body empty", () => {
    warnIfBodyNotParsed(request(json, {}), bodyParameter, "UserController.create");

    expect(devWarningMock).not.toHaveBeenCalled();
  });

  it("is quiet when the request carried no body", () => {
    warnIfBodyNotParsed(request({}), bodyParameter, "UserController.create");
    warnIfBodyNotParsed(request({ "content-length": "0" }), bodyParameter, "UserController.create");

    expect(devWarningMock).not.toHaveBeenCalled();
  });

  it("is quiet, and does not throw, for a request object without headers", () => {
    const bare = { body: undefined } as unknown as Request;

    expect(() => warnIfBodyNotParsed(bare, bodyParameter, "UserController.create")).not.toThrow();
    expect(devWarningMock).not.toHaveBeenCalled();
  });

  it("is quiet when the handler does not take the body", () => {
    warnIfBodyNotParsed(request(json), queryParameter, "UserController.list");
    warnIfBodyNotParsed(request(json), undefined, "UserController.raw");

    expect(devWarningMock).not.toHaveBeenCalled();
  });
});

describe("warnIfBodyTypeUnknown", () => {
  class CreateUserDto {
    nickname!: string;
  }

  /** A controller as a build without decorator metadata leaves it. */
  function withoutMetadata(): new () => unknown {
    @controller("/no-metadata")
    class NoMetadataController {
      @Post("/") create(@body() dto: CreateUserDto): CreateUserDto {
        return dto;
      }
      @Post("/ping") ping(): string {
        return "pong";
      }
    }
    Reflect.deleteMetadata("design:paramtypes", NoMetadataController.prototype, "create");
    Reflect.deleteMetadata("design:paramtypes", NoMetadataController.prototype, "ping");
    return NoMetadataController;
  }

  it("warns when a handler takes the body and no type was emitted for it", () => {
    warnIfBodyTypeUnknown(withoutMetadata(), "create");

    const warning = raised();
    expect(warning.code).toBe("EXP3001");
    expect(warning.summary).toBe(
      "Validation is on, but the type of @body() in NoMetadataController.create is unknown at runtime, so its rules are not applied.",
    );
    expect(warning.why).toContain("emitted no decorator metadata");
    expect(warning.fix).toContain("@validatedBody(YourDto)");
  });

  it("looks at a handler once", () => {
    const controllerClass = withoutMetadata();

    warnIfBodyTypeUnknown(controllerClass, "create");
    warnIfBodyTypeUnknown(controllerClass, "create");

    expect(devWarningMock).toHaveBeenCalledTimes(1);
  });

  it("is quiet for a handler that does not take the body", () => {
    warnIfBodyTypeUnknown(withoutMetadata(), "ping");

    expect(devWarningMock).not.toHaveBeenCalled();
  });

  it("is quiet when the build emitted metadata, whatever the type", () => {
    interface Loose {
      anything: unknown;
    }
    @controller("/with-metadata")
    class WithMetadataController {
      @Post("/dto") dto(@body() dto: CreateUserDto): CreateUserDto {
        return dto;
      }
      @Post("/loose") loose(@body() value: Loose): Loose {
        return value;
      }
    }

    warnIfBodyTypeUnknown(WithMetadataController, "dto");
    warnIfBodyTypeUnknown(WithMetadataController, "loose");

    expect(devWarningMock).not.toHaveBeenCalled();
  });
});
