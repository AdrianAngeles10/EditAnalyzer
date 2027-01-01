import { useState } from 'react';
import type { Finding, FindingType } from '../api/types';
import { FINDING_ORDER, FINDINGS } from '../lib/findings';

interface Props {
  findings: Finding[];
  only: FindingType | null;
  onChoose: (type: FindingType | null) => void;
}

/** Shows what is chosen. The other kinds come out when it is pressed. */
export function TypeFilter({ findings, only, onChoose }: Props) {
  const [open, setOpen] = useState(false);
  const counts = FINDING_ORDER.map((type) => ({ type, count: findings.filter((item) => item.type === type).length }));
  const choices = [{ type: null, count: findings.length }, ...counts.filter(({ count }) => count > 0)];
  const nameOf = (type: FindingType | null) => (type ? FINDINGS[type].plural : 'Everything');

  return (
    <div className="type-filter finding-filter" role="group" aria-label="Show">
      <button
        type="button"
        className="finding-choice"
        aria-expanded={open}
        data-finding={only ?? undefined}
        onClick={() => setOpen(!open)}
      >
        {nameOf(only)} <span className="count">({choices.find(({ type }) => type === only)?.count})</span>
      </button>
      {open &&
        choices
          .filter(({ type }) => type !== only)
          .map(({ type, count }) => (
            <button
              key={type ?? 'all'}
              type="button"
              data-finding={type ?? undefined}
              onClick={() => {
                onChoose(type);
                setOpen(false);
              }}
            >
              {nameOf(type)} <span className="count">({count})</span>
            </button>
          ))}
    </div>
  );
}
