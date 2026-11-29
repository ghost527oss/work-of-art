// @node: F13.2
// Loads only the library packs that the opened project can use, then returns the loaded entries. No network: the packs are
// part of the app files, fetched lazily. Returns an empty list until they are loaded (and when a pack is not available).
import { useEffect, useMemo, useState } from 'react';
import { loadedEntries, loadPacks } from '../skillbook/library/loadPacks';
import { packsForPaths } from '../skillbook/library/libraryPacks';
import type { LibraryEntry } from '../skillbook/library/librarySchema';

export function useLibraryPacks(paths: readonly string[]): readonly LibraryEntry[] {
  const key = useMemo(() => packsForPaths(paths).join(','), [paths]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    if (key === '') return;
    void loadPacks(key.split(',')).then(() => { if (alive) setVersion((v) => v + 1); });
    return () => { alive = false; };
  }, [key]);
  // `version` changes when a load finishes, so the list is read again.
  return useMemo(() => (key === '' ? [] : loadedEntries()), [key, version]);
}
