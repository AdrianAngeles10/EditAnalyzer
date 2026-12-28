import type { EffectDetail, EffectPage, Software } from './types';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`The server answered with status ${status}`);
    this.status = status;
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new ApiError(response.status);
  return (await response.json()) as T;
}

export interface EffectFilters {
  q?: string;
  software?: string;
  difficulty?: string;
  type?: string;
  page?: number;
}

export function fetchEffects(filters: EffectFilters, signal?: AbortSignal) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, String(value));
  }
  return get<EffectPage>(`/effects?${query}`, signal);
}

export const fetchEffect = (slug: string, signal?: AbortSignal) =>
  get<EffectDetail>(`/effects/${encodeURIComponent(slug)}`, signal);

export const fetchSoftware = (signal?: AbortSignal) => get<Software[]>('/software', signal);
