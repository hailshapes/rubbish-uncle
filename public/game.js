const socket = io({
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
  timeout: 10000,
});

const AVATAR_COLORS = [
  "#7c3aed", "#2563eb", "#059669", "#d97706", "#dc2626",
  "#db2777", "#7c2d12", "#4f46e5", "#0891b2", "#65a30d",
];

let myId = null;
let myName = null;
let isAdmin = false;
let gameActive = false;

// Sound effects using Web Audio API
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playTone(freq, duration, type = "sine", vol = 0.15) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = vol;
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playWarningTick() {
  playTone(600, 0.1, "square", 0.08);
}

function playDangerTick() {
  playTone(900, 0.08, "square", 0.12);
}

// Loud beep for the last 5 seconds of any timer; the final one is higher and longer
function playCountdownBeep(secondsLeft) {
  const last = secondsLeft === 1;
  playTone(last ? 1320 : 990, last ? 0.5 : 0.25, "square", 0.35);
}

function playCorrectGuess() {
  playTone(523, 0.12, "sine", 0.15);
  setTimeout(() => playTone(659, 0.12, "sine", 0.15), 100);
  setTimeout(() => playTone(784, 0.15, "sine", 0.15), 200);
}

function playAllGuessed() {
  playTone(523, 0.1, "sine", 0.18);
  setTimeout(() => playTone(659, 0.1, "sine", 0.18), 80);
  setTimeout(() => playTone(784, 0.1, "sine", 0.18), 160);
  setTimeout(() => playTone(1047, 0.25, "sine", 0.18), 240);
}

function playTurnEnd() {
  playTone(440, 0.15, "triangle", 0.12);
  setTimeout(() => playTone(330, 0.2, "triangle", 0.12), 120);
}

function playRoundStart() {
  playTone(440, 0.08, "square", 0.1);
  setTimeout(() => playTone(554, 0.08, "square", 0.1), 100);
  setTimeout(() => playTone(659, 0.12, "square", 0.12), 200);
}

function playGameOver() {
  playTone(784, 0.15, "sine", 0.18);
  setTimeout(() => playTone(659, 0.15, "sine", 0.18), 150);
  setTimeout(() => playTone(523, 0.15, "sine", 0.18), 300);
  setTimeout(() => playTone(392, 0.3, "sine", 0.18), 450);
}

function playLike() {
  playTone(523, 0.08, "sine", 0.12);
  setTimeout(() => playTone(659, 0.1, "sine", 0.12), 80);
}

function playDislike() {
  playTone(300, 0.12, "sawtooth", 0.08);
  setTimeout(() => playTone(200, 0.15, "sawtooth", 0.08), 100);
}

function resumeAudio() {
  if (audioCtx.state !== "running") audioCtx.resume();
}

// Phones keep sound off until a tap, and can suspend it again in the background
["touchend", "click"].forEach((type) => document.addEventListener(type, resumeAudio));

const $ = (sel) => document.querySelector(sel);

const joinScreen = $("#joinScreen");
const lobbyScreen = $("#lobbyScreen");
const gameScreen = $("#gameScreen");
const nameInput = $("#nameInput");
const joinBtn = $("#joinBtn");
const startBtn = $("#startBtn");
const lobbyPlayers = $("#lobbyPlayers");
const lobbyHint = $("#lobbyHint");
const roundNum = $("#roundNum");
const maxRounds = $("#maxRounds");
const timerBar = $("#timerBar");
const timerText = $("#timerText");
const wordDisplay = $("#wordDisplay");
const scoreboard = $("#scoreboard");
const mobileScoreboard = $("#mobileScoreboard");
const chatMessages = $("#chatMessages");
const guessInput = $("#guessInput");
const guessBtn = $("#guessBtn");
const wordChoiceOverlay = $("#wordChoiceOverlay");
const wordChoices = $("#wordChoices");
const turnEndOverlay = $("#turnEndOverlay");
const revealedWord = $("#revealedWord");
const gameOverOverlay = $("#gameOverOverlay");
const finalScores = $("#finalScores");
const likeBtn = $("#likeBtn");
const dislikeBtn = $("#dislikeBtn");
const newGameBtn = $("#newGameBtn");
const ipadOverlay = $("#ipadOverlay");
const ipadReadyBtn = $("#ipadReadyBtn");
const turnEndIpad = $("#turnEndIpad");
const turnEndIpadBtn = $("#turnEndIpadBtn");
const pickCountdown = $("#pickCountdown");
const turnEndStatus = $("#turnEndStatus");
let iAmDrawer = false;
let showingPickStatus = false;
let turnLength = 80;
let pageVersion = null;
const manageBtn = $("#manageBtn");
const manageOverlay = $("#manageOverlay");
const managePlayers = $("#managePlayers");

