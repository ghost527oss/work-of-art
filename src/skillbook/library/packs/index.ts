// @node: F13.2
// One lazy loader per pack file. Vite turns each dynamic import into its own file, so the browser fetches a pack only when asked.
// To add a NEW pack file: put the JSON here, add one line below, and add one row to PACK_RULES in `../libraryPacks.ts`.
export type PackLoader = () => Promise<unknown>;

export const PACK_LOADERS: Readonly<Record<string, PackLoader>> = {
  html: () => import('./html.json').then((m) => m.default),
  css: () => import('./css.json').then((m) => m.default),
  javascript: () => import('./javascript.json').then((m) => m.default),
  servers: () => import('./servers.json').then((m) => m.default),
  python: () => import('./python.json').then((m) => m.default),
};
