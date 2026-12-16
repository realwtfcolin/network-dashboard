'use strict';
// "Publish live" (Netlify): detection from the project folder, live URL parsing, .gitignore tidy. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');

const NOT_LINKED_MSG = 'Run "npx netlify login" and "npx netlify link" once in this folder, then try again.';

// True if the project folder has netlify.toml or .netlify/state.json, or the hub text has a "Live demo:" line.
function canPublish(projectDir, hubText) {
  try {
    if (projectDir && (fs.existsSync(path.join(projectDir, 'netlify.toml')) || fs.existsSync(path.join(projectDir, '.netlify', 'state.json')))) return true;
  } catch {}
  return /^.*Live demo:/mi.test(String(hubText || ''));
}

// First https://...netlify.app URL in the lines, else a "Website URL" / "Website:" line's https URL; null if none.
function findLiveUrl(lines) {
  const list = Array.isArray(lines) ? lines : String(lines || '').split(/\r?\n/);
  for (const l of list) { const m = String(l).match(/https:\/\/[^\s"'<>)]+\.netlify\.app[^\s"'<>)]*/i); if (m) return m[0].replace(/[.,;]+$/, ''); }
  for (const l of list) { const m = String(l).match(/Website(?: URL)?:?\s*(https:\/\/[^\s"'<>)]+)/i); if (m) return m[1].replace(/[.,;]+$/, ''); }
  return null;
}

// Hub "Live demo: <url>" -> the https URL, or null.
function hubLiveUrl(hubText) {
  const m = String(hubText || '').match(/Live demo:\s*\[?[^\]\n]*\]?\(?(https:\/\/[^\s)>\]]+)/i);
  return m ? m[1].replace(/[.,;]+$/, '') : null;
}

// Keep only http(s) URLs.
function httpUrl(u) { return typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null; }

// Local-only live URL: hub Live/Deploy lines, else last URL in notes/Deploy Log.md, else a URL key in .netlify/state.json. No network.
function localLiveUrl(projectDir, hubText) {
  const hub = String(hubText || '');
  let m = hub.match(/^\s*(?:Live(?: demo)?|Deploy URL)\s*:\s*\[?[^\]\n]*\]?\(?(https?:\/\/[^\s)>\]]+)/mi);
  let u = m && httpUrl(m[1].replace(/[.,;]+$/, ''));
  if (u) return u;
  try {
    const log = fs.readFileSync(path.join(projectDir, 'notes', 'Deploy Log.md'), 'utf8');
    m = log.match(/https?:\/\/[^\s)>\]|]+/);
    u = m && httpUrl(m[0].replace(/[.,;]+$/, ''));
    if (u) return u;
  } catch {}
  try {
    const st = JSON.parse(fs.readFileSync(path.join(projectDir, '.netlify', 'state.json'), 'utf8'));
    u = httpUrl(st.siteUrl || st.url || st.ssl_url);
    if (u) return u;
  } catch {}
  return null;
}

// Output that means the folder is not linked or not signed in.
function looksUnlinked(line) {
  return /not logged in|netlify login|not linked|netlify link|no site id|you don't appear to be in a folder that is linked|Missing authentication|unauthorized/i.test(String(line));
}

// Only https links on netlify.app may be opened from the card.
function isSafeLiveUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)netlify\.app$/i.test(x.hostname); } catch { return false; }
}

// Append ".netlify" to the project's .gitignore if missing (create it if absent). Returns true if it wrote.
function ensureGitignore(projectDir) {
  const f = path.join(projectDir, '.gitignore');
  let t = null;
  try { t = fs.readFileSync(f, 'utf8'); } catch {}
  if (t != null && /^\s*\/?\.netlify\/?\s*$/m.test(t)) return false;
  const eol = t && t.includes('\r\n') ? '\r\n' : '\n';
  const sep = t && t.length && !/\n$/.test(t) ? eol : '';
  fs.writeFileSync(f, (t || '') + sep + '.netlify' + eol);
  return true;
}

function selfTest() {
  const f = [];
  const os = require('os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-pub-'));
  try {
    if (canPublish(d, '# hub')) f.push('empty folder can publish');
    if (!canPublish(d, 'Live demo: https://x.netlify.app')) f.push('Live demo line not detected');
    fs.writeFileSync(path.join(d, 'netlify.toml'), '');
    if (!canPublish(d, '')) f.push('netlify.toml not detected');
    fs.unlinkSync(path.join(d, 'netlify.toml'));
    fs.mkdirSync(path.join(d, '.netlify'));
    fs.writeFileSync(path.join(d, '.netlify', 'state.json'), '{}');
    if (!canPublish(d, '')) f.push('state.json not detected');
    if (!ensureGitignore(d)) f.push('gitignore not created');
    if (ensureGitignore(d)) f.push('gitignore appended twice');
    if (fs.readFileSync(path.join(d, '.gitignore'), 'utf8') !== '.netlify\n') f.push('gitignore content wrong');
    fs.writeFileSync(path.join(d, '.gitignore'), 'dist');
    ensureGitignore(d);
    if (fs.readFileSync(path.join(d, '.gitignore'), 'utf8') !== 'dist\n.netlify\n') f.push('gitignore without trailing newline wrong');
  } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
  if (findLiveUrl(['Deploying...', 'Website URL: https://my-site.netlify.app', 'x']) !== 'https://my-site.netlify.app') f.push('live url not found');
  if (findLiveUrl(['Website URL:  https://shop.example.com']) !== 'https://shop.example.com') f.push('Website URL line not found');
  if (findLiveUrl(['nothing here']) !== null || findLiveUrl([]) !== null) f.push('false live url');
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-live-'));
  try {
    if (localLiveUrl(d2, '# hub') !== null) f.push('false local url');
    if (localLiveUrl(d2, 'Live: https://h.example.com') !== 'https://h.example.com') f.push('hub Live line');
    if (localLiveUrl(d2, 'Live: javascript:alert(1)') !== null) f.push('unsafe url kept');
    fs.mkdirSync(path.join(d2, 'notes'));
    fs.writeFileSync(path.join(d2, 'notes', 'Deploy Log.md'), '- 2026-01-01 | v1 | R1 | OK https://l.netlify.app');
    if (localLiveUrl(d2, '') !== 'https://l.netlify.app') f.push('deploy log url');
  } finally { try { fs.rmSync(d2, { recursive: true, force: true }); } catch {} }
  if (hubLiveUrl('Live demo: [site](https://a.netlify.app)') !== 'https://a.netlify.app') f.push('hub live url');
  if (!looksUnlinked('Error: You do not have a site linked. Run netlify link') && !looksUnlinked('Not logged in')) f.push('unlinked not detected');
  if (!isSafeLiveUrl('https://a.netlify.app/x') || isSafeLiveUrl('http://a.netlify.app') || isSafeLiveUrl('https://evil.com') || isSafeLiveUrl('file:///c:/x')) f.push('isSafeLiveUrl wrong');
  return f;
}

module.exports = { NOT_LINKED_MSG, canPublish, findLiveUrl, hubLiveUrl, localLiveUrl, looksUnlinked, isSafeLiveUrl, ensureGitignore, selfTest };
