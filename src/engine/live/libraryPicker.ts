// @node: F13.3
// Picks the library recipes the live AI may read. Runs on the server only: the browser never sends recipe text.
// Language lock and triggers (see skillbook/library/libraryLookup.ts) decide; at most 2 recipes of at most 600 characters.
import type { AIRequest } from '../../types/contracts';
import { pickEntries } from '../../skillbook/library/libraryLookup';
import { serverEntries } from '../../skillbook/library/libraryServer';
import { renderEntry } from '../../skillbook/library/renderEntry';
import { questionWords } from './cardPicker';
import type { PickedEntry } from './promptBuilder';

/** The tasks whose requests may carry recipes. `act` never does. */
export function libraryAllowed(taskType: AIRequest['taskType']): boolean {
  return taskType === 'explain' || taskType === 'review_finding' || taskType === 'suggest_change' || taskType === 'audit';
}

export function pickLibrary(request: AIRequest): PickedEntry[] {
  if (!libraryAllowed(request.taskType)) return [];
  // The code windows the request already carries (an audit always has one). Each is searched only for recipes of its own file language.
  const windows = (request.sourceContext ?? []).map((c) => ({ path: c.filePath, text: c.content }));
  const audit = request.taskType === 'audit';
  const picked = pickEntries(serverEntries(), {
    skillId: request.skillId,
    // An audit's question is a fixed sentence, so only the code window can trigger a recipe.
    words: audit ? [] : questionWords(request.instruction),
    text: audit ? '' : request.instruction,
    paths: request.selectedPaths,
    windows,
  });
  return picked.map((e) => ({ id: e.id, text: renderEntry(e) }));
}
