// @node: F13.3
// "Known recipe (no AI)": the library entry tied to a finding's check, shown as plain text. Costs no AI request.
// The needed pack is loaded lazily (only the packs for this file's language). Nothing shows until it is loaded, and nothing
// shows when no entry is tied to this check and this kind of file.
import { useMemo } from 'react';
import { useLibraryPacks } from '../hooks/useLibraryPacks';
import { entriesForSkillAndPath } from '../skillbook/library/libraryLookup';
import type { LibraryEntry } from '../skillbook/library/librarySchema';
import { Fold } from './Fold';

export const RECIPE_NOTE = 'This is a known recipe for this kind of mistake. It may not fit your exact code, so read it before you change anything.';

export function LibraryRecipe({ skillId, path }: { skillId: string; path: string }) {
  const paths = useMemo(() => [path], [path]);
  const entries = useLibraryPacks(paths);
  const tied = useMemo(() => entriesForSkillAndPath(entries, skillId, path), [entries, skillId, path]);
  return <RecipeFold entries={tied} />;
}

/** The fold itself. Shows nothing for an empty list (no empty box). All text is plain React text. */
export function RecipeFold({ entries }: { entries: readonly LibraryEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <Fold title="Known recipe (no AI)" initialOpen={false}>
      <p className="note">{RECIPE_NOTE}</p>
      {entries.map((e) => (
        <div key={e.id} className="library-recipe">
          <p><strong>{e.title}</strong></p>
          <p><strong>How to recognise it:</strong> {e.signs}</p>
          <p><strong>The fix:</strong> {e.fix}</p>
          <p><strong>How to check:</strong> {e.check}</p>
        </div>
      ))}
    </Fold>
  );
}
