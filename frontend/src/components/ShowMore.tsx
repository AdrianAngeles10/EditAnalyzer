interface Props {
  list: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => unknown;
    total: number;
  };
  shown: number;
}

/** Adds the next part of a list below what is there already. */
export function ShowMore({ list, shown }: Props) {
  if (!list.hasNextPage) return null;
  return (
    <div className="pages">
      <button type="button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
        {list.isFetchingNextPage ? 'Loading' : 'Show more'}
      </button>
      <span role="status">
        {list.isFetchNextPageError ? 'That did not load. Try again.' : `${shown} of ${list.total}`}
      </span>
    </div>
  );
}
