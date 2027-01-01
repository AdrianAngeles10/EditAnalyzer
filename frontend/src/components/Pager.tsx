import { useState } from 'react';

interface Props {
  /** What is in the list, such as "effects". */
  label: string;
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}

/** Turns the pages of a list that is loaded already. The page around it does not move. */
export function Pager({ label, page, totalPages, onChange }: Props) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pages" aria-label={`Pages of ${label}`}>
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span>
        {page} of {totalPages}
      </span>
      <button type="button" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}

/** The part of a list that is on screen. */
export function usePages<Item>(items: Item[], size: number) {
  const [wanted, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  // The list can get shorter, for example when something is deleted.
  const page = Math.min(wanted, totalPages);
  return { page, totalPages, setPage, items: items.slice((page - 1) * size, page * size) };
}
