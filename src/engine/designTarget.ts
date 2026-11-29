// @node: F13.7
// The Design upgrade item of a crew run: which one file gets the template, and the item's stand-in finding. Pure.
// The item is not found by a scan. The run builds ONE finding for it (id `design:<templateId>`, the Design upgrade skill) so the queue,
// the AI stage, and the keep-or-undo decision can treat it like any other visual item. Everything here is fixed text, a path, and a number.
import { isTemplateId, type TemplateId } from '../config/knowledgeLimits';
import { DESIGN_SKILL_ID } from '../skillbook/scanSkills';
import type { Edge } from './understandTypes';
import type { Finding } from './scanFindingTypes';

export const DESIGN_ITEM_PREFIX = 'design:';
/** The fixed sentence a Design upgrade request carries as its question. */
export const DESIGN_INSTRUCTION = 'Add the style block of the TEMPLATE to this one file. Keep the page\'s words, links, structure, and scripts unchanged.';
/** The most text a one-file Design upgrade window may hold (the same limit as one AI window). */
export const DESIGN_MAX_FILE_BYTES = 6 * 1024;
export const DESIGN_NOTES = {
  noTarget: 'No Design upgrade: no page or stylesheet that fits one file was found.',
  mockOrNoConsent: 'Design upgrade needs live AI and the code-lines tick.',
} as const;

export const designItemId = (templateId: TemplateId): string => `${DESIGN_ITEM_PREFIX}${templateId}`;
export const isDesignItemId = (id: string): boolean => id.startsWith(DESIGN_ITEM_PREFIX);
/** The template id inside a design item id, or null when the id is not exactly `design:<known template id>`. */
export function templateIdOfDesignItem(id: string): TemplateId | null {
  if (!isDesignItemId(id)) return null;
  const t = id.slice(DESIGN_ITEM_PREFIX.length);
  return isTemplateId(t) ? t : null;
}
export const isDesignFinding = (f: Pick<Finding, 'id' | 'skillId'>): boolean => f.skillId === DESIGN_SKILL_ID && isDesignItemId(f.id);

const HTML_PAGE = /\.html?$/i;
const CSS_FILE = /\.css$/i;
/** Stylesheets that belong to a library, not to the project (a template is never added to them). */
const VENDOR_CSS = /(?:^|\/)(?:node_modules|vendor|vendors|third[-_]?party|libs?|bower_components)\/|\.min\.css$|(?:^|\/)(?:bootstrap|normalize|reset|foundation|bulma|tailwind)[^/]*\.css$/i;
const encoder = new TextEncoder();

export interface DesignTargetInput {
  /** The Sandbox's entry page. */
  entryPath: string | undefined;
  files: ReadonlyArray<{ path: string; loadStatus: string; truncated: boolean }>;
  edges: readonly Edge[];
  /** The practice copy's text of a file. */
  contentOf(path: string): string | undefined;
}

export type DesignTarget = { ok: true; path: string } | { ok: false };

/**
 * The one file for the template: the first stylesheet that the entry page loads (when it is loaded, whole, and fits one window),
 * otherwise the entry page itself (when it fits). Anything else is "no target" and the run says so in one fixed line.
 */
export function designTarget(input: DesignTargetInput): DesignTarget {
  const e = input.entryPath;
  if (e === undefined || !HTML_PAGE.test(e)) return { ok: false };
  const whole = (path: string): boolean => {
    const f = input.files.find((x) => x.path === path);
    if (!f || f.loadStatus !== 'loaded' || f.truncated) return false;
    const text = input.contentOf(path);
    return typeof text === 'string' && encoder.encode(text).length <= DESIGN_MAX_FILE_BYTES;
  };
  const css = input.edges
    .filter((x) => x.kind === 'loads' && x.from === e && x.targetPath !== undefined && CSS_FILE.test(x.targetPath) && !VENDOR_CSS.test(x.targetPath))
    .sort((a, b) => a.line - b.line || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((x) => x.targetPath as string);
  for (const p of css) if (whole(p)) return { ok: true, path: p };
  return whole(e) ? { ok: true, path: e } : { ok: false };
}

/**
 * The line the AI's window is centred on: the last line of a stylesheet (a new block goes at the end, where it wins over earlier
 * element rules), or the line of the closing head tag of a page (else the first line). Read from the CURRENT practice copy.
 */
export function designLine(path: string, content: string | undefined): number {
  if (content === undefined || content === '') return 1;
  const lines = content.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  if (CSS_FILE.test(path)) return Math.max(1, lines.length);
  const head = lines.findIndex((l) => /<\/head\b/i.test(l));
  return head >= 0 ? head + 1 : 1;
}

/** The stand-in finding of the Design upgrade item. `content` is the current practice copy of `path`. */
export function designFinding(templateId: TemplateId, path: string, content: string | undefined): Finding {
  const line = designLine(path, content);
  return {
    id: designItemId(templateId), skillId: DESIGN_SKILL_ID, primary: 'frontend', areas: ['frontend'], severity: 'low', certainty: 'found', fix: 'guided',
    path, firstLine: line, lastLine: line, snippet: [], origin: 'measured',
  };
}