function showScreen(screen) {
  [joinScreen, lobbyScreen, gameScreen].forEach((s) =>
    s.classList.remove("active")
  );
  screen.classList.add("active");
}

function scrollChat() {
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function addChatMsg(html, cls = "") {
  const div = document.createElement("div");
  div.className = `chat-msg ${cls}`;
  div.innerHTML = html;
  chatMessages.appendChild(div);
  scrollChat();
}

function avatarColor(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = id.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

// JOIN
joinBtn.addEventListener("click", () => {
  resumeAudio();
  const name = nameInput.value.trim();
  if (!name) return;
  myName = name;
  const savedId = localStorage.getItem("scriblioPlayerId");
  socket.emit("joinGame", { name, playerId: savedId });
});

nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinBtn.click();
});

socket.on("joined", (data) => {
  myId = data.id;
  isAdmin = data.isAdmin;
  localStorage.setItem("scriblioPlayerId", data.id);
  localStorage.setItem("scriblioPlayerName", data.name || myName);

  if (data.reconnected && data.gameActive) {
    gameActive = true;
    showScreen(gameScreen);
  } else if (data.reconnected) {
    showScreen(lobbyScreen);
  } else {
    showScreen(lobbyScreen);
  }

  if (isAdmin) {
    startBtn.classList.remove("hidden");
    lobbyHint.classList.add("hidden");
  }
});

socket.on("version", (version) => {
  if (pageVersion && pageVersion !== version) location.reload();
  pageVersion = version;
});

// Auto-reconnect when socket reconnects
socket.on("connect", () => {
  const savedId = localStorage.getItem("scriblioPlayerId");
  const savedName = localStorage.getItem("scriblioPlayerName");
  if (savedId && savedName && myId) {
    socket.emit("joinGame", { name: savedName, playerId: savedId });
  } else if (savedId) {
    socket.emit("resume", savedId);
  }
});

// Force reconnect when tab/app becomes visible again
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && myId) {
    if (!socket.connected) {
      socket.connect();
    } else {
      const savedId = localStorage.getItem("scriblioPlayerId");
      const savedName = localStorage.getItem("scriblioPlayerName");
      if (savedId && savedName) {
        socket.emit("joinGame", { name: savedName, playerId: savedId });
      }
    }
  }
});

socket.on("becameAdmin", () => {
  isAdmin = true;
  if (!gameActive) {
    startBtn.classList.remove("hidden");
    lobbyHint.classList.add("hidden");
  }
  newGameBtn.classList.remove("hidden");
});

// START
startBtn.addEventListener("click", () => {
  socket.emit("startGame");
});

document.getElementById("shuffleBtn").addEventListener("click", () => {
  socket.emit("shufflePlayers");
});


let currentRounds = 3;
let currentTimer = 80;

document.querySelectorAll(".setting-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.target;
    const dir = parseInt(btn.dataset.dir);
    if (target === "roundsSetting") {
      currentRounds = Math.max(1, Math.min(10, currentRounds + dir));
      document.getElementById("roundsSetting").textContent = currentRounds;
      socket.emit("updateSettings", { maxRounds: currentRounds });
    } else if (target === "timerSetting") {
      currentTimer = Math.max(30, Math.min(180, currentTimer + dir));
      document.getElementById("timerSetting").textContent = currentTimer + "s";
      socket.emit("updateSettings", { roundTime: currentTimer });
    }
  });
});

