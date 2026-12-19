import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { MotionPrefsProvider } from './motionPrefs';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionPrefsProvider>
      <App />
    </MotionPrefsProvider>
  </StrictMode>,
);
