import { expect, it } from 'vitest';
import { safeNext } from './navigation';

it.each([
  ['/effects/whip-pan?software=capcut', '/effects/whip-pan?software=capcut'],
  ['https://evil.example', '/'],
  ['//evil.example', '/'],
  ['/\\evil.example', '/'],
  ['javascript:alert(1)', '/'],
  [null, '/'],
])('after login, %s leads to %s', (next, expected) => {
  expect(safeNext(next)).toBe(expected);
});
