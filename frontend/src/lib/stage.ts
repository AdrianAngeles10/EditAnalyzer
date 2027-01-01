import type { Pose } from './card-pose';

/** How the card in the background hangs, seen on the whole screen. */
export interface Scene {
  pose: Pose;
  /** Its middle, as parts of the screen. */
  x: number;
  y: number;
  /** Its width as a part of the screen's width. */
  size: number;
  /** How clearly it can be seen, from 0 to 1. */
  light: number;
}

const still = (rx: number, ry: number, rz: number): Pose => ({ x: 0, y: 0, scale: 1, rx, ry, rz });

/** On the front page it moves by itself, so this only says where it hangs. */
export const isMoving = (path: string) => path === '/';

/** Every part of the site has its own angle. Away from the front page it is only a hint. */
export function sceneFor(path: string, narrow: boolean): Scene {
  const scene = find(path);
  if (!narrow) return scene;
  // A phone has no room next to a text, so there it is hardly there.
  return path === '/'
    ? { ...scene, x: 0.56, y: 0.27, size: 0.74 }
    : { ...scene, x: 0.8, y: 0.2, size: scene.size * 1.9, light: scene.light * 0.3 };
}

/** It hangs where the page leaves room, so that no line runs below a text. */
function find(path: string): Scene {
  if (path === '/') return { pose: still(6, -24, -8), x: 0.72, y: 0.45, size: 0.4, light: 1 };
  // A form with an empty place for the clip next to it.
  if (/\/(new|edit)$|^\/my-effects\/\d+$/.test(path)) return { pose: still(10, 32, 7), x: 0.27, y: 0.52, size: 0.36, light: 0.55 };
  if (path === '/login' || path === '/signup') return { pose: still(16, -22, -11), x: 0.5, y: 0.5, size: 0.8, light: 0.6 };
  // Full of pictures already, so only a trace of it.
  if (/^\/(effects|questions|my-clips|admin\/effects)\/./.test(path) || path.endsWith('/preview')) {
    return { pose: still(4, -70, 5), x: 0.3, y: 1.3, size: 0.9, light: 0.12 };
  }
  if (path === '/questions') return { pose: still(-10, 38, 9), x: 0.72, y: 0.16, size: 0.3, light: 0.4 };
  return { pose: still(12, -44, -14), x: 0.82, y: 0.3, size: 0.34, light: 0.4 };
}

export function between(a: Scene, b: Scene, part: number): Scene {
  const mix = (from: number, to: number) => from + (to - from) * part;
  const pose = Object.fromEntries(
    (Object.keys(a.pose) as (keyof Pose)[]).map((key) => [key, mix(a.pose[key], b.pose[key])]),
  ) as unknown as Pose;
  return { pose, x: mix(a.x, b.x), y: mix(a.y, b.y), size: mix(a.size, b.size), light: mix(a.light, b.light) };
}
