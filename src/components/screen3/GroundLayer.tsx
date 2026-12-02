// @node: F16.3
// The ground and glowing pumpkin from the user's picture, as its own layer on top of the screen frame.
// It never takes a click or a hover (pointer-events none), so everything under it keeps working.
import { useState } from 'react';

export const GROUND_URL = `${import.meta.env.BASE_URL}asset/screen3/pumpkin-ground.png`;

export function GroundLayer() {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      className="s3-ground"
      src={GROUND_URL}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
