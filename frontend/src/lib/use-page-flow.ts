import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { flowBetween } from './flow';

/**
 * Tells the styles which way the page is moving, for the animation between two pages. It has to know
 * before the browser takes its picture of the new page, so this runs while the page is being swapped.
 */
export function usePageFlow() {
  const { pathname } = useLocation();
  const before = useRef(pathname);
  const scrolled = useRef(0);

  useEffect(() => {
    const remember = () => {
      scrolled.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, []);

  useLayoutEffect(() => {
    if (before.current === pathname) return;
    const { dataset, style } = document.documentElement;
    dataset.flow = flowBetween(before.current, pathname);
    // The page that leaves stays where it was on screen, however far down that was.
    style.setProperty('--left-behind', `${window.scrollY - scrolled.current}px`);
    before.current = pathname;
    scrolled.current = window.scrollY;
  }, [pathname]);
}