newGameBtn.addEventListener("click", () => {
  socket.emit("newGame");
});

let hasReacted = false;

likeBtn.addEventListener("click", () => {
  if (hasReacted) return;
  hasReacted = true;
  socket.emit("react", "like");
  likeBtn.disabled = true;
  dislikeBtn.disabled = true;
});

dislikeBtn.addEventListener("click", () => {
  if (hasReacted) return;
  hasReacted = true;
  socket.emit("react", "dislike");
  likeBtn.disabled = true;
  dislikeBtn.disabled = true;
});

socket.on("reaction", (data) => {
  addChatMsg(`${esc(data.name)} ${data.emoji}`, "reaction");
  if (data.type === "like") playLike();
  else playDislike();
});

// GAME STATE
socket.on("gameState", (state) => {
  if (state.started && !gameActive) {
    gameActive = true;
    showScreen(gameScreen);
    gameOverOverlay.classList.add("hidden");
    turnEndOverlay.classList.add("hidden");
    chatMessages.innerHTML = "";
  }

  if (!state.started && gameActive) {
    gameActive = false;
  }

  turnLength = state.roundTime;
  renderTimer(state.timeLeft);
  updateAdmin(state);

  roundNum.textContent = state.roundNumber;
  maxRounds.textContent = state.maxRounds;

  // Scoreboard (desktop)
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  scoreboard.innerHTML = sorted
    .map((p, i) => {
      const color = avatarColor(p.id);
      const initial = p.name.charAt(0).toUpperCase();
      let cls = "";
      if (p.isDrawing) cls = "drawing";
      else if (p.hasGuessed) cls = "guessed";
      const label = p.isDrawing
        ? "Drawing"
        : p.hasGuessed
          ? "Guessed!"
          : "";
      return `
      <div class="score-entry ${cls}">
        <span class="score-rank">#${i + 1}</span>
        <div class="score-avatar" style="background:${color}">${initial}</div>
        <div class="score-info">
          <div class="score-name">${esc(p.name)}${p.isAdmin ? " ⭐" : ""}</div>
          ${label ? `<div class="score-label">${label}</div>` : ""}
        </div>
        <span class="score-points">${p.score}</span>
      </div>`;
    })
    .join("");

  // Mobile scoreboard (horizontal chips)
  mobileScoreboard.innerHTML = sorted
    .map((p) => {
      const color = avatarColor(p.id);
      const initial = p.name.charAt(0).toUpperCase();
      let cls = "";
      if (p.isDrawing) cls = "drawing";
      else if (p.hasGuessed) cls = "guessed";
      return `
      <div class="mobile-score-chip ${cls}">
        <div class="chip-avatar" style="background:${color}">${initial}</div>
        <span class="chip-name">${esc(p.name)}</span>
        <span class="chip-pts">${p.score}</span>
      </div>`;
    })
    .join("");

  // Lobby
  if (!state.started) {
    lobbyPlayers.innerHTML = state.players
      .map(
        (p, i) => {
          const adminControls = isAdmin
            ? `<span class="lobby-arrows">
                <button class="arrow-btn" data-dir="up" data-idx="${i}" ${i === 0 ? "disabled" : ""}>▲</button>
                <button class="arrow-btn" data-dir="down" data-idx="${i}" ${i === state.players.length - 1 ? "disabled" : ""}>▼</button>
                ${p.id === myId ? "" : `<button class="lobby-remove" data-id="${esc(p.id)}" title="Remove player">✕</button>`}
              </span>`
            : "";
          return `<div class="lobby-player-row ${p.isAdmin ? "admin" : ""}">
            <span class="lobby-order">${i + 1}.</span>
            <span class="lobby-name">${esc(p.name)}${p.isAdmin ? " ⭐" : ""}${p.connected ? "" : ` <span class="offline">offline</span>`}</span>
            ${adminControls}
          </div>`;
        }
      )
      .join("");

    if (isAdmin) {
      lobbyPlayers.querySelectorAll(".arrow-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          const idx = parseInt(btn.dataset.idx);
          const dir = btn.dataset.dir;
          const newOrder = state.players.map((p) => p.id);
          if (dir === "up" && idx > 0) {
            [newOrder[idx], newOrder[idx - 1]] = [newOrder[idx - 1], newOrder[idx]];
          } else if (dir === "down" && idx < newOrder.length - 1) {
            [newOrder[idx], newOrder[idx + 1]] = [newOrder[idx + 1], newOrder[idx]];
          }
          socket.emit("reorderPlayers", newOrder);
        });
      });
    }

    const reorderHint = document.getElementById("reorderHint");
    const shuffleBtn = document.getElementById("shuffleBtn");
    const gameSettings = document.getElementById("gameSettings");
    if (isAdmin && state.players.length > 1) {
      reorderHint.classList.remove("hidden");
      shuffleBtn.classList.remove("hidden");
      gameSettings.classList.remove("hidden");
    } else {
      reorderHint.classList.add("hidden");
      shuffleBtn.classList.add("hidden");
      gameSettings.classList.add("hidden");
    }

    if (state.maxRounds) {
      currentRounds = state.maxRounds;
      document.getElementById("roundsSetting").textContent = currentRounds;
    }
    if (state.roundTime) {
      currentTimer = state.roundTime;
      document.getElementById("timerSetting").textContent = currentTimer + "s";
    }
  }

  updatePickPhase(state);

  // Guess input state
  if (state.currentDrawer && state.currentDrawer.id === myId) {
    guessInput.disabled = true;
    guessInput.placeholder = "You are drawing!";
    guessBtn.disabled = true;
  } else {
    const me = state.players.find((p) => p.id === myId);
    if (me && me.hasGuessed) {
      guessInput.disabled = true;
      guessInput.placeholder = "You guessed it!";
      guessBtn.disabled = true;
    } else {
      guessInput.disabled = false;
      guessInput.placeholder = "Type your guess...";
      guessBtn.disabled = false;
    }
  }
});

