// Test helpers for plugins: a fake `ctx` that serves saved responses (fixtures) and never touches
// the network. `import { fakeContext } from "@openticker/plugin-sdk/testing"`.

import { type Feed, type HttpAuth, HttpError, type HttpOptions, type SourceContext } from "./index";

/**
 * A saved response: a parsed JSON value or text, a parsed feed (a `.feed.json` fixture; `null`
 * for a body that isn't a feed), or an error to reject with.
 */
export type FakeResponse = unknown;

export interface FakeRequest {
  readonly url: string;
  readonly as: "json" | "text" | "feed";
  readonly auth?: HttpAuth;
}

export interface FakeContext extends SourceContext {
  /** Every request made, in order. */
  readonly requests: readonly FakeRequest[];
  /** Every info message logged. */
  readonly infos: readonly string[];
  /** Every warning logged. */
  readonly warnings: readonly string[];
}

export interface FakeContextOptions {
  /**
   * Responses by exact URL. An `HttpError` value is thrown instead of returned. A string is the
   * raw body: `getJson` parses it, so a JSON string value must be given quoted (`'"foo"'`).
   */
  readonly responses?: Readonly<Record<string, FakeResponse>>;
  /** The fixed time `ctx.now()` returns. */
  readonly now?: number;
}

/**
 * A `ctx` for tests. Requests to URLs not in `responses` reject with `HttpError("not-allowed")`,
 * like a host the plugin didn't declare.
 */
export function fakeContext(options: FakeContextOptions = {}): FakeContext {
  const responses = options.responses ?? {};
  const requests: FakeRequest[] = [];
  const infos: string[] = [];
  const warnings: string[] = [];

  const respond = async (url: string, as: FakeRequest["as"], opts?: HttpOptions) => {
    requests.push(opts?.auth ? { url, as, auth: opts.auth } : { url, as });
    if (!Object.hasOwn(responses, url)) {
      throw new HttpError("not-allowed", `no saved response for ${url}`);
    }
    const response = responses[url];
    if (response instanceof HttpError) throw response;
    // A copy, as the real boundary sends: a plugin can't change the next response. Fixtures are
    // JSON, so a JSON round trip copies them (and plugins' ES2022 lib has no structuredClone).
    return response === undefined ? undefined : JSON.parse(JSON.stringify(response));
  };

  return {
    requests,
    infos,
    warnings,
    http: {
      async getJson<T>(url: string, opts?: HttpOptions): Promise<T> {
        const response = await respond(url, "json", opts);
        if (typeof response !== "string") return response as T;
        // A raw body is parsed, as the core would.
        try {
          return JSON.parse(response) as T;
        } catch {
          throw new HttpError("invalid-response", `${url} is not JSON`);
        }
      },
      async getText(url: string, opts?: HttpOptions): Promise<string> {
        const response = await respond(url, "text", opts);
        return typeof response === "string" ? response : JSON.stringify(response);
      },
      async getFeed(url: string, opts?: HttpOptions): Promise<Feed> {
        const response = await respond(url, "feed", opts);
        // The core parses feeds; a fixture that didn't parse is saved as null.
        if (typeof response !== "object" || response === null) {
          throw new HttpError("invalid-response", `${url} is not an RSS, Atom or JSON feed`);
        }
        return response as Feed;
      },
    },
    log: {
      info(message: string) {
        infos.push(message);
      },
      warn(message: string) {
        warnings.push(message);
      },
    },
    now: () => options.now ?? 0,
  };
}
