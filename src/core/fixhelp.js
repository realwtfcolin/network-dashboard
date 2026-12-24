'use strict';
// "How to fix" help text for amber/red Setup rows (V1.0.29-3). Pure: it only returns text, it never runs anything.
// help(row) -> { title, intro, steps: string[], command: string, dir: string }
(function (root) {
  const q = (d) => '"' + String(d || '').replace(/"/g, '') + '"';

  function help(row) {
    const r = row || {};
    const id = String(r.id || ''), dir = r.dir || '';
    const name = String(r.label || id);
    const base = { title: 'How to fix: ' + name, intro: '', steps: [], command: '', dir };
    if (id.startsWith('pgit:')) {
      if (r.shared) return { ...base, intro: 'This is the shared Claude home, not a project. It does not need its own Git repo, so this is only a note.', steps: ['Nothing to do. If you still want a repo here, use the steps for a project folder.'] };
      return {
        ...base,
        intro: 'This folder is not a Git repo, so its work is not tracked or backed up. Git keeps the history of your files.',
        steps: [
          'Open the folder (button below).',
          'Run the commands below in a terminal opened there. Or use Git Manage in the dashboard for the first commit.',
          'To connect GitHub: create an empty repo on github.com, then run: git remote add origin <repo url>  and  git push -u origin main',
          'Click Re-check in Settings to see the line turn green.',
        ],
        command: `cd ${q(dir)}\ngit init\ngit add .\ngit commit -m "First commit"`,
      };
    }
    if (id.startsWith('pgh:')) {
      return { ...base, intro: 'The repo has no GitHub remote, so nothing is backed up online.', steps: ['Create an empty repo on github.com.', 'Run the command below, with your repo url.', 'Click Re-check.'], command: `cd ${q(dir)}\ngit remote add origin <repo url>\ngit push -u origin main` };
    }
    if (id.startsWith('deps:')) {
      return { ...base, intro: 'The npm packages are not installed in this project.', steps: ['Use the Fix button on the row, or run the command below.', 'Click Re-check.'], command: `cd ${q(dir)}\nnpm install` };
    }
    const T = {
      'git:git': ['Git was not found. Install it, then restart the dashboard.', 'winget install --id Git.Git -e'],
      node: ['Node was not found. Install it, then restart the dashboard.', 'winget install OpenJS.NodeJS.LTS'],
      claude: ['Claude Code was not found. Install it, then restart the dashboard.', 'npm install -g @anthropic-ai/claude-code'],
      vault: ['The vault folder was not found. Check the vault path in settings.', ''],
    };
    const t = T[id];
    if (t) return { ...base, intro: t[0], steps: t[1] ? ['Run the command below in a terminal.', 'Click Re-check.'] : ['Click Re-check after fixing.'], command: t[1] };
    return { ...base, intro: r.detail ? 'Detail: ' + r.detail : 'This item needs attention.', steps: ['Fix what the detail says, then click Re-check.'] };
  }

  function selfTest() {
    const f = [];
    const a = help({ id: 'pgit:Demo', label: 'Not in Git repo: Demo', dir: 'C:\\V\\Demo' });
    if (!/git init/.test(a.command) || !/git commit/.test(a.command) || a.dir !== 'C:\\V\\Demo') f.push('pgit steps');
    if (!/not a project/.test(help({ id: 'pgit:X', shared: true }).intro) || help({ id: 'pgit:X', shared: true }).command) f.push('shared home');
    if (!/npm install/.test(help({ id: 'deps:A', dir: 'C:\\A' }).command)) f.push('deps');
    if (!/winget/.test(help({ id: 'git:git' }).command)) f.push('git install');
    if (!help({ id: 'weird', detail: 'x' }).steps.length || !help(null).title) f.push('fallback');
    if (/"C:\\a"b"/.test(help({ id: 'pgit:Q', dir: 'C:\\a"b' }).command)) f.push('quote not stripped');
    return f;
  }

  const api = { help, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FixHelp = api;
})(typeof window !== 'undefined' ? window : globalThis);