// ADMIN: skip a turn or remove a player
function updateAdmin(state) {
  const me = state.players.find((p) => p.id === myId);
  isAdmin = !!me && me.isAdmin;
  startBtn.classList.toggle("hidden", !isAdmin);
  lobbyHint.classList.toggle("hidden", isAdmin);
  if (!isAdmin) newGameBtn.classList.add("hidden");
  manageBtn.classList.toggle("hidden", !isAdmin || !state.started);
  if (!isAdmin || !state.started) manageOverlay.classList.add("hidden");

  managePlayers.innerHTML = state.players
    .filter((p) => p.id !== myId)
    .map(
      (p) => `<div class="manage-row">
        <span class="manage-name">${esc(p.name)}${p.connected ? "" : ` <span class="offline">offline</span>`}</span>
        <button data-id="${esc(p.id)}">Remove</button>
      </div>`
    )
    .join("");
}

manageBtn.addEventListener("click", () => manageOverlay.classList.remove("hidden"));
$("#manageCloseBtn").addEventListener("click", () => manageOverlay.classList.add("hidden"));
$("#skipTurnBtn").addEventListener("click", () => {
  socket.emit("skipTurn");
  manageOverlay.classList.add("hidden");
});
// First tap asks, second tap removes
function handleRemoveClick(e) {
  const btn = e.target.closest("button[data-id]");
  if (!btn) return;
  if (btn.classList.contains("confirm")) {
    socket.emit("removePlayer", btn.dataset.id);
  } else {
    btn.classList.add("confirm");
    btn.textContent = "Sure?";
  }
}
managePlayers.addEventListener("click", handleRemoveClick);
lobbyPlayers.addEventListener("click", handleRemoveClick);

socket.on("removed", () => {
  localStorage.removeItem("scriblioPlayerId");
  myId = null;
  location.reload();
});

socket.on("turnSkipped", () => {
  turnEndOverlay.classList.add("hidden");
  wordChoiceOverlay.classList.add("hidden");
  setPickStatus("");
  wordDisplay.textContent = "";
});

