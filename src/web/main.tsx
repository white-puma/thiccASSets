import './styles.css';
import './lib/i18n.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ToastProvider } from './components/ui.tsx';
import { ApiError } from './lib/api.ts';
import { queries, queryClient } from './lib/queries.ts';
import { router } from './router.tsx';

// A session can end at any moment, for example when an administrator restores a backup.
queryClient.getQueryCache().subscribe(({ query }) => {
  const { error } = query.state;
  const signedIn = queryClient.getQueryData(queries.me.queryKey);
  if (error instanceof ApiError && error.code === 'unauthenticated' && signedIn) {
    queryClient.setQueryData(queries.me.queryKey, null);
    void router.invalidate();
  }
});

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root element');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
