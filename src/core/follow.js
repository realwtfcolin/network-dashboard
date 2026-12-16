'use strict';
// Pure helpers live in the renderer file so one copy serves both sides; this wrapper lets `npm run build` run the selfTest.
module.exports = require('../renderer/follow.js');