// IPAD HANDOFF + WORD PICK
[ipadReadyBtn, turnEndIpadBtn].forEach((btn) =>
  btn.addEventListener("click", () => socket.emit("drawerReady", "ipad"))
);
document.querySelectorAll(".phone-draw-btn").forEach((btn) =>
  btn.addEventListener("click", () => socket.emit("drawerReady", "phone"))
);

// Shown in the header and on the scores overlay, which stays up between turns
function setPickStatus(text) {
  if (!text && !showingPickStatus) return;
  showingPickStatus = !!text;
  wordDisplay.textContent = text;
  wordDisplay.style.color = "#fbbf24";
  turnEndStatus.textContent = text;
  turnEndStatus.classList.toggle("hidden", !text);
}

function showPickTime(seconds) {
  pickCountdown.textContent = `${seconds}s left`;
  if (!iAmDrawer) setPickStatus(`Picking a word: ${seconds}s`);
}

function updatePickPhase(state) {
  iAmDrawer = !!state.currentDrawer && state.currentDrawer.id === myId;
  // Button goes under the scores; the popup covers cases with no scores up (first turn, page reload)
  const needsIpad = state.waitingForIpad && iAmDrawer;
  const scoresShown = !turnEndOverlay.classList.contains("hidden");
  turnEndIpad.classList.toggle("hidden", !(needsIpad && scoresShown));
  ipadOverlay.classList.toggle("hidden", !needsIpad || scoresShown);
  if (!(state.waitingForWordChoice && iAmDrawer)) wordChoiceOverlay.classList.add("hidden");

  const phoneDrawing = state.turnActive && state.drawMode === "phone";
  gameScreen.classList.toggle("drawing-mode", phoneDrawing && iAmDrawer);
  gameScreen.classList.toggle("watching-mode", phoneDrawing && !iAmDrawer);

  if (state.waitingForIpad) {
    setPickStatus(iAmDrawer ? "" : `Waiting on ${state.currentDrawer.name}`);
  } else if (state.waitingForWordChoice) {
    showPickTime(state.pickTimeLeft);
  } else {
    setPickStatus("");
  }
}

socket.on("pickTimerUpdate", (seconds) => {
  showPickTime(seconds);
  if (seconds <= 5) playCountdownBeep(seconds);
});

// DRAWING ON THE PHONE
const drawCanvas = $("#drawCanvas");
const drawing = new Drawing(drawCanvas);
const watching = new Drawing($("#watchCanvas")); // what guessers see
let drawColor = 0;
let drawSize = 1;
let drawPointer = null;
let unsentPoints = [];

function sendDrawStep(step) {
  drawing.apply(step);
  socket.emit("draw", step);
}

function canvasPoint(e) {
  const r = drawCanvas.getBoundingClientRect();
  const clamp = (n) => Math.max(0, Math.min(1000, Math.round(n * 1000)));
  return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
}

function flushPoints() {
  if (unsentPoints.length) socket.emit("draw", { type: "points", points: unsentPoints });
  unsentPoints = [];
}
setInterval(flushPoints, 40);

function endStroke() {
  flushPoints();
  drawPointer = null;
}

drawCanvas.addEventListener("pointerdown", (e) => {
  if (drawPointer !== null) return; // ignore extra fingers
  e.preventDefault();
  drawPointer = e.pointerId;
  drawCanvas.setPointerCapture(e.pointerId);
  sendDrawStep({ type: "start", color: drawColor, size: drawSize, points: canvasPoint(e) });
});
drawCanvas.addEventListener("pointermove", (e) => {
  if (e.pointerId !== drawPointer) return;
  const moves = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  const points = (moves.length ? moves : [e]).flatMap(canvasPoint);
  drawing.apply({ type: "points", points });
  unsentPoints.push(...points);
});
["pointerup", "pointercancel"].forEach((type) =>
  drawCanvas.addEventListener(type, (e) => {
    if (e.pointerId === drawPointer) endStroke();
  })
);
// Older iPhones can still scroll or zoom from a touch unless this is blocked too
drawCanvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

