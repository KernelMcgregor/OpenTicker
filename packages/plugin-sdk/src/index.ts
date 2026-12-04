// @openticker/plugin-sdk: what a plugin author imports. defineSource(), the ctx types and
// item builders arrive with the plugin host (Phase 3) and the published SDK (Phase 9).

/**
 * Version of the plugin API. A breaking change to the item model or the plugin contract bumps
 * it. A placeholder: it moves to the Rust model and is generated from there with the item
 * types (ADR 0010, #26).
 */
export const PLUGIN_API_VERSION = 1;
