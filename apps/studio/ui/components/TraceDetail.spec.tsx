import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { useAppStore } from "../stores/app-store";
import type { RecordedExchange } from "../types";
import { TraceDetail } from "./TraceDetail";

/** What the panel shows for an exchange whose request and response have this. */
function shown(request: object, response: object): string {
  const exchange = {
    id: "a",
    request: {
      id: "a",
      traceId: "",
      timestamp: 1,
      method: "POST",
      path: "/upload",
      url: "/upload",
      headers: {},
      query: {},
      ...request,
    },
    response: {
      id: "b",
      requestId: "a",
      traceId: "",
      timestamp: 1,
      statusCode: 200,
      statusMessage: "OK",
      headers: {},
      duration: 1,
      ...response,
    },
  } as RecordedExchange;
  // A render on the server reads the state the store began with.
  Object.assign(useAppStore.getInitialState(), {
    exchanges: [exchange],
    selectedExchangeId: "a",
  });
  return renderToStaticMarkup(<TraceDetail />);
}

afterEach(() => {
  Object.assign(useAppStore.getInitialState(), {
    exchanges: [],
    selectedExchangeId: null,
  });
});

describe("TraceDetail", () => {
  it("says why a body was not recorded, where the body would be", () => {
    const html = shown({ bodyLeftOut: "size" }, { bodyLeftOut: "stream" });

    expect(html).toMatch(
      /Request Body.*The body was not recorded: it is larger than 1 MiB\..*Response Headers/s,
    );
    expect(html).toMatch(
      /Response Body.*The body was not recorded: it was sent as a stream\./s,
    );
  });

  it("shows no body where none was recorded without a reason", () => {
    const html = shown({}, {});
    expect(html).toContain("Response Headers");
    expect(html).not.toMatch(/Request Body|Response Body|not recorded/);
  });
});
