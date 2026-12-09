import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/lora';
import './index.css';
import App from './App';

// Apply the saved theme before first paint to avoid a flash.
try {
  const saved = JSON.parse(localStorage.getItem('pomrezh-ui') ?? '{}') as { state?: { theme?: string } };
  document.documentElement.dataset.theme = saved.state?.theme === 'light' ? 'light' : 'dark';
} catch {
  document.documentElement.dataset.theme = 'dark';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
