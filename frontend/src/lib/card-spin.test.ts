import { expect, it } from 'vitest';
import { nextSpin, shortWay, STILL, type Spin } from './card-spin';

const FRAME = 1 / 60;
const NONE = { x: 0, y: 0 };

function run(spin: Spin, frames: number, moved = NONE) {
  for (let i = 0; i < frames; i++) spin = nextSpin(spin, moved, FRAME);
  return spin;
}

it('follows the pointer all the way around, but never tips over', () => {
  const spin = run({ ...STILL, mode: 'held' }, 100, { x: 10, y: 10 });
  expect(spin.ry).toBeCloseTo(-500);
  expect(spin.rx).toBe(70);
});

it('keeps turning after a throw, then finds its way back', () => {
  const thrown: Spin = { ...run({ ...STILL, mode: 'held' }, 20, { x: 12, y: 0 }), mode: 'thrown' };
  const later = run(thrown, 30);
  expect(later.ry).toBeLessThan(thrown.ry - 50);
  expect(run(later, 60 * 15)).toEqual(STILL);
});

it('does not fly off when the pointer stopped before letting go', () => {
  const stopped = run(run({ ...STILL, mode: 'held' }, 20, { x: 12, y: 0 }), 30);
  expect(Math.abs(stopped.speedY)).toBeLessThan(1);
});

it('writes an angle the short way', () => {
  expect(shortWay(350)).toBe(-10);
  expect(shortWay(-730)).toBe(-10);
});
