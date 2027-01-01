import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { BLOCKS, MARK, outline, TONES, WHOLE, type Place } from '../lib/blocks';
import { cornersOf, poseAt, type Pose } from '../lib/card-pose';
import { nextSpin, shortWay, STILL, type Spin } from '../lib/card-spin';
import { onCard } from '../lib/movement';
import { between, isMoving, sceneFor, type Scene } from '../lib/stage';

const SIZE = { width: 1, height: 0.68 };
/** Its own movement goes in steps, like the frames of a clip. */
const FRAME_MS = 1000 / 30;
/** Earlier frames stay behind as thin outlines, the way an animator checks a move. */
const TRAIL = [0.42, 0.34, 0.26, 0.18, 0.1];
const TONE = TONES[0]!;

function placeIn(pose: Pose): Place {
  const place = onCard({ corners: cornersOf(pose, SIZE.width, SIZE.height), turn: null });
  return (u, v) => {
    const [x, y] = place(u, v);
    return [x * 1000, y * 1000];
  };
}

const degrees = (value: number) => `${value < 0 ? '-' : '+'}${Math.abs(value).toFixed(0).padStart(2, '0')}°`;
const describe = ({ rx, ry, rz, scale }: Pose) =>
  `X ${degrees(rx)}  Y ${degrees(shortWay(ry))}  Z ${degrees(rz)}  scale ${(scale * 100).toFixed(0)}%`;

const SWING_SECONDS = 1.15;
const ease = (part: number) => 1 - (1 - part) ** 4;

/**
 * The card that hangs behind the whole site. It stays where it is while the page moves over it, and
 * swings to another angle on the way to another page. On the front page it makes the moves the site
 * recognizes, and can be grabbed and thrown there.
 */
