const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 10000,
  pingTimeout: 30000,
});

app.get("/tv", (req, res) => res.sendFile(path.join(__dirname, "public", "tv.html")));
app.use(express.static(path.join(__dirname, "public")));

// Changes whenever the code does, so pages left open across an update reload themselves
const APP_VERSION = (() => {
  const hash = crypto.createHash("sha1").update(fs.readFileSync(__filename));
  const dir = path.join(__dirname, "public");
  for (const file of fs.readdirSync(dir).sort()) {
    if (/\.(html|js|css)$/.test(file)) hash.update(fs.readFileSync(path.join(dir, file)));
  }
  return hash.digest("hex");
})();

const WORDS_PATH = path.join(__dirname, "words.json");
const USED_WORDS_PATH = path.join(__dirname, "used_words.json");

const WORDS = JSON.parse(fs.readFileSync(WORDS_PATH, "utf-8"));

let persistedUsedWords = new Set();
try {
  const raw = JSON.parse(fs.readFileSync(USED_WORDS_PATH, "utf-8"));
  persistedUsedWords = new Set(Array.isArray(raw) ? raw : []);
} catch (e) {
  persistedUsedWords = new Set();
}

function saveUsedWords() {
  fs.writeFileSync(USED_WORDS_PATH, JSON.stringify([...persistedUsedWords], null, 2));
}

const RECONNECT_GRACE_MS = 45000;
const WORD_PICK_SECONDS = 15;
const MAX_DRAWING_VALUES = 200000; // x and y values per drawing

const game = {
  players: [],
  started: false,
  currentDrawerIndex: -1,
  currentWord: "",
  currentDifficulty: 0,
  roundNumber: 0,
  turnNumber: 0,
  timer: null,
  timeLeft: 0,
  guessedPlayers: new Set(),
  adminId: null,
  scores: {},
  wordChoices: [],
  waitingForWordChoice: false,
  waitingForIpad: false,
  pickTimer: null,
  pickTimeLeft: 0,
  nextTurnTimer: null,
  drawMode: null, // "ipad" or "phone", chosen by the drawer each turn
  strokes: [],
  drawingValues: 0,
  roundTime: 80,
  maxRounds: 3,
};

// Maps persistent playerId -> socket id, and tracks disconnect timers
const socketMap = {};
const disconnectTimers = {};

function fisherYatesShuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getOneRandom(difficulty) {
  const pool = WORDS[difficulty].filter((w) => !persistedUsedWords.has(w));
  if (pool.length === 0) {
    WORDS[difficulty].forEach((w) => persistedUsedWords.delete(w));
    saveUsedWords();
    return getOneRandom(difficulty);
  }
  return fisherYatesShuffle(pool)[0];
}

function getWordChoices() {
  return [
    { word: getOneRandom("easy"), difficulty: "easy", points: 1, mult: "1x" },
    { word: getOneRandom("medium"), difficulty: "medium", points: 2, mult: "1.5x" },
    { word: getOneRandom("hard"), difficulty: "hard", points: 3, mult: "2x" },
    { word: getOneRandom("impossible"), difficulty: "impossible", points: 4, mult: "3x" },
  ];
}

function getDrawer() {
  return game.players[game.currentDrawerIndex] || null;
}

const DIFFICULTY_MULT = { 1: 1, 2: 1.5, 3: 2, 4: 3 };
const FIRST_GUESS_BONUS = { 1: 50, 2: 100, 3: 150, 4: 250 };

function calculateGuessPoints(timeLeft, firstGuessTimeLeft) {
  if (firstGuessTimeLeft === null) {
    return 450;
  }
  const elapsed = firstGuessTimeLeft - timeLeft;
  const decay = Math.max(0, 1 - elapsed / game.roundTime);
  return Math.max(50, Math.round(450 * decay));
}

function isTurnActive() {
  return game.started && !!game.currentWord && !game._endingTurn;
}

function isTvConnected() {
  return (io.sockets.adapter.rooms.get("tv")?.size || 0) > 0;
}

