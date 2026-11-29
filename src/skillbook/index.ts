// @node: F5.1
// @node: F14.4 (scanSkillById also finds the AI-found skill)
// @node: F13.7 (and the Design upgrade skill)
// The skill-book. 2D adds `scan` skills to the same book without changing the sorting code.
import { AI_FOUND_SKILL, DESIGN_SKILL, SCAN_SKILLS } from './scanSkills';
import { SORT_SKILLS } from './sortSkills';
import type { SkillBook, SortSkill } from './types';

export type { SkillBook, SortSkill, ScanSkill, SkillStrength, ClueFamily } from './types';

export const SKILLBOOK: SkillBook = { version: 1, sort: SORT_SKILLS, scan: SCAN_SKILLS };

const BY_ID = new Map(SORT_SKILLS.map((s) => [s.id, s]));

export function skillById(id: string): SortSkill | undefined {
  return BY_ID.get(id);
}

const SCAN_BY_ID = new Map([...SCAN_SKILLS, AI_FOUND_SKILL, DESIGN_SKILL].map((s) => [s.id, s]));

export function scanSkillById(id: string) {
  return SCAN_BY_ID.get(id);
}

export { AI_FOUND_SKILL, AI_FOUND_SKILL_ID, DESIGN_SKILL, DESIGN_SKILL_ID } from './scanSkills';
export { PLAYBOOK } from './playbook';
export { cardById, cardsByTag, cardsForSkill, searchCards } from './playbookLookup';
export type { Card, Level, Playbook } from './playbookSchema';
