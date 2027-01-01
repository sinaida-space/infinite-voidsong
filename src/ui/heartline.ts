// A hidden Heartline in a popup: opens from the wordmark on the app page and from
// the monster on the 404 page. Arrow keys or WASD steer; on a phone you swipe
// on the field. Nothing is saved or sent anywhere: the best score lives only
// until the tab closes. A port of the Heartline on sinaida.eu.

import '../styles/heartline.css';
import { hasCommandModifier, shortcutKey } from './keys';

const GRID = 20;                   // cells per side
const SPEEDS = [150, 110, 80, 60]; // ms per step, one per level
const POINTS_PER_LEVEL = 50;

// Brand colours (see tokens.css).
const VOID = '#050505';
const GRAPHITE = '#262626';
const RED = '#cd0000';
const CHALK = '#f6f6f6';
const FOG = '#999999';
const CATHODE = '#a7bebe';

interface Point { x: number; y: number }
type Dir = 'up' | 'down' | 'left' | 'right';
type Phase = 'ready' | 'playing' | 'over' | 'full';

const STEP: Record<Dir, Point> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
const KEYS: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
};

const hits = (trail: Point[], p: Point): boolean => trail.some((s) => s.x === p.x && s.y === p.y);

/** A random free cell, or null when the trail fills the whole field. */
function randomFood(trail: Point[]): Point | null {
  const free: Point[] = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (!hits(trail, { x, y })) free.push({ x, y });
  return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}

// Best score of this tab only, never stored.
let bestThisSession = 0;