// Checks one drawing step from the drawer's phone and adds it to the drawing.
// Returns the step to pass on to the TV, or null to ignore it.
function applyDrawStep(step) {
  if (!step || typeof step !== "object") return null;
  if (step.type === "undo") {
    const removed = game.strokes.pop();
    if (removed) game.drawingValues -= removed.points.length;
    return { type: "undo" };
  }
  if (step.type === "clear") {
    clearDrawing();
    return { type: "clear" };
  }

  const { points } = step;
  if (!Array.isArray(points) || points.length < 2 || points.length > 2000 || points.length % 2) return null;
  if (!points.every(Number.isFinite)) return null;
  if (game.drawingValues + points.length > MAX_DRAWING_VALUES) return null;
  const clean = points.map((n) => Math.max(0, Math.min(1000, Math.round(n))));

  if (step.type === "start") {
    const { color, size } = step;
    if (!Number.isInteger(color) || color < 0 || color > 7) return null;
    if (!Number.isInteger(size) || size < 0 || size > 2) return null;
    game.strokes.push({ color, size, points: clean });
    game.drawingValues += clean.length;
    return { type: "start", color, size, points: clean };
  }
  if (step.type === "points" && game.strokes.length > 0) {
    const stroke = game.strokes[game.strokes.length - 1];
    for (const n of clean) stroke.points.push(n);
    game.drawingValues += clean.length;
    return { type: "points", points: clean };
  }
  return null;
}

function clearDrawing() {
  game.strokes = [];
  game.drawingValues = 0;
}

function broadcastState() {
  const drawer = getDrawer();
  io.emit("gameState", {
    players: game.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: game.scores[p.id] || 0,
      isAdmin: p.id === game.adminId,
      connected: isConnected(p.id),
      isDrawing: drawer && p.id === drawer.id,
      hasGuessed: game.guessedPlayers.has(p.id),
    })),
    started: game.started,
    timeLeft: game.timeLeft,
    roundNumber: game.roundNumber,
    maxRounds: game.maxRounds,
    roundTime: game.roundTime,
    currentDrawer: drawer ? { id: drawer.id, name: drawer.name } : null,
    waitingForWordChoice: game.waitingForWordChoice,
    waitingForIpad: game.waitingForIpad,
    pickTimeLeft: game.pickTimeLeft,
    drawMode: game.drawMode,
    turnActive: isTurnActive(),
    tvConnected: isTvConnected(),
  });
}

function resetWordPick() {
  clearInterval(game.pickTimer);
  game.pickTimer = null;
  game.pickTimeLeft = 0;
  game.waitingForIpad = false;
  game.waitingForWordChoice = false;
}

function startTurn() {
  resetWordPick();
  game.timeLeft = game.roundTime;
  game.drawMode = null;
  clearDrawing();
  io.to("tv").emit("drawing", game.strokes);
  game._endingTurn = false;
  game.guessedPlayers.clear();
  game.reactedPlayers = new Set();
  game.firstGuessTimeLeft = null;
  game.scoresAtTurnStart = {};
  game.players.forEach((p) => {
    game.scoresAtTurnStart[p.id] = game.scores[p.id] || 0;
  });
  game.wordChoices = getWordChoices();
  game.waitingForIpad = true;
  game.currentWord = "";
  game.currentDifficulty = 0;

  const drawer = getDrawer();
  broadcastState();

  io.emit("systemMessage", isTvConnected() ? `Waiting on ${drawer.name}` : `Waiting on iPad: pass it to ${drawer.name}`);
}

// The drawer is ready: reveal the words and give them a limited time to pick
function startWordPick() {
  const drawer = getDrawer();
  game.waitingForIpad = false;
  game.waitingForWordChoice = true;
  game.pickTimeLeft = WORD_PICK_SECONDS;

  emitToPlayer(drawer.id, "chooseWord", game.wordChoices);
  broadcastState();
  io.emit("systemMessage", `${drawer.name} is choosing a word...`);

  game.pickTimer = setInterval(() => {
    game.pickTimeLeft--;
    if (game.pickTimeLeft > 0) {
      io.emit("pickTimerUpdate", game.pickTimeLeft);
      return;
    }
    const choice = game.wordChoices[Math.floor(Math.random() * game.wordChoices.length)];
    emitToPlayer(drawer.id, "systemMessage", `Time's up! Your word is: ${choice.word}`);
    chooseWord(choice, `${drawer.name} ran out of time and got a random word!`);
  }, 1000);
}

function chooseWord(choice, message) {
  resetWordPick();
  game.currentWord = choice.word.toLowerCase();
  game.currentDifficulty = choice.points;
  persistedUsedWords.add(game.currentWord);
  saveUsedWords();
  beginRoundTimer();
  io.emit("systemMessage", message);
}

function getWordHint() {
  return game.currentWord
    .split(" ")
    .map((w) => w.split("").map(() => "_").join(" ") + ` (${w.length})`)
    .join("  /  ");
}

