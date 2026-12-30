# Network Dashboard

A Windows desktop app (Electron) that shows the Central Information Network live: the agents, who hands work to whom, what is running right now, and buttons that run the automation scripts. Anything that needs your OK opens in the app.

## What you need
- Windows, with Node.js and npm.
- The vault it reads. It looks two folders up from this one; if that is not a vault (a folder containing `Claude`), it asks you to choose one.
- Runs use the scripts in the vault's `Claude/Automation`, which call Claude Code.

## Run it
From this folder:

```powershell
npm install
```

New screens (React): build them once, and again after changing `src/ui`, then double-click `Open New Dashboard.cmd`.

```powershell
npm run ui:build
```

Old screens: double-click `Open Dashboard.cmd`, or run:

```powershell
npm start
```

`Make Desktop Shortcut.cmd` puts a shortcut to the new screens on the desktop.

## Check and build
| Command | What it does |
|---|---|
| `npm run build` | Syntax check plus the self-tests in `src/core/`; must print OK |
| `npm run ui:build` | Builds the new screens into `dist-ui/` |
| `npm run ui:dev` | Vite dev server for the new screens |
| `npm run ui:perf` | Screen performance check |
| `npm run package` | Portable Windows app in `release/` (or `Make Windows App.cmd`). The packaged app opens the old screens |

## Where the code is
| Path | Contents |
|---|---|
| `main.js`, `preload.js` | Window, IPC and the narrow bridge to the screens |
| `src/main-*.js` | Main-process features, one area per file |
| `src/core/` | Plain Node logic with no Electron imports, each with a self-test |
| `src/ui/` | New screens (React, TypeScript, Vite) |
| `src/renderer/` | Old screens (plain HTML, CSS and scripts) |
| `scripts/` | Build check, UI smoke and performance scripts |

## More
- [Dashboard spec](DASHBOARD_SPEC.md): the original design; newer changes are in the tweak list.
- [Tweak list](TWEAKS.md): queued and finished changes.

Both live in the vault only; git ignores them.
