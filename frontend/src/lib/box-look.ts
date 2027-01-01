import type { Clip, ClipAnalysis, FindingType, FrameLook, TrackFrame } from '../api/types';
import type { Place } from './blocks';
import { stepFrames } from './frames';

/** What to do to the boxes in one frame. Anything that is null or false is left alone. */
export interface BoxLook {
  blur: { kind: 'even' | 'line' | 'zoom' | 'spin'; strength: number; angle: number } | null;
  /** A picture that disappears over black or over the next shot. */
  key: { kind: 'light' | 'color' | 'fade' | 'pieces'; left: number; onto: 'black' | 'next'; shot: number } | null;
  bend: number;
  /** Degrees around the color wheel. */
  hue: number;
  gray: boolean;
  inverted: boolean;
  split: boolean;
  mosaic: boolean;
  border: FrameLook['border'] | null;
}

const BLURS: Partial<Record<FindingType, NonNullable<BoxLook['blur']>['kind']>> = {
  BLUR: 'even',
  DIRECTIONAL_BLUR: 'line',
  RADIAL_BLUR: 'zoom',
  SPIN_BLUR: 'spin',
};
const KEYS: Partial<Record<FindingType, NonNullable<BoxLook['key']>['kind']>> = {
  LUMA_KEY: 'light',
  COLOR_KEY: 'color',
  DISSOLVE: 'fade',
  DISPLACE: 'pieces',
};

/** @param shotAt which shot a frame belongs to */
export function boxLookAt(
  clip: Clip,
  { findings, looks }: Pick<ClipAnalysis, 'findings' | 'looks'>,
  frame: number,
  shotAt: (frame: number) => number,
): BoxLook {
  const measured = looks[frame] ?? {};
  const look: BoxLook = {
    blur: null, key: null, bend: 0, hue: 0, gray: false, inverted: false, split: false, mosaic: false, border: null,
  };
  for (const finding of findings) {
    const { first, last } = stepFrames(clip, finding);
    if (frame < first || frame > last) continue;
    const part = (frame - first + 1) / (last - first + 2);
    const { type } = finding;
    // For when a frame could not be measured: it comes and goes.
    const pulse = Math.sin(Math.PI * (0.15 + 0.7 * part));
    const blur = BLURS[type];
    const key = KEYS[type];
    if (blur) look.blur = { kind: blur, strength: measured.blur ?? 0.6 * pulse, angle: measured.angle ?? 0 };
    if (key) {
      look.key = { kind: key, left: measured.left ?? 1 - part, onto: measured.onto ?? 'next', shot: shotAt(first) };
    }
    if (type === 'WARP') look.bend = Math.max(-0.3, Math.min(0.3, measured.bend ?? 0.2 * pulse));
    if (type === 'RECOLOR') look.hue = 40 + part * 220;
    if (type === 'BLACK_WHITE') look.gray = true;
    if (type === 'INVERT') look.inverted = true;
    if (type === 'RGB_SPLIT') look.split = true;
    if (type === 'MOSAIC') look.mosaic = true;
    if (type === 'BORDER') look.border = measured.border ?? null;
  }
  return look;
}

/** Puts a place where the track says the picture is. */
export const moved = (place: Place, [x, y, scale, angle]: TrackFrame, width: number): Place => {
  const [cos, sin] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  return (u, v) => {
    const [px, py] = place(u, v);
    return [cos * px - sin * py + x * width, sin * px + cos * py + y * width];
  };
};

/** Bends straight lines the way a lens does: the further out, the more. */
export const bent = (place: Place, bend: number, width: number): Place =>
  bend === 0
    ? place
    : (u, v) => {
        const [x, y] = place(u, v);
        const by = 1 + bend * Math.min(2, (x * x + y * y) / (width / 2) ** 2);
        return [x * by, y * by];
      };