function sendWordInfo(playerId, restored = false) {
  const drawer = getDrawer();
  const isDrawer = !!drawer && playerId === drawer.id;
  emitToPlayer(playerId, "wordInfo", { word: isDrawer ? game.currentWord : getWordHint(), isDrawer, restored });
  if (isDrawer && game.drawMode === "phone") emitToPlayer(playerId, "drawing", game.strokes);
}

function beginRoundTimer() {
  game.timeLeft = game.roundTime;

  game.players.forEach((p) => sendWordInfo(p.id));
  io.to("tv").emit("tvWord", getWordHint());

  broadcastState();

  game.timer = setInterval(() => {
    game.timeLeft--;

    io.emit("timerUpdate", game.timeLeft);

    if (game.timeLeft <= 0) {
      endTurn();
    }
  }, 1000);
}

function endTurn() {
  if (game._endingTurn) return;
  game._endingTurn = true;
  clearInterval(game.timer);

  const drawer = getDrawer();
  const numGuessers = game.players.length - 1;
  const numGuessed = game.guessedPlayers.size;

  if (drawer && numGuessed > 0) {
    const guessPct = numGuessed / numGuessers;
    const diff = game.currentDifficulty || 1;
    const drawerMax = { 1: 600, 2: 975, 3: 1450, 4: 2100 }[diff] || 600;
    const curve = { 1: 0.8, 2: 1.2, 3: 1.6, 4: 1.8 }[diff] || 0.8;
    const drawerPoints = Math.round(drawerMax * Math.pow(guessPct, curve));
    game.scores[drawer.id] = (game.scores[drawer.id] || 0) + drawerPoints;
  } else if (drawer && numGuessed === 0) {
    const penalty = { 1: -150, 2: -100, 3: -50, 4: 0 }[game.currentDifficulty] ?? -150;
    game.scores[drawer.id] = (game.scores[drawer.id] || 0) + penalty;
  }

  const sortedScores = game.players
    .map((p) => {
      const score = game.scores[p.id] || 0;
      const prev = (game.scoresAtTurnStart && game.scoresAtTurnStart[p.id]) || 0;
      return { name: p.name, score, gained: score - prev };
    })
    .sort((a, b) => b.score - a.score);

  const diffName = { 1: "easy", 2: "medium", 3: "hard", 4: "impossible" }[game.currentDifficulty] || "easy";

  let nextDrawerIdx = game.currentDrawerIndex + 1;
  let isGameOver = false;
  if (nextDrawerIdx >= game.players.length) {
    nextDrawerIdx = 0;
    if (game.roundNumber + 1 > game.maxRounds) {
      isGameOver = true;
    }
  }
  const nextDrawerName = isGameOver ? null : (game.players[nextDrawerIdx] ? game.players[nextDrawerIdx].name : null);

  io.emit("turnEnd", {
    word: game.currentWord,
    difficulty: diffName,
    drawerName: drawer ? drawer.name : "Unknown",
    nextDrawerName,
    nobodyGuessed: numGuessed === 0,
    roundNumber: game.roundNumber,
    maxRounds: game.maxRounds,
    scores: sortedScores,
  });

  broadcastState();

  scheduleNextTurn(5000);
}

function scheduleNextTurn(delay) {
  clearTimeout(game.nextTurnTimer);
  game.nextTurnTimer = setTimeout(nextTurn, delay);
}

// Abandon the current turn without drawer points or penalties
function skipTurn(message) {
  clearInterval(game.timer);
  resetWordPick();
  game._endingTurn = true;
  game.currentWord = "";
  io.emit("turnSkipped");
  io.emit("systemMessage", message);
  scheduleNextTurn(1500);
}

function nextTurn() {
  game.currentDrawerIndex++;
  game.turnNumber++;

  if (game.currentDrawerIndex >= game.players.length) {
    game.currentDrawerIndex = 0;
    game.roundNumber++;

    if (game.roundNumber > game.maxRounds) {
      endGame();
      return;
    }

    io.emit("systemMessage", `--- Round ${game.roundNumber} of ${game.maxRounds} ---`);
  }

  startTurn();
}

