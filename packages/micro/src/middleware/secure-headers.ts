import type { Middleware } from "../micro.js";
import { checkOptions, optionError } from "./option-error.js";
import { headerWriter, onResponse } from "./response-headers.js";

/**
 * A directive of the content security policy, in camelCase.
 * @public API
 */
export type CspDirective =
  | "baseUri"
  | "childSrc"
  | "connectSrc"
  | "defaultSrc"
  | "fontSrc"
  | "formAction"
  | "frameAncestors"
  | "frameSrc"
  | "imgSrc"
  | "manifestSrc"
  | "mediaSrc"
  | "objectSrc"
  | "reportTo"
  | "reportUri"
  | "requireTrustedTypesFor"
  | "sandbox"
  | "scriptSrc"
  | "scriptSrcAttr"
  | "scriptSrcElem"
  | "styleSrc"
  | "styleSrcAttr"
  | "styleSrcElem"
  | "trustedTypes"
  | "upgradeInsecureRequests"
  | "workerSrc";

/**
 * A content security policy written as changes to helmet's default one.
 * @public API
 */
export interface CspOptions {
  /**
   * Directives that replace the default policy's own, e.g.
   * `{ scriptSrc: ["'self'", "https://cdn.example.com"] }`. `[]` is a
   * directive with no value, and `null` leaves the directive out.
   */
  directives?: { [Name in CspDirective]?: ReadonlyArray<string> | string | null };
  /** Report what the policy would block, and block nothing. */
  reportOnly?: boolean;
}

/**
 * Options of {@link secureHeaders}, named as in helmet: a header's value, or
 * `false` to leave the header out. Four are sent by default; the others only
 * when given.
 * @public API
 */
export interface SecureHeadersOptions {
  /** Not sent unless given: the policy as a string, or changes to helmet's, which `{}` sends as it is. */
  contentSecurityPolicy?: false | string | CspOptions;
  /** Stops a page from loading what does not opt in. */
  crossOriginEmbedderPolicy?: false | "require-corp" | "credentialless" | "unsafe-none";
  crossOriginOpenerPolicy?:
    false | "same-origin" | "same-origin-allow-popups" | "noopener-allow-popups" | "unsafe-none";
  /** Defaults to `"same-origin"`. */
  crossOriginResourcePolicy?: false | "same-origin" | "same-site" | "cross-origin";
  originAgentCluster?: false | "?1" | "?0";
  /** E.g. `"camera=(), geolocation=()"`. */
  permissionsPolicy?: false | string;
  /** Defaults to `"no-referrer"`. */
  referrerPolicy?:
    | false
    | "no-referrer"
    | "no-referrer-when-downgrade"
    | "same-origin"
    | "origin"
    | "strict-origin"
    | "origin-when-cross-origin"
    | "strict-origin-when-cross-origin"
    | "unsafe-url";
  /**
   * Not sent unless given, e.g. `"max-age=31536000; includeSubDomains"`: it is
   * for whoever ends TLS to say, and browsers keep to it until it expires.
   */
  strictTransportSecurity?: false | `max-age=${number}${string}`;
  /** Defaults to `"nosniff"`. */
  xContentTypeOptions?: false | "nosniff";
  xDnsPrefetchControl?: false | "on" | "off";
  xDownloadOptions?: false | "noopen";
  /** Defaults to `"SAMEORIGIN"`. */
  xFrameOptions?: false | "DENY" | "SAMEORIGIN";
  xPermittedCrossDomainPolicies?: false | "none" | "master-only" | "by-content-type" | "all";
  xXssProtection?: false | "0";
}

/** helmet's default policy. */
const POLICY =
  "default-src 'self';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'self';img-src 'self' data:;object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests";

/**
 * Each option: the value sent by default (`""` for none), then the other
 * values it takes. `*` stands for any text. The header is the option's
 * name with dashes.
 */
