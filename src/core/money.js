'use strict';
// Money colors: revenue green (+), cost red (-), anything else normal. Works in Node (selfTest) and the renderer (window.Money).
(() => {
  const REV = /revenue|income|earned|sales|profit|payout|payment received/i;
  const COST = /cost|spent|paid|fee|subscription|price|bill|charge/i;
  const AMOUNT = /\$\d[\d,]*(?:\.\d+)?/g;

  // 'revenue' wins over 'cost' when both words appear only if revenue words are present (e.g. "profit after cost").
  const moneyKind = (text) => { const t = String(text || ''); return REV.test(t) ? 'revenue' : COST.test(t) ? 'cost' : 'other'; };

  // Returns an array of text nodes and spans; only the amount is wrapped. `doc` is the document (renderer) or a stub.
  function nodes(text, doc, kindText) {
    const s = String(text == null ? '' : text), kind = moneyKind(kindText == null ? s : kindText), out = [];
    let last = 0, m; AMOUNT.lastIndex = 0;
    while ((m = AMOUNT.exec(s))) {
      if (m.index > last) out.push(doc.createTextNode(s.slice(last, m.index)));
      if (kind === 'other') out.push(doc.createTextNode(m[0]));
      else {
        const sp = doc.createElement('span'); sp.className = 'money-' + kind;
        sp.title = kind === 'revenue' ? 'Revenue' : 'Cost'; sp.textContent = (kind === 'revenue' ? '+' : '-') + m[0];
        out.push(sp);
      }
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push(doc.createTextNode(s.slice(last)));
    return out;
  }

  function selfTest() {
    const f = [];
    if (moneyKind('Revenue today $5') !== 'revenue') f.push('revenue');
    if (moneyKind('Estimated cost: $0.60') !== 'cost') f.push('cost');
    if (moneyKind('worth $3') !== 'other') f.push('other');
    const doc = { createTextNode: (t) => ({ t }), createElement: () => ({ set textContent(v) { this.t = v; } }) };
    const a = nodes('Estimated cost: $0.60 (revenue $5)', doc, 'revenue note');
    if (a.length < 3) f.push('mixed line split');
    if (nodes('no amount here', doc).length !== 1) f.push('no amount');
    const c = nodes('Estimated cost: $0.60', doc)[1];
    if (!c || c.t !== '-$0.60' || c.className !== 'money-cost') f.push('cost span');
    return f;
  }

  const T = { moneyKind, nodes, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Money = T;
})();
