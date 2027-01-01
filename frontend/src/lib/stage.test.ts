import { expect, it } from 'vitest';
import { between, isMoving, sceneFor } from './stage';

it('only moves by itself on the front page', () => {
  expect(isMoving('/')).toBe(true);
  expect(isMoving('/effects/whip-pan')).toBe(false);
});

it('hangs at the left next to a form, and hardly shows behind a page full of text', () => {
  expect(sceneFor('/questions/new', false).x).toBeLessThan(0.4);
  expect(sceneFor('/my-effects/12', false).x).toBeLessThan(0.4);
  expect(sceneFor('/effects/whip-pan', false).light).toBeLessThan(0.2);
  expect(sceneFor('/questions', true).light).toBeLessThan(sceneFor('/questions', false).light);
});

it('swings from one place to the other', () => {
  const [from, to] = [sceneFor('/', false), sceneFor('/login', false)];
  expect(between(from, to, 0)).toEqual(from);
  expect(between(from, to, 1).pose.ry).toBeCloseTo(to.pose.ry);
  expect(between(from, to, 0.5).x).toBeCloseTo((from.x + to.x) / 2);
});
