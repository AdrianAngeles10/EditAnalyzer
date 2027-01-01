import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router';
import { Link } from './components/Links';
import { ApiError } from './api/client';
import { Layout } from './components/Layout';
import { Message } from './components/Message';
import { AccountPage } from './pages/AccountPage';
import { BrowsePage } from './pages/BrowsePage';
import { EffectFormPage } from './pages/EffectFormPage';
import { EffectPage } from './pages/EffectPage';
import { EffectPreviewPage } from './pages/EffectPreviewPage';
import { AdminPage } from './pages/AdminPage';
import { AdminReviewPage } from './pages/AdminReviewPage';
import { AskPage } from './pages/AskPage';
import { MyClipPage } from './pages/MyClipPage';
import { MyClipsPage } from './pages/MyClipsPage';
import { MyEffectsPage } from './pages/MyEffectsPage';
import { MyListPage } from './pages/MyListPage';
import { QuestionPage } from './pages/QuestionPage';
import { QuestionsPage } from './pages/QuestionsPage';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <BrowsePage /> },
      { path: '/effects/:slug', element: <EffectPage /> },
      { path: '/admin', element: <AdminPage /> },
      { path: '/admin/effects/:id', element: <AdminReviewPage /> },
      { path: '/questions', element: <QuestionsPage /> },
      { path: '/questions/new', element: <AskPage key="new" /> },
      { path: '/questions/:id', element: <QuestionPage /> },
      { path: '/questions/:id/edit', element: <AskPage key="edit" /> },
      { path: '/my-effects', element: <MyEffectsPage /> },
      { path: '/my-effects/new', element: <EffectFormPage key="new" /> },
      { path: '/my-effects/:id', element: <EffectFormPage key="edit" /> },
      { path: '/my-effects/:id/preview', element: <EffectPreviewPage /> },
      { path: '/my-clips', element: <MyClipsPage /> },
      { path: '/my-clips/:id', element: <MyClipPage /> },
      { path: '/my-list', element: <MyListPage /> },
      // The keys keep a half-filled form or an error from carrying over to the other page.
      { path: '/login', element: <AccountPage key="login" mode="login" /> },
      { path: '/signup', element: <AccountPage key="signup" mode="signup" /> },
      {
        path: '*',
        element: (
          <Message title="This page does not exist">
            <Link to="/">See all effects</Link>
          </Message>
        ),
      },
    ],
  },
];

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        // Asking again will not fix a "not found" or "bad request" answer.
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      },
    },
  });
}

export function App() {
  const [router] = useState(() => createBrowserRouter(routes));
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
