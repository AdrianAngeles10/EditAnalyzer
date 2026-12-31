/** How far a visitor has turned the card away from its own movement, in degrees. */
export interface Spin {
  mode: 'loop' | 'held' | 'thrown';
  rx: number;
  ry: number;
  /** Degrees per second. */
  speedX: number;
  speedY: number;
}

export const STILL: Spin = { mode: 'loop', rx: 0, ry: 0, speedX: 0, speedY: 0 };

const DEGREES_PER_PIXEL = 0.5;
/** Tilting further would turn the card upside down, and then dragging feels reversed. */
const MAX_TILT = 70;
const MAX_SPEED = 1400;
const FRICTION = 1.5;
/** Slower than this, a thrown card goes back to its own movement. */
const SLOW = 30;
const PULL = 2.2;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** The same angle, written between -180 and 180. */
export const shortWay = (degrees: number) => degrees - 360 * Math.round(degrees / 360);

/** @param moved pixels dragged since the last call */
export function nextSpin(spin: Spin, moved: { x: number; y: number }, seconds: number): Spin {
  if (seconds <= 0) return spin;

  if (spin.mode === 'held') {
    const [turnX, turnY] = [moved.y * DEGREES_PER_PIXEL, -moved.x * DEGREES_PER_PIXEL];
    // An average of the last moments, so one uneven mouse event does not decide the throw.
    const recent = 1 - Math.exp(-seconds * 20);
    const speed = (before: number, turn: number) =>
      clamp(before + (turn / seconds - before) * recent, MAX_SPEED);
    return {
      mode: 'held',
      rx: clamp(spin.rx + turnX, MAX_TILT),
      ry: spin.ry + turnY,
      speedX: speed(spin.speedX, turnX),
      speedY: speed(spin.speedY, turnY),
    };
  }

  if (spin.mode === 'thrown') {
    const slower = Math.exp(-FRICTION * seconds);
    const rx = clamp(spin.rx + spin.speedX * seconds, MAX_TILT);
    const speedX = Math.abs(rx) === MAX_TILT ? 0 : spin.speedX * slower;
    const speedY = spin.speedY * slower;
    const ry = spin.ry + spin.speedY * seconds;
    if (Math.hypot(speedX, speedY) > SLOW) return { mode: 'thrown', rx, ry, speedX, speedY };
    return { mode: 'loop', rx, ry: shortWay(ry), speedX, speedY };
  }

  // A spring that comes to rest without swinging past.
  const back = (offset: number, speed: number) => {
    const push = speed + PULL * offset;
    const fade = Math.exp(-PULL * seconds);
    return [(offset + push * seconds) * fade, (speed - PULL * push * seconds) * fade] as const;
  };
  const [rx, speedX] = back(spin.rx, spin.speedX);
  const [ry, speedY] = back(spin.ry, spin.speedY);
  if (Math.hypot(rx, ry) < 0.05 && Math.hypot(speedX, speedY) < 0.05) return STILL;
  return { mode: 'loop', rx, ry, speedX, speedY };
}
