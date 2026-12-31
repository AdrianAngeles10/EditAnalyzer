import type { Finding, FindingType, Step } from '../api/types';

interface About {
  label: string;
  plural: string;
  /** What to search for to learn how it is done. A plain cut needs no explanation. */
  search?: string;
}

export const FINDINGS: Record<FindingType, About> = {
  ONE_FRAMER: {
    label: 'One-framer',
    plural: 'One-framers',
    search: 'one framer single frame',
  },
  SHAKE: {
    label: 'Shake',
    plural: 'Shakes',
    search: 'shake',
  },
  ZOOM: { label: 'Zoom', plural: 'Zooms', search: 'zoom' },
  SLIDE: {
    label: 'Slide',
    plural: 'Slides',
    search: 'slide pan',
  },
  SPIN: { label: 'Spin', plural: 'Spins', search: 'spin rotation' },
  TURN: { label: '3D turn', plural: '3D turns', search: '3d rotation card' },
  PAIR: { label: 'Two pictures', plural: 'Two pictures', search: 'two pictures side by side' },
  FLASH: { label: 'Flash', plural: 'Flashes', search: 'flash' },
  BLACK: { label: 'Black frames', plural: 'Black frames', search: 'black frames blink' },
  CUT: { label: 'Cut', plural: 'Cuts' },
};

export const FINDING_ORDER = Object.keys(FINDINGS) as FindingType[];

/** Findings in the form the player's timeline shows. */
export const toSteps = (findings: Finding[]): Step[] =>
  findings.map(({ type, startMs, endMs }, index) => ({
    position: index + 1,
    title: FINDINGS[type].label,
    body: '',
    startMs,
    endMs,
    settings: [],
  }));
