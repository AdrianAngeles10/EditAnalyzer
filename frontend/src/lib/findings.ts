import type { Finding, FindingType, Step } from '../api/types';

interface About {
  label: string;
  plural: string;
  text: string;
  /** What to search for to learn how it is done. A plain cut needs no explanation. */
  search?: string;
}

export const FINDINGS: Record<FindingType, About> = {
  ONE_FRAMER: {
    label: 'One-framer',
    plural: 'One-framers',
    text: 'A different picture flashes up for a single frame.',
    search: 'one framer single frame',
  },
  SHAKE: {
    label: 'Shake',
    plural: 'Shakes',
    text: 'The whole picture jumps back and forth.',
    search: 'shake',
  },
  ZOOM: { label: 'Zoom', plural: 'Zooms', text: 'The picture grows or shrinks.', search: 'zoom' },
  SLIDE: {
    label: 'Slide',
    plural: 'Slides',
    text: 'The whole picture moves in one direction.',
    search: 'slide pan',
  },
  SPIN: { label: 'Spin', plural: 'Spins', text: 'The picture turns.', search: 'spin rotation' },
  TURN: { label: '3D turn', plural: '3D turns', text: 'A picture turns in 3D, like a card.', search: '3d rotation card' },
  PAIR: { label: 'Two pictures', plural: 'Two pictures', text: 'Two pictures are on screen at once.', search: 'two pictures side by side' },
  FLASH: { label: 'Flash', plural: 'Flashes', text: 'The picture lights up and fades back.', search: 'flash' },
  BLACK: { label: 'Black frames', plural: 'Black frames', text: 'The screen goes black for a moment.', search: 'black frames blink' },
  CUT: { label: 'Cut', plural: 'Cuts', text: 'The picture changes to something else.' },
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
