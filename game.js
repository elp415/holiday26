/* Holiday Drop — a tiny Christmas pixel game.
 * Vanilla JS + Canvas 2D. No dependencies, no build step.
 * Logical playfield: 180 x 320 pixels, scaled up with nearest-neighbour rendering.
 */
(() => {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Constants
   * ------------------------------------------------------------------ */
  const W = 180;
  const H = 320;
  const GROUND_Y = 298;           // top of the snow
  const LAND_Y = GROUND_Y + 3;    // missed presents puff into snow here
  const CATCH_Y = 294;            // a present is caught when its bottom crosses this line
  const BAG_Y = 288;              // top of the sack sprite
  const BAG_HALF = 14;            // half width of the sack sprite
  const BAG_X_MIN = 16;
  const BAG_X_MAX = 164;          // 180 - 16
  const BAG_SPEED = 175;          // logical px/s for keyboard steering
  const BAG_FOLLOW = 38;          // how snappily the bag chases the pointer
  const START_LIVES = 3;

  const GIFT_W = 14, GIFT_H = 15;
  const BOTTLE_W = 12, BOTTLE_H = 18;
  const GREEN_HALF = 6, RED_HALF = 5;
  const OVERLAP_GREEN = BAG_HALF + GREEN_HALF - 1; // 19
  const OVERLAP_RED = BAG_HALF + RED_HALF - 1;     // 18

  const REACH_SPEED = 135;        // conservative bag speed used for fairness planning
  const SAFETY = 1.65;            // extra travel-time margin
  const SPAWN_WINDOW = 1.15;      // arrivals further apart than this never conflict
  const MIXED_MIN_SEP = OVERLAP_GREEN + OVERLAP_RED + 5; // 42px red<->green lane gap
  const RED_RED_MIN_SEP = 22;     // stop red bottles clumping into a wall

  const DT_MAX = 0.05;            // cap frame delta so hiccups cannot teleport presents
  const RUN_RAMP = 75;            // seconds of play to reach max difficulty
  const START_Y = -22;            // presents fall in from above the screen
  const START_DELAY = 0.45;       // breathing room before the first present
  const ONBOARDING_GREENS = 3;    // first three presents are always green
  const GAMEOVER_GUARD_MS = 300;  // ignore restart clicks right after the overlay appears

  const STORAGE_BEST = 'holidayDrop.best.v1';
  const STORAGE_MUTED = 'holidayDrop.muted.v1';

  const REDUCED_MOTION =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------ *
   *  Tiny helpers
   * ------------------------------------------------------------------ */
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  function mulberry32(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function lerpHex(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
  }

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      /* private mode or storage disabled — scores just won't persist */
    }
  }

  /* ------------------------------------------------------------------ *
   *  DOM
   * ------------------------------------------------------------------ */
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const startOverlay = document.getElementById('startOverlay');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const overOverlay = document.getElementById('overOverlay');
  const startBtn = document.getElementById('startBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartBtn = document.getElementById('restartBtn');
  const muteBtn = document.getElementById('muteBtn');
  const overReasonEl = document.getElementById('overReason');
  const finalScoreEl = document.getElementById('finalScore');
  const finalBestEl = document.getElementById('finalBest');
  const newBestEl = document.getElementById('newBest');

  /* ------------------------------------------------------------------ *
   *  Pixel sprites
   * ------------------------------------------------------------------ */
  // Green gift: classic box with a gold bow. (14 x 15)
  const SPR_GIFT = [
    '....YY..YY....',
    '...yYYyyYYy...',
    '....yYyyYy....',
    '.KKKKKKKKKKKK.',
    '.KGGGGYYgggdK.',
    '.KGGGGYygggdK.',
    '.KGgggYygggdK.',
    '.KddddYYddddK.',
    '.KggggYygggdK.',
    '.KggggYygggdK.',
    '.KggggYygggdK.',
    '.KggggYygggdK.',
    '.KggggYygggdK.',
    '.KddddYyddddK.',
    '.KKKKKKKKKKKK.',
  ];
  const PAL_GIFT = {
    K: '#0c3a23', g: '#2fbf71', G: '#6fe5a1', d: '#1a8a4e',
    y: '#d9a337', Y: '#fff0b3',
  };

  // Ketchup Red: bottle silhouette with a cream label and a big X. (12 x 18)
  const SPR_BOTTLE = [
    '....KKKK....',
    '....KhRK....',
    '....KRRK....',
    '...KKKKKK...',
    '....KRRK....',
    '..KKRRRRKK..',
    '.KhhRRRRRdK.',
    '.KhRRRRRRdK.',
    '.KWWWWWWWWK.',
    '.KWWXWWXWWK.',
    '.KWWWXXWWWK.',
    '.KWWWXXWWWK.',
    '.KWWXWWXWWK.',
    '.KWWWWWWWWK.',
    '.KhRRRRRRdK.',
    '.KRRRRRRRdK.',
    '.KddddddddK.',
    '..KKKKKKKK..',
  ];
  const PAL_BOTTLE = {
    K: '#450a12', R: '#e63946', h: '#ff7d87', d: '#a81f2c',
    W: '#fff6e8', X: '#b3122a',
  };

  // Santa's sack with a gold rim and rope tie. (28 x 22)
  const SPR_BAG = [
    '....KKKKKKKKKKKKKKKKKKKK....',
    '...KYYYYYYYYYYYYYYYYYYYYK...',
    '...KOOOOOOOOOOOOOOOOOOOOK...',
    '....KOOOOOOOOOOOOOOOOOOK....',
    '....KKKKKKKKKKKKKKKKKKKK....',
    '....KyyyyyyyyyyyyyyyyyyK....',
    '....KYYYYYYYYYYYYYYYYYYK....',
    '....KBBBBBBBBBBBBBBBBBBK....',
    '...KKBBBBBBBBBBBBBBBBBBKK...',
    '..KBBBBBBBBBBBBBBBBBBBBBBK..',
    '..KBBBBLLLLLLLLLLLLLBBBBBK..',
    '..KBBBLLLLLLLLLLLLLLLBBBBK..',
    '..KBBBLLLLLLLLLLLLLLLBBSSK..',
    '..KBBLLLLLLLLLLLLLLLLBBSSK..',
    '..KBBLLLLLLLLLLLLLLLLBSSSK..',
    '..KBBBLLLLLLLLLLLLLLBSSSSK..',
    '..KBBBBLLLLLLLLLLLLBSSSSSK..',
    '..KBBBBBBLLLLLLLLBBSSSSSSK..',
    '...KBBBBBBBBBBBBBBSSSSSSK...',
    '...KSSSSSSSSSSSSSSSSSSSSK...',
    '....KSSSSSSSSSSSSSSSSSSK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
  ];
  const PAL_BAG = {
    K: '#2a150b', O: '#1c0b06', Y: '#ffe08a', y: '#d79a34',
    B: '#c07a32', L: '#e6a851', S: '#93551f',
  };

  // Heart icon for lives. (7 x 6)
  const SPR_HEART = [
    '.HR.RR.',
    'HRRRRRR',
    'RRRRRRR',
    '.RRRRR.',
    '..RRR..',
    '...R...',
  ];
  const PAL_HEART_FULL = { H: '#ffa3ad', R: '#ff4d63' };
  const PAL_HEART_EMPTY = { H: '#3d527d', R: '#28395e' };

  function bakeSprite(rows, palette, scale = 1) {
    const w = rows[0].length;
    const h = rows.length;
    const c = document.createElement('canvas');
    c.width = w * scale;
    c.height = h * scale;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    for (let r = 0; r < h; r++) {
      const row = rows[r];
      for (let k = 0; k < w; k++) {
        const ch = row[k];
        if (ch === '.') continue;
        const col = palette[ch];
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(k * scale, r * scale, scale, scale);
      }
    }
    return c;
  }

  const giftImg = bakeSprite(SPR_GIFT, PAL_GIFT);
  const bottleImg = bakeSprite(SPR_BOTTLE, PAL_BOTTLE);
  const bagImg = bakeSprite(SPR_BAG, PAL_BAG);
  const heartFullImg = bakeSprite(SPR_HEART, PAL_HEART_FULL);
  const heartEmptyImg = bakeSprite(SPR_HEART, PAL_HEART_EMPTY);

  // Bigger versions for the legend icons on the start overlay.
  (function drawLegendIcons() {
    const icons = document.querySelectorAll('canvas.icon');
    const bigGift = bakeSprite(SPR_GIFT, PAL_GIFT, 2);
    const bigBottle = bakeSprite(SPR_BOTTLE, PAL_BOTTLE, 2);
    icons.forEach((ic) => {
      const g = ic.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, ic.width, ic.height);
      if (ic.dataset.icon === 'red') {
        g.drawImage(bigBottle, Math.round((ic.width - bigBottle.width) / 2), Math.round((ic.height - bigBottle.height) / 2));
      } else {
        g.drawImage(bigGift, Math.round((ic.width - bigGift.width) / 2), Math.round((ic.height - bigGift.height) / 2));
      }
    });
  })();

  /* ------------------------------------------------------------------ *
   *  Bitmap font (5x7) for the in-canvas HUD
   * ------------------------------------------------------------------ */
  const FONT = {
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
    '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.###.'],
    'B': ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    'C': ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    'E': ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    'O': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    'R': ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    'S': ['.###.', '#...#', '#....', '.###.', '....#', '#...#', '.###.'],
    'T': ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
    '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  };

  function pixelTextWidth(text, scale) {
    return text.length * 6 * scale - scale;
  }

  function drawPixelText(g, text, x, y, color, scale = 1, align = 'left') {
    const total = pixelTextWidth(text, scale);
    const ox = Math.round(align === 'right' ? x - total : align === 'center' ? x - total / 2 : x);
    const oy = Math.round(y);
    g.fillStyle = color;
    for (let i = 0; i < text.length; i++) {
      const glyph = FONT[text[i]];
      if (!glyph) continue;
      for (let r = 0; r < glyph.length; r++) {
        const row = glyph[r];
        for (let c = 0; c < 5; c++) {
          if (row[c] === '#') {
            g.fillRect(ox + (i * 6 + c) * scale, oy + r * scale, scale, scale);
          }
        }
      }
    }
  }

  function drawHudText(g, text, x, y, color, align = 'left') {
    drawPixelText(g, text, x + 1, y + 1, 'rgba(4, 9, 20, 0.78)', 1, align);
    drawPixelText(g, text, x, y, color, 1, align);
  }

  /* ------------------------------------------------------------------ *
   *  Background (baked once to an offscreen canvas)
   * ------------------------------------------------------------------ */
  function fillPixelCircle(g, cx, cy, r, color) {
    g.fillStyle = color;
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.floor(Math.sqrt(r * r - dy * dy));
      g.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
    }
  }

  function drawTree(g, cx, baseY, height) {
    const tiers = 3;
    const trunkH = Math.max(3, Math.round(height * 0.1));
    const trunkW = Math.max(3, Math.round(height * 0.085));

    g.fillStyle = '#2a170d';
    g.fillRect(cx - Math.floor(trunkW / 2), baseY - trunkH, trunkW, trunkH + 2);

    const topY = baseY - height;
    const firstApex = topY + Math.max(2, Math.round(height * 0.05));
    const tierH = Math.round(height * 0.36);
    const stepY = Math.round(height * 0.215);
    const maxHalf = Math.round(height * 0.32);

    for (let t = 0; t < tiers; t++) {
      const apex = firstApex + t * stepY;
      const bottom = Math.min(apex + tierH, baseY - trunkH + 2);
      const halfMax = maxHalf * (0.42 + t * 0.29);
      for (let y = apex; y <= bottom; y++) {
        const k = (y - apex + 1) / (bottom - apex + 1);
        const half = Math.max(0, Math.round(halfMax * k));
        g.fillStyle = t % 2 === 0 ? '#114a38' : '#0e4031';
        g.fillRect(cx - half, y, half * 2 + 1, 1);
        g.fillStyle = '#0b3327';
        g.fillRect(cx + Math.max(0, half - 1), y, 2, 1);
        if (half >= 3 && (y - apex) % 6 === 2) {
          g.fillStyle = '#e9f3ff';
          g.fillRect(cx - half, y, 2, 1);
        }
        if (half >= 6 && (y - apex) % 6 === 5) {
          g.fillStyle = '#cfe2f6';
          g.fillRect(cx - half + 1, y, 2, 1);
        }
      }
    }

    // Gold star on top
    const sy = topY;
    g.fillStyle = '#ffd166';
    g.fillRect(cx - 1, sy, 3, 3);
    g.fillRect(cx - 2, sy + 1, 5, 1);
    g.fillRect(cx, sy - 1, 1, 5);
    g.fillStyle = '#fff3c4';
    g.fillRect(cx, sy + 1, 1, 1);
  }

  function buildBackground(g) {
    // ----- banded night sky -----
    const bands = 26;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      g.fillStyle = lerpHex('#071127', '#1d3d6b', Math.pow(t, 1.35));
      const y0 = Math.floor((i * GROUND_Y) / bands);
      const y1 = Math.floor(((i + 1) * GROUND_Y) / bands);
      g.fillRect(0, y0, W, y1 - y0 + 1);
    }
    g.fillStyle = 'rgba(86, 132, 190, 0.16)';
    g.fillRect(0, GROUND_Y - 46, W, 46);

    // ----- stars -----
    const rnd = mulberry32(20261225);
    const starCols = ['#ffffff', '#dbe7ff', '#ffe9a8', '#bcd4ff'];
    for (let i = 0; i < 42; i++) {
      const x = Math.floor(rnd() * W);
      const y = Math.floor(rnd() * 168);
      const col = starCols[Math.floor(rnd() * starCols.length)];
      g.fillStyle = col;
      g.globalAlpha = 0.35 + rnd() * 0.6;
      g.fillRect(x, y, 1, 1);
      if (rnd() < 0.16) {
        g.globalAlpha *= 0.75;
        g.fillRect(x - 1, y, 1, 1);
        g.fillRect(x + 1, y, 1, 1);
        g.fillRect(x, y - 1, 1, 1);
        g.fillRect(x, y + 1, 1, 1);
      }
    }
    g.globalAlpha = 1;

    // ----- moon -----
    fillPixelCircle(g, 143, 40, 14, 'rgba(255, 238, 170, 0.10)');
    fillPixelCircle(g, 143, 40, 12, 'rgba(255, 238, 170, 0.16)');
    fillPixelCircle(g, 143, 40, 10, '#f7e7a6');
    g.fillStyle = '#fdf3c8';
    g.fillRect(139, 33, 4, 1);
    g.fillStyle = '#e2cf88';
    g.fillRect(138, 36, 3, 2);
    g.fillRect(139, 38, 1, 1);
    g.fillRect(146, 42, 2, 2);
    g.fillRect(140, 44, 2, 1);

    // ----- far hills -----
    for (let x = 0; x < W; x++) {
      const hy = Math.round(232 + Math.sin(x * 0.038 + 0.6) * 8 + Math.sin(x * 0.11 + 1.3) * 3);
      g.fillStyle = '#1a3a61';
      g.fillRect(x, hy, 1, GROUND_Y - hy + 4);
      g.fillStyle = '#31598a';
      g.fillRect(x, hy, 1, 1);
    }

    // ----- near snowy hills -----
    for (let x = 0; x < W; x++) {
      const hy = Math.round(262 + Math.sin(x * 0.055 + 2.1) * 5 + Math.sin(x * 0.14 + 0.2) * 2);
      g.fillStyle = '#254c76';
      g.fillRect(x, hy, 1, GROUND_Y - hy + 4);
      g.fillStyle = '#e8f3ff';
      g.fillRect(x, hy, 1, 1);
      g.fillStyle = '#9dbde0';
      g.fillRect(x, hy + 1, 1, 1);
    }

    // ----- Christmas trees on the edges -----
    drawTree(g, 25, 303, 66);
    drawTree(g, 156, 303, 48);

    // ----- snow ground -----
    for (let x = 0; x < W; x++) {
      const top = GROUND_Y + Math.round(Math.sin(x * 0.07 + 1.2) * 1);
      g.fillStyle = '#e9f2fc';
      g.fillRect(x, top, 1, H - top);
      g.fillStyle = '#fbfdff';
      g.fillRect(x, top, 1, 2);
    }
    g.fillStyle = '#d6e5f5';
    g.fillRect(0, 310, W, 2);
    g.fillRect(8, 306, 28, 1);
    g.fillRect(112, 304, 34, 1);
    g.fillRect(64, 314, 44, 1);
    g.fillRect(140, 312, 30, 1);
    g.fillStyle = '#c2d7ec';
    g.fillRect(0, 316, W, 2);
    const sr = mulberry32(777);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 26; i++) {
      g.fillRect(Math.floor(sr() * W), 301 + Math.floor(sr() * 18), 1, 1);
    }
  }

  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = W;
  bgCanvas.height = H;
  (function () {
    const g = bgCanvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    buildBackground(g);
  })();

  /* ------------------------------------------------------------------ *
   *  Audio (tiny WebAudio synth — unlocked by the Start click)
   * ------------------------------------------------------------------ */
  let audio = null;
  let muted = storageGet(STORAGE_MUTED) === '1';

  function ensureAudio() {
    try {
      if (audio) {
        if (audio.state === 'suspended') audio.resume().catch(() => {});
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio = new AC();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch (err) {
      audio = null;
    }
  }

  function tone(freq, dur = 0.1, vol = 0.05, delay = 0, type = 'square', to = 0) {
    if (muted || !audio) return;
    try {
      const t0 = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (err) {
      /* never let audio break the game */
    }
  }

  const sfx = {
    start() {
      tone(523.25, 0.12, 0.045, 0.0, 'square');
      tone(659.25, 0.12, 0.045, 0.08, 'square');
      tone(783.99, 0.12, 0.045, 0.16, 'square');
      tone(1046.5, 0.28, 0.045, 0.24, 'square');
    },
    catchGift(combo) {
      const base = 740 + (combo % 4) * 30;
      tone(base, 0.055, 0.05, 0.0, 'square');
      tone(base * 1.335, 0.085, 0.05, 0.055, 'square');
      tone(base * 2, 0.06, 0.02, 0.1, 'triangle');
    },
    missGift() {
      tone(330, 0.16, 0.07, 0.0, 'triangle', 150);
      tone(220, 0.2, 0.05, 0.12, 'triangle', 120);
    },
    redHit() {
      tone(880, 0.06, 0.055, 0.0, 'square');
      tone(880, 0.06, 0.055, 0.09, 'square');
      tone(190, 0.42, 0.085, 0.18, 'sawtooth', 50);
      tone(120, 0.3, 0.055, 0.2, 'square', 45);
    },
    gameOver() {
      tone(392, 0.16, 0.05, 0.0, 'triangle');
      tone(329.63, 0.16, 0.05, 0.16, 'triangle');
      tone(261.63, 0.16, 0.05, 0.32, 'triangle');
      tone(196, 0.42, 0.06, 0.48, 'triangle');
    },
    unmute() {
      tone(880, 0.06, 0.04, 0.0, 'square');
    },
  };

  function refreshMuteBtn() {
    muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.setAttribute('aria-label', muted ? 'Turn sound on' : 'Mute sound');
  }

  /* ------------------------------------------------------------------ *
   *  Game state
   * ------------------------------------------------------------------ */
  let state = 'start'; // start | playing | paused | dying | gameover

  let score = 0;
  let lives = START_LIVES;
  let elapsed = 0;
  let best = 0;
  {
    const saved = parseInt(storageGet(STORAGE_BEST), 10);
    if (Number.isFinite(saved) && saved > 0) best = saved;
  }
  let bestAtStart = best;

  let bagX = W / 2;
  let bagTargetX = bagX;
  let bagMode = 'pointer'; // 'pointer' | 'keys'
  let bagKick = 0;
  let keys = { left: false, right: false };
  let activePointer = null;

  let presents = [];
  let particles = [];
  let popups = [];
  let flakes = [];
  let snowT = 0;

  let spawnTimer = START_DELAY;
  let spawnCount = 0;
  let redStreak = 0;

  let shake = 0;
  let flashRed = 0;
  let overTimer = 0;
  let overReason = '';

  let lastTime = 0;

  /* ------------------------------------------------------------------ *
   *  Snow
   * ------------------------------------------------------------------ */
  function initFlakes() {
    flakes = [];
    for (let i = 0; i < 34; i++) {
      flakes.push({
        x: rand(0, W),
        y: rand(0, H),
        sp: rand(13, 31),
        size: Math.random() < 0.22 ? 2 : 1,
        drift: rand(3, 9),
        phase: rand(0, Math.PI * 2),
        alpha: rand(0.3, 0.72),
      });
    }
  }

  function updateFlakes(dt) {
    snowT += dt;
    for (const f of flakes) {
      f.y += f.sp * dt;
      f.x += Math.cos(f.phase + snowT * 0.9) * f.drift * dt;
      if (f.x < -3) f.x = W + 2;
      if (f.x > W + 3) f.x = -2;
      if (f.y > H + 3) {
        f.y = -3;
        f.x = rand(0, W);
      }
    }
  }

  function drawFlakes(g) {
    for (const f of flakes) {
      g.fillStyle = `rgba(226, 238, 255, ${f.alpha})`;
      g.fillRect(Math.round(f.x), Math.round(f.y), f.size, f.size);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Particles & popups
   * ------------------------------------------------------------------ */
  function burst(x, y, colors, count, minSpeed, maxSpeed, lift, gravity, minLife, maxLife) {
    for (let i = 0; i < count; i++) {
      const ang = rand(0, Math.PI * 2);
      const sp = rand(minSpeed, maxSpeed);
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - lift,
        gravity,
        life: rand(minLife, maxLife),
        age: 0,
        size: Math.random() < 0.3 ? 2 : 1,
        color: colors[(Math.random() * colors.length) | 0],
      });
    }
    if (particles.length > 180) particles.splice(0, particles.length - 180);
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  function drawParticles(g) {
    for (const p of particles) {
      const t = p.age / p.life;
      g.globalAlpha = clamp(1 - t * t, 0, 1);
      g.fillStyle = p.color;
      g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    g.globalAlpha = 1;
  }

  function addPopup(text, x, y, color, dur = 0.7) {
    popups.push({ text, x, y, color, age: 0, dur });
  }

  function updatePopups(dt) {
    for (let i = popups.length - 1; i >= 0; i--) {
      popups[i].age += dt;
      if (popups[i].age >= popups[i].dur) popups.splice(i, 1);
    }
  }

  function drawPopups(g) {
    for (const p of popups) {
      const t = clamp(p.age / p.dur, 0, 1);
      const y = p.y - t * 16;
      const alpha = t < 0.15 ? t / 0.15 : clamp(1 - (t - 0.15) / 0.85, 0, 1);
      g.globalAlpha = alpha;
      drawPixelText(g, p.text, p.x + 1, y + 1, 'rgba(4, 9, 20, 0.8)', 1, 'center');
      drawPixelText(g, p.text, p.x, y, p.color, 1, 'center');
    }
    g.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   *  Difficulty & fair spawning
   * ------------------------------------------------------------------ */
  function difficultyAt(t) {
    return clamp(t / RUN_RAMP, 0, 1);
  }
  function fallSpeedAt(d) {
    return 94 + 48 * d; // 94 -> 142 logical px/s
  }
  function spawnGapAt(d) {
    return 1.02 - 0.42 * d; // 1.02 -> 0.60 s
  }
  function redChanceAt(d) {
    return 0.22 + 0.14 * d; // 22% -> 36%
  }

  // Is it fair to drop a present of `kind` at column `cx`, arriving at catch line at `eta`?
  function spawnIsFair(kind, cx, eta) {
    for (let i = 0; i < presents.length; i++) {
      const p = presents[i];
      if (p.missed) continue; // already resolved (missed), just falling to the snow
      const dt = Math.abs(p.eta - eta);
      if (dt >= SPAWN_WINDOW) continue;
      const sep = Math.abs(p.cx - cx);
      const curRed = kind === 'red';
      const otherRed = p.kind === 'red';

      if (!curRed && !otherRed) {
        // Two greens: allowed if the bag can comfortably reach both in time, or catch both at once.
        const needTime = Math.max(0, sep - 2 * OVERLAP_GREEN) / REACH_SPEED * SAFETY;
        if (dt < needTime) return false;
      } else if (curRed !== otherRed) {
        // Green + red arriving close together: keep their lanes far apart so catching the
        // green never forces the bag through the red.
        if (sep < MIXED_MIN_SEP) return false;
      } else {
        // Two reds: don't let them clump into one fat wall.
        if (sep < RED_RED_MIN_SEP) return false;
      }
    }
    return true;
  }

  function trySpawn() {
    const d = difficultyAt(elapsed);
    const forceGreen = spawnCount < ONBOARDING_GREENS || redStreak >= 2;
    let isRed = false;
    if (!forceGreen) {
      isRed = Math.random() < redChanceAt(d);
      // Always keep at least one catchable green in play.
      if (isRed && !presents.some((p) => !p.missed && p.kind === 'green')) isRed = false;
    }

    const kind = isRed ? 'red' : 'green';
    const w = isRed ? BOTTLE_W : GIFT_W;
    const h = isRed ? BOTTLE_H : GIFT_H;
    const speed = fallSpeedAt(d) * rand(0.95, 1.05);

    for (let attempt = 0; attempt < 80; attempt++) {
      const cx = Math.floor(rand(16, 165)); // 16..164
      const eta = elapsed + (CATCH_Y - (START_Y + h)) / speed;
      if (!spawnIsFair(kind, cx, eta)) continue;

      presents.push({
        kind,
        x: cx - w / 2,
        y: START_Y,
        w,
        h,
        cx,
        speed,
        eta,
        missed: false,
      });
      spawnCount++;
      redStreak = isRed ? redStreak + 1 : 0;
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   *  Events during play
   * ------------------------------------------------------------------ */
  function caughtGreen(p) {
    score++;
    bagKick = 0.14;
    burst(p.cx, CATCH_Y - 2, ['#6fe5a1', '#2fbf71', '#ffd166', '#ffffff'], 14, 18, 85, 30, 120, 0.25, 0.6);
    addPopup('+1', p.cx, CATCH_Y - 12, '#ffd166', 0.7);
    sfx.catchGift(score);
    if (score > best) {
      best = score;
      storageSet(STORAGE_BEST, String(best));
    }
  }

  function missedGreen(p) {
    lives = Math.max(0, lives - 1);
    shake = Math.max(shake, 0.22);
    addPopup('-1', p.cx, CATCH_Y - 12, '#ff6b78', 0.75);
    burst(p.cx, CATCH_Y - 1, ['#9fb7dd', '#dbe7fb', '#ffffff'], 7, 10, 34, 14, 60, 0.2, 0.42);
    sfx.missGift();
    if (lives <= 0) beginDying('lives');
  }

  function hitRed(p) {
    flashesOnHit();
    burst(p.cx, CATCH_Y - 3, ['#ff4d5e', '#ffd166', '#ffffff', '#e63946', '#ff9aa5'], 24, 25, 110, 35, 150, 0.3, 0.75);
    sfx.redHit();
    beginDying('red');
  }

  function flashesOnHit() {
    flashRed = 1;
    shake = 1;
  }

  function beginDying(reason) {
    state = 'dying';
    overReason = reason;
    overTimer = reason === 'red' ? 0.85 : 0.7;
    keys.left = false;
    keys.right = false;
    activePointer = null;
  }

  /* ------------------------------------------------------------------ *
   *  Game flow
   * ------------------------------------------------------------------ */
  function startGame() {
    ensureAudio();
    sfx.start();

    score = 0;
    lives = START_LIVES;
    elapsed = 0;
    bestAtStart = best;

    presents = [];
    particles = [];
    popups = [];

    spawnTimer = START_DELAY;
    spawnCount = 0;
    redStreak = 0;

    bagX = W / 2;
    bagTargetX = bagX;
    bagMode = 'pointer';
    bagKick = 0;
    keys.left = false;
    keys.right = false;
    activePointer = null;

    shake = 0;
    flashRed = 0;
    overTimer = 0;
    overReason = '';

    restartBtn.disabled = false;

    state = 'playing';
    startOverlay.hidden = true;
    pauseOverlay.hidden = true;
    overOverlay.hidden = true;
    lastTime = performance.now();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    keys.left = false;
    keys.right = false;
    activePointer = null;
    pauseOverlay.hidden = false;
  }

  function resumeGame() {
    if (state !== 'paused') return;
    ensureAudio();
    state = 'playing';
    pauseOverlay.hidden = true;
    lastTime = performance.now();
  }

  function showGameOver() {
    state = 'gameover';
    if (score > best) {
      best = score;
      storageSet(STORAGE_BEST, String(best));
    }

    finalScoreEl.textContent = String(score);
    finalBestEl.textContent = String(best);
    newBestEl.hidden = !(score > bestAtStart && score > 0);
    overReasonEl.textContent =
      overReason === 'red'
        ? 'You grabbed a Ketchup Red present!'
        : 'You missed 3 green gifts!';

    overOverlay.hidden = false;
    restartBtn.disabled = true;

    // Small guard so a finger still on the screen (or a mashed key) can't instantly restart.
    window.setTimeout(() => {
      if (state !== 'gameover') return;
      restartBtn.disabled = false;
      try {
        restartBtn.focus({ preventScroll: true });
      } catch (err) {
        restartBtn.focus();
      }
    }, GAMEOVER_GUARD_MS);

    sfx.gameOver();
  }

  /* ------------------------------------------------------------------ *
   *  Input
   * ------------------------------------------------------------------ */
  function pointerToBagX(e) {
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0) return bagTargetX;
    return clamp(((e.clientX - r.left) / r.width) * W, BAG_X_MIN, BAG_X_MAX);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing') return;
    if (e.pointerType !== 'mouse') {
      if (activePointer !== null) return; // ignore extra fingers
      activePointer = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        /* not fatal */
      }
    }
    bagMode = 'pointer';
    bagTargetX = pointerToBagX(e);
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (state !== 'playing') return;
    if (e.pointerType === 'mouse') {
      if (activePointer !== null) return;
      bagMode = 'pointer';
      bagTargetX = pointerToBagX(e);
      return;
    }
    if (activePointer === null || e.pointerId !== activePointer) return;
    bagMode = 'pointer';
    bagTargetX = pointerToBagX(e);
    e.preventDefault();
  });

  function releasePointer(e) {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    if (e.pointerType !== 'mouse') {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* already released */
      }
    }
  }
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);

  window.addEventListener('keydown', (e) => {
    const left = e.code === 'ArrowLeft' || e.code === 'KeyA';
    const right = e.code === 'ArrowRight' || e.code === 'KeyD';
    if (left || right) {
      if (state === 'playing') {
        if (left) keys.left = true;
        if (right) keys.right = true;
        bagMode = 'keys';
        e.preventDefault();
      }
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (e.repeat) return;
      if (state === 'playing') {
        pauseGame();
        e.preventDefault();
      } else if (state === 'paused') {
        ensureAudio();
        resumeGame();
        e.preventDefault();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  });

  window.addEventListener('blur', () => {
    keys.left = false;
    keys.right = false;
    pauseGame();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseGame();
  });

  startBtn.addEventListener('click', startGame);
  restartBtn.addEventListener('click', startGame);
  resumeBtn.addEventListener('click', resumeGame);

  muteBtn.addEventListener('click', () => {
    muted = !muted;
    storageSet(STORAGE_MUTED, muted ? '1' : '0');
    refreshMuteBtn();
    if (!muted) {
      ensureAudio();
      sfx.unmute();
    }
  });

  /* ------------------------------------------------------------------ *
   *  Update
   * ------------------------------------------------------------------ */
  function updateBag(dt) {
    if (bagMode === 'keys') {
      const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      bagX = clamp(bagX + dir * BAG_SPEED * dt, BAG_X_MIN, BAG_X_MAX);
      bagTargetX = bagX;
    } else {
      const k = 1 - Math.exp(-BAG_FOLLOW * dt);
      bagX += (bagTargetX - bagX) * k;
      if (Math.abs(bagTargetX - bagX) < 0.05) bagX = bagTargetX;
    }
  }

  function updatePresents(dt) {
    for (let i = presents.length - 1; i >= 0; i--) {
      const p = presents[i];
      const prevBottom = p.y + p.h;
      p.y += p.speed * dt;
      const bottom = p.y + p.h;

      if (!p.missed && prevBottom < CATCH_Y && bottom >= CATCH_Y) {
        // Swept check: the present crossed the catch line this frame.
        if (state === 'playing') {
          const dx = Math.abs(p.cx - bagX);
          if (p.kind === 'green') {
            if (dx <= OVERLAP_GREEN) {
              caughtGreen(p);
              presents.splice(i, 1);
              continue;
            }
            p.missed = true;
            missedGreen(p);
            // If that took the last life, state is now 'dying'; the present still falls
            // to the snow and puffs there.
          } else if (dx <= OVERLAP_RED) {
            hitRed(p);
            presents.splice(i, 1);
            continue;
          }
        } else {
          // During the short dying animation, presents are no longer catchable.
          p.missed = true;
        }
      }

      if (p.missed && bottom >= LAND_Y) {
        burst(
          p.cx,
          LAND_Y,
          p.kind === 'red' ? ['#ffffff', '#d5e4f5', '#ff8f99'] : ['#ffffff', '#d5e4f5', '#b9d2ec'],
          6, 8, 26, 12, 35, 0.2, 0.4
        );
        presents.splice(i, 1);
        continue;
      }

      if (bottom > H + 30) presents.splice(i, 1);
    }
  }

  function update(dt) {
    if (state === 'paused') return;

    updateFlakes(dt);
    updateParticles(dt);
    updatePopups(dt);
    bagKick = Math.max(0, bagKick - dt);
    shake = Math.max(0, shake - dt * 2.6);
    flashRed = Math.max(0, flashRed - dt * 2.2);

    if (state === 'playing') {
      elapsed += dt;
      updateBag(dt);

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        if (trySpawn()) {
          spawnTimer = spawnGapAt(difficultyAt(elapsed));
        } else {
          spawnTimer = 0.08; // column was too crowded, try again shortly
        }
      }

      updatePresents(dt);
    } else if (state === 'dying') {
      updatePresents(dt);
      overTimer -= dt;
      if (overTimer <= 0) showGameOver();
    }
  }

  /* ------------------------------------------------------------------ *
   *  Draw
   * ------------------------------------------------------------------ */
  function drawHud(g) {
    drawHudText(g, 'SCORE ' + score, 6, 5, '#f4f8ff', 'left');
    for (let i = 0; i < START_LIVES; i++) {
      g.drawImage(i < lives ? heartFullImg : heartEmptyImg, 6 + i * 10, 16);
    }
    drawHudText(g, 'BEST ' + best, 174, 17, '#ffd166', 'right');
  }

  function draw() {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#071127';
    ctx.fillRect(0, 0, W, H);

    // Screen shake (skipped for players who prefer reduced motion).
    const amp = REDUCED_MOTION ? 0 : shake * 3.2;
    const sx = amp > 0.1 ? Math.round(rand(-amp, amp)) : 0;
    const sy = amp > 0.1 ? Math.round(rand(-amp, amp)) : 0;

    ctx.save();
    ctx.translate(sx, sy);

    ctx.drawImage(bgCanvas, 0, 0);
    drawFlakes(ctx);

    for (const p of presents) {
      ctx.drawImage(p.kind === 'red' ? bottleImg : giftImg, Math.round(p.x), Math.round(p.y));
    }

    // Sack (dips down 1px for a moment when a gift lands in it)
    const bagDip = bagKick > 0.07 ? 1 : 0;
    ctx.drawImage(bagImg, Math.round(bagX) - BAG_HALF, BAG_Y + bagDip);

    drawParticles(ctx);
    drawPopups(ctx);
    ctx.restore();

    if (state === 'playing' || state === 'paused' || state === 'dying') {
      drawHud(ctx);
    }

    if (flashRed > 0) {
      ctx.fillStyle = `rgba(230, 57, 70, ${clamp(flashRed, 0, 1) * 0.38})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Main loop
   * ------------------------------------------------------------------ */
  function frame(now) {
    window.requestAnimationFrame(frame);
    if (!lastTime) lastTime = now;
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (dt < 0) dt = 0;
    if (dt > DT_MAX) dt = DT_MAX;
    update(dt);
    draw();
  }

  /* ------------------------------------------------------------------ *
   *  Viewport sizing (mobile browser address bars, rotation, etc.)
   * ------------------------------------------------------------------ */
  function syncViewportHeight() {
    const vv = window.visualViewport;
    const h = Math.round(vv ? vv.height : window.innerHeight);
    document.documentElement.style.setProperty('--app-h', Math.max(1, h) + 'px');
  }

  window.addEventListener('resize', syncViewportHeight);
  window.addEventListener('orientationchange', syncViewportHeight);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', syncViewportHeight);

  /* ------------------------------------------------------------------ *
   *  Boot
   * ------------------------------------------------------------------ */
  syncViewportHeight();
  refreshMuteBtn();
  initFlakes();
  lastTime = performance.now();
  window.requestAnimationFrame(frame);

  /* Read-only QA hook, active only when the page is opened with ?debug */
  if (new URLSearchParams(window.location.search).has('debug')) {
    window.__holidayDrop = {
      snapshot() {
        return {
          state, score, lives, best, elapsed, bagX, bagTargetX, bagMode,
          spawnCount, redStreak, muted,
          presents: presents.map((p) => ({
            kind: p.kind, cx: p.cx, x: p.x, y: p.y, h: p.h, speed: p.speed, eta: p.eta, missed: p.missed,
          })),
        };
      },
    };
  }
})();
