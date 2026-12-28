import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter, Link, RouterProvider, type RouteObject } from 'react-router';
import { ApiError } from './api/client';
import { Layout } from './components/Layout';
import { Message } from './components/Message';
import { BrowsePage } from './pages/BrowsePage';
import { EffectPage } from './pages/EffectPage';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <BrowsePage /> },
      { path: '/effects/:slug', element: <EffectPage /> },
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
