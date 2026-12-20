import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { MotionPrefsProvider } from './motionPrefs';
import { RemoteGate } from './remote/RemoteGate';
import { RemoteConfirm } from './remote/RemoteConfirm';
import './styles.css';
import './web.css';   // V1.4.3-2: keyboard and touch pass
import './phone.css';   // after styles.css so the phone rules win at equal specificity

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionPrefsProvider>
      <RemoteGate>
        <App />
        <RemoteConfirm />
      </RemoteGate>
    </MotionPrefsProvider>
  </StrictMode>,
);
