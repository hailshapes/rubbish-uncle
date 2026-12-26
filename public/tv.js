const socket = io({ reconnection: true, reconnectionAttempts: Infinity, reconnectionDelayMax: 3000 });
const el = (id) => document.getElementById(id);
const drawing = new Drawing(el("tvCanvas"));
let pageVersion = null;
let status = "";

socket.on("connect", () => socket.emit("watchTv"));
socket.on("version", (version) => {
  if (pageVersion && pageVersion !== version) location.reload();
  pageVersion = version;
});
socket.on("tvInfo", ({ url }) => (el("tvUrl").textContent = url));

socket.on("drawing", (strokes) => drawing.load(strokes));
socket.on("draw", (step) => drawing.apply(step));

function showTime(time) {
  el("tvTimer").textContent = time;
  el("tvTimer").classList.toggle("danger", time <= 10);
}
socket.on("timerUpdate", showTime);
socket.on("tvWord", (hint) => (el("tvWord").textContent = hint));
socket.on("turnEnd", ({ word }) => (el("tvWord").textContent = `The word was: ${word}`));
socket.on("turnSkipped", () => (el("tvWord").textContent = ""));
socket.on("pickTimerUpdate", (seconds) => (el("tvMessage").textContent = `${status}: ${seconds}s`));

socket.on("gameState", (state) => {
  const name = state.currentDrawer ? state.currentDrawer.name : "";
  el("tvRound").textContent = state.started ? `Round ${state.roundNumber}/${state.maxRounds}` : "";
  el("tvTimer").textContent = "";

  if (!state.started) {
    status = "Waiting to start";
    el("tvWord").textContent = "";
  } else if (state.waitingForIpad) {
    status = `${name} is up next`;
    el("tvWord").textContent = "";
  } else if (state.waitingForWordChoice) {
    status = `${name} is picking a word`;
  } else {
    showTime(state.timeLeft);
    // Phone drawings stay up after the turn, until the next one starts
    status = state.drawMode === "phone" ? "" : state.turnActive ? `${name} is drawing on the iPad` : "Next turn coming up";
  }
  el("tvMessage").textContent = status;

  const rows = [...state.players]
    .sort((a, b) => b.score - a.score)
    .map((p) => {
      const row = document.createElement("div");
      row.className = "tv-score" + (p.isDrawing ? " drawing" : p.hasGuessed ? " guessed" : "");
      const label = document.createElement("span");
      label.textContent = p.name;
      const points = document.createElement("span");
      points.textContent = p.score;
      row.append(label, points);
      return row;
    });
  el("tvScores").replaceChildren(...rows);
});
