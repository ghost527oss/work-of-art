// @node: F17.11
// Renders the new Screen 5 directly (StudioLayout shows it through a lazy part, which static markup cannot open), with
// the same `live` props StudioLayout passes.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Screen5, { type Screen5Live } from '../../src/components/screen5/Screen5';
import type { AreaId } from '../../src/store/shellView';

export function renderScreen5(area: AreaId, live?: Screen5Live): string {
  return renderToStaticMarkup(createElement(Screen5, { area, live }));
}
