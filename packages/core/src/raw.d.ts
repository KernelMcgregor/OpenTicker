// Vite (and Vitest) load a file's text with a `?raw` import; this is its type.
declare module "*?raw" {
  const text: string;
  export default text;
}
