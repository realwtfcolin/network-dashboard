import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { UsageProvider } from './usage/UsageProvider';
import { MotionPrefsProvider } from './motionPrefs';
import { RemoteGate } from './remote/RemoteGate';
import { RemoteConfirm } from './remote/RemoteConfirm';
import './fonts/inter.css';   // V1.5.16-4: Inter bundled in src/ui/fonts (no npm package, no CDN)
import './styles.css';
import './web.css';   // V1.4.3-2: keyboard and touch pass
import './phone.css';   // after styles.css so the phone rules win at equal specificity
import { installSound } from './sound';

installSound();   // V1.5.26: one delegated listener set for hover and click sounds

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionPrefsProvider>
      <RemoteGate>
        <UsageProvider>
          <App />
        </UsageProvider>
        <RemoteConfirm />
      </RemoteGate>
    </MotionPrefsProvider>
  </StrictMode>,
);
