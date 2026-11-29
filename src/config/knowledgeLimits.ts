// @node: F13.1
// Every 3B-2 limit in one place (Knowledge Library, Repo Map, templates). All values are provisional placeholders.
// Plain numbers and fixed ids only: this file is safe to import from browser code and from the server.
export const KNOWLEDGE_LIMITS = {
  provisional: true,
  library: {
    /** The starter set shipped with 3B-2 (the `starter` files in `packs/`). */
    starterMin: 40,
    starterMax: 50,
    starterPythonMin: 12,
    minPerStarterPack: 5,
    /** Hard caps for any packs dropped in later. */
    maxPacks: 40,
    maxEntriesPerPack: 500,
    maxEntriesTotal: 5000,
    maxPackBytes: 512 * 1024,
    maxTotalBytes: 2 * 1024 * 1024,
    /** What the AI and the screen get from one entry. */
    renderMaxChars: 600,
    pickMax: 2,
    titleMin: 3,
    titleMax: 80,
    signsMax: 200,
    fixMax: 420,
    checkMax: 160,
    keywordsMax: 10,
    relatedMax: 3,
    triggerKeywordMin: 2,
    triggerKeywordMax: 30,
    triggerKeywordsMax: 10,
    triggerPatternsMax: 6,
    triggerPatternMin: 3,
    triggerPatternMax: 40,
    /** A bare word or tag shorter than this (like `let`, `null`, `<p>`) is too common to bring a recipe by itself. It still adds to the score. */
    strongPatternMin: 6,
    triggerSkillIdsMax: 4,
    /** Pattern search never looks at more than this many characters of question plus code window. */
    searchMaxChars: 8 * 1024,
  },
  repoMap: {
    maxChars: 3000,
    maxFiles: 40,
    maxLineChars: 140,
    maxPathChars: 100,
    maxNamesPerFile: 8,
    maxNameChars: 40,
    maxReadBytesPerFile: 40 * 1024,
    maxFilesRead: 200,
    maxTargetsPerLine: 4,
    maxHtmlIds: 6,
    maxCssClasses: 6,
    maxTitleChars: 60,
    /** The request field limit (the map plus a little room). */
    maxField: 3200,
    prefix: 'REPO MAP v1',
  },
  templates: {
    count: 10,
    cssMaxChars: 1800,
    cssMaxLines: 30,
    promptBlockMaxChars: 1400,
    minButtonHeightPx: 44,
    textContrast: 4.5,
    accentContrast: 3,
  },
} as const;

/** The ten template ids. The template data module must hold exactly these (a test checks it). */
export const TEMPLATE_IDS = [
  'tpl.clean-light',
  'tpl.midnight',
  'tpl.sunset',
  'tpl.ocean',
  'tpl.pastel',
  'tpl.classic-serif',
  'tpl.paper',
  'tpl.mono',
  'tpl.forest',
  'tpl.bold',
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === 'string' && (TEMPLATE_IDS as readonly string[]).includes(value);
}
