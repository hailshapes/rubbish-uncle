# Rubbish Uncle

A LAN party drawing game inspired by Skribbl.io — but you draw on a **real whiteboard** and guess on your phones.

No drawing canvas in the app. One person draws on a whiteboard; everyone else joins from their browser on the same Wi‑Fi and types guesses.

## Quick start

```bash
npm install
npm start
```

The server prints two URLs:

- **Local (host):** `http://localhost:3000`
- **LAN (everyone else):** `http://<your-ip>:3000` — share this with players

Open the LAN URL on phones/laptops. Enter a name to join. The first player is the **admin** (⭐).

## Requirements

- Node.js 18+ (any recent LTS is fine)
- All players on the **same Wi‑Fi** (or phone hotspot)
- Host machine firewall must allow incoming connections on port **3000**

### If players cannot connect

1. Confirm everyone is on the same network (not guest Wi‑Fi vs main Wi‑Fi).
2. Use the exact LAN URL printed when the server starts.
3. On macOS: **System Settings → Network → Firewall** — allow Node.js incoming connections.
4. Many hotel/public networks block device-to-device traffic. Use a **phone hotspot** instead.

## How to play

1. **Join** — each player opens the LAN URL and enters a name.
2. **Lobby** — admin can reorder players, set rounds (1–10), and turn timer (30–180s).
3. **Start** — admin clicks **Start Game** (need at least 2 players).
4. **Draw turn** — current drawer picks easy / medium / hard / impossible; they draw on the whiteboard.
5. **Guess** — others type guesses; correct guesses are hidden from other players.
6. **Score** — points depend on difficulty, guess speed, and how many people get it. Drawer gets the most if everyone guesses; penalties if nobody does (except impossible).
7. **End** — after all rounds, admin can start a **New Game** back in the lobby.

## Admin controls (lobby)

| Setting | Range | Default |
|---------|-------|---------|
| Rounds | 1–10 | 3 |
| Turn timer | 30–180s | 80s |
| Player order | drag ▲▼ or shuffle | — |

## Project layout

```
rubbish-uncle/
├── server.js          # Game logic, Socket.io, scoring
├── words.json         # Word bank (easy / medium / hard / impossible)
├── used_words.json    # Auto-created; tracks words already played (persists across restarts)
├── package.json
└── public/
    ├── index.html
    ├── game.js        # Client UI
    ├── style.css
    └── logo.png
```

## Word bank

Words live in `words.json`. Difficulty is about **how hard it is to draw**, not how obscure the word is.

- **easy** — simple objects (cat, sun, house)
- **medium** — more detailed scenes/objects (roller coaster, pirate ship)
- **hard** — abstract concepts (anxiety, gravity)
- **impossible** — very hard to represent visually (cognitive dissonance, confirmation bias)

Used words are stored in `used_words.json` so repeats are avoided across games and server restarts. To reset the pool, delete `used_words.json` or set it to `[]`.

## For agents / automation

**Start server:**

```bash
cd /path/to/rubbish-uncle
npm install
npm start
```

**Stop server:** `Ctrl+C` in the terminal running the server.

**Port:** 3000 (hardcoded in `server.js`).

**No env vars or secrets required.**

**Stack:** Node.js, Express (static files), Socket.io (real-time).

**Typical flow:** host runs server → shares LAN URL → players join in browser → admin starts from lobby.

## License

MIT — use freely for parties and LAN games.
