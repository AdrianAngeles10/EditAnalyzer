/** The page number in the address. Anything that is not a page counts as page 1. */
export const readPage = (params: URLSearchParams) => Math.max(1, Math.floor(Number(params.get('page'))) || 1);
