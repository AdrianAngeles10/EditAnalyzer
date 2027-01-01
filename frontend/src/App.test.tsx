import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type {
  EffectDetail,
  EffectPage,
  OwnEffect,
  QuestionDetail,
  ReportedPost,
  Step,
  Upload,
  User,
} from './api/types';
import { createQueryClient, routes } from './App';

const software = [
  { slug: 'after-effects', name: 'After Effects' },
  { slug: 'capcut', name: 'CapCut' },
];

const list: EffectPage = {
  items: [
    {
      slug: 'test-blocks',
      title: 'Test blocks',
      type: 'TRANSITION',
      placeholder: true,
      previewUrl: '/p.mp4',
      posterUrl: '/p.jpg',
      software: [{ ...software[0]!, difficulty: 'BEGINNER' }],
    },
  ],
  page: 1,
  pageSize: 24,
  totalItems: 1,
  totalPages: 1,
};

const step = (position: number, title: string, startMs: number, endMs: number): Step => ({
  position,
  title,
  body: 'Test body',
  startMs,
  endMs,
  settings: [],
});

const detail: EffectDetail = {
  slug: 'test-blocks',
  title: 'Test blocks',
  summary: 'Test summary',
  type: 'TRANSITION',
  placeholder: true,
  author: null,
  otherNames: ['mosaic'],
  clip: {
    playbackUrl: '/c.mp4',
    posterUrl: '/c.jpg',
    durationMs: 3000,
    fpsNum: 30,
    fpsDen: 1,
    width: 720,
    height: 1280,
  },
  breakdowns: [
    {
      software: software[0]!,
      difficulty: 'BEGINNER',
      curveImageUrl: null,
      steps: [step(1, 'First', 0, 1000), step(2, 'Second', 1000, 3000)],
    },
    {
      software: software[1]!,
      difficulty: 'ADVANCED',
      curveImageUrl: null,
      steps: [step(1, 'Only in CapCut', 0, 3000)],
    },
  ],
};

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

const sam: User = { username: 'sam', role: 'USER' };

