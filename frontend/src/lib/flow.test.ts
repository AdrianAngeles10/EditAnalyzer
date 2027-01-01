import { expect, it } from 'vitest';
import { flowBetween } from './flow';

it.each([
  ['/', '/questions', 'right'],
  ['/my-clips', '/questions', 'left'],
  ['/', '/effects/whip-pan', 'in'],
  ['/effects/whip-pan', '/', 'out'],
  ['/effects/whip-pan', '/questions/12', 'right'],
  ['/questions', '/questions/12', 'in'],
  ['/questions/12/edit', '/questions/12', 'out'],
  ['/questions', '/login', 'up'],
  ['/login', '/questions', 'down'],
  ['/login', '/signup', 'right'],
])('goes from %s to %s: %s', (from, to, flow) => {
  expect(flowBetween(from, to)).toBe(flow);
});
