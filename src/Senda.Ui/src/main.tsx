import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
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
