import type {
  EffectDetail,
  EffectDraft,
  EffectPage,
  ClipAnalysis,
  OwnEffect,
  OwnEffectSummary,
  PendingEffect,
  PostType,
  QuestionDetail,
  QuestionInput,
  QuestionPage,
  RemovedPost,
  ReportedPost,
  ReportInput,
  ReviewedEffect,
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

export const fetchUpload = (id: string, signal?: AbortSignal) => get<Upload>(`/media/${encodeURIComponent(id)}`, signal);

export const fetchAnalysis = (id: string, signal?: AbortSignal) => get<ClipAnalysis>(`/media/${id}/analysis`, signal);

export const analyzeClip = (id: string) => send<Upload>('POST', `/media/${id}/analyze`);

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

/** @param sourceAnswerId for a new effect that grows out of the author's best answer */
export const saveEffect = (id: string | null, draft: EffectDraft, sourceAnswerId?: string) =>
  id
    ? send<OwnEffect>('PUT', `/me/effects/${id}`, draft)
    : send<OwnEffect>('POST', '/me/effects', { ...draft, sourceAnswerId });

/** Lets an admin write the steps of a catalog effect that has no author yet. */
export const adoptEffect = (slug: string) => send<OwnEffect>('POST', '/me/effects/adopt', { slug });

export const submitEffect = (id: string) => send<OwnEffect>('POST', `/me/effects/${id}/submit`);

export const deleteEffect = (id: string) => send<void>('DELETE', `/me/effects/${id}`);

export const fetchQuestions = (page: number, onlyOpen: boolean, signal?: AbortSignal) =>
  get<QuestionPage>(`/questions?page=${page}&show=${onlyOpen ? 'open' : 'all'}`, signal);

const questionPath = (id: string) => `/questions/${encodeURIComponent(id)}`;

export const fetchQuestion = (id: string, signal?: AbortSignal) => get<QuestionDetail>(questionPath(id), signal);

export const saveQuestion = (id: string | null, input: QuestionInput) =>
  id ? send<QuestionDetail>('PUT', questionPath(id), input) : send<QuestionDetail>('POST', '/questions', input);

export const deleteQuestion = (id: string) => send<void>('DELETE', questionPath(id));

export const acceptAnswer = (questionId: string, answerId: string | null) =>
  send<QuestionDetail>('PUT', `${questionPath(questionId)}/accepted-answer`, { answerId });

export const addAnswer = (questionId: string, body: string) =>
  send<QuestionDetail>('POST', `${questionPath(questionId)}/answers`, { body });

export const changeAnswer = (id: string, body: string) => send<void>('PUT', `/answers/${id}`, { body });

export const deleteAnswer = (id: string) => send<void>('DELETE', `/answers/${id}`);

export const voteForAnswer = (id: string, up: boolean) =>
  send<{ votes: number; voted: boolean }>(up ? 'PUT' : 'DELETE', `/answers/${id}/vote`);

export const sendReport = (report: ReportInput) => send<void>('POST', '/reports', report);

export const fetchReported = async (signal?: AbortSignal) =>
  (await get<{ items: ReportedPost[] }>('/admin/reports', signal)).items;

export const fetchRemoved = async (signal?: AbortSignal) =>
  (await get<{ items: RemovedPost[] }>('/admin/removed', signal)).items;

export const fetchPending = async (signal?: AbortSignal) =>
  (await get<{ items: PendingEffect[] }>('/admin/effects', signal)).items;

const contentPath = (type: PostType, id: string) => `/admin/content/${type.toLowerCase()}/${id}`;

export const removePost = (type: PostType, id: string, reason: string, deleteFiles: boolean) =>
  send<void>('POST', `${contentPath(type, id)}/remove`, { reason, deleteFiles });

export const dismissReports = (type: PostType, id: string) => send<void>('POST', `${contentPath(type, id)}/dismiss`);

export const restorePost = (type: PostType, id: string) => send<void>('POST', `${contentPath(type, id)}/restore`);

export const blockUser = (username: string) =>
  send<void>('POST', `/admin/users/${encodeURIComponent(username)}/block`);

const reviewPath = (id: string) => `/admin/effects/${encodeURIComponent(id)}`;

export const fetchReview = (id: string, signal?: AbortSignal) => get<ReviewedEffect>(reviewPath(id), signal);

export const publishEffect = (id: string, version: string) => send<void>('POST', `${reviewPath(id)}/publish`, { version });

export const sendBackEffect = (id: string, note: string) => send<void>('POST', `${reviewPath(id)}/send-back`, { note });