function makeToolButtons(container, items, isSelected, select) {
  const buttons = items.map((html) => {
    const btn = document.createElement("button");
    btn.className = "draw-tool";
    btn.innerHTML = html;
    container.appendChild(btn);
    return btn;
  });
  const update = () => buttons.forEach((b, i) => b.classList.toggle("selected", isSelected(i)));
  buttons.forEach((b, i) =>
    b.addEventListener("click", () => {
      select(i);
      update();
    })
  );
  update();
}

makeToolButtons(
  $("#drawColors"),
  DRAW_COLORS.map((c, i) => (i === DRAW_ERASER ? "🧽" : `<span class="swatch" style="background:${c}"></span>`)),
  (i) => i === drawColor,
  (i) => (drawColor = i)
);
makeToolButtons(
  $("#drawSizes"),
  [6, 12, 22].map((px) => `<span class="swatch" style="width:${px}px;height:${px}px;background:#fff"></span>`),
  (i) => i === drawSize,
  (i) => (drawSize = i)
);

$("#drawUndoBtn").addEventListener("click", () => {
  endStroke();
  sendDrawStep({ type: "undo" });
});
$("#drawClearBtn").addEventListener("click", () => {
  endStroke();
  sendDrawStep({ type: "clear" });
});

socket.on("drawing", (strokes) => {
  unsentPoints = [];
  drawing.load(strokes);
  watching.load(structuredClone(strokes));
});
socket.on("draw", (step) => watching.apply(step));

// TIMER
function renderTimer(time) {
  timerBar.style.width = Math.min(100, (time / turnLength) * 100) + "%";
  timerText.textContent = time;
  timerBar.classList.toggle("danger", time <= 10);
  timerBar.classList.toggle("warning", time > 10 && time <= 25);
}

socket.on("timerUpdate", (time) => {
  renderTimer(time);
  if (time <= 10) {
    if (time > 5) playDangerTick();
    else if (time > 0) playCountdownBeep(time);
  } else if (time <= 25) {
    if (time % 5 === 0) playWarningTick();
  }
});

// WORD INFO
socket.on("wordInfo", (data) => {
  turnEndOverlay.classList.add("hidden");
  if (!data.restored) {
    hasReacted = false;
    likeBtn.disabled = false;
    dislikeBtn.disabled = false;
  }
  setPickStatus("");
  wordDisplay.textContent = data.word;
  if (data.isDrawer) {
    wordDisplay.style.color = "#34d399";
  } else {
    wordDisplay.style.color = "#fbbf24";
    if (!data.restored) playRoundStart();
  }
});

// CHOOSE WORD
socket.on("chooseWord", (choices) => {
  turnEndOverlay.classList.add("hidden");
  wordChoiceOverlay.classList.remove("hidden");

  const diffColors = { easy: "#34d399", medium: "#fbbf24", hard: "#f87171", impossible: "#a855f7" };

  wordChoices.innerHTML = choices
    .map(
      (c) =>
        `<button class="word-choice-btn" data-word="${esc(c.word)}">
          <span class="word-label">${esc(c.word)}</span>
          <span class="diff-tag" style="background:${diffColors[c.difficulty]}">${c.difficulty} ${c.mult}</span>
        </button>`
    )
    .join("");

  wordChoices.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      socket.emit("wordChosen", btn.dataset.word);
      wordChoiceOverlay.classList.add("hidden");
    });
  });
});

// GUESSING
guessBtn.addEventListener("touchstart", (e) => {
  e.preventDefault();
  sendGuess();
});
guessBtn.addEventListener("click", (e) => {
  if (!("ontouchstart" in window)) sendGuess();
});
guessInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") sendGuess();
});

function sendGuess() {
  const text = guessInput.value.trim();
  if (!text) return;
  socket.emit("guess", text);
  guessInput.value = "";
}

