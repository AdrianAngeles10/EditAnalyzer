import type { Card } from '../api/types';

/** Angles in degrees. A scale of 1 is the size at rest. */
export interface Pose {
  x: number;
  y: number;
  scale: number;
  rx: number;
  ry: number;
  rz: number;
}

const REST: Pose = { x: 0, y: 0, scale: 1, rx: 6, ry: -24, rz: -8 };

/** One loop through the movements that the site recognizes: a shake, a swing around and a zoom. */
const KEYFRAMES: { at: number; pose: Partial<Pose> }[] = [
  { at: 0, pose: {} },
  { at: 1.4, pose: { ry: -18 } },
  { at: 1.47, pose: { x: 0.05, y: -0.04, ry: -18 } },
  { at: 1.54, pose: { x: -0.05, y: 0.03, ry: -18 } },
  { at: 1.61, pose: { x: 0.04, y: 0.03, ry: -18 } },
  { at: 1.68, pose: { x: -0.03, y: -0.02, ry: -18 } },
  { at: 1.8, pose: { ry: -18 } },
  { at: 2.8, pose: { ry: 18, rz: 6 } },
  { at: 3.5, pose: { ry: 76, rz: 9, rx: -4 } },
  { at: 4.2, pose: { ry: 14, rz: 5, scale: 1.12 } },
  { at: 5.6, pose: { ry: -10, rz: -3, scale: 1.16 } },
  { at: 6.6, pose: {} },
];
const LENGTH = KEYFRAMES.at(-1)!.at;

const ease = (part: number) => part * part * (3 - 2 * part);

export function poseAt(seconds: number): Pose {
  const time = ((seconds % LENGTH) + LENGTH) % LENGTH;
  const next = KEYFRAMES.findIndex(({ at }) => at > time);
  const [from, to] = [KEYFRAMES[next - 1]!, KEYFRAMES[next]!];
  const part = ease((time - from.at) / (to.at - from.at));
  const [a, b] = [
    { ...REST, ...from.pose },
    { ...REST, ...to.pose },
  ];
  const mix = (key: keyof Pose) => a[key] + (b[key] - a[key]) * part;
  return { x: mix('x'), y: mix('y'), scale: mix('scale'), rx: mix('rx'), ry: mix('ry'), rz: mix('rz') };
}

const DISTANCE = 2.6;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Where the corners of a card with this pose end up, turned the way After Effects does it. */
export function cornersOf({ x, y, scale, rx, ry, rz }: Pose, width: number, height: number): Card['corners'] {
  const [sa, ca] = [Math.sin(radians(rx)), Math.cos(radians(rx))];
  const [sb, cb] = [Math.sin(radians(ry)), Math.cos(radians(ry))];
  const [sc, cc] = [Math.sin(radians(rz)), Math.cos(radians(rz))];
  return [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ].flatMap(([u, v]) => {
    const [a, b] = [u! * width * scale, v! * height * scale];
    const px = cb * cc * a - cb * sc * b;
    const py = (ca * sc + sa * sb * cc) * a + (ca * cc - sa * sb * sc) * b;
    const pz = (sa * sc - ca * sb * cc) * a + (sa * cc + ca * sb * sc) * b;
    const near = DISTANCE / (DISTANCE + pz);
    return [(x + px) * near, (y + py) * near];
  });
}
