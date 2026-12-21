import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { bootstrapThemeFromCache } from './state/settingsStore';
import './index.css';

// Apply cached theme synchronously before first render to avoid a flash of default colors.
bootstrapThemeFromCache();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
