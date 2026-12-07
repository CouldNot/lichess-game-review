// In-page Game Review integrated directly into Lichess's Analysis Board & move list.
// - Embeds move-quality badges inline into Lichess's native move list (.tview2 / rm6).
// - Docks a compact Coach Card + Key Moment fast-forward bar at the top of Lichess's sidebar.
// - Renders the active move's icon badge and best-move arrow over cg-board.
// Exposes window.__lgrOpenReview({ review, meta, onClose }) for content.js.
(() => {
  const BOOK_SVG = `<svg viewBox="0 0 24 24" width="66%" height="66%" fill="currentColor" aria-hidden="true"><path d="M11.2 6.4C9.7 5.2 7.4 4.6 4.5 4.6c-.8 0-1.5.7-1.5 1.5v11.4c0 .8.7 1.5 1.5 1.5 2.7 0 4.9.5 6.7 1.6V6.4zm1.6 0v14.2c1.8-1.1 4-1.6 6.7-1.6.8 0 1.5-.7 1.5-1.5V6.1c0-.8-.7-1.5-1.5-1.5-2.9 0-5.2.6-6.7 1.8z"/></svg>`;
  const META_LABELS = {
    brilliant:  { name: 'Brilliant',  glyph: '!!', color: '#1fb5a8' },
    great:      { name: 'Great',      glyph: '!',  color: '#4b8fd6' },
    best:       { name: 'Best',       glyph: '★',  color: '#5fae3e' },
    excellent:  { name: 'Excellent',  glyph: '✓',  color: '#86b84a' },
    good:       { name: 'Good',       glyph: '✓',  color: '#9bb37a' },
    book:       { name: 'Book',       glyph: '≡',  svg: BOOK_SVG, color: '#a88865' },
    forced:     { name: 'Forced',     glyph: '→',  color: '#7f8c8d' },
    inaccuracy: { name: 'Inaccuracy', glyph: '?!', color: '#e6b422' },
    mistake:    { name: 'Mistake',    glyph: '?',  color: '#e58f2a' },
    miss:       { name: 'Miss',       glyph: '✕',  color: '#e05a47' },
    blunder:    { name: 'Blunder',    glyph: '??', color: '#cc3333' },
  };
  const ARROW_COLORS = {
    green:  '#5fae3e',
    red:    '#e05a47',
    blue:   '#4b8fd6',
    orange: '#e58f2a',
  };
  const TABLE_ORDER = ['brilliant', 'great', 'book', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

  function arrowForPly(p, viewerColor) {
    if (!p) return null;
    const toArrow = (uci, color) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color });
    const isPunish = p.label === 'blunder' || (p.label === 'mistake' && p.tacticalError);
    if (isPunish && p.reply) {
      return toArrow(p.reply, p.color === viewerColor ? 'red' : 'blue');
    }
    if ((p.label === 'miss' || p.label === 'inaccuracy' || p.label === 'mistake' || p.label === 'blunder') && p.best && p.best !== p.uci) {
      return toArrow(p.best, 'green');
    }
    if (p.label === 'brilliant' && p.reply && ((p.replySan && p.replySan.includes('x')) || (p.to && p.reply.slice(2, 4) === p.to))) {
      return toArrow(p.reply, 'orange');
    }
    return null;
  }

  function formatEval(score) {
    if (!score) return '';
    if ('mate' in score) return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`;
    const pawns = score.cp / 100;
    return pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
  }

  function squareToCoords(sq, flipped) {
    const file = sq.charCodeAt(0) - 97; // 0..7
    const rank = Number(sq[1]) - 1;     // 0..7
    return flipped ? { col: 7 - file, row: rank } : { col: file, row: 7 - rank };
  }

  function dispatchPress(el) {
    if (!el) return;
    const ptr = { bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, isPrimary: true, pointerType: 'mouse' };
    const mouse = { bubbles: true, cancelable: true, view: window, button: 0, buttons: 1 };
    if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerdown', ptr));
    el.dispatchEvent(new MouseEvent('mousedown', mouse));
    if (typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent('pointerup', { ...ptr, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...mouse, buttons: 0 }));
    el.click();
  }

  function sendKey(key, keyCode) {
    const opts = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent('keydown', opts));
    document.body.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  function getLichessMoves() {
    const roundMoves = document.querySelectorAll('rm6 l4x kwdb');
    if (roundMoves.length) return [...roundMoves];
    const tview = document.querySelector('.tview2');
    if (tview) {
      const main = [...tview.querySelectorAll('kwdb, move')].filter((el) => {
        if (el.classList.contains('empty')) return false;
        if (el.closest('lines, .tview2-branch, interrupt, comment')) return false;
        if (el.querySelector('kwdb, move')) return false;
        const txt = el.textContent.trim();
        // Real chess moves always start with a piece, file, or castling (excludes "...", move numbers, etc.)
        return /^[KQRBNa-hO]/.test(txt);
      });
      if (main.length) return main;
    }
    return [];
  }

  function readLichessPieceImages() {
    const board = document.querySelector('cg-board');
    if (!board) return {};
    const map = {};
    const roles = [['k', 'king'], ['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight'], ['p', 'pawn']];
    const els = [];
    for (const color of ['white', 'black']) {
      for (const [ch, role] of roles) {
        const el = document.createElement('piece');
        el.className = `${color} ${role}`;
        el.style.cssText = 'visibility:hidden;pointer-events:none;width:1px;height:1px;';
        board.append(el);
        els.push({ key: color === 'white' ? ch.toUpperCase() : ch, el });
      }
    }
    for (const { key, el } of els) {
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg !== 'none') map[key] = bg;
      el.remove();
    }
    return map;
  }

  function readLichessPosition() {
    const moves = getLichessMoves();
    const idx = moves.findIndex((el) => el.classList.contains('a1t') || el.classList.contains('active'));
    if (idx >= 0) return { ply: idx + 1, inVariation: false };
    const tview = document.querySelector('.tview2, rm6');
    if (tview && tview.querySelector('move.active, move.a1t, kwdb.active, kwdb.a1t')) {
      return { ply: null, inVariation: true };
    }
    if (moves.length) return { ply: 0, inVariation: false };
    const h = /^#(\d+)$/.exec(location.hash);
    if (h) return { ply: Number(h[1]), inVariation: false };
    return null;
  }

  function readLichessActivePly() {
    const pos = readLichessPosition();
    return pos && !pos.inVariation ? pos.ply : null;
  }

  function navigateLichessToPly(ply) {
    const target = Math.max(0, ply);
    const moves = getLichessMoves();

    if (target === 0) {
      const firstBtn = document.querySelector('button[data-act="first"], .fbt[data-act="first"], .analyse__controls button:first-of-type');
      if (firstBtn) dispatchPress(firstBtn);
    } else if (moves[target - 1]) {
      dispatchPress(moves[target - 1]);
    }

    const afterDirect = readLichessActivePly();
    if (afterDirect === target) return;

    if (target === 0) {
      sendKey('ArrowUp', 38);
      return;
    }
    let cur = afterDirect;
    if (cur == null) {
      sendKey('ArrowUp', 38);
      cur = 0;
    }
    const delta = target - cur;
    if (delta === 0) return;
    if (delta < 0 && Math.abs(delta) > target) {
      sendKey('ArrowUp', 38);
      for (let i = 0; i < target; i++) sendKey('ArrowRight', 39);
    } else if (delta > 0) {
      for (let i = 0; i < delta; i++) sendKey('ArrowRight', 39);
    } else {
      for (let i = 0; i < -delta; i++) sendKey('ArrowLeft', 37);
    }
  }

  let activeInstance = null;

  function openReview({ review, meta, onClose }) {
    if (activeInstance) activeInstance.destroy();

    const plies = review.plies || [];
    const keyIndices = [];
    plies.forEach((p, idx) => { if (p.keyMoment) keyIndices.push(idx + 1); });
    let currentPly = 0;
    let inVariation = false;
    let lineSession = null; // { ply, step } when stepping through a PV line on the overlay board
    let pieceImages = null;

    const isLight = (() => {
      if (document.documentElement.classList.contains('light') || document.body.classList.contains('light')) return true;
      if (document.documentElement.classList.contains('dark') || document.body.classList.contains('dark')
        || document.documentElement.classList.contains('transp') || document.body.classList.contains('transp')) return false;
      const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
      return m && m.length >= 3 ? (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) > 140 : false;
    })();
    // ---- 1. Inline styles for badges embedded directly in Lichess's move list ----
    const inlineStyle = document.createElement('style');
    inlineStyle.id = 'lgr-inline-styles';
    inlineStyle.textContent = `
      .lgr-inline-badge {
        display: inline-flex !important; align-items: center; justify-content: center;
        width: 20px; height: 20px; margin-left: 6px; border-radius: 50%;
        color: #fff !important; font: 900 13px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
        letter-spacing: -0.04em; align-self: center; vertical-align: -2px;
        pointer-events: none; flex-shrink: 0;
        box-shadow: 0 1px 3px rgba(0,0,0,.38);
      }
      .lgr-inline-badge.lgr-wide {
        font-size: 11px !important;
      }
      .lgr-key-move {
        color: var(--lgr-key-color) !important;
        font-weight: 600 !important;
        align-items: center !important;
      }
      .lgr-key-move.a1t,
      .lgr-key-move.active {
        background: color-mix(in srgb, var(--lgr-key-color, #5fae3e) ${isLight ? '18%, #ffffff' : '22%, #2e2b28'}) !important;
        color: var(--lgr-key-color) !important;
      }
      cg-board square.last-move {
        background-color: var(--lgr-move-tint, rgba(155, 199, 0, 0.41)) !important;
      }
      html:not(.lgr-in-variation) .cg-wrap svg.cg-shapes {
        opacity: 0 !important;
      }
      html.lgr-show-line cg-board piece,
      html.lgr-show-line cg-board square {
        opacity: 0 !important;
      }
      .lgr-summary-mode > :not(#lgr-review-bar-host) {
        display: none !important;
      }
      .lgr-summary-mode > #lgr-review-bar-host {
        flex: 1 1 auto !important;
        min-height: 0 !important;
        display: flex !important;
        flex-direction: column !important;
      }
    `;
    document.head.append(inlineStyle);

    // Stamp move-quality icons directly into Lichess's move list for key moments only
    // (every move still shows its icon on the board itself when stepped through).
    function decorateLichessMoves() {
      const moves = getLichessMoves();
      const count = Math.min(moves.length, plies.length);
      for (let i = 0; i < count; i++) {
        const el = moves[i];
        const p = plies[i];
        if (!el || !p || !p.keyMoment) continue;
        const info = META_LABELS[p.label] || META_LABELS.best;
        if (!el.classList.contains('lgr-key-move')) el.classList.add('lgr-key-move');
        el.style.setProperty('--lgr-key-color', info.color);
        let badge = el.querySelector(':scope > .lgr-inline-badge');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = `lgr-inline-badge${!info.svg && info.glyph.length > 1 ? ' lgr-wide' : ''}`;
          if (info.svg) badge.innerHTML = info.svg;
          else badge.textContent = info.glyph;
          badge.style.background = info.color;
          badge.title = `${info.name}: ${p.explanation || p.san}`;
          el.append(badge);
        }
      }
    }

    function clearLichessMoves() {
      document.querySelectorAll('.lgr-inline-badge').forEach((el) => el.remove());
      document.querySelectorAll('.lgr-key-move').forEach((el) => {
        el.classList.remove('lgr-key-move');
        el.style.removeProperty('--lgr-key-color');
      });
    }

    // ---- 2. Board overlay (icon badge + best-move arrow over cg-board) ----
    const boardHost = document.createElement('div');
    boardHost.id = 'lgr-board-overlay-host';
    const boardRoot = boardHost.attachShadow({ mode: 'open' });
    boardRoot.innerHTML = `<style>
      :host { all: initial; }
      .overlay { position: fixed; pointer-events: none; z-index: 2147482990; overflow: visible; }
      .overlay[hidden] { display: none; }
      .demo-board { position: absolute; inset: 0; background-size: cover; border-radius: 2px; overflow: hidden; }
      .demo-board[hidden] { display: none; }
      .demo-sq { position: absolute; width: 12.5%; height: 12.5%; background: rgba(155, 199, 0, 0.45); }
      .demo-piece { position: absolute; width: 12.5%; height: 12.5%; background-size: cover; background-repeat: no-repeat; }
      svg.arrows { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; z-index: 2; }
      .best-arrow[hidden] { display: none; }
      .badge { position: absolute; border-radius: 50%; z-index: 3;
        display: flex; align-items: center; justify-content: center;
        color: #fff; font: 900 22px/1 system-ui, -apple-system, "Segoe UI", sans-serif;
        letter-spacing: -0.04em;
        box-shadow: 0 2px 6px rgba(0,0,0,.42);
        transform: translate(-55%, -35%); }
      .badge[hidden] { display: none; }
    </style>
    <div class="overlay" hidden>
      <div class="demo-board" hidden></div>
      <svg class="arrows" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          ${Object.entries(ARROW_COLORS).map(([name, hex]) =>
            `<marker id="lgr-head-${name}" markerWidth="4" markerHeight="4" refX="2.4" refY="2" orient="auto">
              <polygon points="0 0, 4 2, 0 4" fill="${hex}" fill-opacity="0.88" />
            </marker>`).join('')}
        </defs>
        <line class="best-arrow" x1="0" y1="0" x2="0" y2="0" stroke="#5fae3e" stroke-opacity="0.82"
          stroke-width="2.1" stroke-linecap="round" marker-end="url(#lgr-head-green)" hidden />
      </svg>
      <div class="badge" hidden></div>
    </div>`;
    const overlayEl = boardRoot.querySelector('.overlay');
    const demoBoardEl = boardRoot.querySelector('.demo-board');
    const badgeEl = boardRoot.querySelector('.badge');
    const arrowEl = boardRoot.querySelector('.best-arrow');
    document.body.append(boardHost);

    // ---- 3. Compact docked Game Review bar inside Lichess's sidebar ----
    const sidebar = document.querySelector('.analyse__tools, .round__app__table');
    const panelHost = document.createElement('div');
    panelHost.id = 'lgr-review-bar-host';
    const docked = Boolean(sidebar);
    const root = panelHost.attachShadow({ mode: 'open' });

    const wName = meta?.white?.name || 'White';
    const bName = meta?.black?.name || 'Black';
    const wAcc = review.summary?.white?.accuracy;
    const bAcc = review.summary?.black?.accuracy;
    const wCounts = review.summary?.white?.counts || {};
    const bCounts = review.summary?.black?.counts || {};

    const tableRowsHtml = TABLE_ORDER.map((cat) => {
      const info = META_LABELS[cat];
      const wc = wCounts[cat] || 0;
      const bc = bCounts[cat] || 0;
      const iconHtml = info.svg || info.glyph;
      const wide = !info.svg && info.glyph.length > 1 ? ' wide' : '';
      const cell = (color, count) => count > 0
        ? `<button class="tval clickable" type="button" data-color="${color}" data-cat="${cat}" title="Jump to first ${info.name} move" style="color:${info.color}">${count}</button>`
        : `<span class="tval" style="color:${info.color}">${count}</span>`;
      return `<div class="trow">
        <span class="tlabel">${info.name}</span>
        ${cell('white', wc)}
        <span class="ticon${wide}" style="background:${info.color}">${iconHtml}</span>
        ${cell('black', bc)}
      </div>`;
    }).join('');

    root.innerHTML = `<style>${BAR_CSS}</style>
      <section class="bar ${docked ? 'docked' : 'floating'}${isLight ? ' light' : ''}" aria-label="Game Review">
        <header class="head">
          <div class="head-title"><span class="star">★</span> Review</div>
          <div class="tabs" role="tablist">
            <button class="tab active" data-tab="summary" type="button" role="tab" aria-selected="true">Summary</button>
            <button class="tab" data-tab="review" type="button" role="tab" aria-selected="false">Moves</button>
          </div>
          <button class="close" type="button" title="Close Game Review (Esc)">×</button>
        </header>
        <div class="summary-view">
          <div class="sum-graph-slot"></div>
          <div class="players-grid">
            <span class="pg-label">Accuracy</span>
            <div class="player-col">
              <span class="pname" title="${wName}">${wName}</span>
              <span class="acc-box white">${wAcc != null ? wAcc.toFixed(1) : '—'}</span>
            </div>
            <div class="player-col">
              <span class="pname" title="${bName}">${bName}</span>
              <span class="acc-box black">${bAcc != null ? bAcc.toFixed(1) : '—'}</span>
            </div>
          </div>
          <div class="count-table">${tableRowsHtml}</div>
          <div class="sum-foot">
            <button class="btn key-next start-review" type="button">Start Review →</button>
          </div>
        </div>
        <div class="review-view" hidden>
          <div class="coach">
            <div class="coach-row">
              <span class="coach-icon">★</span>
              <span class="coach-move">Start</span>
              <span class="eval-pill">0.00</span>
            </div>
            <div class="coach-note" hidden></div>
            <div class="coach-extra" hidden>
              <div class="coach-actions">
                <button class="coach-action primary" type="button"></button>
                <div class="step-btns" hidden>
                  <button class="step-btn step-prev" type="button" title="Previous move (←)" aria-label="Previous move">‹</button>
                  <button class="step-btn step-next" type="button" title="Next move (→)" aria-label="Next move">›</button>
                </div>
                <button class="coach-action secondary" type="button" hidden></button>
              </div>
              <div class="coach-line" hidden></div>
            </div>
          </div>
          <div class="controls">
            <button class="btn key-prev" type="button" title="Previous key moment (P)" aria-label="Previous key moment">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            </button>
            <button class="btn key-next" type="button" title="Next key moment (Space / N)" aria-label="Next key moment">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
            </button>
          </div>
        </div>
      </section>`;
    if (sidebar) sidebar.prepend(panelHost);
    else document.body.append(panelHost);

    // ---- 4. Interactive Evaluation Graph (below Lichess's move list, above bottom controls) ----
    const graphHost = document.createElement('div');
    graphHost.id = 'lgr-eval-graph-host';
    const graphRoot = graphHost.attachShadow({ mode: 'open' });

    // Build smooth White win-probability points for ply 0..plies.length
    const evalWp = (score) => {
      if (!score) return null;
      if ('mate' in score) return score.mate > 0 ? 1 : 0;
      const cp = Math.max(-1000, Math.min(1000, score.cp));
      return 1 / (1 + Math.exp(-0.004 * cp));
    };
    const rawWps = [evalWp({ cp: 20 }), ...plies.map((p) => evalWp(p.evalAfter))];
    // Fill null (book/forced) points by linear interpolation between known neighbors
    const wps = [...rawWps];
    for (let i = 0; i < wps.length; i++) {
      if (wps[i] != null) continue;
      let prevIdx = i - 1;
      while (prevIdx >= 0 && wps[prevIdx] == null) prevIdx--;
      let nextIdx = i + 1;
      while (nextIdx < wps.length && wps[nextIdx] == null) nextIdx++;
      const a = prevIdx >= 0 ? wps[prevIdx] : 0.52;
      const b = nextIdx < wps.length ? wps[nextIdx] : a;
      const span = nextIdx - prevIdx;
      wps[i] = span > 0 && nextIdx < wps.length ? a + ((b - a) * (i - prevIdx)) / span : a;
    }

    const GW = 300, GH = 72;
    const xOf = (ply) => (plies.length ? (ply / plies.length) * GW : 0);
    const yOf = (ply) => Math.max(2, Math.min(GH - 2, (1 - (wps[ply] ?? 0.5)) * GH));
    const polyPts = [
      `0,${GH}`,
      ...wps.map((_, i) => `${xOf(i).toFixed(1)},${yOf(i).toFixed(1)}`),
      `${GW},${GH}`,
    ].join(' ');

    const keyDotsSvg = plies
      .filter((p) => p.keyMoment)
      .map((p) => {
        const info = META_LABELS[p.label] || META_LABELS.best;
        return `<circle class="kdot" data-ply="${p.ply}" cx="${xOf(p.ply).toFixed(1)}" cy="${yOf(p.ply).toFixed(1)}" r="4.2" fill="${info.color}" />`;
      }).join('');

    graphRoot.innerHTML = `<style>
      :host { all: initial; display: block; width: 100%; flex: 0 0 auto; box-sizing: border-box;
        padding: 0; background: ${isLight ? '#f0eeec' : '#1f1d1a'}; border-top: 1px solid ${isLight ? '#d8d5d1' : '#35322e'}; }
      .gwrap { position: relative; width: 100%; height: 72px; border-radius: 0; overflow: hidden;
        cursor: pointer; user-select: none; touch-action: none; }
      svg { display: block; width: 100%; height: 100%; }
      .hover-line[hidden], .active-dot[hidden] { display: none; }
      .tip { position: absolute; top: 4px; padding: 2px 6px; border-radius: 4px;
        background: rgba(24, 22, 20, 0.92); color: #f0eeeb; border: 1px solid #4a4640;
        font: 700 11px/1.25 system-ui, -apple-system, "Segoe UI", sans-serif;
        white-space: nowrap; pointer-events: none; z-index: 2; transform: translateX(-50%); }
      .tip[hidden] { display: none; }
    </style>
    <div class="gwrap" title="Click or drag to jump to any move">
      <svg viewBox="0 0 ${GW} ${GH}" preserveAspectRatio="none">
        <rect x="0" y="0" width="${GW}" height="${GH}" fill="#464442" />
        <polygon points="${polyPts}" fill="#ffffff" />
        <line x1="0" y1="${GH / 2}" x2="${GW}" y2="${GH / 2}" stroke="#c0bfbd" stroke-width="1.2" />
        <line class="hover-line" x1="0" y1="0" x2="0" y2="${GH}" stroke="rgba(255,255,255,0.55)" stroke-width="1.2" hidden />
        <line class="playhead" x1="0" y1="0" x2="0" y2="${GH}" stroke="#8c8a86" stroke-width="2.4" />
        ${keyDotsSvg}
        <circle class="active-dot" cx="0" cy="${GH / 2}" r="5.6" fill="#5fae3e" hidden />
      </svg>
      <div class="tip" hidden></div>
    </div>`;

    const gwrap = graphRoot.querySelector('.gwrap');
    const playheadEl = graphRoot.querySelector('.playhead');
    const activeDotEl = graphRoot.querySelector('.active-dot');
    const hoverLineEl = graphRoot.querySelector('.hover-line');
    const tipEl = graphRoot.querySelector('.tip');

    // Pin right at the bottom of Lichess's sidebar flex column (outside .tview2's scrollport,
    // directly above .analyse__controls's bottom arrow buttons).
    const bottomControls = document.querySelector('.analyse__controls, .round__app__table .ricons');
    if (sidebar) {
      sidebar.append(graphHost);
    } else if (bottomControls && bottomControls.parentElement) {
      bottomControls.before(graphHost);
    } else {
      panelHost.after(graphHost);
    }

    function syncGraph() {
      const x = xOf(currentPly);
      const y = yOf(currentPly);
      const p = currentPly > 0 ? plies[currentPly - 1] : null;
      const info = p ? (META_LABELS[p.label] || META_LABELS.best) : null;
      const col = info ? info.color : '#8c8a86';
      playheadEl.setAttribute('x1', x.toFixed(1));
      playheadEl.setAttribute('x2', x.toFixed(1));
      playheadEl.setAttribute('stroke', col);
      if (p) {
        activeDotEl.setAttribute('cx', x.toFixed(1));
        activeDotEl.setAttribute('cy', y.toFixed(1));
        activeDotEl.setAttribute('fill', col);
        activeDotEl.setAttribute('r', p.keyMoment ? '5.6' : '3.4');
        activeDotEl.removeAttribute('hidden');
      } else {
        activeDotEl.setAttribute('hidden', '');
      }
    }

    function plyFromEvent(e) {
      const r = gwrap.getBoundingClientRect();
      if (!r.width || !plies.length) return 0;
      const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      return Math.round(ratio * plies.length);
    }

    let draggingGraph = false;
    function showHover(e) {
      const ply = plyFromEvent(e);
      const r = gwrap.getBoundingClientRect();
      const xSvg = xOf(ply);
      hoverLineEl.setAttribute('x1', xSvg.toFixed(1));
      hoverLineEl.setAttribute('x2', xSvg.toFixed(1));
      hoverLineEl.removeAttribute('hidden');

      const p = ply > 0 ? plies[ply - 1] : null;
      const fmtShort = (score) => {
        if (!score) return '0.0';
        if ('mate' in score) return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`;
        const v = score.cp / 100;
        return v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1);
      };
      tipEl.textContent = p ? fmtShort(p.evalAfter) : '+0.2';
      tipEl.hidden = false;
      const px = Math.max(0, Math.min(r.width, e.clientX - r.left));
      const halfTip = (tipEl.offsetWidth || 80) / 2 + 6;
      const clampedPx = Math.max(halfTip, Math.min(r.width - halfTip, px));
      tipEl.style.left = `${clampedPx}px`;
    }

    gwrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      draggingGraph = true;
      gwrap.setPointerCapture?.(e.pointerId);
      stopAnimation();
      goToPly(plyFromEvent(e), true);
      showHover(e);
    });
    gwrap.addEventListener('pointermove', (e) => {
      showHover(e);
      if (draggingGraph) {
        stopAnimation();
        const ply = plyFromEvent(e);
        if (ply !== currentPly) goToPly(ply, true);
      }
    });
    gwrap.addEventListener('pointerup', () => { draggingGraph = false; });
    gwrap.addEventListener('pointercancel', () => { draggingGraph = false; });
    gwrap.addEventListener('pointerleave', () => {
      draggingGraph = false;
      hoverLineEl.setAttribute('hidden', '');
      tipEl.hidden = true;
    });

    // Mini preview eval graph inside the Summary tab (clicking jumps straight into Moves tab at that ply)
    const sumGraphSlot = root.querySelector('.sum-graph-slot');
    if (sumGraphSlot) {
      sumGraphSlot.innerHTML = `<div class="sum-gwrap" title="Click anywhere to jump to that move">
        <svg viewBox="0 0 ${GW} ${GH}" preserveAspectRatio="none">
          <rect x="0" y="0" width="${GW}" height="${GH}" fill="#464442" />
          <polygon points="${polyPts}" fill="#ffffff" />
          <line x1="0" y1="${GH / 2}" x2="${GW}" y2="${GH / 2}" stroke="#c0bfbd" stroke-width="1.2" />
          ${keyDotsSvg}
        </svg>
      </div>`;
      sumGraphSlot.querySelector('.sum-gwrap').addEventListener('click', (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const ply = r.width && plies.length ? Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * plies.length) : 0;
        setTab('review');
        goToPly(ply, true);
      });
    }

    const $ = (s) => root.querySelector(s);

    const myColor = meta?.color || 'white';
    let activeTab = 'summary';

    function setTab(tab) {
      activeTab = tab;
      const isSum = tab === 'summary';
      $('.summary-view').hidden = !isSum;
      $('.review-view').hidden = isSum;
      root.querySelectorAll('.tab').forEach((btn) => {
        const on = btn.dataset.tab === tab;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', String(on));
      });
      if (sidebar) sidebar.classList.toggle('lgr-summary-mode', isSum);
      if (!isSum) {
        decorateLichessMoves();
        syncBoardOverlay();
        syncGraph();
      }
    }

    function syncBoardOverlay() {
      const board = document.querySelector('cg-board');
      if (!board) { overlayEl.hidden = true; return; }
      const r = board.getBoundingClientRect();
      if (r.width < 100 || r.height < 100) { overlayEl.hidden = true; return; }

      overlayEl.hidden = false;
      overlayEl.style.left = `${r.left}px`;
      overlayEl.style.top = `${r.top}px`;
      overlayEl.style.width = `${r.width}px`;
      overlayEl.style.height = `${r.height}px`;

      const wrap = board.closest('.cg-wrap');
      const flipped = Boolean(wrap?.classList.contains('orientation-black'));

      // Step-through overlay board for "Show line" mode (transparent over Lichess's native board,
      // hiding only live pieces/squares via html.lgr-show-line and rendering Lichess's own piece set)
      if (lineSession) {
        const lp = lineSession.ply > 0 ? plies[lineSession.ply - 1] : null;
        const step = lp?.lineMoves?.[lineSession.step];
        if (step && step.board) {
          if (!pieceImages || !Object.keys(pieceImages).length) pieceImages = readLichessPieceImages();
          const fSq = squareToCoords(step.from, flipped);
          const tSq = squareToCoords(step.to, flipped);
          const frag = document.createDocumentFragment();
          for (const sq of [fSq, tSq]) {
            const hl = document.createElement('div');
            hl.className = 'demo-sq';
            hl.style.left = `${sq.col * 12.5}%`;
            hl.style.top = `${sq.row * 12.5}%`;
            frag.append(hl);
          }
          const ranks = step.board.split('/');
          for (let rIdx = 0; rIdx < 8; rIdx++) {
            let file = 0;
            for (const ch of ranks[rIdx]) {
              if (ch >= '1' && ch <= '8') { file += Number(ch); continue; }
              const col = flipped ? 7 - file : file;
              const row = flipped ? 7 - rIdx : rIdx;
              const bg = pieceImages[ch];
              if (bg) {
                const pc = document.createElement('div');
                pc.className = 'demo-piece';
                pc.style.left = `${col * 12.5}%`;
                pc.style.top = `${row * 12.5}%`;
                pc.style.backgroundImage = bg;
                frag.append(pc);
              }
              file++;
            }
          }
          demoBoardEl.replaceChildren(frag);
          demoBoardEl.hidden = false;
          badgeEl.hidden = true;
          // Show an arrow for the NEXT move in the line (if any) so the user sees what comes next
          const nextStep = lp.lineMoves[lineSession.step + 1];
          if (nextStep) {
            const nf = squareToCoords(nextStep.from, flipped);
            const nt = squareToCoords(nextStep.to, flipped);
            const x1 = (nf.col + 0.5) * 12.5, y1 = (nf.row + 0.5) * 12.5;
            const x2 = (nt.col + 0.5) * 12.5, y2 = (nt.row + 0.5) * 12.5;
            const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
            const trim = 2.6;
            arrowEl.setAttribute('stroke', ARROW_COLORS.green);
            arrowEl.setAttribute('marker-end', 'url(#lgr-head-green)');
            arrowEl.setAttribute('x1', String(x1));
            arrowEl.setAttribute('y1', String(y1));
            arrowEl.setAttribute('x2', String(x2 - (dx / len) * trim));
            arrowEl.setAttribute('y2', String(y2 - (dy / len) * trim));
            arrowEl.removeAttribute('hidden');
          } else {
            arrowEl.setAttribute('hidden', '');
          }
          return;
        }
      }
      demoBoardEl.hidden = true;

      const p = !inVariation && currentPly > 0 ? plies[currentPly - 1] : null;
      if (!p || !p.to) {
        document.documentElement.style.removeProperty('--lgr-move-tint');
        badgeEl.hidden = true;
        arrowEl.setAttribute('hidden', '');
        return;
      }

      const info = META_LABELS[p.label] || META_LABELS.best;
      document.documentElement.style.setProperty('--lgr-move-tint', `color-mix(in srgb, ${info.color} 48%, transparent)`);
      const { col, row } = squareToCoords(p.to, flipped);

      const sqSize = r.width / 8;
      const badgeSize = Math.round(sqSize * 0.42);
      const fontSize = Math.round(badgeSize * (info.glyph.length > 1 ? 0.54 : 0.66));
      badgeEl.hidden = false;
      if (info.svg) badgeEl.innerHTML = info.svg;
      else badgeEl.textContent = info.glyph;
      badgeEl.style.background = info.color;
      badgeEl.style.width = `${badgeSize}px`;
      badgeEl.style.height = `${badgeSize}px`;
      badgeEl.style.fontSize = `${fontSize}px`;
      badgeEl.style.left = `${(col + 1) * 12.5}%`;
      badgeEl.style.top = `${row * 12.5}%`;

      const arrow = arrowForPly(p, myColor);
      if (arrow) {
        const from = squareToCoords(arrow.from, flipped);
        const to = squareToCoords(arrow.to, flipped);
        const x1 = (from.col + 0.5) * 12.5;
        const y1 = (from.row + 0.5) * 12.5;
        const x2 = (to.col + 0.5) * 12.5;
        const y2 = (to.row + 0.5) * 12.5;
        const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
        const trim = 2.6;
        arrowEl.setAttribute('stroke', ARROW_COLORS[arrow.color] || ARROW_COLORS.green);
        arrowEl.setAttribute('marker-end', `url(#lgr-head-${arrow.color})`);
        arrowEl.setAttribute('x1', String(x1));
        arrowEl.setAttribute('y1', String(y1));
        arrowEl.setAttribute('x2', String(x2 - (dx / len) * trim));
        arrowEl.setAttribute('y2', String(y2 - (dy / len) * trim));
        arrowEl.removeAttribute('hidden');
      } else {
        arrowEl.setAttribute('hidden', '');
      }
    }

    function renderState() {
      document.documentElement.classList.toggle('lgr-in-variation', inVariation && !lineSession);
      document.documentElement.classList.toggle('lgr-show-line', Boolean(lineSession));
      const showingPly = lineSession ? lineSession.ply : currentPly;
      const p = (!inVariation || lineSession) && showingPly > 0 ? plies[showingPly - 1] : null;
      const coachIcon = $('.coach-icon');
      const coachMove = $('.coach-move');
      const evalPill = $('.eval-pill');
      const coachNote = $('.coach-note');
      const coachExtra = $('.coach-extra');
      const primaryAct = $('.coach-action.primary');
      const secondaryAct = $('.coach-action.secondary');
      const stepBtns = $('.step-btns');
      const stepPrev = $('.step-prev');
      const stepNext = $('.step-next');
      const coachLine = $('.coach-line');

      if (inVariation && !lineSession) {
        coachIcon.classList.remove('wide');
        coachIcon.textContent = '↳';
        coachIcon.style.background = '#6e6a64';
        coachMove.textContent = 'Variation';
        coachMove.style.color = isLight ? '#5c5853' : '#c7c5c1';
        evalPill.hidden = true;
        coachNote.hidden = true;
        coachExtra.hidden = false;
        primaryAct.hidden = false;
        primaryAct.textContent = 'Return to game';
        primaryAct.dataset.mode = 'return';
        stepBtns.hidden = true;
        secondaryAct.hidden = true;
        coachLine.hidden = true;
      } else if (!p) {
        coachIcon.classList.remove('wide');
        coachIcon.textContent = '★';
        coachIcon.style.background = '#3f7a2b';
        coachMove.textContent = 'Start';
        coachMove.style.color = isLight ? '#33302d' : '#e8e6e3';
        evalPill.hidden = false;
        evalPill.textContent = '+0.2';
        coachNote.hidden = true;
        coachExtra.hidden = true;
      } else {
        const info = META_LABELS[p.label] || META_LABELS.best;
        coachIcon.classList.toggle('wide', !info.svg && info.glyph.length > 1);
        if (info.svg) coachIcon.innerHTML = info.svg;
        else coachIcon.textContent = info.glyph;
        coachIcon.style.background = info.color;
        coachMove.textContent = info.name;
        coachMove.style.color = info.color;
        const ev = formatEval(p.evalAfter);
        evalPill.hidden = !ev;
        if (ev) evalPill.textContent = ev;
        const note = p.explanation || '';
        coachNote.hidden = !note;
        if (note) coachNote.textContent = note;
        if (p.lineMoves && p.lineMoves.length) {
          coachExtra.hidden = false;
          if (lineSession && lineSession.ply === p.ply) {
            primaryAct.hidden = true;
            stepBtns.hidden = false;
            stepPrev.disabled = lineSession.step <= 0;
            stepNext.disabled = lineSession.step >= p.lineMoves.length - 1;
            secondaryAct.hidden = false;
            secondaryAct.textContent = 'Exit';
            secondaryAct.dataset.mode = 'exit';
            coachLine.hidden = false;
            coachLine.innerHTML = p.lineMoves.map((m, idx) => {
              const cls = idx === lineSession.step ? 'lm active' : (idx < lineSession.step ? 'lm played' : 'lm');
              const txt = m.num ? `${m.num} ${m.san}` : m.san;
              return `<button class="${cls}" type="button" data-step="${idx}">${txt}</button>`;
            }).join('');
          } else {
            primaryAct.hidden = false;
            primaryAct.textContent = 'Show line';
            primaryAct.dataset.mode = 'show';
            stepBtns.hidden = true;
            secondaryAct.hidden = true;
            coachLine.hidden = true;
          }
        } else {
          coachExtra.hidden = true;
        }
      }

      const nextKey = keyIndices.find((k) => k > currentPly);
      const prevKey = [...keyIndices].reverse().find((k) => k < currentPly);
      $('.review-view .key-prev').disabled = isAnimating || prevKey == null;
      $('.review-view .key-next').disabled = isAnimating || nextKey == null;

      decorateLichessMoves();
      syncBoardOverlay();
      syncGraph();
    }

    let suppressObserver = false;
    let animTimer = null;
    let isAnimating = false;

    function stopAnimation() {
      if (animTimer != null) {
        clearTimeout(animTimer);
        animTimer = null;
      }
      if (isAnimating) {
        isAnimating = false;
        renderState();
      }
    }

    function stopLineSession() {
      lineSession = null;
    }

    function openLineForPly(ply, step = 0) {
      const p = ply > 0 ? plies[ply - 1] : null;
      if (!p?.lineMoves?.length) return;
      stopAnimation();
      const clamped = Math.max(0, Math.min(p.lineMoves.length - 1, step));
      lineSession = { ply, step: clamped };
      renderState();
    }

    function stepLine(delta) {
      if (!lineSession) return;
      const p = lineSession.ply > 0 ? plies[lineSession.ply - 1] : null;
      if (!p?.lineMoves?.length) return;
      const next = Math.max(0, Math.min(p.lineMoves.length - 1, lineSession.step + delta));
      if (next !== lineSession.step) {
        lineSession.step = next;
        renderState();
      }
    }

    function goToPly(ply, driveLichess) {
      stopLineSession();
      const clamped = Math.max(0, Math.min(plies.length, ply));
      currentPly = clamped;
      inVariation = false;
      renderState();
      if (driveLichess) {
        suppressObserver = true;
        navigateLichessToPly(clamped);
        setTimeout(() => { suppressObserver = false; }, 120);
      }
    }

    function animateToPly(targetPly) {
      stopAnimation();
      const target = Math.max(0, Math.min(plies.length, targetPly));
      const steps = Math.abs(target - currentPly);
      if (steps <= 1) {
        goToPly(target, true);
        return;
      }
      const dir = target > currentPly ? 1 : -1;
      const stepMs = 200;
      isAnimating = true;
      const tick = () => {
        if (!activeInstance || currentPly === target) {
          animTimer = null;
          isAnimating = false;
          if (activeInstance) renderState();
          return;
        }
        const nextPly = currentPly + dir;
        if (nextPly === target) isAnimating = false;
        goToPly(nextPly, true);
        if (currentPly !== target) animTimer = setTimeout(tick, stepMs);
        else animTimer = null;
      };
      tick();
    }

    function nextKeyMoment() {
      if (isAnimating) return;
      const next = keyIndices.find((k) => k > currentPly);
      if (next != null) animateToPly(next);
    }
    function prevKeyMoment() {
      if (isAnimating) return;
      const prev = [...keyIndices].reverse().find((k) => k < currentPly);
      if (prev != null) animateToPly(prev);
    }

    $('.close').addEventListener('click', () => destroy());
    root.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => setTab(btn.dataset.tab)));
    $('.start-review').addEventListener('click', () => {
      setTab('review');
      goToPly(plies.length ? 1 : 0, true);
    });
    root.querySelectorAll('.tval.clickable').forEach((btn) => btn.addEventListener('click', () => {
      const { color, cat } = btn.dataset;
      const idx = plies.findIndex((p) => p.color === color && p.label === cat);
      if (idx >= 0) {
        setTab('review');
        goToPly(idx + 1, true);
      }
    }));
    $('.review-view .key-next').addEventListener('click', nextKeyMoment);
    $('.review-view .key-prev').addEventListener('click', prevKeyMoment);
    root.querySelectorAll('.coach-action').forEach((btn) => btn.addEventListener('click', () => {
      if (btn.dataset.mode === 'return') {
        goToPly(currentPly, true);
      } else if (btn.dataset.mode === 'exit') {
        stopLineSession();
        renderState();
      } else if (btn.dataset.mode === 'show') {
        openLineForPly(currentPly, 0);
      }
    }));
    $('.step-prev').addEventListener('click', () => stepLine(-1));
    $('.step-next').addEventListener('click', () => stepLine(1));
    $('.coach-line').addEventListener('click', (e) => {
      const lm = e.target.closest('.lm[data-step]');
      if (lm && lineSession) openLineForPly(lineSession.ply, Number(lm.dataset.step));
    });

    const onKeyDown = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (lineSession) {
        if (e.key === 'Escape') { e.preventDefault(); stopLineSession(); renderState(); return; }
        if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); stepLine(1); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); stepLine(-1); return; }
      }
      if (e.key === 'Escape') { e.preventDefault(); destroy(); }
      else if (e.key === ' ' || e.key === 'n' || e.key === 'N') { e.preventDefault(); nextKeyMoment(); }
      else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); prevKeyMoment(); }
    };
    document.addEventListener('keydown', onKeyDown, true);

    // Sync automatically whenever Lichess's move list changes or re-renders
    const syncFromLichess = () => {
      decorateLichessMoves();
      if (suppressObserver || animTimer != null) return;
      const pos = readLichessPosition();
      if (!pos) {
        syncBoardOverlay();
        return;
      }
      if (pos.inVariation) {
        if (!inVariation) {
          inVariation = true;
          renderState();
        }
      } else if (inVariation || lineSession || (pos.ply !== currentPly && pos.ply <= plies.length)) {
        stopLineSession();
        inVariation = false;
        currentPly = pos.ply;
        renderState();
      } else {
        syncBoardOverlay();
      }
    };
    const moveContainer = document.querySelector('rm6, .tview2, .analyse__tools') || document.body;
    const moveObserver = new MutationObserver(syncFromLichess);
    moveObserver.observe(moveContainer, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });

    const wrap = document.querySelector('.cg-wrap');
    const orientObserver = wrap ? new MutationObserver(syncBoardOverlay) : null;
    if (orientObserver && wrap) orientObserver.observe(wrap, { attributes: true, attributeFilter: ['class'] });

    const boardEl = document.querySelector('cg-board');
    const resizeObserver = boardEl && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncBoardOverlay) : null;
    if (resizeObserver && boardEl) resizeObserver.observe(boardEl);

    window.addEventListener('resize', syncBoardOverlay);
    window.addEventListener('scroll', syncBoardOverlay, true);
    window.addEventListener('hashchange', syncFromLichess);

    function destroy() {
      stopAnimation();
      stopLineSession();
      moveObserver.disconnect();
      orientObserver?.disconnect();
      resizeObserver?.disconnect();
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', syncBoardOverlay);
      window.removeEventListener('scroll', syncBoardOverlay, true);
      window.removeEventListener('hashchange', syncFromLichess);
      clearLichessMoves();
      if (sidebar) sidebar.classList.remove('lgr-summary-mode');
      document.documentElement.classList.remove('lgr-in-variation');
      document.documentElement.classList.remove('lgr-show-line');
      document.documentElement.style.removeProperty('--lgr-move-tint');
      inlineStyle.remove();
      boardHost.remove();
      graphHost.remove();
      panelHost.remove();
      if (activeInstance?.destroy === destroy) activeInstance = null;
      onClose?.();
    }

    activeInstance = { destroy };
    // Open on Summary tab (overview + Accuracy + 10-row table) while positioning board cleanly at ply 0
    setTab('summary');
    goToPly(0, true);
    setTimeout(() => { if (activeInstance && currentPly === 0 && readLichessActivePly() !== 0) goToPly(0, true); }, 250);
    return activeInstance;
  }

  const BAR_CSS = `
    :host { all: initial; display: block; width: 100%; }
    .bar { background: #262421; color: #e8e6e3; font: 400 13px/1.35 "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      border-bottom: 1px solid #3a3733; box-sizing: border-box; }
    .bar.docked { width: 100%; border-radius: 4px 4px 0 0; }
    .bar.floating { position: fixed; right: 16px; top: 64px; width: 320px; z-index: 2147483000;
      border-radius: 10px; border: 1px solid #3a3733; box-shadow: 0 12px 32px rgba(0,0,0,.5); overflow: hidden; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; background: #1f1d1a;
      border-bottom: 1px solid #35322e; }
    .head-title { font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 5px; white-space: nowrap; }
    .star { color: #5fae3e; }
    .tabs { display: inline-flex; background: #2d2a26; border-radius: 5px; padding: 2px; gap: 2px; }
    .tab { border: 0; outline: none; background: transparent; color: #a7a5a1; padding: 5px 11px; border-radius: 4px;
      font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1; letter-spacing: 0.01em; cursor: pointer; }
    .tab:hover { color: #fff; }
    .tab.active { background: #3f7a2b; color: #fff; font-weight: 600; }
    .close { border: 0; background: none; color: #9a9894; font-size: 19px; line-height: 1; cursor: pointer; padding: 0 4px; }
    .close:hover { color: #fff; }
    .summary-view[hidden], .review-view[hidden] { display: none; }
    .summary-view { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px; gap: 12px; }
    .sum-gwrap { width: 100%; height: 76px; border-radius: 6px; overflow: hidden; cursor: pointer; flex-shrink: 0; }
    .sum-gwrap svg { display: block; width: 100%; height: 100%; }
    .players-grid { display: grid; grid-template-columns: 92px 1fr 1fr; gap: 12px; align-items: end; padding-bottom: 10px;
      border-bottom: 1px solid #35322e; }
    .pg-label { font-size: 14px; font-weight: 500; color: #a7a5a1; padding-bottom: 9px; }
    .player-col { display: flex; flex-direction: column; align-items: center; gap: 5px; min-width: 0; }
    .pname { font-size: 13px; font-weight: 600; color: #c7c5c1; max-width: 100%;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .acc-box { width: 100%; box-sizing: border-box; text-align: center; padding: 7px 6px; border-radius: 6px;
      border: 1px solid transparent;
      font-size: 18px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
    .acc-box.white { background: #ffffff; color: #1f1d1a; border-color: #ffffff; }
    .acc-box.black { background: #1a1816; color: #f0eeeb; border-color: #3d3a36; }
    .count-table { display: flex; flex-direction: column; gap: 6px; }
    .trow { display: grid; grid-template-columns: 96px 1fr 32px 1fr; align-items: center; padding: 3px 0; }
    .tlabel { font-size: 14px; font-weight: 500; color: #d7d5d1; }
    .tval { text-align: center; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .tval.clickable { border: 0; background: transparent; font-family: inherit; cursor: pointer;
      padding: 2px 8px; margin: 0 auto; border-radius: 4px; transition: background .12s; }
    .tval.clickable:hover { background: rgba(255,255,255,.08); }
    .bar.light .tval.clickable:hover { background: rgba(0,0,0,.06); }
    .ticon { width: 24px; height: 24px; margin: 0 auto; border-radius: 50%; color: #fff;
      font: 900 16px/1 system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: -0.04em;
      display: inline-flex; align-items: center; justify-content: center; }
    .ticon.wide { font-size: 13px; }
    .sum-foot { margin-top: auto; padding-top: 8px; }
    .start-review { width: 100%; height: 44px; font-family: inherit; font-size: 15px; font-weight: 600; line-height: 1; letter-spacing: 0.01em; }
    .coach { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; background: #2e2b27; }
    .coach-row { display: flex; align-items: center; gap: 10px; }
    .coach-icon { width: 30px; height: 30px; flex-shrink: 0; border-radius: 50%; color: #fff;
      font: 900 20px/1 system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: -0.04em;
      display: inline-flex; align-items: center; justify-content: center; }
    .coach-icon.wide { font-size: 16px; }
    .coach-move { flex: 1; font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
    .coach-note { font-size: 14px; font-weight: 400; color: #dedcd8; line-height: 1.4; padding-left: 40px; }
    .coach-note[hidden] { display: none; }
    .coach-extra { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding-left: 40px; }
    .coach-extra[hidden] { display: none; }
    .coach-actions { display: flex; align-items: center; gap: 10px; }
    .coach-action { border: 0; background: none; padding: 0; cursor: pointer; font-family: inherit;
      font-size: 13px; font-weight: 600; color: #7db4f0; text-decoration: none; }
    .coach-action:hover { text-decoration: underline; color: #9fc8f5; }
    .coach-action.secondary { color: #a7a5a1; font-weight: 500; }
    .coach-action.secondary:hover { color: #e8e6e3; }
    .coach-action[hidden] { display: none; }
    .step-btns { display: inline-flex; gap: 4px; }
    .step-btns[hidden] { display: none; }
    .step-btn { width: 26px; height: 22px; display: inline-flex; align-items: center; justify-content: center;
      border: 1px solid #45423d; border-radius: 4px; background: #34312d; color: #e8e6e3;
      font: 700 15px/1 system-ui, sans-serif; cursor: pointer; padding: 0 0 2px; }
    .step-btn:hover:not(:disabled) { background: #45413c; color: #fff; }
    .step-btn:disabled { opacity: .35; cursor: not-allowed; }
    .coach-line { display: flex; flex-wrap: wrap; gap: 4px; font-size: 13px; font-weight: 500; color: #9a9894;
      font-variant-numeric: tabular-nums; background: #23211e; padding: 5px 7px; border-radius: 5px;
      border: 1px solid #3a3733; }
    .coach-line[hidden] { display: none; }
    .lm { border: 0; background: transparent; color: inherit; font: inherit; padding: 1px 4px; border-radius: 3px; cursor: pointer; }
    .lm:hover { background: rgba(255,255,255,.08); color: #fff; }
    .lm.played { color: #d7d5d1; }
    .lm.active { color: #ffffff; background: #3f7a2b; font-weight: 700; }
    .eval-pill { padding: 3px 7px; border-radius: 5px; background: #1e1c1a; color: #e8e6e3;
      font-size: 13px; font-weight: 600; line-height: 1.2;
      font-variant-numeric: tabular-nums; flex-shrink: 0; }
    .eval-pill[hidden] { display: none; }
    .controls { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 8px 10px 10px; background: #22201d; }
    .btn { display: inline-flex; align-items: center; justify-content: center; height: 40px;
      font-family: inherit; border: 0; outline: none; border-radius: 5px; cursor: pointer; color: #e8e6e3;
      background: linear-gradient(to bottom, #3d3a36 0%, #302d2a 100%);
      box-shadow: 0 2px 5px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.08), inset 0 -2px 0 rgba(0,0,0,.28);
      transition: background .12s, transform .06s, box-shadow .12s; }
    .btn:focus-visible { box-shadow: 0 0 0 2px rgba(95,174,62,.7); }
    .btn:hover:not(:disabled) { background: linear-gradient(to bottom, #494540 0%, #383531 100%); color: #fff; }
    .btn:active:not(:disabled) { transform: translateY(1px); box-shadow: 0 1px 2px rgba(0,0,0,.35), inset 0 1px 2px rgba(0,0,0,.25); }
    .btn:disabled { opacity: .35; cursor: not-allowed; box-shadow: none; }
    .key-next { color: #fff;
      background: linear-gradient(to bottom, #4e9235 0%, #3c7726 100%);
      box-shadow: 0 2px 6px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.14), inset 0 -2px 0 rgba(0,0,0,.26); }
    .key-next:hover:not(:disabled) { background: linear-gradient(to bottom, #5aa43e 0%, #44852b 100%); }
    /* Lichess Light theme */
    .bar.light { background: #ffffff; color: #33302d; border-bottom-color: #dcd9d5; }
    .bar.docked { width: 100%; border-radius: 4px 4px 0 0; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
    .bar.light.floating { border-color: #d4d1cd; box-shadow: 0 10px 28px rgba(0,0,0,.18); }
    .bar.light .head { background: #f0eeec; border-bottom-color: #dcd9d5; }
    .bar.light .tabs { background: #e2dfdb; }
    .bar.light .tab { color: #5c5853; }
    .bar.light .tab:hover { color: #1f1d1a; }
    .bar.light .tab.active { background: #44852b; color: #fff; }
    .bar.light .players-grid { border-bottom-color: #e2dfdb; }
    .bar.light .pg-label, .bar.light .pname { color: #6e6a64; }
    .bar.light .acc-box.white { background: #f4f2f0; color: #1f1d1a; border-color: #dcd9d5; }
    .bar.light .acc-box.black { background: #33302d; color: #ffffff; border-color: #33302d; }
    .bar.light .tlabel { color: #3d3a36; }
    .bar.light .close { color: #78746e; }
    .bar.light .close:hover { color: #1f1d1a; }
    .bar.light .coach { background: #ffffff; }
    .bar.light .coach-note { color: #423f3b; }
    .bar.light .coach-action { color: #2b6cb0; }
    .bar.light .coach-action:hover { color: #1d4f85; }
    .bar.light .coach-action.secondary { color: #6e6a64; }
    .bar.light .coach-action.secondary:hover { color: #1f1d1a; }
    .bar.light .step-btn { background: #ffffff; color: #33302d; border-color: #cfccc8; }
    .bar.light .step-btn:hover:not(:disabled) { background: #ebe9e6; }
    .bar.light .coach-line { background: #f4f2f0; color: #78746e; border-color: #dcd9d5; }
    .bar.light .lm:hover { background: rgba(0,0,0,.06); color: #1f1d1a; }
    .bar.light .lm.played { color: #33302d; }
    .bar.light .lm.active { color: #ffffff; background: #44852b; }
    .bar.light .eval-pill { background: #edebe9; color: #33302d; }
    .bar.light .controls { background: #f5f3f1; }
    .bar.light .btn:not(.key-next) { color: #3d3a36;
      background: linear-gradient(to bottom, #ffffff 0%, #e7e4e0 100%);
      box-shadow: 0 1px 3px rgba(0,0,0,.16), inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(0,0,0,.12); }
    .bar.light .btn:not(.key-next):hover:not(:disabled) { background: linear-gradient(to bottom, #ffffff 0%, #dcd8d3 100%); color: #1f1d1a; }
  `;

  window.__lgrOpenReview = openReview;
})();
