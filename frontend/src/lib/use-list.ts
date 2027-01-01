import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

interface ListPage<Item> {
  items: Item[];
  page: number;
  totalItems: number;
  totalPages: number;
}

interface Options<Item> {
  queryKey: unknown[];
  load: (page: number, signal: AbortSignal) => Promise<ListPage<Item>>;
  keyOf: (item: Item) => string;
  enabled?: boolean;
}

/** A list that grows at its end, so that nobody loses their place. */
export function useList<Item>({ queryKey, load, keyOf, enabled }: Options<Item>) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => load(pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: ({ page, totalPages }) => (page < totalPages ? page + 1 : undefined),
    placeholderData: keepPreviousData,
    enabled,
  });
  // Something new at the start moves the rest along, so an item can come twice.
  const items = query.data && [
    ...new Map(query.data.pages.flatMap((page) => page.items).map((item) => [keyOf(item), item])).values(),
  ];
  return { ...query, items, total: query.data?.pages.at(-1)?.totalItems ?? 0 };
}
