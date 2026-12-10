# Abyss

A fast, private, gamer-styled web browser for Windows, built on Chromium (Electron).

- **Shields** — ads, trackers and cookie pop-ups blocked by default (built in, not limited by Manifest V3)
- **Performance** — live CPU/RAM, presets (Balanced / Gaming / Battery saver), tab sleeping that keeps your place, automatic Game mode
- **VPN** — browser-only WireGuard tunnel per Space (Mullvad account number or any WireGuard `.conf`), no admin rights
- **AI** — `Ctrl+Shift+A` sends a screenshot of the tab to a side panel (Claude with your API key, or free Gemini)
- **Spaces** — separate tabs, cookies and logins
- **Themes** — Abyss, Ion, Cartridge, Aurora, Synthwave, 8-Bit, Test Chamber, Frost
- `Ctrl+K` command bar, ⋮ menu with everything, no telemetry, no sponsored content

## Install
Download `Abyss-Setup-x.y.z.exe` from [Releases](../../releases/latest). The installer is not code-signed, so Windows SmartScreen asks once: **More info → Run anyway**.
Abyss updates itself: **⋮ → Settings & updates → Check for updates**.

## Build
```
npm install
npm run dev        # run from source
npm run dist       # installer in dist\
```
