// @openticker/plugin-sdk: what a plugin author imports (ADR 0004, ADR 0014).
//
// A plugin is `defineSource({ id, fetch })` plus a `plugin.json`. Everything the core trusts
// (hosts, refresh intervals, config schema) is in `plugin.json`; the code only fetches and
// normalizes. Plugins run in a Web Worker with no `fetch`, DOM or Tauri access: the network is
// `ctx.http`, which the core checks against the plugin's declared hosts.
//
// The item contract and the API version come from the Rust model via @openticker/core (ADR 0010).
// Only the contract (`@openticker/core/types`), never the renderer: plugins don't get the DOM.

import type {
  Feed,
  HttpErrorData,
  HttpErrorKind,
  TickerItem,
  WireHttpAuth,
} from "@openticker/core/types";

export type {
  Feed,
  FeedEntry,
  HttpErrorData,
  HttpErrorKind,
  TickerItem,
} from "@openticker/core/types";
export { PLUGIN_API_VERSION } from "@openticker/core/types";

/**
 * Names one of the plugin's own keys for the core to add to a request. The plugin never sees the
 * key (ADR 0008, ADR 0014).
 */
export type HttpAuth =
  | { readonly secret: string; readonly header: string; readonly query?: never }
  | { readonly secret: string; readonly query: string; readonly header?: never };

// Stricter than the generated wire type (it can't set both), but always sendable as one: this
// fails to compile if the two drift apart.
type Assert<T extends true> = T;
type _AuthFitsTheWire = Assert<HttpAuth extends WireHttpAuth ? true : false>;

export interface HttpOptions {
  readonly auth?: HttpAuth | undefined;
}

/** Network access, through the core: rate limits, caching and declared hosts only. */
export interface Http {
  /** GETs `url` and parses it as JSON. Rejects with an {@link HttpError}. */
  getJson<T = unknown>(url: string, options?: HttpOptions): Promise<T>;
  /** GETs `url` as text. Rejects with an {@link HttpError}. */
  getText(url: string, options?: HttpOptions): Promise<string>;
  /**
   * GETs an RSS, Atom or JSON Feed document, parsed by the core: entries with plain-text titles
   * and http(s) links only (ADR 0022). Rejects with an {@link HttpError}; `invalid-response` if it
   * isn't a feed.
   */
  getFeed(url: string, options?: HttpOptions): Promise<Feed>;
}

export interface Log {
  info(message: string): void;
  warn(message: string): void;
}

/** What `fetch` gets besides its config. */
export interface SourceContext {
  readonly http: Http;
  readonly log: Log;
  /** Milliseconds since the Unix epoch; use it for `updatedAt` so tests can fix the time. */
  now(): number;
}

/** What `fetch` returns. */
export interface FetchResult {
  readonly items: readonly TickerItem[];
  /**
   * When to refresh next, if not the usual `refreshMs`: sooner for a live game, later when idle.
   * The core never goes below the manifest's `minRefreshMs`.
   */
  readonly nextRefreshMs?: number | undefined;
}

/** A source plugin. */
export interface SourceDefinition<Config = unknown> {
  /** Must equal the `id` in `plugin.json`. */
  readonly id: string;
  fetch(ctx: SourceContext, config: Config): Promise<FetchResult>;
}

export class HttpError extends Error {
  override readonly name = "HttpError";

  constructor(
    readonly kind: HttpErrorKind,
    message: string,
    /** The HTTP status, for `status` and `rate-limited`. */
    readonly status?: number,
    /** How long the server asked to wait, for `rate-limited`. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }

  /** Rebuilds an error from its plain data. */
  static from(data: HttpErrorData): HttpError {
    return new HttpError(data.kind, data.message, data.status, data.retryAfterMs);
  }

  /** As plain data, for sending across a message boundary. */
  toData(): HttpErrorData {
    // Absent fields are left out, as the core sends them.
    return {
      kind: this.kind,
      message: this.message,
      ...(this.status === undefined ? {} : { status: this.status }),
      ...(this.retryAfterMs === undefined ? {} : { retryAfterMs: this.retryAfterMs }),
    };
  }
}

/**
 * Whether `err` is an {@link HttpError}. Prefer this to `instanceof`, which fails for errors made
 * by another copy of the SDK.
 */
export function isHttpError(err: unknown): err is HttpError {
  return err instanceof Error && err.name === "HttpError" && "kind" in err;
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Declares a source plugin. */
export function defineSource<Config = unknown>(
  definition: SourceDefinition<Config>,
): SourceDefinition<Config> {
  if (!KEBAB.test(definition.id) || definition.id.length > 64) {
    throw new Error(`plugin id ${JSON.stringify(definition.id)} must be kebab-case`);
  }
  if (typeof definition.fetch !== "function") {
    throw new Error(`plugin ${definition.id} has no fetch()`);
  }
  return Object.freeze({ ...definition });
}