export function Stage() {
  const { pathname } = useLocation();
  const drawing = useRef<SVGGElement>(null);
  const numbers = useRef<HTMLParagraphElement>(null);
  const goTo = useRef<(path: string) => void>(() => undefined);

  useEffect(() => {
    const element = drawing.current;
    if (!element) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isNarrow = () => window.innerWidth < 900;

    let path = '/';
    let spin: Spin = STILL;
    /** Where the card is in its own movement. It waits there while someone plays with it. */
    let seconds = 0;
    let from: Scene | null = null;
    let swung = 1;
    let now = sceneFor(path, isNarrow());
    let past: { at: number; pose: Pose }[] = [];

    const target = (): Scene => {
      const scene = sceneFor(path, isNarrow());
      return isMoving(path) ? { ...scene, pose: poseAt(seconds) } : scene;
    };

    // Straight to the page, because drawing the whole component again for every frame is not needed.
    const show = (time: number) => {
      now = from && swung < 1 ? between(from, target(), ease(swung)) : target();
      const pose = { ...now.pose, rx: now.pose.rx + spin.rx, ry: now.pose.ry + spin.ry };
      past = [...past.filter(({ at }) => at > time - 1000), { at: time, pose }];
      const before = (ago: number) => past.findLast(({ at }) => at <= time - ago * 1000)?.pose ?? poseBefore(pose, ago);
      const place = placeIn(pose);
      const shapes = [
        ...TRAIL.map((ago) => outline(placeIn(before(ago)), WHOLE)),
        outline(place, WHOLE),
        BLOCKS.map((block) => outline(place, block)).join(''),
        outline(place, MARK),
      ];
      shapes.forEach((shape, i) => element.children[i]?.setAttribute('d', shape));
      const scale = (now.size * window.innerWidth) / 1000;
      element.setAttribute(
        'transform',
        `translate(${now.x * window.innerWidth} ${now.y * window.innerHeight}) scale(${scale})`,
      );
      element.style.opacity = String(now.light);
      if (numbers.current) {
        numbers.current.textContent = describe(pose);
        numbers.current.style.opacity = isMoving(path) ? String(swung) : '0';
      }
    };
    /** At rest there is no trail to remember, so it shows the way the card came. */
    const poseBefore = (pose: Pose, ago: number): Pose =>
      isMoving(path) ? poseAt(seconds - ago) : { ...pose, ry: pose.ry + ago * 26, rz: pose.rz + ago * 9 };

    let request = 0;
    let last = 0;
    let lastFrame = -1;
    let pointer: { id: number; x: number; y: number } | null = null;
    const moved = { x: 0, y: 0 };

    const isBusy = () =>
      swung < 1 || spin !== STILL || (!calm && isMoving(path) && window.scrollY < window.innerHeight);
    const tick = (time: number) => {
      const passed = Math.min((time - last) / 1000, 0.05);
      last = time;
      swung = calm ? 1 : Math.min(1, swung + passed / SWING_SECONDS);
      // Without motion, the card turns with the pointer and stays where it is put.
      if (spin.mode === 'held' || !calm) spin = nextSpin(spin, moved, passed);
      moved.x = moved.y = 0;
      if (spin.mode === 'loop' && !calm && isMoving(path)) seconds += passed;
      const frame = Math.floor((seconds * 1000) / FRAME_MS);
      if (spin !== STILL || swung < 1 || frame !== lastFrame) show(time);
      lastFrame = frame;
      request = 0;
      if (isBusy() && !(calm && spin.mode !== 'held')) request = requestAnimationFrame(tick);
      else settle();
    };
    /** Draws the last frame with the trail fanned out again, so a resting card does not lose it. */
    const settle = () => {
      if (isMoving(path)) return;
      past = [];
      show(performance.now());
      past = [];
    };
    const start = () => {
      if (request) return;
      last = performance.now();
      request = requestAnimationFrame(tick);
    };

    goTo.current = (next) => {
      if (next === path) return;
      from = now;
      path = next;
      spin = STILL;
      pointer = null;
      swung = calm ? 1 : 0;
      if (calm) {
        past = [];
        show(performance.now());
      } else start();
    };

    const grab = (event: PointerEvent) => {
      const area = event.target instanceof Element && event.target.closest('[data-grab]');
      if (!area || pointer || event.button !== 0) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      area.setPointerCapture(event.pointerId);
      spin = { ...spin, mode: 'held', speedX: 0, speedY: 0 };
      start();
    };
    const drag = (event: PointerEvent) => {
      if (event.pointerId !== pointer?.id) return;
      moved.x += event.clientX - pointer.x;
      moved.y += event.clientY - pointer.y;
      pointer = { id: pointer.id, x: event.clientX, y: event.clientY };
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== pointer?.id) return;
      pointer = null;
      spin = { ...spin, mode: 'thrown' };
    };
    const redraw = () => {
      show(performance.now());
      if (!isMoving(path)) settle();
    };
    const wake = () => {
      if (isBusy() && !calm) start();
    };

    show(0);
    if (!calm) start();
    document.addEventListener('pointerdown', grab);
    document.addEventListener('pointermove', drag);
    // Also comes after pointerup and when the browser takes a touch over for scrolling.
    document.addEventListener('lostpointercapture', release);
    window.addEventListener('resize', redraw);
    window.addEventListener('scroll', wake, { passive: true });
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener('pointerdown', grab);
      document.removeEventListener('pointermove', drag);
      document.removeEventListener('lostpointercapture', release);
      window.removeEventListener('resize', redraw);
      window.removeEventListener('scroll', wake);
    };
  }, []);

  useEffect(() => goTo.current(pathname), [pathname]);

  return (
    <div className="stage" aria-hidden>
      <svg>
        <g ref={drawing}>
          {TRAIL.map((ago, i) => (
            <path key={ago} fill="none" stroke={TONE.line} strokeWidth="1.6" strokeOpacity={0.12 + i * 0.08} />
          ))}
          <path fill={TONE.back} stroke={TONE.line} strokeWidth="2.4" />
          <path fill={TONE.block} stroke={TONE.line} strokeOpacity="0.5" strokeWidth="1.4" />
          <path fill={TONE.line} />
        </g>
      </svg>
      <p ref={numbers} className="meta" />
    </div>
  );
}
