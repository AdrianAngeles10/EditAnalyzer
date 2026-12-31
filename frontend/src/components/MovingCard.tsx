import { useEffect, useRef } from 'react';
import { BLOCKS, MARK, outline, TONES, WHOLE, type Place } from '../lib/blocks';
import { cornersOf, poseAt, type Pose } from '../lib/card-pose';
import { nextSpin, shortWay, STILL, type Spin } from '../lib/card-spin';
import { onCard } from '../lib/movement';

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

/**
 * A card that makes the moves the site recognizes, with the numbers it would measure.
 * It can be grabbed and thrown, just for fun.
 */
export function MovingCard() {
  const box = useRef<HTMLDivElement>(null);
  const drawing = useRef<SVGSVGElement>(null);
  const numbers = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const [area, element] = [box.current, drawing.current];
    if (!area || !element) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let spin: Spin = STILL;
    /** Where the card is in its own movement. It waits there while someone plays with it. */
    let seconds = 0;
    let past: { at: number; pose: Pose }[] = [];

    // Straight to the page, because drawing the whole component again for every frame is not needed.
    const show = (now: number) => {
      const own = poseAt(Math.floor((seconds * 1000) / FRAME_MS) * (FRAME_MS / 1000));
      const pose = { ...own, rx: own.rx + spin.rx, ry: own.ry + spin.ry };
      const place = placeIn(pose);
      past = [...past.filter(({ at }) => at > now - 1), { at: now, pose }];
      const before = (ago: number) =>
        past.findLast(({ at }) => at <= now - ago)?.pose ?? poseAt(seconds - ago);
      const shapes = [
        ...TRAIL.map((ago) => outline(placeIn(before(ago)), WHOLE)),
        outline(place, WHOLE),
        BLOCKS.map((block) => outline(place, block)).join(''),
        outline(place, MARK),
      ];
      shapes.forEach((shape, i) => element.children[i]?.setAttribute('d', shape));
      if (numbers.current) numbers.current.textContent = describe(pose);
    };
    show(0);

    let request = 0;
    let last = 0;
    let lastFrame = -1;
    let pointer: { id: number; x: number; y: number } | null = null;
    const moved = { x: 0, y: 0 };

    const tick = (now: number) => {
      const passed = Math.min((now - last) / 1000, 0.05);
      last = now;
      // Without motion, the card turns with the pointer and stays where it is put.
      if (spin.mode === 'held' || !calm) spin = nextSpin(spin, moved, passed);
      moved.x = moved.y = 0;
      if (spin.mode === 'loop' && !calm) seconds += passed;
      const frame = Math.floor((seconds * 1000) / FRAME_MS);
      if (spin !== STILL || frame !== lastFrame) show(now);
      lastFrame = frame;
      request = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(request);
      last = performance.now();
      request = requestAnimationFrame(tick);
    };

    const grab = (event: PointerEvent) => {
      if (pointer || event.button !== 0) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      area.setPointerCapture(event.pointerId);
      spin = { ...spin, mode: 'held', speedX: 0, speedY: 0 };
      if (calm) start();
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
      if (calm) cancelAnimationFrame(request);
    };
    area.addEventListener('pointerdown', grab);
    area.addEventListener('pointermove', drag);
    // Also comes after pointerup and when the browser takes a touch over for scrolling.
    area.addEventListener('lostpointercapture', release);

    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry?.isIntersecting) start();
    });
    if (!calm) observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(request);
      area.removeEventListener('pointerdown', grab);
      area.removeEventListener('pointermove', drag);
      area.removeEventListener('lostpointercapture', release);
    };
  }, []);

  return (
    <div ref={box} className="moving-card" aria-hidden>
      <svg ref={drawing} viewBox="-720 -560 1440 1120">
        {TRAIL.map((ago, i) => (
          <path key={ago} fill="none" stroke={TONE.line} strokeWidth="2" strokeOpacity={0.12 + i * 0.09} />
        ))}
        <path fill={TONE.back} stroke={TONE.line} strokeWidth="3.5" />
        <path fill={TONE.block} stroke={TONE.line} strokeOpacity="0.55" strokeWidth="2" />
        <path fill={TONE.line} />
      </svg>
      <p ref={numbers} className="meta" />
    </div>
  );
}