function endGame() {
  game.started = false;
  clearInterval(game.timer);
  clearTimeout(game.nextTurnTimer);
  resetWordPick();

  const sorted = game.players
    .map((p) => ({ name: p.name, score: game.scores[p.id] || 0 }))
    .sort((a, b) => b.score - a.score);

  io.emit("gameOver", sorted);
  io.emit("systemMessage", "Game over! The admin can start a new game.");

  game.currentDrawerIndex = -1;
  game.currentWord = "";
  game.currentDifficulty = 0;
  game.roundNumber = 0;
  game.turnNumber = 0;
  game.guessedPlayers.clear();
  game.wordChoices = [];
}

function getSocketId(playerId) {
  return socketMap[playerId];
}

function emitToPlayer(playerId, event, data) {
  const sid = getSocketId(playerId);
  if (sid) io.to(sid).emit(event, data);
}

function isConnected(playerId) {
  return io.sockets.sockets.has(socketMap[playerId]);
}

function makeAdmin(player) {
  game.adminId = player.id;
  io.emit("systemMessage", `${player.name} is now the admin.`);
  emitToPlayer(player.id, "becameAdmin");
}

function removePlayer(playerId) {
  const wasDrawer = game.started && getDrawer()?.id === playerId;
  const idx = game.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return;

  const player = game.players[idx];
  io.emit("systemMessage", `${player.name} left the game.`);

  game.players.splice(idx, 1);
  delete game.scores[playerId];
  game.guessedPlayers.delete(playerId);
  delete socketMap[playerId];
  clearTimeout(disconnectTimers[playerId]);
  delete disconnectTimers[playerId];

  if (game.started) {
    if (game.players.length < 2) {
      io.emit("systemMessage", "Not enough players. Game ended.");
      endGame();
      broadcastState();
      return;
    }

    // Keep pointing at the same drawer, or just before the next one if the drawer left
    if (idx <= game.currentDrawerIndex) game.currentDrawerIndex--;

    if (wasDrawer && !game._endingTurn) {
      skipTurn("Drawer left! Skipping turn...");
    } else if (
      game.currentWord &&
      !game._endingTurn &&
      game.guessedPlayers.size >= game.players.length - 1
    ) {
      io.emit("systemMessage", "Everyone guessed the word!");
      endTurn();
    }
  }

  broadcastState();
}

function reconnectPlayer(socket, existing, playerId, name) {
  if (disconnectTimers[playerId]) {
    clearTimeout(disconnectTimers[playerId]);
    delete disconnectTimers[playerId];
  }
  socketMap[playerId] = socket.id;
  existing.name = name;

  socket.emit("joined", {
    id: playerId,
    name: existing.name,
    isAdmin: playerId === game.adminId,
    reconnected: true,
    gameActive: game.started,
  });

  io.emit("systemMessage", `${existing.name} reconnected!`);
  broadcastState();

  sendTurnInProgress(playerId);
}

// Catch up a player who joined or refreshed partway through a turn
function sendTurnInProgress(playerId) {
  const drawer = getDrawer();
  if (!game.started || !drawer) return;
  if (game.waitingForWordChoice && drawer.id === playerId) {
    emitToPlayer(playerId, "chooseWord", game.wordChoices);
  } else if (game.currentWord && !game._endingTurn) {
    sendWordInfo(playerId, true);
  }
}

