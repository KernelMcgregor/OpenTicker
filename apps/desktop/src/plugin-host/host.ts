// The ticker page's side of the plugin host (ADR 0014): starts the worker, passes the core's fetch
// requests in, and the worker's `ctx.http` calls and results out to the core.
import type { FetchRequest } from "@openticker/core/types";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type FromWorker, type ToWorker, toErrorData } from "./protocol";

export async function startPluginHost(): Promise<void> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
    name: "plugins",
  });
  const send = (message: ToWorker) => worker.postMessage(message);

  worker.addEventListener("message", (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    if (message.type === "http") {
      const { callId, requestId, url, readAs, auth } = message;
      invoke("plugin_http", { requestId, url, readAs, auth }).then(
        (value) => send({ type: "http-reply", callId, ok: true, value }),
        (error: unknown) =>
          send({ type: "http-reply", callId, ok: false, error: toErrorData(error) }),
      );
    } else {
      const { requestId, result } = message;
      invoke("plugin_result", { requestId, result }).catch((error: unknown) =>
        console.warn("the core didn't take a plugin result:", error),
      );
    }
  });
  worker.addEventListener("error", (event) =>
    console.error("plugin worker failed:", event.message),
  );

  await listen<FetchRequest>("plugin:fetch", (event) =>
    send({ type: "fetch", request: event.payload }),
  );
  // Only now: a fetch sent before this listener existed would be lost. Retried briefly, in case
  // the page loaded before the core registered its state.
  for (let attempt = 0; ; attempt++) {
    try {
      await invoke("plugin_host_ready");
      return;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
}
