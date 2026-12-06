import { defineSource, HttpError } from "@openticker/plugin-sdk";
import { describe, expect, it } from "vitest";
import { createWorkerHandler, type FromWorker, type RunnableSource, toErrorData } from "./protocol";

const clock = {
  id: "c",
  source: "p",
  updatedAt: 1,
  kind: "clock",
  label: "X",
  tz: "UTC",
  hour12: false,
} as const;

/** A handler over `plugins` and the messages it posts. */
function harness(plugins: Record<string, RunnableSource>) {
  const posted: FromWorker[] = [];
  const quiet = { info() {}, warn() {} };
  const handle = createWorkerHandler(plugins, (m) => posted.push(m), quiet);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { posted, handle, settle };
}

const fetchMessage = (plugin: string, config: unknown = {}) =>
  ({ type: "fetch", request: { requestId: "r1", plugin, config } }) as const;

describe("plugin worker protocol", () => {
  it("runs a plugin with its config and posts its items", async () => {
    let seen: unknown;
    const p = defineSource<{ n: number }>({
      id: "p",
      async fetch(_ctx, config) {
        seen = config;
        return { items: [clock], nextRefreshMs: 5000 };
      },
    });
    const { posted, handle, settle } = harness({ p });
    handle(fetchMessage("p", { n: 3 }));
    await settle();
    expect(seen).toEqual({ n: 3 });
    expect(posted).toEqual([
      {
        type: "result",
        requestId: "r1",
        result: { outcome: "items", items: [clock], nextRefreshMs: 5000 },
      },
    ]);
  });

  it("leaves out nextRefreshMs when the plugin doesn't ask", async () => {
    const p = defineSource({
      id: "p",
      fetch: async () => ({ items: [], nextRefreshMs: undefined }),
    });
    const { posted, handle, settle } = harness({ p });
    handle(fetchMessage("p"));
    await settle();
    expect(posted[0]).toEqual({
      type: "result",
      requestId: "r1",
      result: { outcome: "items", items: [] },
    });
  });

  it("turns ctx.http into messages and replies into values", async () => {
    const p = defineSource({
      id: "p",
      async fetch(ctx) {
        const data = await ctx.http.getJson<{ n: number }>("https://a.example/j", {
          auth: { secret: "apiKey", header: "X-Key" },
        });
        const text = await ctx.http.getText("https://a.example/t");
        const feed = await ctx.http.getFeed("https://a.example/f");
        return { items: [{ ...clock, label: `${data.n}${text}${feed.entries[0]?.title}` }] };
      },
    });
    const { posted, handle, settle } = harness({ p });
    handle(fetchMessage("p"));
    await settle();
    expect(posted[0]).toEqual({
      type: "http",
      callId: 0,
      requestId: "r1",
      url: "https://a.example/j",
      readAs: "json",
      auth: { secret: "apiKey", header: "X-Key" },
    });
    handle({ type: "http-reply", callId: 0, ok: true, value: { n: 7 } });
    await settle();
    expect(posted[1]).toMatchObject({ type: "http", callId: 1, readAs: "text", auth: null });
    handle({ type: "http-reply", callId: 1, ok: true, value: "!" });
    await settle();
    expect(posted[2]).toMatchObject({ type: "http", callId: 2, readAs: "feed", auth: null });
    handle({
      type: "http-reply",
      callId: 2,
      ok: true,
      value: { entries: [{ id: "1", title: "?" }] },
    });
    await settle();
    expect(posted[3]).toMatchObject({
      type: "result",
      result: { outcome: "items", items: [{ label: "7!?" }] },
    });
  });

  it("rejects ctx.http with a real HttpError, and reports it with its kind", async () => {
    let caught: unknown;
    const p = defineSource({
      id: "p",
      async fetch(ctx) {
        try {
          await ctx.http.getJson("https://a.example/j");
        } catch (err) {
          caught = err;
          throw err;
        }
        return { items: [] };
      },
    });
    const { posted, handle, settle } = harness({ p });
    handle(fetchMessage("p"));
    await settle();
    handle({
      type: "http-reply",
      callId: 0,
      ok: false,
      error: { kind: "rate-limited", message: "slow down", status: 429, retryAfterMs: 9000 },
    });
    await settle();
    expect(caught).toBeInstanceOf(HttpError);
    expect(posted[1]).toEqual({
      type: "result",
      requestId: "r1",
      result: { outcome: "error", message: "slow down", kind: "rate-limited", retryAfterMs: 9000 },
    });
  });

  it("reports a plugin that throws, with a capped message", async () => {
    const p = defineSource({
      id: "p",
      fetch: async () => {
        throw new Error("x".repeat(500));
      },
    });
    const { posted, handle, settle } = harness({ p });
    handle(fetchMessage("p"));
    await settle();
    expect(posted[0]).toEqual({
      type: "result",
      requestId: "r1",
      result: { outcome: "error", message: "x".repeat(200) },
    });
  });

  it("reports an unknown plugin, including inherited names", async () => {
    const { posted, handle, settle } = harness({});
    handle(fetchMessage("nope"));
    handle(fetchMessage("constructor"));
    await settle();
    expect(posted.map((m) => m.type === "result" && m.result.outcome)).toEqual(["error", "error"]);
  });

  it("ignores replies to calls it never made", () => {
    const { posted, handle } = harness({});
    handle({ type: "http-reply", callId: 42, ok: true, value: 1 });
    expect(posted).toEqual([]);
  });
});

describe("toErrorData", () => {
  it("keeps the core's error data", () => {
    expect(toErrorData({ kind: "status", message: "HTTP 503", status: 503 })).toEqual({
      kind: "status",
      message: "HTTP 503",
      status: 503,
    });
  });

  it("turns anything else into a network error", () => {
    expect(toErrorData("plugin_http not allowed")).toEqual({
      kind: "network",
      message: "plugin_http not allowed",
    });
    expect(toErrorData({ kind: "made-up", message: "x" }).kind).toBe("network");
  });
});
