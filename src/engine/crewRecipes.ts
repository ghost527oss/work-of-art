// @node: F14.9
// "Can the free visual recipe be built for this finding right now?" (3B-3, R3.2). Pure given the state and the page info it is asked
// about: no store write, no DOM, no network. True only for a measured (visual) finding, on the look-only static page preview with
// scripts off, whose entry page and target are plain `.html` files, whose kind has a recipe, and for which `recipeFor` builds a change
// against the current practice copy. A reason is never given here: the queue builder turns "false" into its own fixed phrases.
import type { PreviewInfo } from '../edit/previewHandle';
import { recipeFor } from '../preview/recipes';
import type { StudioState } from '../store/useStudioStore';
import { originOf } from './crewQueue';
import { practiceContent } from './practiceScript';
import type { Finding } from './scanFindingTypes';

const HTML_PAGE = /\.html?$/i;

/** The part of the page info a recipe needs. `null` means the Sandbox panel is not mounted. */
export type RecipeInfoGetter = () => Pick<PreviewInfo, 'editable' | 'mode' | 'ready' | 'elements' | 'tableHash'> | null;

/** Builds the `recipeAvailable` predicate of the crew queue and the recipe stage. */
export function makeRecipeAvailable(getState: () => StudioState, getInfo: RecipeInfoGetter): (f: Finding) => boolean {
  return (f) => {
    try {
      if (originOf(f) !== 'measured') return false;
      const s = getState();
      const pv = s.preview;
      if (pv.mode !== 'static' || pv.scripts || pv.status !== 'ready' || !pv.entryPath || !HTML_PAGE.test(pv.entryPath) || !HTML_PAGE.test(f.path)) return false;
      const info = getInfo();
      if (!info || info.mode !== 'static' || !info.editable || !info.ready) return false;
      const content = s.snapshot ? practiceContent(s.snapshot, s.work.applied, f.path) : undefined;
      return recipeFor(f, info.elements, content, info.tableHash, 'available').ok;
    } catch {
      return false;
    }
  };
}
