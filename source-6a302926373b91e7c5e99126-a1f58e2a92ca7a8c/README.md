# NexPlay — Multi-Game Portal Network

NexPlay is a premium dark-themed multiplayer game portal. Players sign in, earn XP by playing games, level up, and chat in real time with others on the platform. An admin account provides live broadcast controls and user moderation.

## Technologies

- **Vanilla HTML/CSS/JS** — Zero build step, pure browser code
- **Supabase** — Auth (email/password), Postgres database, Realtime Broadcast Channels, Postgres Change Streams
- **Netlify** — Static hosting with security headers
- **HTML5 `<iframe>`** — Game isolation: each game runs in a sandboxed iframe, communicates XP back to the hub via `postMessage`

## Games Included

| Game | File | XP Reward |
|------|------|-----------|
| Tic-Tac-Toe | `tictactoe.html` | +50 XP on win |
| Memory Match | `memory.html` | Up to +75 XP based on speed/moves |

## Setup

### 1. Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a free project
2. Open **SQL Editor** and paste the contents of `supabase-schema.sql`, then run it
3. In **Project Settings → API**, copy your **Project URL** and **anon public key**

### 2. Configure Credentials

Open `assets/nexplay.config.js` and replace the placeholder values:

```js
window.NEXPLAY_CONFIG = {
  supabaseUrl: 'https://YOUR_PROJECT.supabase.co',
  supabaseAnonKey: 'eyJ...',
};
```

### 3. (Optional) Create the Admin Account

Sign up with username `admin` — this unlocks the Admin Control Panel button in the header. The admin can post system-wide notices and ban/unban players.

### 4. Deploy or Run Locally

**Netlify CLI:**
```bash
npx netlify dev
```

**Any static server:**
```bash
npx serve .
```

## Project Structure

```
/
├── index.html              # Hub — auth gate + lobby + viewport shell
├── tictactoe.html          # Tic-Tac-Toe game (self-contained)
├── memory.html             # Memory Match game (self-contained)
├── assets/
│   ├── style.css           # Global dark theme
│   ├── app.js              # Main application logic
│   └── nexplay.config.js   # Supabase credentials (fill in)
├── supabase-schema.sql     # DB schema — run once in Supabase SQL Editor
└── netlify.toml            # Hosting config + security headers
```
