import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EffectDetail, EffectPage, Step, UploadedClip, User } from './api/types';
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

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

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

it('puts filters in the address and in the request, and returns to page 1', async () => {
  const router = open('/?page=3');
  await userEvent.selectOptions(await screen.findByLabelText('Difficulty'), 'ADVANCED');
  await userEvent.click(screen.getByRole('button', { name: 'Color' }));
  expect(router.state.location.search).toBe('?difficulty=ADVANCED&type=COLOR');
  expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/effects?difficulty=ADVANCED&type=COLOR&page=1');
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
  const router = open('/?type=COLOR&page=2');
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
  expect(screen.getByRole('heading', { name: 'Second' }).closest('li')).toHaveAttribute(
    'aria-current',
    'step',
  );
});

it('shows the breakdown for the chosen software', async () => {
  const router = open('/effects/test-blocks');
  await userEvent.click(await screen.findByRole('button', { name: 'CapCut' }));
  expect(screen.getByRole('heading', { name: 'Only in CapCut' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'First' })).not.toBeInTheDocument();
  expect(router.state.location.search).toBe('?software=capcut');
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
  expect(await screen.findByRole('heading', { name: 'You have not saved any effects' })).toBeInTheDocument();
});

const clip = (change: Partial<UploadedClip>): UploadedClip => ({
  id: 'c1',
  status: 'READY',
  fileName: 'edit.mp4',
  problem: null,
  createdAt: '2026-01-01T00:00:00Z',
  preview: null,
  ...change,
});

function openClips(...clips: UploadedClip[]) {
  answer('GET', '/api/auth/me', () => json({ user: sam }));
  answer('GET', '/api/media', () => json({ items: clips }));
  return open('/my-clips');
}

it('explains a failed clip and only offers a retry when it can help', async () => {
  openClips(
    clip({ id: 'a', fileName: 'long.mp4', status: 'FAILED', problem: 'TOO_LONG' }),
    clip({ id: 'b', fileName: 'unlucky.mp4', status: 'FAILED', problem: 'TEMPORARY' }),
  );
  expect(await screen.findByText(/longer than 15 seconds/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try again: unlucky.mp4' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Try again: long.mp4' })).not.toBeInTheDocument();
});

it('refuses a file that is too big before uploading it', async () => {
  openClips();
  const file = new File(['x'], 'huge.mp4', { type: 'video/mp4' });
  Object.defineProperty(file, 'size', { value: 51 * 1024 * 1024 });
  await userEvent.upload(await screen.findByLabelText(/Upload a clip/), file);
  // jsdom does not count this file as chosen and would block the button, so submit the form itself.
  fireEvent.submit(screen.getByRole('button', { name: 'Upload clip' }).closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('bigger than 50 MB');
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
});

it('asks before deleting a clip', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  openClips(clip({}));
  await userEvent.click(await screen.findByRole('button', { name: 'Delete edit.mp4' }));
  expect(confirm).toHaveBeenCalled();
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  confirm.mockRestore();
});
