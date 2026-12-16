'use strict';
(function () {
// R5z52: the one banner art: the words JOB FINISHED in block letters, JOB stacked over FINISHED (under 60 wide, ASCII only).
const FONT = {
  J: ['  ###', '    #', '    #', '#   #', ' ### '],
  O: [' ### ', '#   #', '#   #', '#   #', ' ### '],
  B: ['#### ', '#   #', '#### ', '#   #', '#### '],
  F: ['#####', '#    ', '#### ', '#    ', '#    '],
  I: ['#####', '  #  ', '  #  ', '  #  ', '#####'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #'],
  S: [' ####', '#    ', ' ### ', '    #', '#### '],
  H: ['#   #', '#   #', '#####', '#   #', '#   #'],
  E: ['#####', '#    ', '#### ', '#    ', '#####'],
  D: ['#### ', '#   #', '#   #', '#   #', '#### '],
};
const word = (w) => [0, 1, 2, 3, 4].map((r) => w.split('').map((c) => FONT[c][r]).join(' '));
const center = (s, w) => { const l = Math.max(0, Math.floor((w - s.length) / 2)); return ' '.repeat(l) + s; };
const fin = word('FINISHED');
const W = fin[0].length;
const ART = [...word('JOB').map((l) => center(l, W)), '', ...fin];
const X = { ART, center };
if (typeof module !== 'undefined' && module.exports) module.exports = X; else window.BannerArt = X;
})();