io.on("connection", (socket) => {
  console.log(`Connected: ${socket.id}`);
  socket.emit("version", APP_VERSION);

  socket.on("watchTv", () => {
    socket.join("tv");
    socket.emit("tvInfo", { url: `http://${getLanIP()}:${PORT}` });
    socket.emit("drawing", game.strokes);
    if (isTurnActive()) socket.emit("tvWord", getWordHint());
    broadcastState();
    socket.on("disconnect", broadcastState);
  });

  socket.on("draw", (step) => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    const drawer = getDrawer();
    if (!drawer || playerId !== drawer.id) return;
    if (game.drawMode !== "phone" || !isTurnActive()) return;
    const applied = applyDrawStep(step);
    if (applied) io.to("tv").emit("draw", applied);
  });

  // A refreshed page rejoins without the login screen, if the player is still in the game
  socket.on("resume", (playerId) => {
    const existing = game.players.find((p) => p.id === playerId);
    if (existing) reconnectPlayer(socket, existing, existing.id, existing.name);
  });

  socket.on("removePlayer", (targetId) => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId || targetId === playerId) return;
    if (!game.players.some((p) => p.id === targetId)) return;
    emitToPlayer(targetId, "removed");
    removePlayer(targetId);
  });

  socket.on("skipTurn", () => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (!game.started || game._endingTurn) return;
    skipTurn("The admin skipped this turn.");
  });

  socket.on("joinGame", (data) => {
    let name, playerId;
    if (typeof data === "object" && data.name) {
      name = data.name.trim().substring(0, 20);
      playerId = data.playerId;
    } else {
      name = String(data).trim().substring(0, 20);
      playerId = null;
    }
    if (!name) return;

    // Try reconnecting by persistent ID first
    if (playerId) {
      const existing = game.players.find((p) => p.id === playerId);
      if (existing) {
        reconnectPlayer(socket, existing, playerId, name);
        return;
      }
    }

    // Fallback: match by exact name (handles full disconnect + rejoin from login screen)
    const nameMatch = game.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (nameMatch) {
      reconnectPlayer(socket, nameMatch, nameMatch.id, name);
      return;
    }

    // New player
    if (!playerId) {
      playerId = "p_" + Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
    }

    const alreadyIn = game.players.find((p) => p.id === playerId);
    if (alreadyIn) return;

    game.players.push({ id: playerId, name });
    game.scores[playerId] = 0;
    socketMap[playerId] = socket.id;

    if (!game.adminId) {
      game.adminId = playerId;
    }

    socket.emit("joined", {
      id: playerId,
      name,
      isAdmin: playerId === game.adminId,
    });

    io.emit("systemMessage", `${name} joined the game!`);
    broadcastState();
    sendTurnInProgress(playerId);
  });

  socket.on("rerollWords", () => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (!game.waitingForWordChoice) return;

    game.wordChoices = getWordChoices();
    const drawer = getDrawer();
    if (drawer) {
      emitToPlayer(drawer.id, "chooseWord", game.wordChoices);
    }
    io.emit("systemMessage", "Words have been rerolled!");
  });

  socket.on("reorderPlayers", (newOrder) => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (game.started) return;
    if (!Array.isArray(newOrder)) return;

    const reordered = [];
    for (const id of newOrder) {
      const p = game.players.find((pl) => pl.id === id);
      if (p) reordered.push(p);
    }
    if (reordered.length === game.players.length) {
      game.players = reordered;
      broadcastState();
    }
  });

  socket.on("shufflePlayers", () => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (game.started) return;

    game.players = fisherYatesShuffle(game.players);
    broadcastState();
    io.emit("systemMessage", "Player order shuffled!");
  });

  socket.on("updateSettings", (settings) => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (game.started) return;

    if (settings.maxRounds != null) {
      game.maxRounds = Math.max(1, Math.min(10, Math.round(settings.maxRounds)));
    }
    if (settings.roundTime != null) {
      game.roundTime = Math.max(30, Math.min(180, Math.round(settings.roundTime)));
    }
    broadcastState();
  });

  socket.on("newGame", () => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (game.started) return;

    game.scores = {};
    game.players.forEach((p) => (game.scores[p.id] = 0));
    game.currentDrawerIndex = -1;
    game.currentWord = "";
    game.currentDifficulty = 0;
    game.roundNumber = 0;
    game.turnNumber = 0;
    game.guessedPlayers.clear();
    game.wordChoices = [];
    resetWordPick();

    io.emit("backToLobby");
    broadcastState();
  });

  socket.on("startGame", () => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (playerId !== game.adminId) return;
    if (game.started) return;
    if (game.players.length < 2) {
      socket.emit("systemMessage", "Need at least 2 players to start.");
      return;
    }

    game.started = true;
    game.roundNumber = 1;
    game.turnNumber = 0;
    game.currentDrawerIndex = 0;
    game.scores = {};
    game.players.forEach((p) => (game.scores[p.id] = 0));

    io.emit("systemMessage", `Game started! Round 1 of ${game.maxRounds}`);
    startTurn();
  });

  socket.on("drawerReady", (mode) => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    const drawer = getDrawer();
    if (!drawer || playerId !== drawer.id) return;
    if (!game.started || !game.waitingForIpad) return;
    if (mode !== "ipad" && mode !== "phone") return;
    if (mode === "phone" && !isTvConnected()) return;
    game.drawMode = mode;
    startWordPick();
  });

  socket.on("wordChosen", (chosenWord) => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    const drawer = getDrawer();
    if (!drawer || playerId !== drawer.id) return;
    if (!game.waitingForWordChoice) return;

    const choice = game.wordChoices.find((c) => c.word === chosenWord);
    if (!choice) return;

    chooseWord(choice, `${drawer.name} has chosen a word!`);
  });

  socket.on("react", (type) => {
    if (type !== "like" && type !== "dislike") return;
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    const player = game.players.find((p) => p.id === playerId);
    if (!player) return;
    const drawer = getDrawer();
    if (drawer && playerId === drawer.id) return;
    if (!game.reactedPlayers) game.reactedPlayers = new Set();
    if (game.reactedPlayers.has(playerId)) return;
    game.reactedPlayers.add(playerId);
    const emoji = type === "like" ? "👍" : "👎";
    io.emit("reaction", { name: player.name, type, emoji });
  });

  socket.on("guess", (text) => {
    const trimmed = text.trim();
    if (!trimmed || !game.started || !game.currentWord) return;

    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    const player = game.players.find((p) => p.id === playerId);
    if (!player) return;

    const drawer = getDrawer();
    if (drawer && playerId === drawer.id) return;
    if (game.guessedPlayers.has(playerId)) return;

    const isCorrect =
      trimmed.toLowerCase() === game.currentWord.toLowerCase();

    if (isCorrect) {
      const isFirst = game.guessedPlayers.size === 0;
      game.guessedPlayers.add(playerId);
      if (isFirst) {
        game.firstGuessTimeLeft = game.timeLeft;
      }
      const numGuessers = game.players.length - 1;
      const mult = DIFFICULTY_MULT[game.currentDifficulty] || 1;
      const base = isFirst ? 450 : calculateGuessPoints(game.timeLeft, game.firstGuessTimeLeft);
      const bonus = isFirst ? (FIRST_GUESS_BONUS[game.currentDifficulty] || 0) : 0;
      const points = Math.round(base * mult) + bonus;
      game.scores[playerId] = (game.scores[playerId] || 0) + points;

      socket.emit("correctGuess", {});
      socket.broadcast.emit("systemMessage", `${player.name} guessed the word!`);

      broadcastState();

      if (game.guessedPlayers.size >= numGuessers) {
        io.emit("systemMessage", "Everyone guessed the word!");
        endTurn();
      }
    } else {
      const closeness = getCloseness(trimmed.toLowerCase(), game.currentWord.toLowerCase());
      if (closeness) {
        socket.emit("closeGuess", trimmed);
      } else {
        io.emit("chatMessage", { name: player.name, text: trimmed });
      }
    }
  });

  socket.on("disconnect", () => {
    const playerId = Object.keys(socketMap).find((k) => socketMap[k] === socket.id);
    if (!playerId) return;

    const player = game.players.find((p) => p.id === playerId);
    if (!player) return;

    console.log(`Disconnected: ${player.name} (${playerId}), keeping in game.`);
    broadcastState();

    // Only the admin can skip or remove people, so don't leave the game without one
    clearTimeout(disconnectTimers[playerId]);
    disconnectTimers[playerId] = setTimeout(() => {
      delete disconnectTimers[playerId];
      if (game.adminId !== playerId || isConnected(playerId)) return;
      const next = game.players.find((p) => isConnected(p.id));
      if (!next) return;
      makeAdmin(next);
      broadcastState();
    }, RECONNECT_GRACE_MS);
  });
});

function getCloseness(guess, answer) {
  if (guess.length < 2 || answer.length < 2) return false;

  // Levenshtein within 2 edits
  const dist = levenshtein(guess, answer);
  if (dist <= 2 && dist > 0) return true;

  // One word contains the other (catches break/breaking/breaked)
  if (guess.length >= 3 && answer.length >= 3) {
    if (guess.includes(answer) || answer.includes(guess)) return true;
  }

  // Share the same root (first 60%+ of letters match)
  const minLen = Math.min(guess.length, answer.length);
  const checkLen = Math.max(3, Math.floor(minLen * 0.6));
  if (guess.substring(0, checkLen) === answer.substring(0, checkLen) && minLen >= 3) return true;

  return false;
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0)
      );
    }
  }
  return dp[a.length][b.length];
}

function getLanIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "localhost";
}

const PORT = 3000;
server.listen(PORT, "0.0.0.0", () => {
  const ip = getLanIP();
  console.log(`\n  Rubbish Uncle Game Server`);
  console.log(`  ========================`);
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  LAN:     http://${ip}:${PORT}`);
  console.log(`  TV:      http://${ip}:${PORT}/tv  (shows drawings made on a phone)`);
  console.log(`\n  Share the LAN URL with players on your network!\n`);
});