export function openHeartline(): void {
  if (document.querySelector('.heartline')) return;
  const opener = document.activeElement as HTMLElement | null;

  // --- state -------------------------------------------------------------------------
  let trail: Point[] = [];
  let food: Point | null = null;
  let dir: Dir = 'right';
  let turns: Dir[] = []; // up to two turns wait here, so a quick corner is never lost
  let score = 0;
  let phase: Phase = 'ready';
  let timer = 0;

  // --- DOM ------------------------------------------------------------------------------
  const overlay = document.createElement('div');
  overlay.className = 'heartline';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Heartline');

  const win = document.createElement('div');
  win.className = 'win heartline__win';
  win.tabIndex = -1;

  const bar = document.createElement('div');
  bar.className = 'win__bar';
  const title = document.createElement('span');
  title.className = 'win__title';
  title.textContent = 'Void Heartline';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'win__close';
  close.setAttribute('aria-label', 'Close game');
  close.textContent = '×';
  bar.append(title, close);

  const body = document.createElement('div');
  body.className = 'win__body';
  const hud = document.createElement('p');
  hud.className = 'heartline__hud';
  const canvas = document.createElement('canvas');
  canvas.className = 'heartline__canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Heartline game. Arrow keys or WASD to steer, swipe on a phone.');
  const hint = document.createElement('p');
  hint.className = 'heartline__hint';
  hint.textContent = 'Arrows or WASD to steer. On a phone, swipe on the field. Esc closes.';
  body.append(hud, canvas, hint);
  win.append(bar, body);
  overlay.appendChild(win);
  document.body.appendChild(overlay);
  document.documentElement.classList.add('heartline-open');
  win.focus({ preventScroll: true });

  const ctx = canvas.getContext('2d')!;
  let cell = 20;
  let dpr = 1;

  function updateHud(): void {
    hud.textContent = `SCORE ${score}   BEST ${bestThisSession}`;
  }

  // --- drawing --------------------------------------------------------------------------
  function drawMessage(text: string, sub: string): void {
    const size = GRID * cell;
    ctx.fillStyle = 'rgba(5, 5, 5, 0.78)';
    ctx.fillRect(0, size / 2 - cell * 2.4, size, cell * 4.4);
    ctx.textAlign = 'center';
    ctx.fillStyle = RED;
    ctx.font = `${Math.round(cell * 1.5)}px "Geist Pixel", monospace`;
    ctx.fillText(text, size / 2, size / 2 - cell * 0.2);
    ctx.fillStyle = CHALK;
    ctx.font = `${Math.round(cell * 0.8)}px "Geist Pixel", monospace`;
    ctx.fillText(sub, size / 2, size / 2 + cell * 1.2);
  }

  function draw(): void {
    const size = GRID * cell;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = VOID;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = GRAPHITE;
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let i = 1; i < GRID; i++) {
      ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, size);
      ctx.moveTo(0, i * cell); ctx.lineTo(size, i * cell);
    }
    ctx.stroke();

    if (phase === 'ready') { drawMessage('READY', 'press a key or swipe'); return; }

    if (food) {
      const inset = cell * 0.22;
      ctx.fillStyle = CATHODE;
      ctx.shadowColor = CATHODE;
      ctx.shadowBlur = cell * 0.5;
      ctx.fillRect(food.x * cell + inset, food.y * cell + inset, cell - inset * 2, cell - inset * 2);
      ctx.shadowBlur = 0;
    }

    // The tail fades toward its end.
    ctx.fillStyle = RED;
    trail.forEach((s, i) => {
      ctx.globalAlpha = i === 0 ? 1 : 0.35 + 0.45 * ((trail.length - i) / trail.length);
      ctx.fillRect(s.x * cell + 1, s.y * cell + 1, cell - 2, cell - 2);
    });
    ctx.globalAlpha = 1;

    // A heartbeat line across the head.
    const hx = trail[0].x * cell;
    const hy = trail[0].y * cell;
    const mid = hy + cell / 2;
    ctx.strokeStyle = phase === 'over' ? FOG : CHALK;
    ctx.lineWidth = Math.max(1, cell * 0.08);
    ctx.beginPath();
    ctx.moveTo(hx + 1, mid);
    if (phase !== 'over') {
      ctx.lineTo(hx + cell * 0.3, mid);
      ctx.lineTo(hx + cell * 0.42, hy + cell * 0.16);
      ctx.lineTo(hx + cell * 0.58, hy + cell * 0.84);
      ctx.lineTo(hx + cell * 0.7, mid);
    }
    ctx.lineTo(hx + cell - 1, mid);
    ctx.stroke();

    if (phase === 'over') drawMessage('FLATLINE', 'space or tap to play again');
    if (phase === 'full') drawMessage('VOID FILLED', 'space or tap to play again');
  }

  function fit(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const maxW = Math.min(body.clientWidth - 40, 440); // the body has 20px of padding on each side
    cell = Math.max(8, Math.floor(Math.min(maxW, window.innerHeight * 0.62) / GRID));
    canvas.style.width = canvas.style.height = `${cell * GRID}px`;
    canvas.width = canvas.height = Math.round(cell * GRID * dpr);
    draw();
  }

  // --- game flow ------------------------------------------------------------------------
  function reset(): void {
    trail = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }];
    food = randomFood(trail);
    dir = 'right';
    turns = [];
    score = 0;
    updateHud();
  }

  function schedule(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(tick, SPEEDS[Math.min(SPEEDS.length - 1, Math.floor(score / POINTS_PER_LEVEL))]);
  }

  function start(): void {
    if (phase !== 'ready') reset();
    phase = 'playing';
    draw();
    schedule();
  }

  function tick(): void {
    if (phase !== 'playing') return;
    dir = turns.shift() ?? dir;
    // The field has no walls: the trail leaves one side and enters on the other.
    const next = { x: (trail[0].x + STEP[dir].x + GRID) % GRID, y: (trail[0].y + STEP[dir].y + GRID) % GRID };
    const ate = !!food && next.x === food.x && next.y === food.y;
    if (!ate) trail.pop(); // the tail moves on first, so its cell is free to enter
    if (hits(trail, next)) {
      phase = 'over';
      draw();
      return;
    }
    trail.unshift(next);
    if (ate) {
      score += 10;
      bestThisSession = Math.max(bestThisSession, score);
      updateHud();
      food = randomFood(trail);
      if (!food) phase = 'full';
    }
    draw();
    if (phase === 'playing') schedule();
  }

  function steer(d: Dir): void {
    if (phase === 'ready') start();
    if (phase !== 'playing') return;
    const last = turns[turns.length - 1] ?? dir;
    if (d !== last && d !== OPPOSITE[last] && turns.length < 2) turns.push(d);
  }

  // --- input ----------------------------------------------------------------------------
  // Physical keys (see keys.ts), so WASD works on a Russian layout too: ц ф ы в.
  // Keys stop here, so the player's own shortcuts stay quiet behind the game.
  const onKey = (e: KeyboardEvent): void => {
    if (hasCommandModifier(e)) return;
    e.stopPropagation();
    const key = shortcutKey(e);
    if (key === 'Escape') { e.preventDefault(); shut(); return; }
    if (key === 'Tab') { e.preventDefault(); close.focus(); return; } // the only control in the window
    const d = KEYS[key];
    if (d) { e.preventDefault(); steer(d); return; }
    if (key === ' ' || key === 'Enter') {
      if (e.target === close) return; // let the close button work
      e.preventDefault();
      if (phase !== 'playing') start();
    }
  };

  // Swipes: a drag of a few dozen pixels picks a direction, and keeps steering as the finger moves on.
  let touchX = 0;
  let touchY = 0;
  const onTouchStart = (e: TouchEvent): void => {
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
  };
  const onTouchMove = (e: TouchEvent): void => {
    e.preventDefault();
    const t = e.touches[0];
    const dx = t.clientX - touchX;
    const dy = t.clientY - touchY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
    touchX = t.clientX;
    touchY = t.clientY;
  };
  const onTap = (): void => { if (phase !== 'playing') start(); };

  function shut(): void {
    window.clearTimeout(timer);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', fit);
    document.documentElement.classList.remove('heartline-open');
    overlay.remove();
    opener?.focus?.({ preventScroll: true });
  }

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', fit);
  canvas.addEventListener('touchstart', onTouchStart, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('click', onTap);
  close.addEventListener('click', shut);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) shut(); });

  reset();
  fit();
  void document.fonts.load('16px "Geist Pixel"').then(() => { if (overlay.isConnected) draw(); });
}

// Je suis le spectre d'une rose que tu portais hier au bal.
