'use strict';
// V1.5.22: "Add a project" = an interview in Claude Code. Pure helpers: name and idea filters, the first message.
const NAME_OK = /^[A-Za-z0-9 _-]+$/;
const IDEA_BAD = /["&|<>^%!`\\\r\n\t]/;   // superset of setup.js BAD_PROMPT, plus shell-ish extras

function cleanName(name, existing = []) {
  const n = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
  if (!n) throw new Error('Type a project name first.');
  if (n.length > 40) throw new Error('The project name can be at most 40 characters.');
  if (!NAME_OK.test(n) || /^[-_ ]+$/.test(n)) throw new Error('Use only letters, digits, spaces, - and _ in the name.');
  if (existing.some((e) => String(e).toLowerCase() === n.toLowerCase())) throw new Error(`A project called ${n} already exists.`);
  return n;
}

function cleanIdea(idea) {
  const t = String(idea == null ? '' : idea).trim().replace(/\s+/g, ' ');
  if (t.length > 120) throw new Error('Keep the idea to 120 characters or less.');
  if (IDEA_BAD.test(t)) throw new Error('The idea has a character that cannot be passed to a terminal safely.');
  return t;
}

function firstMessage(name, idea = '') {
  const i = idea ? idea : 'none given';
  return `You are Colin's Assistant. Follow CLAUDE.md. Run the interview in the skill Start a New Project step 0 for a project called ${name} (idea: ${i}), one question at a time with the multiple-choice question tool, then, after I confirm the summary, create the project with that skill's steps 1 to 6. Do not commit or push.`;
}

function selfTest() {
  const f = [];
  const bad = (fn, label) => { try { fn(); f.push('accepted: ' + label); } catch {} };
  if (cleanName(' Recipe  Box ') !== 'Recipe Box') f.push('valid name');
  bad(() => cleanName(''), 'empty'); bad(() => cleanName('x'.repeat(41)), 'too long');
  bad(() => cleanName('..'), '..'); bad(() => cleanName('a"b'), 'double quote'); bad(() => cleanName("a'b"), 'single quote');
  bad(() => cleanName('Demo', ['demo']), 'existing name'); bad(() => cleanName('a/b'), 'slash');
  if (cleanIdea('A box for recipes') !== 'A box for recipes') f.push('valid idea');
  bad(() => cleanIdea('a & b'), 'idea &'); bad(() => cleanIdea('a "b"'), 'idea quote'); bad(() => cleanIdea('x'.repeat(121)), 'idea long');
  const m = firstMessage('Recipe Box', 'recipes');
  if (!m.includes('Recipe Box') || !m.includes('Start a New Project')) f.push('message lacks name or skill');
  if (/commit (and|or) push the|git commit|git push/i.test(m) || !/Do not commit or push/.test(m)) f.push('message has a commit instruction');
  try { require('./setup').openClaudeArgs('C:\\v', m); } catch (e) { f.push('message rejected by openClaudeArgs: ' + e.message); }
  return f;
}

module.exports = { cleanName, cleanIdea, firstMessage, selfTest };
