/** Which way the site moves from one page to another. */
export type Flow = 'left' | 'right' | 'in' | 'out' | 'up' | 'down';

/** The pages next to each other in the menu. A page below one of them belongs to it. */
const MENU = ['/', '/questions', '/my-list', '/my-effects', '/my-clips', '/admin'];
const ACCOUNT = ['/login', '/signup'];

const placeOf = (path: string) => {
  const first = `/${path.split('/')[1]}`;
  const menu = Math.max(0, MENU.indexOf(first));
  return { menu, depth: path === '/' ? 0 : path.split('/').filter(Boolean).length - (menu === 0 ? 1 : 0) };
};

/**
 * Tabs lie side by side, a page inside another lies deeper, and logging in comes up from below. Going
 * back is always the same way in reverse, so people can feel where they are.
 */
export function flowBetween(from: string, to: string): Flow {
  const [wasAccount, isAccount] = [ACCOUNT.indexOf(from), ACCOUNT.indexOf(to)];
  if (wasAccount >= 0 && isAccount >= 0) return isAccount > wasAccount ? 'right' : 'left';
  if (isAccount >= 0) return 'up';
  if (wasAccount >= 0) return 'down';
  const [a, b] = [placeOf(from), placeOf(to)];
  if (a.menu !== b.menu) return b.menu > a.menu ? 'right' : 'left';
  return b.depth >= a.depth ? 'in' : 'out';
}
