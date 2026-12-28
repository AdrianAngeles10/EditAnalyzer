import { Link } from 'react-router';
import type { EffectCard } from '../api/types';
import { TYPE_LABELS } from '../lib/labels';
import { EffectPreview } from './EffectPreview';

export function EffectCardLink({ effect }: { effect: EffectCard }) {
  return (
    <Link to={`/effects/${effect.slug}`} data-type={effect.type}>
      <EffectPreview src={effect.previewUrl} poster={effect.posterUrl} />
      <span className="effect-name">{effect.title}</span>
      <span className="effect-type">{TYPE_LABELS[effect.type]}</span>
      {effect.placeholder && <span className="placeholder-tag">Placeholder</span>}
      <span className="effect-software">{effect.software.map(({ name }) => name).join(', ')}</span>
    </Link>
  );
}
