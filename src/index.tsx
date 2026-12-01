import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './App';
import { loadContent } from './piano/liveContent';

/* /admin is its own small page, loaded only when it's asked for (src/admin) */
const Admin = React.lazy(() => import('./admin/Admin'));
const isAdmin = window.location.pathname.replace(/\/+$/, '') === '/admin';

/* the live thoughts and notebook entries, asked for before anything's drawn */
if (!isAdmin) loadContent();

const root = ReactDOM.createRoot(
  document.getElementById('root') as HTMLElement
);
root.render(
  <React.StrictMode>
    {isAdmin ? (
      <Suspense fallback={null}>
        <Admin />
      </Suspense>
    ) : (
      <>
        <App />
        {/* page views and where visitors come from, without cookies (Vercel → Analytics) */}
        <Analytics />
      </>
    )}
  </React.StrictMode>
);
