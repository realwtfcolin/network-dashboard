'use strict';
// V1.5.30: "V1.3.4 R5" labels. The round number counts rounds (versions planned or built) since the last minor bump,
// 1-based; a minor or major bump resets it to R1, a patch bump never does. Pure. window.RoundLabel / Node.
(() => {
  const rid = typeof module !== 'undefined' && module.exports ? require('./roundid') : window.Roundid;

  // R number of `current` (default: the highest version in the list); 0 when there is no version (old R-names).
  function roundNumber(versions, current) {
    const list = [];
    for (const x of versions || []) { const v = rid.parseVersion(x); if (v && !list.some((y) => y.major === v.major && y.minor === v.minor && y.patch === v.patch)) list.push(v); }
    let cur = current ? rid.parseVersion(current) : null;
    if (current && !cur) return 0;
    const cmp = (a, b) => a.major - b.major || a.minor - b.minor || a.patch - b.patch;
    if (!cur) cur = list.reduce((b, v) => (!b || cmp(v, b) > 0 ? v : b), null);
    if (!cur) return 0;
    if (!list.some((y) => y.major === cur.major && y.minor === cur.minor && y.patch === cur.patch)) list.push(cur);
    return list.filter((v) => v.major === cur.major && v.minor === cur.minor && v.patch <= cur.patch).length;
  }

  // "V1.3.4 R5"; the version alone when n is 0; '' when there is no version.
  function label(version, n) {
    const v = rid.parseVersion(version);
    if (!v) return '';
    const s = `V${v.major}.${v.minor}.${v.patch}`;
    return n > 0 ? `${s} R${n}` : s;
  }

  // Label of a round id against the round list of its TWEAKS.md; '' for old R-names and none.
  const roundLabelOf = (id, versions) => label(id, roundNumber(versions, id));

  function selfTest() {
    const f = [];
    const l = ['V1.2.7', 'V1.2.8', 'V1.3.0', 'V1.3.1', 'V1.3.2', 'V2.0.0', 'V2.0.1'];
    if (roundNumber(l, 'V1.2.8') !== 2) f.push('patch bump counts up');
    if (roundNumber(l, 'V1.3.0') !== 1) f.push('minor bump resets');
    if (roundNumber(l, 'V1.3.2') !== 3) f.push('count after minor bump');
    if (roundNumber(l, 'V2.0.0') !== 1 || roundNumber(l, 'V2.0.1') !== 2) f.push('major bump resets');
    if (roundNumber(l) !== 2) f.push('default is highest');
    if (roundNumber(['R5z68', 'V1.4.2'], 'V1.4.3') !== 2) f.push('current added, old ids skipped');
    if (roundNumber(l, 'R5z68') !== 0 || roundNumber([], '') !== 0) f.push('no version is 0');
    if (roundNumber(['V1.3.1', 'V1.3.1-fix'], 'V1.3.1') !== 1) f.push('fix suffix not a new round');
    if (label('V1.3.4', 5) !== 'V1.3.4 R5' || label('V1.3.4', 0) !== 'V1.3.4' || label('R5z1', 3) !== '' || label('', 1) !== '') f.push('label');
    if (roundLabelOf('V1.3.2', l) !== 'V1.3.2 R3' || roundLabelOf('none', l) !== '') f.push('roundLabelOf');
    return f;
  }

  const T = { roundNumber, label, roundLabelOf, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T; else window.RoundLabel = T;
})();