// CHAT MESSAGES
socket.on("chatMessage", (data) => {
  addChatMsg(`<span class="name">${esc(data.name)}:</span> ${esc(data.text)}`);
});

socket.on("systemMessage", (msg) => {
  addChatMsg(esc(msg), "system");
  if (msg.includes("Everyone guessed")) playAllGuessed();
});

socket.on("correctGuess", () => {
  addChatMsg("You guessed it!", "correct");
  playCorrectGuess();
});

socket.on("closeGuess", (text) => {
  addChatMsg(`"${esc(text)}" is close!`, "close");
});

// TURN END
socket.on("turnEnd", (data) => {
  const medals = ["🥇", "🥈", "🥉"];
  const turnScores = document.getElementById("turnScores");
  const diffColors = { easy: "#34d399", medium: "#fbbf24", hard: "#f87171", impossible: "#a855f7" };

  document.getElementById("turnEndRound").textContent = `Round ${data.roundNumber}/${data.maxRounds}`;
  revealedWord.textContent = data.word;
  const diffLabel = document.getElementById("revealedDifficulty");
  diffLabel.textContent = data.difficulty || "";
  diffLabel.style.color = diffColors[data.difficulty] || "";

  const nextInfo = document.getElementById("nextDrawerInfo");
  if (data.nextDrawerName) {
    nextInfo.textContent = `Next up: ${data.nextDrawerName} is drawing`;
    nextInfo.classList.remove("hidden");
  } else {
    nextInfo.textContent = "";
    nextInfo.classList.add("hidden");
  }

  const nobodyMsg = data.nobodyGuessed
    ? `<div class="nobody-guessed">Nobody guessed ${esc(data.drawerName)}'s rubbish uncle drawing</div>`
    : "";

  turnScores.innerHTML = data.scores
    .map(
      (s, i) => `
    <div class="final-score-row">
      <span class="final-rank">${medals[i] || `#${i + 1}`}</span>
      <span class="final-name">${esc(s.name)}</span>
      <span class="final-pts">${s.score}${s.gained > 0 ? `<span class="pts-gained"> +${s.gained}</span>` : s.gained < 0 ? `<span class="pts-lost"> ${s.gained}</span>` : ""}</span>
    </div>`
    )
    .join("") + nobodyMsg;

  turnEndOverlay.classList.remove("hidden");
  wordDisplay.textContent = "";
  playTurnEnd();
});

socket.on("backToLobby", () => {
  gameOverOverlay.classList.add("hidden");
  turnEndOverlay.classList.add("hidden");
  newGameBtn.classList.add("hidden");
  chatMessages.innerHTML = "";
  showScreen(lobbyScreen);
});

// GAME OVER
socket.on("gameOver", (scores) => {
  const medals = ["🥇", "🥈", "🥉"];
  finalScores.innerHTML = scores
    .map(
      (s, i) => `
    <div class="final-score-row">
      <span class="final-rank">${medals[i] || `#${i + 1}`}</span>
      <span class="final-name">${esc(s.name)}</span>
      <span class="final-pts">${s.score} pts</span>
    </div>`
    )
    .join("");

  gameOverOverlay.classList.remove("hidden");
  playGameOver();

  if (isAdmin) {
    newGameBtn.classList.remove("hidden");
  }
});

function esc(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

// Prevent mobile keyboard from scrolling the page
function lockViewport() {
  if (window.visualViewport) {
    const vh = window.visualViewport.height;
    document.documentElement.style.height = vh + "px";
    document.body.style.height = vh + "px";
    window.scrollTo(0, 0);
    scrollChat();
  }
}

if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", lockViewport);
  window.visualViewport.addEventListener("scroll", () => {
    window.scrollTo(0, 0);
  });
}

guessInput.addEventListener("focus", () => {
  setTimeout(() => {
    window.scrollTo(0, 0);
    lockViewport();
  }, 300);
});

nameInput.addEventListener("focus", () => {
  setTimeout(() => window.scrollTo(0, 0), 300);
});

nameInput.value = localStorage.getItem("scriblioPlayerName") || "";
nameInput.focus();
