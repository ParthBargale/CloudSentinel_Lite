import { useEffect, useRef } from "react";

const COLORS = { healthy: "#4fe3c1", repairing: "#f6b94c", down: "#ff6a5c" };

// One PQRST heartbeat, phase 0..1
const bump = (p, c, w, a) => a * Math.exp(-((p - c) ** 2) / (2 * w * w));
const beat = (p) => bump(p, 0.18, 0.025, 0.12) + bump(p, 0.3, 0.008, -0.15) + bump(p, 0.33, 0.008, 1) + bump(p, 0.36, 0.01, -0.25) + bump(p, 0.6, 0.04, 0.22);

/** Scrolling heart-rate trace. Healthy = steady beat, repairing = fast and uneven, down = flatline. */
export default function Monitor({ state }) {
  const canvas = useRef(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el.getContext("2d");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const SPEED = 110; // px per second
    let w = 0, h = 0, samples = [], t = 0, last = performance.now(), raf;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      w = el.clientWidth; h = el.clientHeight;
      el.width = w * dpr; el.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      samples = new Array(Math.ceil(w)).fill(0);
    };
    const sample = () => {
      const s = stateRef.current;
      if (s === "down") return (Math.random() - 0.5) * 0.015;
      const period = s === "repairing" ? 0.55 : 1.05;
      const jitter = s === "repairing" ? 0.6 + Math.random() * 0.8 : 1;
      return beat((t % period) / period) * jitter + (Math.random() - 0.5) * 0.01;
    };
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const color = COLORS[stateRef.current];
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.lineJoin = "round";
      ctx.shadowColor = color; ctx.shadowBlur = 12;
      ctx.beginPath();
      samples.forEach((v, x) => { const y = h * 0.62 - v * h * 0.5; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = color;
      const tip = samples.length - 1;
      ctx.beginPath(); ctx.arc(tip, h * 0.62 - samples[tip] * h * 0.5, 4, 0, 7); ctx.fill();
    };
    const frame = (nowMs) => {
      const dt = Math.min(0.05, (nowMs - last) / 1000); last = nowMs;
      const steps = Math.max(1, Math.round(dt * SPEED));
      for (let i = 0; i < steps; i++) { t += 1 / SPEED; samples.push(sample()); samples.shift(); }
      draw();
      raf = requestAnimationFrame(frame);
    };
    resize();
    window.addEventListener("resize", resize);
    if (reduced) { for (let x = 0; x < w; x++) { t += 1 / SPEED; samples[x] = sample(); } draw(); }
    else raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); };
  }, []);

  return <canvas ref={canvas} className="trace" role="img" aria-label={`Service heartbeat: ${state}`} />;
}