const HEADERS: Record<keyof SecureHeadersOptions, string> = {
  contentSecurityPolicy: "|*",
  crossOriginEmbedderPolicy: "|require-corp|credentialless|unsafe-none",
  crossOriginOpenerPolicy:
    "|same-origin|same-origin-allow-popups|noopener-allow-popups|unsafe-none",
  crossOriginResourcePolicy: "same-origin|same-site|cross-origin",
  originAgentCluster: "|?1|?0",
  permissionsPolicy: "|*",
  referrerPolicy:
    "no-referrer|no-referrer-when-downgrade|same-origin|origin|strict-origin|origin-when-cross-origin|strict-origin-when-cross-origin|unsafe-url",
  strictTransportSecurity: "|max-age=31536000; includeSubDomains|max-age=*",
  xContentTypeOptions: "nosniff",
  xDnsPrefetchControl: "|off|on",
  xDownloadOptions: "|noopen",
  xFrameOptions: "SAMEORIGIN|DENY",
  xPermittedCrossDomainPolicies: "|none|master-only|by-content-type|all",
  xXssProtection: "|0",
};

const dashed = (name: string): string => name.replace(/[A-Z]/g, "-$&").toLowerCase();

/** helmet's policy with `directives` in place of its own. */
function policyWith(directives: NonNullable<CspOptions["directives"]>): string {
  const policy = new Map(
    POLICY.split(";").map((directive) => [directive.split(" ")[0], directive]),
  );
  for (const [option, value] of Object.entries(directives)) {
    const name = dashed(option);
    if (value === null) {
      policy.delete(name);
      continue;
    }
    const text = Array.isArray(value) ? value.join(" ") : value;
    // A keyword without its quotes is read as a host name, and blocks what it should allow.
    if (
      typeof text !== "string" ||
      /[;,]|(^|\s)(self|none|strict-dynamic|report-sample|wasm-unsafe-eval|unsafe-[a-z]+|nonce-\S+|sha(256|384|512)-\S+)(\s|$)/.test(
        text,
      )
    ) {
      throw optionError(
        "secureHeaders",
        option,
        value,
        `Give an array of sources, with keywords in single quotes: ["'self'", "https://cdn.example.com"].`,
      );
    }
    policy.set(name, text ? `${name} ${text}` : name);
  }
  return [...policy.values()].join(";");
}

/**
 * Send the security headers an API wants: `X-Content-Type-Options: nosniff`,
 * `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer` and
 * `Cross-Origin-Resource-Policy: same-origin`. The rest of helmet's are sent
 * when given a value. A header the handler sets itself stays as it is.
 *
 * @example
 * ```typescript
 * createApp([AppModule], {
 *   middleware: [secureHeaders({ xFrameOptions: "DENY" })],
 * });
 * ```
 * @throws FrameworkError EXP4006 when an option is not valid.
 * @public API
 */
export function secureHeaders(options: SecureHeadersOptions = {}): Middleware {
  const names = Object.keys(HEADERS) as Array<keyof SecureHeadersOptions>;
  checkOptions("secureHeaders", options, names);
  const headers: Record<string, string> = {};
  for (const name of names) {
    const [standard, ...others] = HEADERS[name].split("|");
    const values = standard ? [standard, ...others] : others;
    let header = dashed(name);
    let value: unknown = options[name] ?? (standard || false);
    if (value === false) continue;
    const policy = name === "contentSecurityPolicy";
    if (policy && typeof value === "object") {
      const changes = value as CspOptions;
      checkOptions(name, changes, ["directives", "reportOnly"]);
      value = policyWith(changes.directives ?? {});
      if (changes.reportOnly) header += "-report-only";
    }
    const allowed = values.some((item) =>
      item.endsWith("*")
        ? typeof value === "string" &&
          value.startsWith(item.slice(0, -1)) &&
          /^(?!max-age=(?!\d+(;|$)))[\t -~]+$/.test(value)
        : value === item,
    );
    if (!allowed) {
      const text = values.map((item) => (item === "*" ? "the header as a string" : `"${item}"`));
      throw optionError(
        "secureHeaders",
        name,
        value,
        `Use ${policy ? "{ directives }, " : ""}${text.join(", ")} or false.`,
      );
    }
    headers[header] = value as string;
  }
  const finish = headerWriter(headers);
  return function secureHeaders(_request, ctx) {
    onResponse(ctx, finish);
  };
}
