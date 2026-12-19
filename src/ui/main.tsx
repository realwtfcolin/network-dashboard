import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { MotionPrefsProvider } from './motionPrefs';
import { RemoteGate } from './remote/RemoteGate';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionPrefsProvider>
      <RemoteGate>
        <App />
      </RemoteGate>
    </MotionPrefsProvider>
  </StrictMode>,
);
