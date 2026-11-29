// @node: F13.7
// The "Design upgrade (optional)" choice of the Run panel: a plain select with the ten templates, and the chosen template's colours
// as TEXT (hex codes). PatchBay's own screens stay black and white, so there is no coloured box, swatch, or preview here.
// Pure view: props only. All words come from the template data and the fixed text below.
import { TEMPLATES, templateById } from '../skillbook/templates/templates';

export const DESIGN_TEXT = {
  label: 'Design upgrade (optional)',
  none: 'None',
  hint: 'Adds a ready-made look to one file, as the last item of the run. It needs live AI and the code-lines tick. Otherwise it is skipped and the run says why.',
  needsConsent: `Tick 'Let the AI read code lines' to choose a template.`,
  limits: 'Base look only: elements with a class you wrote keep their own style. Only the page shown in the Sandbox is measured, at 375, 768, and 1024 px, before and after, and the change is undone if anything there gets worse. Whether you like the look is up to you.',
} as const;

export function DesignUpgradePick({ value, disabled, consent, onChange }: { value: string; disabled: boolean; consent: boolean; onChange(id: string): void }) {
  const t = value === '' ? undefined : templateById(value);
  return (
    <div className="run-design">
      <label>
        {DESIGN_TEXT.label}{' '}
        <select value={t ? t.id : ''} disabled={disabled || !consent} onChange={(e) => onChange(e.target.value)} aria-label={DESIGN_TEXT.label}>
          <option value="">{DESIGN_TEXT.none}</option>
          {TEMPLATES.map((x) => <option key={x.id} value={x.id}>{`${x.name} (${x.style}): ${x.mood}`}</option>)}
        </select>
      </label>
      <p className="note">{DESIGN_TEXT.hint}</p>
      {!consent && <p className="note">{DESIGN_TEXT.needsConsent}</p>}
      {t && (
        <>
          <p className="note">{`Colours: page ${t.palette.bg}, text ${t.palette.text}, button ${t.palette.primary}, button text ${t.palette.onPrimary}, accent ${t.palette.accent}. Gradient ${t.gradient.from} to ${t.gradient.to}. Font: ${t.font.replace('system-', 'system ')}.`}</p>
          <p className="note">{DESIGN_TEXT.limits}</p>
        </>
      )}
    </div>
  );
}
