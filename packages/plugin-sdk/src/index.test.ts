import { describe, expect, it } from "vitest";
import { defineSource, HttpError, isHttpError, PLUGIN_API_VERSION } from "./index";
import { fakeContext } from "./testing";

const fetch = async () => ({ items: [] });

describe("@openticker/plugin-sdk", () => {
  it("exposes the plugin API version", () => {
    expect(PLUGIN_API_VERSION).toBe(1);
  });

  it("defines a source with a kebab-case id", () => {
    const source = defineSource({ id: "hacker-news", fetch });
    expect(source.id).toBe("hacker-news");
    expect(Object.isFrozen(source)).toBe(true);
  });

  it("rejects bad ids and a missing fetch", () => {
    for (const id of ["", "Hacker", "hacker news", "a/b", "a--b", "x".repeat(65)]) {
      expect(() => defineSource({ id, fetch }), id).toThrow(/kebab-case/);
    }
    expect(() => defineSource({ id: "ok", fetch: undefined as unknown as typeof fetch })).toThrow(
      /no fetch/,
    );
  });
});

describe("fakeContext", () => {
  it("serves saved responses and records requests", async () => {
    const ctx = fakeContext({
      responses: { "https://a.example/j": { n: 1 }, "https://a.example/t": "hello" },
      now: 42,
    });
    expect(await ctx.http.getJson("https://a.example/j")).toEqual({ n: 1 });
    expect(await ctx.http.getText("https://a.example/t")).toBe("hello");
    await ctx.http.getJson("https://a.example/j", {
      auth: { secret: "apiKey", header: "X-Api-Key" },
    });
    expect(ctx.now()).toBe(42);
    expect(ctx.requests).toEqual([
      { url: "https://a.example/j", as: "json" },
      { url: "https://a.example/t", as: "text" },
      { url: "https://a.example/j", as: "json", auth: { secret: "apiKey", header: "X-Api-Key" } },
    ]);
  });

  it("serves parsed feeds for getFeed, and a feed that didn't parse as invalid", async () => {
    const feed = { title: "T", entries: [{ id: "1", title: "Hi", link: "https://a.example/1" }] };
    const ctx = fakeContext({
      responses: { "https://a.example/rss": feed, "https://a.example/html": null },
    });
    expect(await ctx.http.getFeed("https://a.example/rss")).toEqual(feed);
    await expect(ctx.http.getFeed("https://a.example/html")).rejects.toMatchObject({
      kind: "invalid-response",
    });
    expect(ctx.requests).toEqual([
      { url: "https://a.example/rss", as: "feed" },
      { url: "https://a.example/html", as: "feed" },
    ]);
  });

  it("parses text fixtures as JSON for getJson", async () => {
    const ctx = fakeContext({ responses: { "https://a.example/j": '{"n":2}' } });
    expect(await ctx.http.getJson("https://a.example/j")).toEqual({ n: 2 });
  });

  it("never reaches the network: unknown URLs are not allowed", async () => {
    const ctx = fakeContext();
    await expect(ctx.http.getJson("https://elsewhere.example/")).rejects.toMatchObject({
      name: "HttpError",
      kind: "not-allowed",
    });
  });

  it("rejects with saved errors", async () => {
    const limited = new HttpError("rate-limited", "429", 429, 30_000);
    const ctx = fakeContext({ responses: { "https://a.example/j": limited } });
    await expect(ctx.http.getJson("https://a.example/j")).rejects.toBe(limited);
  });

  it("collects warnings", () => {
    const ctx = fakeContext();
    ctx.log.warn("careful");
    expect(ctx.warnings).toEqual(["careful"]);
  });
});

describe("HttpError", () => {
  it("round-trips through plain data, as it crosses the worker boundary", () => {
    const err = new HttpError("rate-limited", "429", 429, 30_000);
    const copy = HttpError.from(JSON.parse(JSON.stringify(err.toData())));
    expect(copy).toBeInstanceOf(HttpError);
    expect(copy.toData()).toEqual(err.toData());
    expect(isHttpError(copy)).toBe(true);
    expect(isHttpError(new Error("plain"))).toBe(false);
  });
});

describe("fakeContext edge cases", () => {
  it("rejects a body that isn't JSON as an invalid response", async () => {
    const ctx = fakeContext({ responses: { "https://a.example/j": "<html>" } });
    await expect(ctx.http.getJson("https://a.example/j")).rejects.toMatchObject({
      kind: "invalid-response",
    });
  });

  it("hands out copies, so a plugin can't change the next response", async () => {
    const ctx = fakeContext({ responses: { "https://a.example/j": { n: 1 } } });
    const first = await ctx.http.getJson<{ n: number }>("https://a.example/j");
    first.n = 99;
    expect(await ctx.http.getJson("https://a.example/j")).toEqual({ n: 1 });
  });

  it("ignores inherited keys like constructor", async () => {
    const ctx = fakeContext();
    await expect(ctx.http.getText("constructor")).rejects.toMatchObject({ kind: "not-allowed" });
  });

  it("collects info messages", () => {
    const ctx = fakeContext();
    ctx.log.info("hello");
    expect(ctx.infos).toEqual(["hello"]);
  });
});
