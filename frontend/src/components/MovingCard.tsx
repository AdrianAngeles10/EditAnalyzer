import { useEffect, useRef } from 'react';
import { cornersOf, poseAt, type Pose } from '../lib/card-pose';
import { onCard } from '../lib/movement';

const SIZE = { width: 1, height: 0.68 };
/** Moves on in steps, like the frames of a clip. */
const FRAME_MS = 1000 / 30;
const LINES = [1, 2, 3, 4, 5].map((i) => i / 6);

type Place = ReturnType<typeof onCard>;

const line = (place: Place, points: [number, number][]) =>
  `M${points
    .map(([u, v]) =>
      place(u, v)
        .map((value) => (value * 1000).toFixed(1))
        .join(' '),
    )
    .join('L')}`;

const box = (place: Place, left: number, top: number, right: number, bottom: number) =>
  `${line(place, [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ])}Z`;

/** Each part of the card with how to draw it. The same look as the box version of a clip. */
const PARTS: { name: string; shape: (place: Place) => string }[] = [
  { name: 'back', shape: (place) => box(place, 0, 0, 1, 1) },
  {
    name: 'grid',
    shape: (place) =>
      LINES.map(
        (i) =>
          line(place, [
            [i, 0],
            [i, 1],
          ]) +
          line(place, [
            [0, i],
            [1, i],
          ]),
      ).join(''),
  },
  { name: 'middle', shape: (place) => box(place, 1 / 3, 1 / 3, 2 / 3, 2 / 3) },
  { name: 'corner', shape: (place) => box(place, 1 / 12, 1 / 12, 1 / 4, 1 / 4) },
];

const degrees = (value: number) => `${value < 0 ? '-' : '+'}${Math.abs(value).toFixed(0).padStart(2, '0')}°`;
const describe = ({ rx, ry, rz, scale }: Pose) =>
  `X ${degrees(rx)}  Y ${degrees(ry)}  Z ${degrees(rz)}  scale ${(scale * 100).toFixed(0)}%`;

/** A card that makes the moves the site recognizes, with the numbers it would measure. */
export function MovingCard() {
  const drawing = useRef<SVGSVGElement>(null);
  const numbers = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const element = drawing.current;
    if (!element) return;
    // Straight to the page, because drawing the whole component again 30 times a second is not needed.
    const show = (seconds: number) => {
      const pose = poseAt(seconds);
      const place = onCard({ corners: cornersOf(pose, SIZE.width, SIZE.height), turn: null });
      PARTS.forEach(({ shape }, i) => element.children[i]?.setAttribute('d', shape(place)));
      if (numbers.current) numbers.current.textContent = describe(pose);
    };
    show(0);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let request = 0;
    let last = -1;
    const tick = (now: number) => {
      const frame = Math.floor(now / FRAME_MS);
      if (frame !== last) show((frame * FRAME_MS) / 1000);
      last = frame;
      request = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry?.isIntersecting) request = requestAnimationFrame(tick);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(request);
    };
  }, []);

  return (
    <div className="moving-card" aria-hidden>
      <svg ref={drawing} viewBox="-650 -500 1300 1000">
        {PARTS.map(({ name }) => (
          <path key={name} className={`card-${name}`} />
        ))}
      </svg>
      <p ref={numbers} className="meta" />
    </div>
  );
}
