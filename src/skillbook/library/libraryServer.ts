// @node: F13.2
// The server's view of the library: every pack, from static imports, validated once. Imported only by the live engine
// (never by browser code), so the packs never ship in the main browser bundle through this file.
import css from './packs/css.json';
import html from './packs/html.json';
import javascript from './packs/javascript.json';
import python from './packs/python.json';
import servers from './packs/servers.json';
import { PackSchema, type LibraryEntry } from './librarySchema';

let cache: readonly LibraryEntry[] | undefined;

/** All entries of all packs; a pack that fails the schema is left out (never throws). */
export function serverEntries(): readonly LibraryEntry[] {
  if (cache) return cache;
  const out: LibraryEntry[] = [];
  for (const raw of [html, css, javascript, servers, python]) {
    const parsed = PackSchema.safeParse(raw);
    if (parsed.success) out.push(...parsed.data.entries);
  }
  cache = out;
  return out;
}