/** Answers one address differently. Everything else keeps its normal answer. */
function answer(method: string, path: string, reply: () => Promise<Response>) {
  const normal = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    url === path && (init?.method ?? 'GET') === method ? reply() : normal(url, init),
  );
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  fetchMock.mockReset().mockImplementation((url) => {
    if (url === '/api/auth/me') return json({ user: null });
    if (url.startsWith('/api/software')) return json(software);
    if (url.startsWith('/api/effects?')) return json(list);
    if (url === '/api/effects/test-blocks') return json(detail);
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

it('lists effects and labels placeholders', async () => {
  open('/');
  const link = await screen.findByRole('link', { name: /Test blocks/ });
  expect(link).toHaveAttribute('href', '/effects/test-blocks');
  expect(within(link).getByText('Placeholder')).toBeInTheDocument();
});

it('puts filters in the address and in the request', async () => {
  const router = open('/');
  await userEvent.selectOptions(await screen.findByLabelText('Difficulty'), 'ADVANCED');
  await userEvent.click(screen.getByRole('button', { name: 'Color' }));
  expect(router.state.location.search).toBe('?difficulty=ADVANCED&type=COLOR');
  expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/effects?difficulty=ADVANCED&type=COLOR&page=1');
});

it('adds more effects below the ones that are there', async () => {
  const part = (page: number, count: number) => ({
    ...list,
    items: Array.from({ length: count }, (_, i) => ({ ...list.items[0]!, slug: `e-${page}-${i}`, title: `Effect ${page}.${i}` })),
    page,
    totalItems: 50,
    totalPages: 2,
  });
  answer('GET', '/api/effects?page=1', () => json(part(1, 45)));
  answer('GET', '/api/effects?page=2', () => json(part(2, 5)));
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const router = open('/');
  expect(await screen.findByText('45 of 50')).toBeInTheDocument();
  scroll.mockClear();
  await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(await screen.findByRole('link', { name: /Effect 2\.4/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Effect 1\.0/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  expect(scroll).not.toHaveBeenCalled();
  expect(router.state.location.search).toBe('');
});

it('offers a way out when no effect matches', async () => {
  fetchMock.mockImplementation((url) =>
    url.startsWith('/api/software') ? json(software) : json({ ...list, items: [], totalItems: 0 }),
  );
  const router = open('/?type=TEXT');
  await userEvent.click(await screen.findByRole('button', { name: 'Show all effects' }));
  expect(router.state.location.search).toBe('');
});

it('searches by description, keeps the filters, and can be cleared', async () => {
  const router = open('/?type=COLOR');
  await userEvent.type(await screen.findByLabelText('Describe what you see'), '  turns into blocks {Enter}');
  expect(await screen.findByText(/1 effect for “turns into blocks”/)).toBeInTheDocument();
  expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/effects?q=turns+into+blocks&type=COLOR&page=1');
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(router.state.location.search).toBe('?type=COLOR');
  expect(screen.getByLabelText('Describe what you see')).toHaveValue('');
});

it('suggests what to do when a description finds nothing', async () => {
  fetchMock.mockImplementation((url) =>
    url.startsWith('/api/software') ? json(software) : json({ ...list, items: [], totalItems: 0 }),
  );
  open('/?q=zzz');
  expect(await screen.findByRole('heading', { name: 'No effect matches that description' })).toBeInTheDocument();
  expect(screen.getByLabelText('Describe what you see')).toHaveValue('zzz');
});

it('steps one frame at a time and stops at the first frame', async () => {
  open('/effects/test-blocks');
  const forward = await screen.findByRole('button', { name: 'Forward 1 frame' });
  await userEvent.click(forward);
  await userEvent.click(forward);
  expect(screen.getByText(/^Frame 2 of 89/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Back 1 frame' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back 1 frame' }));
  expect(screen.getByText(/^Frame 0 of 89/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back 1 frame' })).toBeDisabled();
});

it('jumps to a step from the timeline and marks it in the list', async () => {
  open('/effects/test-blocks');
  await userEvent.click(await screen.findByRole('button', { name: /^Step 2: Second/ }));
  expect(screen.getByText(/^Frame 30 of 89/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Second' }).closest('li')).toHaveAttribute('aria-current', 'step');
});

it('shows the breakdown for the chosen software', async () => {
  const router = open('/effects/test-blocks');
  await userEvent.click(await screen.findByRole('button', { name: 'CapCut' }));
  expect(screen.getByRole('heading', { name: 'Only in CapCut' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'First' })).not.toBeInTheDocument();
  expect(router.state.location.search).toBe('?software=capcut');
});

it('offers to write a missing breakdown to admins only', async () => {
  answer('GET', '/api/effects/test-blocks', () => json({ ...detail, placeholder: false, breakdowns: [] }));
  open('/effects/test-blocks');
  expect(await screen.findByRole('heading', { name: 'No breakdown yet' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Write it' })).not.toBeInTheDocument();
});

it('takes an admin from an effect without steps to its form', async () => {
  answer('GET', '/api/auth/me', () => json({ user: { username: 'sam', role: 'ADMIN' } }));
  answer('GET', '/api/effects/test-blocks', () => json({ ...detail, placeholder: false, breakdowns: [] }));
  answer('POST', '/api/me/effects/adopt', () => json({ id: '7' }));
  const router = open('/effects/test-blocks');
  await userEvent.click(await screen.findByRole('button', { name: 'Write it' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/my-effects/7'));
});

it('says when an effect does not exist', async () => {
  open('/effects/nope');
  expect(await screen.findByRole('heading', { name: 'This effect does not exist' })).toBeInTheDocument();
});

const emptyList = { ...list, items: [], totalItems: 0, totalPages: 0 };

it('sends visitors to log in and brings them back to the effect', async () => {
  const router = open('/effects/test-blocks');
  await userEvent.click(await screen.findByRole('link', { name: 'Log in to save this effect' }));
  answer('POST', '/api/auth/login', () => json({ user: sam }));
  answer('GET', '/api/me/saved/test-blocks', () => json({ saved: false, tried: false }));
  await userEvent.type(screen.getByLabelText('Email'), 'sam@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'a long password');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/effects/test-blocks');
  expect(screen.getByText('sam')).toBeInTheDocument();
});

it('shows sign-up problems next to the field', async () => {
  const message = 'This username is already in use.';
  answer('POST', '/api/auth/register', () => json({ message, fields: [{ field: 'username', message }] }, 409));
  open('/signup');
  await userEvent.type(await screen.findByLabelText('Email'), 'sam@example.com');
  await userEvent.type(screen.getByLabelText('Username'), 'sam');
  await userEvent.type(screen.getByLabelText('Password'), 'a long password');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(message);
  expect(screen.getByLabelText('Email')).toHaveValue('sam@example.com');
});

it('saves an effect and marks it as tried', async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/me/saved/test-blocks', () => json({ saved: false, tried: false }));
  answer('PUT', '/api/me/saved/test-blocks', () => json({ saved: true, tried: false }));
  answer('PATCH', '/api/me/saved/test-blocks', () => json({ saved: true, tried: true }));
  open('/effects/test-blocks');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Tried it' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tried it' })).toHaveAttribute('aria-pressed', 'true'));
});

it('asks for a login before showing the list', async () => {
  const router = open('/my-list');
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(router.state.location.search).toBe('?next=%2Fmy-list');
});

it('forgets the list after logging out', async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/me/saved?page=1', () => json({ ...list, items: [{ ...list.items[0], tried: true }] }));
  answer('POST', '/api/auth/logout', () => Promise.resolve(new Response(null, { status: 204 })));
  open('/my-list');
  expect(await screen.findByRole('button', { name: 'Tried it: Test blocks' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.queryByText('Test blocks')).not.toBeInTheDocument();
});

it('explains how to fill an empty list', async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/me/saved?page=1', () => json(emptyList));
  open('/my-list');
  expect(await screen.findByRole('heading', { name: 'Nothing saved yet' })).toBeInTheDocument();
});

const clip = (change: Partial<Upload>): Upload => ({
  id: 'c1',
  kind: 'CLIP',
  status: 'READY',
  fileName: 'edit.mp4',
  problem: null,
  createdAt: '2026-01-01T00:00:00Z',
  clip: null,
  analysis: 'NONE',
  imageUrl: null,
  ...change,
});

function openClips(...clips: Upload[]) {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media', () => json({ items: clips }));
  return open('/my-clips');
}

it('explains a failed clip and only offers a retry when it can help', async () => {
  openClips(
    clip({ id: 'a', fileName: 'long.mp4', status: 'FAILED', problem: 'TOO_LONG' }),
    clip({ id: 'b', fileName: 'unlucky.mp4', status: 'FAILED', problem: 'TEMPORARY' }),
  );
  expect(await screen.findByText(/longer than 60 seconds/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try again: unlucky.mp4' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Try again: long.mp4' })).not.toBeInTheDocument();
});

/** The browser of the tests cannot open videos, so this says what a real one would. */
async function openedClip(seconds: number | null) {
  const dialog = await screen.findByRole('dialog', { name: 'Choose the part to upload' });
  const video = dialog.querySelector('video')!;
  if (seconds === null) fireEvent.error(video);
  else {
    Object.defineProperties(video, { duration: { value: seconds }, videoWidth: { value: 720 } });
    fireEvent.loadedMetadata(video);
  }
  return within(dialog);
}

const sentUpload = () => fetchMock.mock.calls.some(([url, init]) => url === '/api/media' && init?.method === 'POST');

it('opens a clip for cutting before anything is uploaded', async () => {
  openClips();
  await userEvent.upload(await screen.findByLabelText(/Upload a clip/), new File(['x'], 'long.mp4', { type: 'video/mp4' }));
  const dialog = await openedClip(90);
  expect(dialog.getByText('60.00s', { selector: 'strong' })).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Cut and upload' })).toBeDisabled();
  await userEvent.click(dialog.getByRole('checkbox'));
  expect(dialog.getByRole('button', { name: 'Cut and upload' })).toBeEnabled();

  fireEvent.change(dialog.getByRole('slider', { name: 'End' }), { target: { value: '20' } });
  fireEvent.change(dialog.getByRole('slider', { name: 'Start' }), { target: { value: '12.5' } });
  expect(dialog.getByText('7.50s', { selector: 'strong' })).toBeInTheDocument();
  await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(sentUpload()).toBe(false);
});

it('uploads a clip whole when the browser cannot show it, but not when it is too big', async () => {
  openClips();
  const file = new File(['x'], 'huge.mov', { type: 'video/quicktime' });
  Object.defineProperty(file, 'size', { value: 201 * 1024 * 1024 });
  await userEvent.upload(await screen.findByLabelText(/Upload a clip/), file);
  const dialog = await openedClip(null);
  await userEvent.click(dialog.getByRole('checkbox'));
  expect(dialog.getByRole('alert')).toHaveTextContent('bigger than 200 MB');
  expect(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled();
});

it('asks before deleting a clip', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  openClips(clip({}));
  await userEvent.click(await screen.findByRole('button', { name: 'Delete edit.mp4' }));
  expect(confirm).toHaveBeenCalled();
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  confirm.mockRestore();
});

const ownEffect: OwnEffect = {
  id: '7',
  slug: 'whip-pan',
  status: 'DRAFT',
  reviewNote: null,
  title: 'Whip pan',
  summary: 'It slides.',
  type: 'TRANSITION',
  otherNames: ['swish'],
  clipId: 'c1',
  breakdowns: [
    {
      software: 'capcut',
      difficulty: 'BEGINNER',
      curveImageId: null,
      steps: [{ title: 'Blur', body: 'Add blur.', startMs: 0, endMs: 500, settings: [] }],
    },
  ],
};

function openEditor(effect = ownEffect) {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media', () => json({ items: [clip({ clip: { ...detail.clip, previewUrl: '/p.mp4' } })] }));
  answer('GET', '/api/me/effects/7', () => json(effect));
  return open('/my-effects/7');
}

const lastSent = () => JSON.parse(String(fetchMock.mock.calls.findLast(([, init]) => init?.body)![1]!.body));

it('sets step times from the frame on screen and sends the whole effect', async () => {
  openEditor();
  answer('PUT', '/api/me/effects/7', () => json({ ...ownEffect, ...lastSent() }));
  const forward = await screen.findByRole('button', { name: 'Forward 1 frame' });
  await userEvent.click(forward);
  await userEvent.click(forward);
  await userEvent.click(screen.getByRole('button', { name: 'Start at this frame' }));
  await userEvent.click(screen.getByRole('button', { name: 'Add setting' }));
  await userEvent.type(screen.getByLabelText('Setting name'), 'Blur length');
  await userEvent.type(screen.getByLabelText('Setting value'), '40');
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
  expect(lastSent().breakdowns[0].steps[0]).toEqual({
    title: 'Blur',
    body: 'Add blur.',
    startMs: 66,
    endMs: 500,
    settings: [{ name: 'Blur length', value: '40' }],
  });
});

it('uses a part of a clip that is already there, and chooses the new one once it is ready', async () => {
  const first = clip({ clip: { ...detail.clip, previewUrl: '/p.mp4' } });
  const second = { ...first, id: 'c2', fileName: 'part.mp4' };
  let items = [first];
  openEditor();
  answer('GET', '/api/media', () => json({ items }));
  answer('GET', '/c.mp4', () => json({}));
  answer('POST', '/api/media', () => json({ upload: second, uploadUrl: '/put' }));
  answer('POST', '/api/media/c2/complete', () => {
    items = [second, first];
    return json(second);
  });
  vi.stubGlobal(
    'XMLHttpRequest',
    class {
      upload = {};
      status = 200;
      onload = () => undefined;
      open() {}
      abort() {}
      send() {
        this.onload();
      }
    },
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Use a part of it' }));
  const dialog = await openedClip(3);
  // This clip is their own already, so there is nothing to confirm.
  expect(dialog.queryByRole('checkbox')).not.toBeInTheDocument();
  await userEvent.click(dialog.getByRole('button', { name: 'Upload' }));
  await waitFor(() => expect(screen.getByLabelText('Clip')).toHaveValue('c2'));
});

it('keeps a new effect and says what is missing when it cannot be sent for review', async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media', () => json({ items: [] }));
  const stored = { ...ownEffect, clipId: null, breakdowns: [] };
  answer('POST', '/api/me/effects', () => json(stored, 201));
  const message = 'Choose a clip that shows the effect.';
  answer('POST', '/api/me/effects/7/submit', () =>
    json({ message: 'Some parts are still missing.', fields: [{ field: 'clipId', message }] }, 400),
  );
  const router = open('/my-effects/new');
  await userEvent.type(await screen.findByLabelText('Name'), 'Whip pan');
  await userEvent.type(screen.getByLabelText('What you see on screen'), 'It slides.');
  await userEvent.click(screen.getByRole('button', { name: 'Send for review' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Saved, but not sent for review.');
  expect(screen.getByLabelText('Clip')).toHaveAccessibleDescription(message);
  expect(router.state.location.pathname).toBe('/my-effects/7');
});

it('asks before leaving with unsaved changes', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const router = openEditor();
  await userEvent.type(await screen.findByLabelText('Name'), '!');
  await userEvent.click(screen.getByRole('link', { name: 'My list' }));
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(router.state.location.pathname).toBe('/my-effects/7');
  confirm.mockRestore();
});

const question: QuestionDetail = {
  id: '3',
  title: 'How does it break up?',
  body: 'On the beat.',
  author: 'kim',
  mine: false,
  clipId: null,
  clip: detail.clip,
  momentMs: 1500,
  createdAt: '2026-01-01T12:00:00Z',
  edited: false,
  answers: [
    {
      id: '9',
      body: 'Use a mosaic.',
      author: 'lee',
      mine: false,
      accepted: false,
      votes: 1,
      voted: false,
      createdAt: '2026-01-02T12:00:00Z',
      edited: false,
      effectSlug: null,
      canPromote: false,
    },
  ],
};

it('opens a question at the marked moment and lets visitors read only', async () => {
  answer('GET', '/api/questions/3', () => json(question));
  open('/questions/3');
  expect(await screen.findByText(/^Frame 45 of 89/)).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'Log in to answer or vote' })).toHaveAttribute(
    'href',
    '/login?next=%2Fquestions%2F3',
  );
  expect(screen.queryByRole('button', { name: /Helpful/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Choose as best answer' })).not.toBeInTheDocument();
});

it('votes, and only offers the best answer choice to the person who asked', async () => {
  let current = question;
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/questions/3', () => json(current));
  answer('PUT', '/api/answers/9/vote', () => {
    current = { ...question, answers: [{ ...question.answers[0]!, votes: 2, voted: true }] };
    return json({ votes: 2, voted: true });
  });
  open('/questions/3');
  await userEvent.click(await screen.findByRole('button', { name: /^Helpful, 1 vote/ }));
  expect(await screen.findByRole('button', { name: /^Helpful, 2 votes/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: 'Choose as best answer' })).not.toBeInTheDocument();
});

it('needs a marked moment before a question can be posted', async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media', () => json({ items: [clip({ clip: { ...detail.clip, previewUrl: '/p.mp4' } })] }));
  answer('POST', '/api/questions', () => json({ ...question, mine: true }, 201));
  answer('GET', '/api/questions/3', () => json({ ...question, mine: true }));
  const router = open('/questions/new?title=blocky%20thing');
  expect(await screen.findByLabelText('Your question')).toHaveValue('blocky thing');
  await screen.findByRole('option', { name: 'edit.mp4' });
  await userEvent.selectOptions(screen.getByLabelText('Clip'), 'edit.mp4');
  await userEvent.click(screen.getByRole('button', { name: 'Post question' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Mark the moment in the clip first.');

  await userEvent.click(screen.getByRole('button', { name: 'Forward 1 frame' }));
  await userEvent.click(screen.getByRole('button', { name: 'Mark this frame' }));
  await userEvent.click(screen.getByRole('button', { name: 'Post question' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/questions/3'));
  expect(lastSent()).toEqual({ title: 'blocky thing', body: '', clipId: 'c1', momentMs: 33 });
});

it("starts an effect page from the author's best answer", async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media', () => json({ items: [] }));
  const best = { ...question.answers[0]!, mine: true, accepted: true, canPromote: true };
  answer('GET', '/api/questions/3', () => json({ ...question, answers: [best] }));
  answer('POST', '/api/me/effects', () => json(ownEffect, 201));
  open('/my-effects/new?question=3&answer=9');
  expect(await screen.findByLabelText('What to do')).toHaveValue('Use a mosaic.');
  await userEvent.type(screen.getByLabelText('What you see on screen'), 'It breaks up.');
  await userEvent.type(screen.getByLabelText('Title'), 'Mosaic');
  await userEvent.type(screen.getByLabelText('Ends at (seconds)'), '1');
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(lastSent()).toMatchObject({ sourceAnswerId: '9', title: 'How does it break up?' }));
});

const reportedPost: ReportedPost = {
  type: 'QUESTION',
  id: '3',
  text: 'How does it break up?',
  path: '/questions/3',
  author: 'kim',
  canBlockAuthor: true,
  posterUrl: null,
  reports: [
    {
      id: '1',
      reason: 'STOLEN',
      details: 'Mine',
      reporter: null,
      contactEmail: 'a@example.com',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ],
};

const boss: User = { username: 'boss', role: 'ADMIN' };

it('lets a visitor report a question without an account', async () => {
  answer('GET', '/api/questions/3', () => json(question));
  answer('POST', '/api/reports', () => Promise.resolve(new Response(null, { status: 204 })));
  open('/questions/3');
  await userEvent.click(await screen.findByRole('button', { name: 'Report this question' }));
  await userEvent.selectOptions(screen.getByLabelText('What is wrong?'), 'STOLEN');
  await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
  expect(await screen.findByText(/An admin will look at your report/)).toBeInTheDocument();
  expect(lastSent()).toEqual({ type: 'QUESTION', post: '3', reason: 'STOLEN', details: '', contactEmail: '' });
});

it('does not show the admin page to others', async () => {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  open('/admin');
  expect(await screen.findByRole('heading', { name: 'Only admins can see this page' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url.startsWith('/api/admin'))).toBe(false);
});

it('removes a reported post, and asks again before deleting its clip', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  let items = [reportedPost];
  answer('GET', '/api/auth/me', () => json({ user: boss }));
  answer('GET', '/api/admin/reports', () => json({ items }));
  answer('POST', '/api/admin/content/question/3/remove', () => {
    items = [];
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  open('/admin');
  await userEvent.click(await screen.findByRole('button', { name: 'Remove post' }));
  await userEvent.type(screen.getByLabelText('Why are you removing it?'), 'Not theirs');
  await userEvent.click(screen.getByRole('checkbox', { name: /delete the clip for good/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Remove and delete clip' }));
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'Remove and delete clip' }));
  expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  expect(lastSent()).toEqual({ reason: 'Not theirs', deleteFiles: true });
  confirm.mockRestore();
});

it('publishes exactly the version the admin looked at', async () => {
  answer('GET', '/api/auth/me', () => json({ user: boss }));
  answer('GET', '/api/admin/effects/7', () => json({ effect: detail, version: '2026-01-01T00:00:00.123Z' }));
  answer('POST', '/api/admin/effects/7/publish', () =>
    json({ message: 'The author changed this effect meanwhile.' }, 409),
  );
  open('/admin/effects/7');
  await userEvent.click(await screen.findByRole('button', { name: 'Publish' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The author changed this effect meanwhile.');
  expect(lastSent()).toEqual({ version: '2026-01-01T00:00:00.123Z' });
  expect(screen.getByRole('button', { name: 'Load the new version' })).toBeInTheDocument();
});

it('shows the author what an admin asked to change', async () => {
  openEditor({ ...ownEffect, reviewNote: 'Name the font.' });
  expect(await screen.findByText('Name the font.')).toBeInTheDocument();
});

function openClip(change: Partial<Upload>) {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media/c1', () => json(clip({ clip: { ...detail.clip, previewUrl: '/p.mp4' }, ...change })));
  return open('/?clip=c1');
}

it('shows what was found in a clip, jumps to it and filters by kind', async () => {
  const items = [
    { type: 'CUT', startMs: 500, endMs: 533 },
    { type: 'SHAKE', startMs: 1000, endMs: 1500 },
    { type: 'ONE_FRAMER', startMs: 2000, endMs: 2033 },
  ];
  const track = Array.from({ length: 90 }, (_, i) => (i >= 30 && i < 45 ? [0.1, -0.05, 1.2, 0, 1] : [0, 0, 1, 0, 1]));
  answer('GET', '/api/media/c1/analysis', () => json({ findings: items, track, cards: [], looks: [] }));
  openClip({ analysis: 'DONE' });
  await userEvent.click(await screen.findByRole('button', { name: 'Shake at 1.00s' }));
  expect(screen.getByText(/^Frame 30 of 89/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'How to: Shake' })).toHaveAttribute('href', '/?q=shake');
  // The boxes follow the video, and the numbers are for the chosen effect.
  const boxes = screen.getByRole('img', { name: 'The same clip with plain boxes' });
  expect(boxes.querySelector('[data-scene="shot-1"]')).toHaveAttribute(
    'transform',
    'translate(100 -50) rotate(0) scale(1.2)',
  );
  expect(screen.getByRole('heading', { name: 'Shake, frames 29 to 45' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show the numbers' }));
  expect(screen.getByRole('row', { name: /^30 108 px -54 px 120% 0°/ })).toHaveAttribute('aria-current', 'step');

  // The kinds only come out when asked for.
  expect(screen.queryByRole('button', { name: 'One-framers (1)' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^Everything/ }));
  await userEvent.click(screen.getByRole('button', { name: 'One-framers (1)' }));
  expect(screen.queryByRole('button', { name: /^Everything/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Shake at 1.00s' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Step 1: One-framer/ })).toHaveAttribute('data-finding', 'ONE_FRAMER');
});

it('shows what was found in pages, and turns to what is chosen on the timeline', async () => {
  const findings = Array.from({ length: 20 }, (_, i) => ({ type: 'CUT', startMs: i * 100, endMs: i * 100 + 50 }));
  answer('GET', '/api/media/c1/analysis', () => json({ findings, track: [], cards: [], looks: [] }));
  openClip({ analysis: 'DONE' });
  const pages = within(await screen.findByRole('navigation', { name: 'Pages of effects' }));
  expect(pages.getByText('1 of 3')).toBeInTheDocument();
  await userEvent.click(pages.getByRole('button', { name: 'Next' }));
  expect(screen.getByRole('button', { name: 'Cut at 0.80s' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cut at 0.00s' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /^Step 20:/ }));
  expect(pages.getByText('3 of 3')).toBeInTheDocument();
});

it('plays an effect by itself, but not for people who want less movement', async () => {
  const play = vi.mocked(HTMLMediaElement.prototype.play);
  const load = async () => {
    play.mockClear();
    open('/effects/test-blocks');
    const player = await screen.findByRole('region', { name: /player$/ });
    fireEvent.loadedMetadata(player.querySelector('video')!);
  };
  await load();
  expect(play).toHaveBeenCalledOnce();
  cleanup();
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  await load();
  expect(play).not.toHaveBeenCalled();
});

it('offers to look for effects in a clip from before', async () => {
  answer('POST', '/api/media/c1/analyze', () =>
    json(clip({ clip: { ...detail.clip, previewUrl: '/p.mp4' }, analysis: 'WAITING' })),
  );
  openClip({ analysis: 'NONE' });
  await userEvent.click(await screen.findByRole('button', { name: 'Find effects' }));
  expect(await screen.findByText(/^Looking for effects\. Long clips/)).toBeInTheDocument();
  expect(screen.getByText('Looking for effects')).toHaveAttribute('aria-current', 'step');
});

it('copies the movement for After Effects', async () => {
  const visitor = userEvent.setup();
  answer('GET', '/api/media/c1/analysis', () =>
    json({ findings: [], track: Array(90).fill([0.1, 0, 1, 0, 1]), cards: [], looks: [] }),
  );
  openClip({ analysis: 'DONE' });
  await visitor.click(await screen.findByRole('button', { name: 'Copy for After Effects' }));
  expect(await screen.findByText(/^Copied/)).toBeInTheDocument();
  expect(await navigator.clipboard.readText()).toContain('\t0\t648\t960\t0\n');
});

it('shows the result of an upload on the same page', async () => {
  answer('GET', '/api/media/c1/analysis', () => json({ findings: [], track: [], cards: [], looks: [] }));
  const router = openClip({ analysis: 'WAITING' });
  expect(await screen.findByText(/^Looking for effects\. Long clips/)).toBeInTheDocument();
  expect(screen.getByText('Looking for effects')).toHaveAttribute('aria-current', 'step');
  expect(screen.getByLabelText('Describe what you see')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(router.state.location.search).toBe('');
});

it('asks visitors to log in before uploading', async () => {
  open('/');
  expect(await screen.findByRole('link', { name: 'Log in to upload' })).toHaveAttribute('href', '/login?next=%2F');
});

it('draws the effects on the boxes too', async () => {
  const border = { color: '#430a13', left: 0.1, right: 0.1, top: 0, bottom: 0 };
  const findings = [
    { type: 'BLUR', startMs: 0, endMs: 1000 },
    { type: 'BORDER', startMs: 0, endMs: 1000 },
    { type: 'INVERT', startMs: 2000, endMs: 3000 },
  ];
  const looks = Array(90).fill({ blur: 0.5, border });
  answer('GET', '/api/media/c1/analysis', () =>
    json({ findings, track: Array(90).fill([0, 0, 1, 0, 1]), cards: [], looks }),
  );
  openClip({ analysis: 'DONE' });
  const boxes = await screen.findByRole('img', { name: 'The same clip with plain boxes' });
  const effects = () => [...boxes.querySelectorAll('[data-look]')].map((element) => element.getAttribute('data-look'));
  expect(effects()).toEqual(['blur', 'border']);
  expect(boxes.querySelector('[data-look="border"]')).toHaveAttribute('fill', '#430a13');
  await userEvent.click(screen.getByRole('button', { name: 'Invert at 2.00s' }));
  expect(effects()).toEqual(['invert']);
});

it('shows two cards as two boxes, each with its own turn', async () => {
  const card = (x: number, ry: number) => ({
    corners: [x - 0.1, -0.2, x + 0.1, -0.2, x + 0.1, 0.2, x - 0.1, 0.2],
    turn: { x, y: 0, scale: 0.2, shape: 2, rx: 0, ry, rz: 5 },
  });
  const cards = Array(90).fill([card(-0.2, 30), card(0.2, -40)]);
  const findings = [{ type: 'PAIR', startMs: 0, endMs: 3000 }];
  answer('GET', '/api/media/c1/analysis', () => json({ findings, track: [], cards, looks: [] }));
  openClip({ analysis: 'DONE' });
  const boxes = await screen.findByRole('img', { name: 'The same clip with plain boxes' });
  expect(boxes.querySelectorAll('[data-scene="cards"] > g')).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', { name: 'Show the numbers' }));
  expect(screen.getByRole('row', { name: /^0 -216 px 0 px 20% 0° 30° 5°/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Picture 2' }));
  expect(screen.getByRole('row', { name: /^0 216 px 0 px 20% 0° -40° 5°/ })).toBeInTheDocument();
  expect(screen.getByText(/Layer 1080 × 2160/)).toBeInTheDocument();
});

it('gives a long clip a wider timeline and only draws a part of its keyframes', async () => {
  answer('GET', '/api/media/c1/analysis', () =>
    json({ findings: [], track: Array(1800).fill([0, 0, 1, 0, 1]), cards: [], looks: [] }),
  );
  openClip({ analysis: 'DONE', clip: { ...detail.clip, durationMs: 60_000, previewUrl: '/p.mp4' } });
  await userEvent.click(await screen.findByRole('button', { name: 'Show the numbers' }));
  expect(await screen.findByText('Frames 0 to 179 of 1800')).toBeInTheDocument();
  const scrubber = screen.getByLabelText('Position in the clip');
  expect(scrubber.parentElement).toHaveStyle({ width: '400%' });
  fireEvent.change(scrubber, { target: { value: '900' } });
  expect(screen.getByText('Frames 840 to 1019 of 1800')).toBeInTheDocument();
});

it('refuses a file that is not a video as soon as it is chosen', async () => {
  openClips();
  const visitor = userEvent.setup({ applyAccept: false });
  await visitor.upload(
    await screen.findByLabelText(/Upload a clip/),
    new File(['x'], 'cat.png', { type: 'image/png' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('cat.png is not a video');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('puts an effect back on the list after removing it', async () => {
  let saved = true;
  const changes: unknown[] = [];
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  const normal = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) => {
    if (url.startsWith('/api/me/saved') && (init?.method ?? 'GET') === 'GET') {
      const items = saved ? [{ ...list.items[0]!, tried: true }] : [];
      return json({ ...list, items, totalItems: items.length });
    }
    if (url.startsWith('/api/me/saved/')) {
      changes.push(init!.method);
      if (init!.method !== 'PATCH') saved = init!.method === 'PUT';
      return json({ saved, tried: init!.method === 'PATCH' });
    }
    return normal(url, init);
  });
  open('/my-list');
  await userEvent.click(await screen.findByRole('button', { name: 'Remove Test blocks' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
  expect(await screen.findByRole('link', { name: /Test blocks/ })).toBeInTheDocument();
  await waitFor(() => expect(changes).toEqual(['DELETE', 'PUT', 'PATCH']));
});

it('goes to the search box with a key, but not while typing', async () => {
  open('/');
  const box = await screen.findByLabelText('Describe what you see');
  await userEvent.keyboard('/');
  expect(box).toHaveFocus();
  await userEvent.keyboard('a/b');
  expect(box).toHaveValue('a/b');
});

it('shows the way back above an effect', async () => {
  open('/effects/test-blocks');
  const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
  expect(within(crumbs).getByRole('link', { name: 'effects' })).toHaveAttribute('href', '/');
});
