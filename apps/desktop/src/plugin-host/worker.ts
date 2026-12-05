// The plugin worker (ADR 0014): no DOM, no Tauri, no network of its own. `./plugins` is the only
// module that imports plugins; the renderer never does (ADR 0004). Lockdown comes first, before
// any plugin module is evaluated.
import "./lockdown";
import { PLUGINS } from "./plugins";
import { createWorkerHandler, type FromWorker, type ToWorker } from "./protocol";

const scope = globalThis as unknown as {
  postMessage(message: FromWorker): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ToWorker>) => void): void;
};
const handle = createWorkerHandler(PLUGINS, (message) => scope.postMessage(message));
scope.addEventListener("message", (event) => handle(event.data));
