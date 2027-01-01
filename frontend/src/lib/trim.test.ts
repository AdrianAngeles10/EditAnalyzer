import { expect, it } from 'vitest';
import { firstRange, isWhole, moveEnd, moveStart, shift } from './trim';

it('starts with everything, or with the first minute of a long clip', () => {
  expect(firstRange(12)).toEqual({ start: 0, end: 12 });
  expect(firstRange(600)).toEqual({ start: 0, end: 60 });
});

it('keeps the ends in order and inside the clip', () => {
  expect(moveStart({ start: 1, end: 4 }, 9, 12)).toEqual({ start: 3.9, end: 4 });
  expect(moveStart({ start: 1, end: 4 }, -3, 12)).toEqual({ start: 0, end: 4 });
  expect(moveEnd({ start: 1, end: 4 }, 0, 12)).toEqual({ start: 1, end: 1.1 });
  expect(moveEnd({ start: 1, end: 4 }, 99, 12.345)).toEqual({ start: 1, end: 12.345 });
});

it('never keeps more than a minute', () => {
  expect(moveEnd({ start: 10, end: 20 }, 100, 600)).toEqual({ start: 40, end: 100 });
  expect(moveStart({ start: 100, end: 120 }, 10, 600)).toEqual({ start: 10, end: 70 });
});

it('moves the part without changing its length', () => {
  expect(shift({ start: 2, end: 5 }, 4, 12)).toEqual({ start: 6, end: 9 });
  expect(shift({ start: 2, end: 5 }, -4, 12)).toEqual({ start: 0, end: 3 });
  expect(shift({ start: 2, end: 5 }, 40, 12)).toEqual({ start: 9, end: 12 });
});

it('knows when nothing is cut off', () => {
  expect(isWhole({ start: 0, end: 12 }, 12)).toBe(true);
  expect(isWhole({ start: 0, end: 11 }, 12)).toBe(false);
});
