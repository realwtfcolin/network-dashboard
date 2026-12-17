'use strict';
// Round titles and short titles for tags. Pure. Loaded by the renderer as window.Titles and by Node.
(() => {
  // Text after the colon in "## <round>: <title>" ('' if missing).
  function roundTitle(tweaksText, round) {
    const r = String(round || '').trim();
    if (!r || /^none$/i.test(r)) return '';
    const esc = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp('^##\\s+' + esc + '\\s*:\\s*(.+?)\\s*$', 'mi').exec(String(tweaksText || ''));
    return m ? m[1].trim() : '';
  }

  const clip = (s, max) => (s.length > max ? s.slice(0, Math.max(1, max - 1)).replace(/\s+\S*$/, '').replace(/[\s.,;:]+$/, '') + '…' : s);

  // Text after "In short:" when present, else the first sentence; markdown stripped, about 8 words / `max` chars.
  function shortTitle(text, max = 50) {
    let t = String(text || '').replace(/\r/g, '').replace(/`|\*\*|__|\[\[|\]\]/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    const m = /\bIn short:\s*(.+)$/i.exec(t);
    if (m) t = m[1].trim();
    const s = /^(.+?[.!?])(\s|$)/.exec(t);
    if (s) t = s[1].replace(/[.!?]+$/, '');
    const words = t.split(' ');
    if (words.length > 8) t = words.slice(0, 8).join(' ') + '…';
    return t.length > max ? clip(t.replace(/…$/, ''), max) : t;
  }

  function selfTest() {
    const f = [], tw = '## R1: First thing\n\n## R2 : Second\n';
    if (roundTitle(tw, 'R1') !== 'First thing') f.push('heading found');
    if (roundTitle('## V1.0.5: Version thing\n', 'V1.0.5') !== 'Version thing') f.push('version heading');
    if (roundTitle(tw, 'R9') !== '' || roundTitle(tw, 'none') !== '') f.push('heading missing');
    if (shortTitle('Blah blah. In short: Fix the thing. More.') !== 'Fix the thing') f.push('in short');
    if (shortTitle('**Add** a button. Then more.') !== 'Add a button') f.push('first sentence');
    const long = shortTitle('one two three four five six seven eight nine ten');
    if (!long.endsWith('…') || long.split(' ').length > 8) f.push('ellipsis words');
    if (!shortTitle('x'.repeat(120)).endsWith('…')) f.push('ellipsis chars');
    if (shortTitle('') !== '' || shortTitle(null) !== '') f.push('empty');
    return f;
  }

  const T = { roundTitle, shortTitle, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Titles = T;
})();
