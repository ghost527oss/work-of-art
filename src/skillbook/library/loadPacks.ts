// @node: F13.2
// The browser's lazy pack loader and cache. Only the packs a project needs are requested, each at most once.
// A pack that fails to load is simply not available this time (the next call tries again); one that fails the schema is never used.
// Nothing throws and nothing is shown.
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';
import { PACK_RULES } from './libraryPacks';
import { PackSchema, type LibraryEntry } from './librarySchema';
import { PACK_LOADERS, type PackLoader } from './packs';

const loaded = new Map<string, readonly LibraryEntry[]>();
const failed = new Set<string>();
const inflight = new Map<string, Promise<void>>();

async function loadOne(name: string, loaders: Readonly<Record<string, PackLoader>>): Promise<void> {
  if (loaded.has(name) || failed.has(name)) return;
  const loader = loaders[name];
  if (!loader || !PACK_RULES[name]) { failed.add(name); return; }
  let pending = inflight.get(name);
  if (!pending) {
    pending = (async () => {
      try {
        const parsed = PackSchema.safeParse(await loader());
        if (parsed.success && parsed.data.pack === name) loaded.set(name, parsed.data.entries);
        else failed.add(name);
      } catch {
        // A failed load (for example a network blip) is NOT final: the next call tries again. Only a bad pack file is.
      } finally {
        inflight.delete(name);
      }
    })();
    inflight.set(name, pending);
  }
  await pending;
}

/** Loads the named packs (those not yet loaded). Never throws. At most `maxPacks` names are considered. */
export async function loadPacks(names: readonly string[], loaders: Readonly<Record<string, PackLoader>> = PACK_LOADERS): Promise<void> {
  await Promise.all([...new Set(names)].slice(0, K.library.maxPacks).map((n) => loadOne(n, loaders)));
}

/** Every entry of every loaded pack (a stable order: by pack name). */
export function loadedEntries(): LibraryEntry[] {
  return [...loaded.keys()].sort().flatMap((n) => [...loaded.get(n)!]);
}

export function loadedPackNames(): string[] {
  return [...loaded.keys()].sort();
}

/** For tests only: forget everything that was loaded. */
export function resetLibraryCache(): void {
  loaded.clear();
  failed.clear();
  inflight.clear();
}
