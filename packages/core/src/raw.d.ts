// Vite (and Vitest) load a file's text with a `?raw` import; this is its type.
declare module "*?raw" {
  const text: string;
  export default text;
}

// A file as a `data:` URL, with a `?inline` import (tests read the design pixel references so).
declare module "*?inline" {
  const dataUrl: string;
  export default dataUrl;
}
