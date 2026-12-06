// The messages between the ticker page and the plugin worker, and the worker's side of them.
// Pure, so it runs in tests without a worker or Tauri.

import type {
  Feed,
  FetchRequest,
  HttpErrorData,
  HttpErrorKind,
  PluginResult,
  ReadAs,
  WireHttpAuth,
} from "@openticker/core/types";
import {
  type FetchResult,
  HttpError,
  type HttpOptions,
  isHttpError,
  type SourceContext,
} from "@openticker/plugin-sdk";

/** Page to worker. */
export type ToWorker =
  | { readonly type: "fetch"; readonly request: FetchRequest }
  | {
      readonly type: "http-reply";
      readonly callId: number;
      readonly ok: true;
      readonly value: unknown;
    }
  | {
      readonly type: "http-reply";
      readonly callId: number;
      readonly ok: false;
      readonly error: HttpErrorData;
    };

/** Worker to page. */
export type FromWorker =
  | {
      readonly type: "http";
      readonly callId: number;
      readonly requestId: string;
      readonly url: string;
      readonly readAs: ReadAs;
      readonly auth: WireHttpAuth | null;
    }
  | { readonly type: "result"; readonly requestId: string; readonly result: PluginResult };

/** A plugin as the worker runs it; its config is whatever the core sends. */
export interface RunnableSource {
  readonly id: string;
  fetch(ctx: SourceContext, config: never): Promise<FetchResult>;
}

const KINDS: readonly HttpErrorKind[] = [
  "rate-limited",
  "status",
  "network",
  "not-allowed",
  "too-large",
  "invalid-response",
];

/**
 * What `invoke("plugin_http")` rejected with, as error data: the command's own error, or (if the
 * call itself failed, e.g. not permitted) a network error carrying its text.
 */
export function toErrorData(error: unknown): HttpErrorData {
  if (typeof error === "object" && error !== null) {
    const { kind, message, status, retryAfterMs } = error as Record<string, unknown>;
    if (KINDS.includes(kind as HttpErrorKind) && typeof message === "string") {
      return {
        kind: kind as HttpErrorKind,
        message,
        ...(typeof status === "number" ? { status } : {}),
        ...(typeof retryAfterMs === "number" ? { retryAfterMs } : {}),
      };
    }
  }
  return { kind: "network", message: String(error).slice(0, 200) };
}

/** The longest error message sent back to the core. */
const MAX_MESSAGE = 200;

/**
 * The worker's message handler: runs `plugins` on `fetch` messages, turns their `ctx.http` calls
 * into `http` messages, and answers each fetch with a `result`.
 */
export function createWorkerHandler(
  plugins: Readonly<Record<string, RunnableSource>>,
  post: (message: FromWorker) => void,
  log: Pick<Console, "info" | "warn"> = console,
): (message: ToWorker) => void {
  let nextCall = 0;
  const calls = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void }>();

  const context = (requestId: string, plugin: string): SourceContext => {
    const call = (url: string, readAs: ReadAs, options?: HttpOptions) =>
      new Promise<unknown>((resolve, reject) => {
        const callId = nextCall++;
        calls.set(callId, { resolve, reject });
        post({ type: "http", callId, requestId, url, readAs, auth: options?.auth ?? null });
      });
    return {
      http: {
        getJson: <T>(url: string, options?: HttpOptions) =>
          call(url, "json", options) as Promise<T>,
        getText: (url: string, options?: HttpOptions) =>
          call(url, "text", options) as Promise<string>,
        getFeed: (url: string, options?: HttpOptions) =>
          call(url, "feed", options) as Promise<Feed>,
      },
      log: {
        info: (message) => log.info(`[${plugin}] ${message}`),
        warn: (message) => log.warn(`[${plugin}] ${message}`),
      },
      now: () => Date.now(),
    };
  };

  const run = async ({ requestId, plugin: id, config }: FetchRequest) => {
    const answer = (result: PluginResult) => post({ type: "result", requestId, result });
    const plugin = Object.hasOwn(plugins, id) ? plugins[id] : undefined;
    if (!plugin) {
      answer({ outcome: "error", message: `no plugin ${id} in the worker` });
      return;
    }
    try {
      const fetched = await plugin.fetch(context(requestId, id), config as never);
      answer({
        outcome: "items",
        items: [...fetched.items],
        ...(fetched.nextRefreshMs === undefined ? {} : { nextRefreshMs: fetched.nextRefreshMs }),
      });
    } catch (err) {
      const message = String(err instanceof Error ? err.message : err).slice(0, MAX_MESSAGE);
      answer(
        isHttpError(err)
          ? {
              outcome: "error",
              message,
              kind: err.kind,
              ...(err.retryAfterMs === undefined ? {} : { retryAfterMs: err.retryAfterMs }),
            }
          : { outcome: "error", message },
      );
    }
  };

  return (message) => {
    if (message.type === "fetch") {
      void run(message.request);
      return;
    }
    const pending = calls.get(message.callId);
    if (!pending) return;
    calls.delete(message.callId);
    if (message.ok) pending.resolve(message.value);
    else pending.reject(HttpError.from(message.error));
  };
}
