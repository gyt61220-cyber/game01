# NexPlay — Architecture Guide for AI Agents

## Overview

NexPlay is a **static multi-page application** with no build system. All files are plain HTML/CSS/JS served directly by Netlify. The portal uses Supabase exclusively for backend services: authentication, database, and real-time messaging.

## Hub-and-Spoke Architecture

```
index.html  (Hub)
│
├── loads assets/style.css      global styles
├── loads assets/app.js         main logic
├── loads assets/nexplay.config.js  Supabase credentials
│
└── dynamically injects via <iframe>:
    ├── tictactoe.html           self-contained game
    └── memory.html              self-contained game
```

The hub controls auth state, XP, profiles, chat, and realtime. Games are isolated in sandboxed iframes and communicate back to the hub exclusively via `window.parent.postMessage`.

## Key Files

| File | Purpose |
|------|---------|
| `index.html` | Full app shell: auth gate, lobby, game viewport, admin modal |
| `assets/style.css` | All CSS — dark theme, component styles, animations |
| `assets/app.js` | All JS — auth, XP, realtime subscriptions, admin engine |
| `assets/nexplay.config.js` | `window.NEXPLAY_CONFIG` — Supabase URL + anon key |
| `tictactoe.html` | 2-player local Tic-Tac-Toe, self-contained |
| `memory.html` | Solo Memory Match, self-contained |
| `supabase-schema.sql` | One-time DB setup SQL for Supabase |
| `netlify.toml` | Static publish dir + security headers |

## State Machine (app.js)

```
BOOT → initAuth()
         ├── no session  → showAuthGate()
         └── has session → load profile → check ban → showLobby()
                                                           ↓
                                                    setupRealtime()
                                                    renderGameGrid()
                                                    loadLatestNotice()
```

Four visual states driven by DOM class toggling (`.hidden`):
- `AUTH_GATE` (`#auth-gate`)
- `LOBBY` (`#app-shell`)
- `GAME_VIEWPORT` (`#game-viewport`)
- `ADMIN_MODAL` (`#admin-modal-overlay`)

## Supabase Tables

### `public.profiles`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid | PK, FK → auth.users |
| username | text unique | lowercase handle |
| player_pid | text | visual token e.g. `#48291` |
| is_banned | boolean | ban enforcement on login |
| xp | integer | accumulated XP |
| level | integer | `floor(xp/100) + 1` |

### `public.system_notices`
| Column | Type | Notes |
|--------|------|-------|
| id | uuid | PK |
| message | text | broadcast text (max 200 chars) |
| created_at | timestamptz | auto |

## Realtime Channels

| Channel | Type | Purpose |
|---------|------|---------|
| `nexplay-global-chat` | Broadcast | Live global chat messages |
| `nexplay-presence` | Presence | Online player list |
| `nexplay-notices` | Postgres Changes (INSERT on system_notices) | Push admin banners to all clients |
| `nexplay-profile-{userId}` | Postgres Changes (UPDATE on profiles) | Push ban events + XP sync |

## XP / Level System

- XP is stored on `profiles.xp`
- Level = `floor(xp / 100) + 1`
- Each level boundary at every 100 XP increment
- XP awarded server-side via `profiles` UPDATE (no trust on amount — capped to 500 in `app.js` message handler)
- Level-up triggers an animated toast notification

## postMessage Contract (Game → Hub)

Games send exactly one message type:
```js
window.parent.postMessage({
  type:   'NEXPLAY_AWARD_XP',  // required, exact string
  amount: 50,                  // integer, capped at 500 in hub
  reason: 'string',            // shown in viewport toast
}, '*');
```

## Admin Privileges

Username `admin` (exact, lowercase) unlocks:
- Global notice posting → inserts row into `system_notices` (RLS-enforced)
- Ban/Unban players → updates `profiles.is_banned` (RLS-enforced)
- Clear all notices → deletes from `system_notices`

## Adding a New Game

1. Create `mygame.html` as a self-contained file (inline styles + script)
2. At game completion, call `window.parent.postMessage({ type: 'NEXPLAY_AWARD_XP', amount: N, reason: '...' }, '*')`
3. Add an entry to the `GAMES` array in `assets/app.js`:
   ```js
   {
     slug:  'mygame',
     title: 'My Game',
     icon:  '🎮',
     desc:  'Short description.',
     xpReward: '+N XP',
     src:   'mygame.html',
     bannerBg: 'linear-gradient(135deg, #color1, #color2)',
   }
   ```

## Design System

CSS custom properties are defined in `:root` in `style.css`:
- Base: `--bg-base: #0c0c0e`, `--bg-surface: #141419`, `--border-soft: #22222b`
- Accents: `--accent-green: #4caf50` (online/active), `--accent-cyan: #00bcd4` (XP/levels), `--accent-orange: #ff9800` (admin/warnings)

## Security Notes

- Supabase anon key is intentionally public — Row Level Security policies enforce all data access
- Game iframes use `sandbox="allow-scripts allow-same-origin allow-forms"` 
- postMessage amount is capped server-side in hub (max 500 per message)
- Ban checking occurs on login via Supabase profile fetch; banned users are immediately signed out
- Admin RLS policies are double-enforced: app logic + database policy
