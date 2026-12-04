// @node: F1.7
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SettingsWindow from '../src/components/screen3/SettingsWindow';

const noop = () => undefined;
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const buttons = (h: string) => [...h.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);

describe('Settings: the server-preview and file-read permission section', () => {
  it('shows "Not asked yet" with Revoke disabled when nothing is saved (no window/localStorage under Node)', () => {
    const h = html(createElement(SettingsWindow, { onClose: noop, onBackToStart: noop }));
    expect(h).toContain('Server preview and file-read permission');
    expect(h).toContain('Not asked yet.');
    expect(h).toMatch(/aria-label="Revoke"[^>]*disabled/);
    expect(buttons(h)).toContain('Revoke');
  });
});
