'use strict';
// V1.3.4: window frame helpers for the NEW UI only (ND_UI=new). The old UI window is built exactly as before.
//  window:fullscreen          toggle full screen, return the new state.
//  window:refreshKey         event: F5 or Ctrl+R pressed; the page refreshes its data in place.
//  window:fullscreenChanged  event: the state changed (button, F11 or the system), so the icon follows.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('./core/config');

/** BrowserWindow options for the themed frame (native caption buttons in the app's colors). */
function newUiOptions(root) {
  const ico = path.join(root, 'assets', 'dashboard-new.ico');
  return {
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0B0D12', symbolColor: '#E8EAF0', height: 44 },
    backgroundColor: '#0B0D12',
    ...(CONFIG.NEW_UI_ACRYLIC ? { backgroundMaterial: 'acrylic' } : {}),
    ...(fs.existsSync(ico) ? { icon: ico } : {}),
    minWidth: 1000, minHeight: 650,
  };
}

/** Open full screen without a flash, keep F11 as a toggle and tell the page whenever the state changes. */
function attach(win) {
  const send = () => { if (!win.isDestroyed()) win.webContents.send('window:fullscreenChanged', win.isFullScreen()); };
  win.once('ready-to-show', () => { win.setFullScreen(true); win.show(); });
  win.on('enter-full-screen', send);
  win.on('leave-full-screen', send);
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    // V1.5.74: Ctrl+Shift+R (or Shift+F5) reloads the WHOLE window from the built UI. F5 and Ctrl+R only refresh data, so after a `npm run ui:build` the open
    // window kept the old screens (The Hive card looked unfixed for that reason) until the app was restarted.
    if (input.type === 'keyDown' && input.shift && !input.alt && (input.key === 'F5' || (input.control && String(input.key).toLowerCase() === 'r'))) {
      e.preventDefault();
      if (!win.isDestroyed()) win.webContents.reloadIgnoringCache();
      return;
    }
    // V1.5.61: F5 and Ctrl+R refresh the data in place (the Refresh button), never reload the window.
    if (input.type === 'keyDown' && (input.key === 'F5' || (input.control && !input.alt && !input.shift && String(input.key).toLowerCase() === 'r'))) {
      e.preventDefault();
      if (!win.isDestroyed()) win.webContents.send('window:refreshKey');
    }
  });
}

function register(getWin) {
  ipcMain.handle('window:fullscreen', () => {
    const w = getWin();
    if (!w || w.isDestroyed()) return false;
    w.setFullScreen(!w.isFullScreen());
    return w.isFullScreen();
  });
}

module.exports = { newUiOptions, attach, register };
