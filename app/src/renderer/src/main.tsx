import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import 'virtual:forja/tokens.css';
import './ui/fonts.css';
import './styles/base.css';
import { App } from './App';

// The specimen page (every token, component and state) exists only in development: in a
// build `import.meta.env.DEV` is false and the bundler drops it with its chunk.
const Specimen =
  import.meta.env.DEV && window.location.hash === '#specimen'
    ? lazy(() => import('./specimen/Specimen'))
    : null;

const root = document.getElementById('root');
if (!root) throw new Error('Missing the #root container');
createRoot(root).render(
  <StrictMode>
    {Specimen ? (
      <Suspense>
        <Specimen />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
