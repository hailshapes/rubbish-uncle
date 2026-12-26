# Rubbish Uncle

Rubbish Uncle is a local multiplayer drawing and guessing game.

One player draws on a shared iPad, a whiteboard, or their own phone. Everyone else joins from a phone or laptop on the same Wi-Fi and types guesses in the browser.

## What You Need

- Node.js 18 or newer
- npm
- One computer to host the game
- Phones or laptops for players
- Everyone on the same Wi-Fi network

## Run The Game

From this folder:

```bash
npm install
npm start
```

The terminal will print links like this:

```text
Local:   http://localhost:3000
LAN:     http://192.168.x.x:3000
```

Use the LAN link for other players. They should open it in a browser on the same Wi-Fi.

To try things out without using up real words, run `npm run test-game` instead. It uses the words in `test_words.json` and does not change `used_words.json`.

## How To Play

1. Start the server with `npm start`.
2. Open the local link on the host computer.
3. Share the LAN link with all players.
4. Each player enters a name and joins.
5. The first player becomes the admin.
6. The admin chooses rounds, timer, and player order.
7. The admin starts the game.
8. The drawer taps "I have the iPad" or "Draw on my phone", then has 15 seconds to pick a word before one is picked for them.
9. Other players type guesses in the browser.
10. The game scores correct guesses and moves to the next drawer.

The game needs at least 2 players.

## Drawing On A Phone

When the drawer picks "Draw on my phone", the drawing appears live on every player's own screen.

For a big screen as well, open `http://<LAN address>:3000/tv` in a browser on the TV or a computer connected to it. It shows the drawing, blanks, timer and scores. This is optional.

## Admin Controls

The admin can:

- Start the game
- Set the number of rounds
- Set the turn timer
- Change or shuffle player order
- Start a new game after the final scores
- Remove a player, in the lobby (✕ button) or during the game (gear button)
- Skip a turn during the game (gear button)

If the admin is disconnected for 45 seconds, another connected player becomes admin.

## If Players Cannot Connect

Try these checks:

- Make sure everyone is on the same Wi-Fi.
- Do not use guest Wi-Fi if it blocks devices from seeing each other.
- Use the exact LAN URL printed by the server.
- Make sure the host computer allows incoming connections for Node.js.
- If public Wi-Fi blocks the game, use a phone hotspot.

## Project Files

```text
server.js          Server, game state, scoring, and Socket.io events
words.json         Word bank
public/index.html  Browser UI
public/game.js     Client-side game logic
public/style.css   Styling
public/draw.js     Drawing code shared by the phone and TV pages
public/tv.html     TV page (with tv.js and tv.css)
public/logo.png    Game logo
```

`used_words.json` is created while the game runs. It remembers words that were already used, so they do not repeat too quickly. Delete it or set it to `[]` to reset used words.

## Notes For Agents

- Install dependencies with `npm install`.
- Run the app with `npm start`.
- The app listens on port `3000`.
- The server binds to `0.0.0.0`, so other devices on the LAN can connect.
- No environment variables are required.
- Do not commit `node_modules/` or `used_words.json`.

