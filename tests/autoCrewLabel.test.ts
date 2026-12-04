// @node: F17.11
import { describe, expect, it } from 'vitest';
import { autoCrewActive, autoCrewStatusLine, autoCrewVisual } from '../src/components/screen5/autoCrewLabel';
import { startCrewRunState, type CrewRunState } from '../src/store/crewRunState';
import type { CrewItem } from '../src/engine/crewQueue';

const base = (status: CrewRunState['status'], extra: Partial<CrewRunState> = {}): CrewRunState =>
  ({ ...startCrewRunState({ runId: 'r-1', status: status === 'measuring' ? undefined : 'measuring' }), status, ...extra });

describe('autoCrewVisual', () => {
  it('idle with no run', () => {
    expect(autoCrewVisual(null)).toBe('idle');
  });
  it('running while measuring, auditing, running, waiting, or paused for the daily limit', () => {
    for (const status of ['measuring', 'auditing', 'running', 'waiting', 'paused_quota'] as const) {
      expect(autoCrewVisual(base(status))).toBe('running');
    }
  });
  it('done once stopped or finished', () => {
    for (const status of ['stopped', 'finished'] as const) {
      expect(autoCrewVisual(base(status))).toBe('done');
    }
  });
});

describe('autoCrewActive', () => {
  it('false with no run, or one stopped or finished; true otherwise', () => {
    expect(autoCrewActive(null)).toBe(false);
    expect(autoCrewActive(base('stopped'))).toBe(false);
    expect(autoCrewActive(base('finished'))).toBe(false);
    expect(autoCrewActive(base('measuring'))).toBe(true);
  });
});

describe('autoCrewStatusLine', () => {
  it('idle text with no run', () => {
    expect(autoCrewStatusLine(null)).toBe('Automatic crew: idle. Press the Start/Stop icon to run it.');
  });
  it('measuring, auditing (with and without chunks), and the empty running line', () => {
    expect(autoCrewStatusLine(base('measuring'))).toBe('Measuring the preview…');
    expect(autoCrewStatusLine(base('auditing', { audit: null }))).toBe('Auditing…');
    const withChunks = base('auditing', { audit: { enabled: true, chunksTotal: 4, chunksDone: 1, found: 0, dropped: 0, files: [] } });
    expect(autoCrewStatusLine(withChunks)).toBe('Auditing file 2 of 4…');
    expect(autoCrewStatusLine(base('running', { items: [] }))).toBe('Running.');
  });
  it('running with items names the current one', () => {
    const item: CrewItem = { id: 'i1', path: 'app.js', line: 3, stage: 'fix', origin: 'scan', status: 'working', note: '', skillId: 'x', area: 'frontend', waits: 0, tries: 0, rechecked: 'none' };
    expect(autoCrewStatusLine(base('running', { items: [item], index: 0 }))).toBe('Item 1 of 1: app.js');
  });
  it('waiting, paused_quota, and stopped', () => {
    expect(autoCrewStatusLine(base('waiting'))).toBe('The free AI is busy. Retrying…');
    expect(autoCrewStatusLine(base('paused_quota'))).toBe('Paused: today\'s free AI limit was reached.');
    expect(autoCrewStatusLine(base('stopped'))).toBe('Stopped.');
  });
  it('finished without and with a summary', () => {
    expect(autoCrewStatusLine(base('finished', { summary: null }))).toBe('Done.');
    const summary: NonNullable<CrewRunState['summary']> = {
      kept: 2, undone: 1, rejected: 0, skipped: 3, skippedReasons: [], notTriedQuota: 0, notTried: 0, guided: 0, leftOut: 0,
      newSinceStart: 0, reScannedOnly: 0, measuredAt: [], auditFiles: 0, auditFound: 0, auditDropped: 0, auditNote: null, auditWithheld: 0,
      autoApplied: 0, autopilotCapReached: false,
    };
    expect(autoCrewStatusLine(base('finished', { summary }))).toBe('Done: 2 kept, 1 undone, 0 rejected, 3 skipped.');
  });
});
