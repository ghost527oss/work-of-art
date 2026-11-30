// @node: F16.2
// Decorative lab layers for the Start screen: blueprint grid, bulb glow, drifting sparks.
// Everything here is aria-hidden and animated with transform and opacity only (see start-scene.css).
const SPARKS = [8, 19, 31, 44, 57, 69, 81, 92] as const;

export function StartBackdrop() {
  return (
    <div className="scene-bg" aria-hidden="true">
      <div className="scene-grid" />
      <div className="scene-bulb" />
      <div className="scene-bulb-boost" />
      {SPARKS.map((left, i) => (
        <span key={left} className="scene-spark" style={{ left: `${left}%`, ['--i' as string]: i }} />
      ))}
    </div>
  );
}
