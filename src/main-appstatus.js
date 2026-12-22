'use strict';
// V1.5.76: what the window needs to know to show the latest build.
//  app:status     { uiBuild: id of the build on disk now, mainChanged: the app's own (main process) code changed since this app started }
//  app:restart    close the app and open it again
//  window:reload  reload the whole window from the built UI (Refresh does this when uiBuild is newer than the one the window loaded)
const { app, ipcMain } = require('electron');
const path = require('path');
const A = require('./core/appbuild');

function register(getWin, root) {
  const launchSig = A.mainSignature(root), dist = path.join(root, 'dist-ui');
  ipcMain.handle('app:status', () => ({ ok: true, uiBuild: A.currentUiBuild(dist), mainChanged: A.mainSignature(root) !== launchSig }));
  // Restart button: start a fresh copy once this one has quit (running rounds are detached and keep going)
  ipcMain.handle('app:restart', () => { app.relaunch(); setImmediate(() => app.quit()); return { ok: true }; });
  ipcMain.handle('window:reload', () => { const w = getWin(); if (!w || w.isDestroyed()) return { ok: false }; w.webContents.reloadIgnoringCache(); return { ok: true }; });
}

module.exports = { register };
