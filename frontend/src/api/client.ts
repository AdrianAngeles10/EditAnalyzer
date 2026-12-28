import type {
  EffectDetail,
  EffectDraft,
  EffectPage,
  OwnEffect,
  OwnEffectSummary,
  SavedPage,
  SavedState,
  Software,
  StartedUpload,
  Upload,
  UploadKind,
  User,
} from './types';

export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  /** Problems with single form fields, when the server named them. */
  readonly fields: FieldError[];

  constructor(status: number, message: string, fields: FieldError[] = []) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

async function send<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    headers: { Accept: 'application/json', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    // A proxy in front of the API may answer with something that is not JSON.
    const details = (await response.json().catch(() => null)) as Partial<ApiError> | null;
    throw new ApiError(
      response.status,
      details?.message ?? `The server answered with status ${response.status}.`,
      details?.fields,
    );
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const get = <T>(path: string, signal?: AbortSignal) => send<T>('GET', path, undefined, signal);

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

export const fetchUser = async (signal?: AbortSignal) =>
  (await get<{ user: User | null }>('/auth/me', signal)).user;

export const logIn = async (details: { email: string; password: string }) =>
  (await send<{ user: User }>('POST', '/auth/login', details)).user;

export const register = async (details: { email: string; username: string; password: string }) =>
  (await send<{ user: User }>('POST', '/auth/register', details)).user;

export const logOut = () => send<void>('POST', '/auth/logout');

const savedPath = (slug: string) => `/me/saved/${encodeURIComponent(slug)}`;

export const fetchSaved = (page: number, signal?: AbortSignal) => get<SavedPage>(`/me/saved?page=${page}`, signal);

export const fetchSavedState = (slug: string, signal?: AbortSignal) => get<SavedState>(savedPath(slug), signal);

/** Turns "saved" and "tried" into the one request that gets there. */
export const changeSaved = (slug: string, change: Partial<SavedState>) =>
  'tried' in change
    ? send<SavedState>('PATCH', savedPath(slug), { tried: change.tried })
    : send<SavedState>(change.saved ? 'PUT' : 'DELETE', savedPath(slug));

export const fetchClips = async (signal?: AbortSignal) =>
  (await get<{ items: Upload[] }>('/media', signal)).items;

export const fetchUpload = (id: string, signal?: AbortSignal) => get<Upload>(`/media/${id}`, signal);

export const retryUpload = (id: string) => send<Upload>('POST', `/media/${id}/retry`);

export const deleteUpload = (id: string) => send<void>('DELETE', `/media/${id}`);

/** Sends the file straight to storage. fetch() cannot report upload progress, so this uses XHR. */
function sendFile(url: string, file: File, onProgress: (share: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const failed = () => reject(new Error('The upload was interrupted. Check your connection and try again.'));
    request.upload.onprogress = (event) => onProgress(event.loaded / file.size);
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : failed());
    request.onerror = failed;
    request.onabort = () => reject(new DOMException('Canceled', 'AbortError'));
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.open('PUT', url);
    request.send(file);
  });
}

/** Only call this after the person confirmed that they may share the file. */
export async function uploadFile(
  kind: UploadKind,
  file: File,
  signal: AbortSignal,
  onProgress: (share: number) => void = () => undefined,
) {
  const { upload, uploadUrl } = await send<StartedUpload>(
    'POST',
    '/media',
    { kind, fileName: file.name.slice(-200), sizeBytes: file.size, rightsConfirmed: true },
    signal,
  );
  await sendFile(uploadUrl, file, onProgress, signal);
  return send<Upload>('POST', `/media/${upload.id}/complete`);
}

export const fetchOwnEffects = async (signal?: AbortSignal) =>
  (await get<{ items: OwnEffectSummary[] }>('/me/effects', signal)).items;

export const fetchOwnEffect = (id: string, signal?: AbortSignal) =>
  get<OwnEffect>(`/me/effects/${encodeURIComponent(id)}`, signal);

export const fetchOwnPreview = (id: string, signal?: AbortSignal) =>
  get<EffectDetail>(`/me/effects/${encodeURIComponent(id)}/preview`, signal);

export const saveEffect = (id: string | null, draft: EffectDraft) =>
  id ? send<OwnEffect>('PUT', `/me/effects/${id}`, draft) : send<OwnEffect>('POST', '/me/effects', draft);

export const submitEffect = (id: string) => send<OwnEffect>('POST', `/me/effects/${id}/submit`);

export const deleteEffect = (id: string) => send<void>('DELETE', `/me/effects/${id}`);
