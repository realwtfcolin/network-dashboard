'use strict';
// Pure helpers live in the renderer file so one copy serves both sides; this wrapper lets main code and `npm run build` use them.
module.exports = require('../renderer/recentchanges.js');
