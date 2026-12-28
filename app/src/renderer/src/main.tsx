import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from 'react-aria-components';
import 'virtual:forja/tokens.css';
import './ui/fonts.css';
import './styles/base.css';
import { App } from './App';
import { applyCodeText } from './ui/code-text';
import { ignoreHeldEscape } from './ui/held-escape';
import { OddTip } from './ui/OddTip';

// The specimen page (every token, component and state) exists only in development: in a
// build `import.meta.env.DEV` is false and the bundler drops it with its chunk.
const Specimen =
  import.meta.env.DEV && window.location.hash === '#specimen'
    ? lazy(() => import('./specimen/Specimen'))
    : null;

// Before anything else listens: it has to be first.
ignoreHeldEscape();

const root = document.getElementById('root');
if (!root) throw new Error('Missing the #root container');
// React Aria announces selections and formats numbers in the system language unless told
// otherwise: the UI is in English (RNF-09b), so what a screen reader hears must be too.
const page = (
  <StrictMode>
    <I18nProvider locale="en-US">
      {Specimen ? (
        <Suspense>
          <Specimen />
        </Suspense>
      ) : (
        <>
          <App />
          <OddTip />
        </>
      )}
    </I18nProvider>
  </StrictMode>
);

// The size of the code first (S3-07): the editor is drawn once, at its size.
void window.forja.settings
  .get()
  .then(({ settings }) => {
    applyCodeText(settings.code);
  })
  .catch(() => undefined)
  .then(() => {
    createRoot(root).render(page);
  });
