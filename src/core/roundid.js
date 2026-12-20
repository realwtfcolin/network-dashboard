'use strict';
// Round ids: old names (R5z68) and version names (V1.0.5), each with optional "-fix" parts. Pure. window.Roundid / Node.
(() => {
  const OLD = /^R\d+[a-z]*\d*(?:-\d+)?(?:-fix)*$/i;
  const VER = /^V(\d+)\.(\d+)\.(\d+)(?:-fix)*(?:\s+R\d+)?$/i;   // V1.5.30: "V1.3.4 R5" labels (Run Log) parse too
  const isOld = (id) => OLD.test(String(id || '').trim());
  const isVersion = (id) => VER.test(String(id || '').trim());
  const isRoundId = (id) => isOld(id) || isVersion(id);
  // { major, minor, patch } of a version id (fix suffix ignored), else null.
  function parseVersion(id) {
    const m = VER.exec(String(id || '').trim());
    return m ? { major: +m[1], minor: +m[2], patch: +m[3] } : null;
  }
  const fmt = (v) => `V${v.major}.${v.minor}.${v.patch}`;
  // Next patch version after the highest version id found in `ids`; V1.0.1 when there is none.
  function nextPatch(ids) {
    let best = null;
    for (const id of ids || []) {
      const v = parseVersion(id);
      if (v && (!best || v.major > best.major || (v.major === best.major && (v.minor > best.minor || (v.minor === best.minor && v.patch > best.patch))))) best = v;
    }
    return best ? fmt({ ...best, patch: best.patch + 1 }) : 'V1.0.1';
  }
  // Trailing round id in a step title ("Builder R5z8", "Builder: round V1.0.5") removed.
  const stripRound = (title) => String(title || '').replace(/\s+(?:R\d\w*|V\d+\.\d+\.\d+)(?:-fix)*$/i, '');

  // Round ids (## headings) of a TWEAKS.md text, in file order.
  function roundsIn(tweaksText) {
    const out = [];
    const re = /^##\s+([VR][\w.]*?)(?::|\s-)\s/gm;
    let m;
    while ((m = re.exec(String(tweaksText || '')))) if (isRoundId(m[1]) && !out.includes(m[1])) out.push(m[1]);
    return out;
  }
  // "Round N" for a version (oldest = Round 1; old R-ids come first in file order), "N/A" when there is no round.
  function roundLabel(version, versionList) {
    const id = String(version || '').trim().replace(/(?:-fix)+$/i, '');
    if (!isRoundId(id)) return 'Round: N/A';
    const list = [];
    for (const x of versionList || []) { const b = String(x || '').trim().replace(/(?:-fix)+$/i, ''); if (isRoundId(b) && !list.includes(b)) list.push(b); }
    if (!list.includes(id)) list.push(id);
    const cmp = (a, b) => {
      const va = parseVersion(a), vb = parseVersion(b);
      if (!va || !vb) return va ? 1 : vb ? -1 : list.indexOf(a) - list.indexOf(b);
      return va.major - vb.major || va.minor - vb.minor || va.patch - vb.patch;
    };
    list.sort(cmp);
    return 'Round: ' + (list.indexOf(id) + 1);
  }

  function selfTest() {
    const f = [];
    if (roundLabel('V1.0.2', ['V1.0.3', 'V1.0.1', 'V1.0.2']) !== 'Round: 2') f.push('roundLabel order');
    if (roundLabel('V1.0.1', ['V1.0.1']) !== 'Round: 1') f.push('roundLabel first');
    if (roundLabel('none', ['V1.0.1']) !== 'Round: N/A' || roundLabel('', []) !== 'Round: N/A' || roundLabel(null) !== 'Round: N/A') f.push('roundLabel N/A');
    if (roundLabel('V1.0.1-fix', ['V1.0.1']) !== 'Round: 1') f.push('roundLabel fix');
    if (roundsIn('## Round plan\n## V1.0.2: B\n## R5a - old\n## Done\n').join() !== 'V1.0.2,R5a') f.push('roundsIn');
    for (const id of ['R5z68', 'R5z59-fix', 'R6a', 'R5z13-1', 'V1.0.5', 'V1.0.5-fix', 'v2.10.0']) if (!isRoundId(id)) f.push('should parse ' + id);
    for (const id of ['none', '', 'V1.0', 'X1', null]) if (isRoundId(id)) f.push('should reject ' + id);
    const v = parseVersion('V1.2.3-fix');
    if (!v || v.major !== 1 || v.minor !== 2 || v.patch !== 3) f.push('parseVersion');
    if (parseVersion('R5z1') !== null) f.push('old is not a version');
    if (!isVersion('V1.3.4 R5') || parseVersion('V1.3.4 R5').patch !== 4 || isRoundId('V1.3 R5')) f.push('label with R number');
    if (nextPatch(['R5z68', 'V1.0.5', 'V1.0.9', 'V1.0.10-fix']) !== 'V1.0.11') f.push('nextPatch ' + nextPatch(['V1.0.9', 'V1.0.10-fix']));
    if (nextPatch(['R5z68']) !== 'V1.0.1') f.push('nextPatch none');
    if (stripRound('Builder R5z8') !== 'Builder' || stripRound('Builder V1.0.5') !== 'Builder' || stripRound('PM review V1.0.5-fix') !== 'PM review') f.push('stripRound');
    return f;
  }

  const R = { isOld, isVersion, isRoundId, parseVersion, nextPatch, stripRound, roundsIn, roundLabel, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = R;
  else window.Roundid = R;
})();
