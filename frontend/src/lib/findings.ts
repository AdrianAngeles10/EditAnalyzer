import type { Finding, FindingType, Step } from '../api/types';

interface About {
  label: string;
  plural: string;
  /** What to search for to learn how it is done. A plain cut needs no explanation. */
  search?: string;
  /** What After Effects calls it. */
  effect?: string;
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
  BLUR: { label: 'Blur', plural: 'Blurs', search: 'blur', effect: 'Gaussian Blur' },
  DIRECTIONAL_BLUR: {
    label: 'Directional blur',
    plural: 'Directional blurs',
    search: 'directional motion blur whip',
    effect: 'Directional Blur',
  },
  RADIAL_BLUR: { label: 'Zoom blur', plural: 'Zoom blurs', search: 'zoom radial blur', effect: 'Radial Blur, Zoom' },
  SPIN_BLUR: { label: 'Spin blur', plural: 'Spin blurs', search: 'spin rotation blur', effect: 'Radial Blur, Spin' },
  WARP: { label: 'Warp', plural: 'Warps', search: 'warp bulge lens', effect: 'Optics Compensation' },
  LUMA_KEY: { label: 'Luma key', plural: 'Luma keys', search: 'luma key brightness', effect: 'Extract' },
  COLOR_KEY: { label: 'Color key', plural: 'Color keys', search: 'color key', effect: 'Linear Color Key' },
  DISSOLVE: { label: 'Dissolve', plural: 'Dissolves', search: 'dissolve fade', effect: 'Opacity' },
  DISPLACE: { label: 'Shatter', plural: 'Shatters', search: 'displace shatter glitch', effect: 'Turbulent Displace' },
  RECOLOR: { label: 'Color shift', plural: 'Color shifts', search: 'color shift hue', effect: 'Hue/Saturation' },
  BLACK_WHITE: { label: 'Black and white', plural: 'Black and white', search: 'black and white', effect: 'Tint' },
  INVERT: { label: 'Invert', plural: 'Inverts', search: 'invert negative', effect: 'Invert' },
  RGB_SPLIT: { label: 'RGB split', plural: 'RGB splits', search: 'rgb split', effect: 'Shift Channels' },
  MOSAIC: { label: 'Mosaic', plural: 'Mosaics', search: 'mosaic pixel', effect: 'Mosaic' },
  BORDER: { label: 'Border', plural: 'Borders', search: 'border frame', effect: 'Mask' },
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
