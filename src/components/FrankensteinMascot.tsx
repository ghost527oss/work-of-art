// @node: F16.2
// Friendly Frankenstein mascot: one inline SVG (about 30 elements, no filters, no images).
// Idle breathing, blinking, and bolt pulses are CSS (start-scene.css); the energize reaction is CSS :has().
export function FrankensteinMascot() {
  return (
    <svg className="mascot" viewBox="0 0 200 220" aria-hidden="true" focusable="false">
      <g className="mascot-body">
        <path className="m-shirt" d="M30 220 C30 178 62 160 100 160 C138 160 170 178 170 220 Z" />
        <rect className="m-skin" x="82" y="140" width="36" height="28" rx="6" />
        <path className="m-skin" d="M46 62 Q46 28 100 28 Q154 28 154 62 L154 118 Q154 154 100 154 Q46 154 46 118 Z" />
        <path className="m-hair" d="M46 66 L46 50 Q46 18 100 18 Q154 18 154 50 L154 66 L136 52 L118 62 L100 50 L82 62 L64 52 Z" />
        <g className="m-eye">
          <ellipse className="m-eye-white" cx="78" cy="94" rx="13" ry="14" />
          <circle className="m-pupil" cx="80" cy="96" r="5" />
          <rect className="m-lid" x="64" y="78" width="28" height="30" />
        </g>
        <g className="m-eye">
          <ellipse className="m-eye-white" cx="122" cy="94" rx="13" ry="14" />
          <circle className="m-pupil" cx="120" cy="96" r="5" />
          <rect className="m-lid" x="108" y="78" width="28" height="30" />
        </g>
        <path className="m-line" d="M62 78 L92 74 M108 74 L138 78" />
        <path className="m-line" d="M84 128 Q100 138 116 128" />
        <path className="m-stitch" d="M104 40 L112 70 M104 48 L110 46 M106 56 L112 54 M108 64 L114 62" />
        <rect className="m-bolt" x="30" y="108" width="20" height="12" rx="3" />
        <rect className="m-bolt" x="150" y="108" width="20" height="12" rx="3" />
        <rect className="m-bolt-tip" x="24" y="111" width="8" height="6" rx="2" />
        <rect className="m-bolt-tip" x="168" y="111" width="8" height="6" rx="2" />
        <circle className="m-spark" cx="27" cy="114" r="9" />
        <circle className="m-spark" cx="173" cy="114" r="9" />
        <circle className="m-spark m-spark-boost" cx="27" cy="114" r="15" />
        <circle className="m-spark m-spark-boost" cx="173" cy="114" r="15" />
      </g>
    </svg>
  );
}
