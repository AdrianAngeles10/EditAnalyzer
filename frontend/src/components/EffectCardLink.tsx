import { useQueryClient } from '@tanstack/react-query';
import { useViewTransitionState } from 'react-router';
import { fetchEffect } from '../api/client';
import type { EffectCard } from '../api/types';
import { TYPE_LABELS } from '../lib/labels';
import { EffectPreview } from './EffectPreview';
import { Link } from './Links';

export function EffectCardLink({ effect }: { effect: EffectCard }) {
  const to = `/effects/${effect.slug}`;
  const client = useQueryClient();
  // The picture becomes the player of the page that opens, so it has to be there when it does.
  const opening = useViewTransitionState(to);
  const prepare = () =>
    void client.prefetchQuery({ queryKey: ['effect', effect.slug], queryFn: ({ signal }) => fetchEffect(effect.slug, signal) });

  return (
    <Link to={to} data-type={effect.type} onPointerEnter={prepare} onFocus={prepare}>
      <span className="effect-picture" data-opening={opening || undefined}>
        <EffectPreview src={effect.previewUrl} poster={effect.posterUrl} />
      </span>
      <span className="effect-name">{effect.title}</span>
      <span className="effect-type">{TYPE_LABELS[effect.type]}</span>
      {effect.placeholder && <span className="placeholder-tag">Placeholder</span>}
    </Link>
  );
}
