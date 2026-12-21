'use strict';
// V1.5.67-2/3: the one handled / read state (rules in src/core/handled.js), kept in the settings file so it survives a restart
// and Refresh. Local window only (never remote).
//  handled:list  every mark
//  handled:mark  mark one item key read or handled (called only after the action itself worked)
const { ipcMain } = require('electron');
const H = require('./core/handled');

const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

/** Add one mark to a settings object (also used by main-blockers after Resolve, Send to Debugger and Dismiss). */
function addMark(s, key, how, text) { s.handledItems = H.mark(s.handledItems, key, how, Date.now(), text); }

function register(settings, notify) {
  ipcMain.handle('handled:list', () => { try { return { ok: true, marks: H.normalize((settings.read() || {}).handledItems) }; } catch (e) { return fail(e); } });
  ipcMain.handle('handled:mark', (_e, key, how, text) => {
    try {
      if (typeof key !== 'string' || !key || key.length > 400 || !H.HOW.includes(how)) throw new Error('Unknown item.');
      settings.update((s) => addMark(s, key, how, typeof text === 'string' ? text : ''));
      if (notify) notify();
      return { ok: true };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register, addMark };
