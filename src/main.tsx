import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { registerPwa } from './app/pwa';
import { ErrorBoundary } from './ui/ErrorBoundary';
import './styles/tokens.css';
import './styles/base.css';
import './styles/app.css';

// Apply the saved theme before first paint to avoid a flash of the wrong palette.
try {
  const t = localStorage.getItem('marginalia-theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
} catch { /* storage blocked: system theme is used */ }

registerPwa();
createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary kind="page"><App /></ErrorBoundary></StrictMode>);
