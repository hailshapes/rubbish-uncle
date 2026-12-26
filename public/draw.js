// Shared by the drawer's phone and the TV page.
// Points are 0-1000 in both directions, so a drawing looks the same at any size.
const DRAW_COLORS = ["#111111", "#ef4444", "#f97316", "#facc15", "#22c55e", "#3b82f6", "#92400e", "#ffffff"];
const DRAW_ERASER = 7;
const DRAW_SIZES = [7, 16, 45];

class Drawing {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.strokes = [];
    new ResizeObserver(() => this.fit()).observe(canvas.parentElement);
  }

  // Largest square that fits the space around the canvas
  fit() {
    const { clientWidth, clientHeight } = this.canvas.parentElement;
    const side = Math.floor(Math.min(clientWidth, clientHeight));
    if (side <= 0) return;
    const pixels = Math.round(side * (window.devicePixelRatio || 1));
    this.canvas.style.width = this.canvas.style.height = side + "px";
    if (this.canvas.width !== pixels) this.canvas.width = this.canvas.height = pixels;
    this.redraw();
  }

  load(strokes) {
    this.strokes = strokes;
    this.redraw();
  }

  apply(step) {
    if (step.type === "start") {
      this.strokes.push({ color: step.color, size: step.size, points: [...step.points] });
      this.paint(this.strokes[this.strokes.length - 1], 0);
    } else if (step.type === "points") {
      const stroke = this.strokes[this.strokes.length - 1];
      if (!stroke) return;
      const from = stroke.points.length - 2;
      for (const n of step.points) stroke.points.push(n);
      this.paint(stroke, from);
    } else if (step.type === "undo") {
      this.strokes.pop();
      this.redraw();
    } else if (step.type === "clear") {
      this.load([]);
    }
  }

  redraw() {
    this.ctx.fillStyle = "#ffffff";
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.strokes.forEach((s) => this.paint(s, 0));
  }

  paint({ color, size, points }, from) {
    const scale = this.canvas.width / 1000;
    const ctx = this.ctx;
    ctx.strokeStyle = DRAW_COLORS[color];
    ctx.lineWidth = DRAW_SIZES[size] * scale;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(points[from] * scale, points[from + 1] * scale);
    ctx.lineTo(points[from] * scale, points[from + 1] * scale); // a tap leaves a dot
    for (let i = from + 2; i < points.length; i += 2) ctx.lineTo(points[i] * scale, points[i + 1] * scale);
    ctx.stroke();
  }
}
