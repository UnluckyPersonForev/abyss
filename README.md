# Abyss

A fast, private, gamer-styled web browser for Windows, built on Chromium (Electron).

- **Shields** — ads, trackers and cookie pop-ups blocked by default (built in, not limited by Manifest V3)
- **Performance** — live CPU/RAM, presets (Balanced / Gaming / Battery saver), tab sleeping that keeps your place, automatic Game mode
- **VPN** — browser-only WireGuard tunnel per Space (Mullvad account number or any WireGuard `.conf`), no admin rights
- **AI** — `Ctrl+Shift+A` sends a screenshot of the tab to a side panel; one-click summarize page / YouTube video, compare tabs (Claude with your API key, or free Gemini)
- **Read aloud** — any page, with Windows voices (free, offline)
- **Chrome extensions (beta)** — Add to Abyss from the Chrome Web Store
- **Side by side** — two tabs in one window; **Shift+click** a link to peek at it
- **Side apps** — WhatsApp, Telegram, Discord, Spotify, Twitch and more docked on the right, still playing when closed
- **Sound per tab** — volume up to 600 % and a 3-band EQ
- **Video over games** — always-on-top mini player with click-through (Ctrl+Alt+V)
- **Game Hub** — your Steam/Epic/GOG games with Play, free-to-keep games, wishlist price alerts, deals, most wished-for upcoming games; no sponsored entries
- **Accounts** — sign each into a Google account; Incognito and Guest tabs from the ＋ ▾ menu
- **Passwords** — saves and fills logins (Windows-encrypted), imports Chrome's CSV export
- **Auto-archive** — tabs unused for 12 hours are filed away, searchable and restorable
- **Search everything** — Ctrl+K and History find pages by their text, not just titles
- **Spaces** — tab groups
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
