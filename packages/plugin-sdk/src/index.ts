// @openticker/plugin-sdk: what a plugin author imports. defineSource(), the ctx types and
// item builders arrive with the plugin host (Phase 3) and the published SDK (Phase 9).
// The item contract and the API version come from the Rust model via @openticker/core (ADR 0010).

// Only the contract (`@openticker/core/types`), never the renderer: plugins don't get the DOM.
export type { TickerItem } from "@openticker/core/types";
export { PLUGIN_API_VERSION } from "@openticker/core/types";
