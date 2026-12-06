// Logos for cards (#188, docs/logos.md): the core fetches and caches a logo's bytes (the `logo`
// command), this decodes them small and turns them into LED art once per URL and size, and keeps
// that in memory. Until a logo is ready, or if it never is, `get` gives null and the card draws its
// placeholder. Pure apart from the injected fetch, so it's tested without Tauri.
import {
  type DecodeImage,
  decodeLogo,
  decodeWithBitmap,
  type LedImage,
  LOGO_PIPELINE_VERSION,
  type LogoFile,
  ledLogo,
  type Rgb,
} from "@openticker/core";

/** Asks the core for a logo: the `logo` command's bytes, framed as `readLogo` reads them. */
export type FetchLogo = (source: string, url: string) => Promise<ArrayBuffer>;

/** How long after a failure the same logo may be asked for again (the core retries less often). */
export const RETRY_MS = 10 * 60 * 1000;

/** LED images kept; the least recently used go past this. */
const MAX_IMAGES = 512;

const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/**
 * The `logo` command's bytes as a {@link LogoFile}: the format (0 PNG, 1 JPEG, 2 GIF, 3 WebP), then
 * width and height as big-endian 32-bit numbers, then the file. Keep in step with `Logo::framed` in
 * `src-tauri/src/logos/mod.rs`. `null` if it isn't that shape.
 */
export function readLogo(framed: ArrayBuffer): LogoFile | null {
  if (framed.byteLength < 9) return null;
  const view = new DataView(framed);
  const type = TYPES[view.getUint8(0)];
  if (!type) return null;
  return {
    type,
    width: view.getUint32(1),
    height: view.getUint32(5),
    bytes: new Uint8Array(framed, 9),
  };
}

type Slot = { readonly image: LedImage } | { readonly failedAt: number } | "pending";

export class LogoStore {
  /** LED images by URL, size and outline, in least-recently-used order. */
  private readonly images = new Map<string, Slot>();
  /** Logo files by URL, while any size of them is being made. */
  private readonly files = new Map<string, Promise<LogoFile | null>>();

  /**
   * @param fetchLogo asks the core for a logo's bytes.
   * @param onReady called when a logo becomes ready, so the board redraws.
   * @param now the clock, for retrying failures.
   * @param decode the image decoder (the browser's; tests pass their own).
   */
  constructor(
    private readonly fetchLogo: FetchLogo,
    private readonly onReady: () => void,
    private readonly now: () => number = Date.now,
    private readonly decode: DecodeImage = decodeWithBitmap,
  ) {}

  /**
   * The logo at `url` (from an item of `source`'s) as LED art `cols` x `rows`, or null while it's
   * being made or if it can't be: draw the placeholder then. The first call starts making it, and
   * `onReady` fires when it's done. `outline` is the team's alternate color, for logos that need
   * one.
   */
  get(
    source: string,
    url: string,
    cols: number,
    rows: number = cols,
    outline?: Rgb,
  ): LedImage | null {
    const key = `${LOGO_PIPELINE_VERSION}|${cols}x${rows}|${outline?.join(",") ?? ""}|${url}`;
    const slot = this.images.get(key);
    if (slot === "pending") return null;
    if (slot && "image" in slot) {
      // Most recently used goes last.
      this.images.delete(key);
      this.images.set(key, slot);
      return slot.image;
    }
    if (slot && this.now() - slot.failedAt < RETRY_MS) return null;
    this.store(key, "pending");
    void this.make(source, url, cols, rows, outline).then((image) => {
      this.store(key, image ? { image } : { failedAt: this.now() });
      if (image) this.onReady();
    });
    return null;
  }

  private store(key: string, slot: Slot): void {
    this.images.delete(key);
    this.images.set(key, slot);
    while (this.images.size > MAX_IMAGES) {
      const oldest = this.images.keys().next().value;
      if (oldest === undefined) break;
      this.images.delete(oldest);
    }
  }

  private async make(
    source: string,
    url: string,
    cols: number,
    rows: number,
    outline: Rgb | undefined,
  ): Promise<LedImage | null> {
    let file = this.files.get(url);
    if (!file) {
      file = this.fetchLogo(source, url).then(readLogo, () => null);
      this.files.set(url, file);
    }
    try {
      const logo = await file;
      if (!logo) return null;
      const decoded = await decodeLogo(logo, cols, rows, this.decode);
      return decoded ? ledLogo(decoded, cols, rows, outline ? { outline } : {}) : null;
    } finally {
      this.files.delete(url);
    }
  }
}
