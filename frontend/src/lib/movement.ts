import type { Clip, ClipAnalysis, Finding, FindingType, TrackFrame } from '../api/types';
import { frameCount, stepFrames } from './frames';

const STILL: TrackFrame = [0, 0, 1, 0, 1];
const MOVEMENTS: FindingType[] = ['SHAKE', 'ZOOM', 'SLIDE', 'SPIN'];

export const isMovement = ({ type }: Finding) => MOVEMENTS.includes(type);

/** Where the picture is in a frame. A clip can have a frame more than were measured. */
export const placeAt = (track: TrackFrame[], frame: number) => track[frame] ?? track.at(-1) ?? STILL;

export interface Scene {
  /** Which shot it is, counted by cuts. */
  shot: number;
  /** Whether a one-framer covers the shot. */
  oneFramer: boolean;
  /** How bright a flash is, from 0 to 1. */
  flash: number;
}

export function sceneAt(clip: Clip, findings: Finding[], frame: number): Scene {
  const scene: Scene = { shot: 0, oneFramer: false, flash: 0 };
  for (const finding of findings) {
    const { first, last } = stepFrames(clip, finding);
    if (finding.type === 'CUT' && first <= frame) scene.shot++;
    if (frame < first || frame > last) continue;
    if (finding.type === 'ONE_FRAMER') scene.oneFramer = true;
    if (finding.type === 'FLASH') scene.flash = Math.max(scene.flash, 1 - (frame - first) / (last - first + 1));
  }
  return scene;
}

/**
 * The frames to copy for a movement, or for the whole clip. A movement gets the frame before and after
 * it as well, so it starts and ends where the picture was, unless a cut is in the way.
 */
export function copyRange(clip: Clip, { findings }: ClipAnalysis, finding: Finding | null) {
  const end = frameCount(clip) - 1;
  if (!finding) return { first: 0, last: end };
  const { first, last } = stepFrames(clip, finding);
  const cuts = findings.filter(({ type }) => type === 'CUT').map((cut) => stepFrames(clip, cut).first);
  return {
    first: first === 0 || cuts.includes(first) ? first : first - 1,
    last: last === end || cuts.includes(last + 1) ? last : last + 1,
  };
}

export interface Keyframe {
  frame: number;
  /** Pixels from the middle, to the right and down. */
  x: number;
  y: number;
  /** Percent. */
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
  measured: boolean;
}

export function toKeyframes(
  track: TrackFrame[],
  { first, last }: { first: number; last: number },
  width: number,
): Keyframe[] {
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const [x, y, scale, angle, measured] = placeAt(track, first + i);
    return {
      frame: first + i,
      x: x * width,
      y: y * width,
      scale: scale * 100,
      rotation: (angle * 180) / Math.PI,
      measured: measured === 1,
    };
  });
}

/** Without signs like -0.0. */
export const fixed = (value: number, digits: number) => String(Number(value.toFixed(digits)) || 0);

/**
 * Keyframes as the text After Effects itself copies and pastes. It starts at frame 0, because After
 * Effects puts the first keyframe at the current time. What never changes is left out.
 */
export function toAfterEffects(keyframes: Keyframe[], clip: Clip, width: number): string {
  const height = Math.round((width * clip.height) / clip.width);
  const start = keyframes[0]?.frame ?? 0;
  const property = (name: string, columns: string, values: (keyframe: Keyframe) => number[]) => [
    `Transform\t${name}`,
    `\tFrame\t${columns}`,
    ...keyframes.map((keyframe) => ['', keyframe.frame - start, ...values(keyframe).map((v) => fixed(v, 3))].join('\t')),
    '',
  ];
  const changes = (part: (keyframe: Keyframe) => number, rest: number, least: number) =>
    keyframes.some((keyframe) => Math.abs(part(keyframe) - rest) >= least);

  return [
    'Adobe After Effects 8.0 Keyframe Data',
    '',
    `\tUnits Per Second\t${fixed(clip.fpsNum / clip.fpsDen, 3)}`,
    `\tSource Width\t${width}`,
    `\tSource Height\t${height}`,
    '\tSource Pixel Aspect Ratio\t1',
    '\tComp Pixel Aspect Ratio\t1',
    '',
    ...property('Position', 'X pixels\tY pixels\tZ pixels', ({ x, y }) => [width / 2 + x, height / 2 + y, 0]),
    ...(changes(({ scale }) => scale, 100, 0.3)
      ? property('Scale', 'X percent\tY percent\tZ percent', ({ scale }) => [scale, scale, 100])
      : []),
    ...(changes(({ rotation }) => rotation, 0, 0.2) ? property('Rotation', 'degrees', ({ rotation }) => [rotation]) : []),
    '',
    'End of Keyframe Data',
    '',
  ].join('\n');
}
