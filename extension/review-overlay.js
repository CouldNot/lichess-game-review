// In-page Game Review integrated directly into Lichess's Analysis Board & move list.
// - Embeds move-quality badges inline into Lichess's native move list (.tview2 / rm6).
// - Docks a compact Coach Card + Key Moment fast-forward bar at the top of Lichess's sidebar.
// - Renders the active move's icon badge and best-move arrow over cg-board.
// Exposes window.__lgrOpenReview({ review, meta, onClose }) for content.js.
(() => {
  const ICONS = {
    brilliant:  `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><rect x="6.5" y="4.5" width="3.4" height="9.8" rx="1.7" fill="currentColor"/><circle cx="8.2" cy="17.9" r="1.85" fill="currentColor"/><rect x="14.1" y="4.5" width="3.4" height="9.8" rx="1.7" fill="currentColor"/><circle cx="15.8" cy="17.9" r="1.85" fill="currentColor"/></svg>`,
    great:      `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><rect x="10.2" y="4.2" width="3.6" height="10.2" rx="1.8" fill="currentColor"/><circle cx="12" cy="18.1" r="2.0" fill="currentColor"/></svg>`,
    best:       `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M12 4.3 L14.4 9.1 L19.7 9.9 L15.8 13.6 L16.8 18.9 L12 16.4 L7.2 18.9 L8.2 13.6 L4.3 9.9 L9.6 9.1 Z" fill="currentColor"/></svg>`,
    check:      `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M6.2 12.6 L10.2 16.6 L17.8 7.8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    book:       `<svg viewBox="0 0 24 24" width="68%" height="68%" fill="currentColor" aria-hidden="true"><path d="M11.2 6.4C9.7 5.2 7.4 4.6 4.5 4.6c-.8 0-1.5.7-1.5 1.5v11.4c0 .8.7 1.5 1.5 1.5 2.7 0 4.9.5 6.7 1.6V6.4zm1.6 0v14.2c1.8-1.1 4-1.6 6.7-1.6.8 0 1.5-.7 1.5-1.5V6.1c0-.8-.7-1.5-1.5-1.5-2.9 0-5.2.6-6.7 1.8z"/></svg>`,
    forced:     `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M6 12 H17.5 M13 7.5 L17.8 12 L13 16.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    inaccuracy: `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M6.6 9.0 C6.6 7.1 7.9 5.9 9.6 5.9 C11.3 5.9 12.5 7.0 12.5 8.5 C12.5 9.9 11.5 10.6 10.5 11.3 C9.8 11.8 9.6 12.3 9.6 13.3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="9.6" cy="17.5" r="1.55" fill="currentColor"/><rect x="15.9" y="5.0" width="2.8" height="8.8" rx="1.4" fill="currentColor"/><circle cx="17.3" cy="17.5" r="1.55" fill="currentColor"/></svg>`,
    mistake:    `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M8.6 8.7 C8.6 6.6 10.1 5.2 12.1 5.2 C14.1 5.2 15.5 6.4 15.5 8.1 C15.5 9.7 14.3 10.6 13.1 11.4 C12.3 11.9 11.9 12.5 11.9 13.6" fill="none" stroke="currentColor" stroke-width="3.0" stroke-linecap="round"/><circle cx="11.9" cy="18.3" r="1.85" fill="currentColor"/></svg>`,
    miss:       `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M7.2 7.2 L16.8 16.8 M16.8 7.2 L7.2 16.8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>`,
    blunder:    `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M4.9 9.1 C4.9 7.3 6.1 6.1 7.8 6.1 C9.5 6.1 10.6 7.1 10.6 8.6 C10.6 9.9 9.6 10.6 8.6 11.3 C7.9 11.8 7.7 12.3 7.7 13.3" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="7.7" cy="17.4" r="1.5" fill="currentColor"/><path d="M13.4 9.1 C13.4 7.3 14.6 6.1 16.3 6.1 C18.0 6.1 19.1 7.1 19.1 8.6 C19.1 9.9 18.1 10.6 17.1 11.3 C16.4 11.8 16.2 12.3 16.2 13.3" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="16.2" cy="17.4" r="1.5" fill="currentColor"/></svg>`,
    branch:     `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M7.5 6.5 V13.5 H16.5 M13 10 L16.8 13.5 L13 17" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };
  const META_LABELS = {
    brilliant:  { name: 'Brilliant',  glyph: '!!', svg: ICONS.brilliant,  color: '#1fb5a8' },
    great:      { name: 'Great',      glyph: '!',  svg: ICONS.great,      color: '#4b8fd6' },
    best:       { name: 'Best',       glyph: '★',  svg: ICONS.best,       color: '#5fae3e' },
    excellent:  { name: 'Excellent',  glyph: '✓',  svg: ICONS.check,      color: '#86b84a' },
    good:       { name: 'Good',       glyph: '✓',  svg: ICONS.check,      color: '#9bb37a' },
    book:       { name: 'Book',       glyph: '≡',  svg: ICONS.book,       color: '#a88865' },
    forced:     { name: 'Forced',     glyph: '→',  svg: ICONS.forced,     color: '#7f8c8d' },
    inaccuracy: { name: 'Inaccuracy', glyph: '?!', svg: ICONS.inaccuracy, color: '#e6b422' },
    mistake:    { name: 'Mistake',    glyph: '?',  svg: ICONS.mistake,    color: '#e58f2a' },
    miss:       { name: 'Miss',       glyph: '✕',  svg: ICONS.miss,       color: '#e05a47' },
    blunder:    { name: 'Blunder',    glyph: '??', svg: ICONS.blunder,    color: '#cc3333' },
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
    const error = ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(p.label);
    const isPunish = error && (p.explainBranch === 'allows' || (p.explainBranch !== 'misses'
      && (p.label === 'blunder' || p.label === 'mistake' && !p.explainBranch && p.tacticalError)));
    if (isPunish) {
      if (p.reply) return toArrow(p.reply, p.color === viewerColor ? 'red' : 'blue');
      if (p.explainBranch === 'allows') return null;
    }
    if (error && p.best && p.best !== p.uci) return toArrow(p.best, 'green');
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

  function svgShape(name, attributes) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  function paintArrow(line, arrow, flipped) {
    const from = squareToCoords(arrow.from, flipped);
    const to = squareToCoords(arrow.to, flipped);
    const x1 = (from.col + 0.5) * 12.5;
    const y1 = (from.row + 0.5) * 12.5;
    const dx = (to.col - from.col) * 12.5;
    const dy = (to.row - from.row) * 12.5;
    const trim = arrow.kind === 'skewer' ? 0 : 2.6 / (Math.hypot(dx, dy) || 1);
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x1 + dx * (1 - trim));
    line.setAttribute('y2', y1 + dy * (1 - trim));
  }

  function drawCoachVisuals(group, visuals, flipped, at = 'after') {
    const color = ARROW_COLORS.blue;
    const shapes = visuals.filter((visual) => visual.at === at).map((visual) => {
      const { kind } = visual;
      if (kind === 'file') {
        const { col } = squareToCoords(visual.file + '1', flipped);
        return svgShape('rect', { 'data-kind': kind, x: col * 12.5, y: 0, width: 12.5, height: 100,
          fill: color, 'fill-opacity': 0.25 });
      }
      if (kind === 'square') {
        const { col, row } = squareToCoords(visual.square, flipped);
        return svgShape('circle', { 'data-kind': kind, cx: (col + 0.5) * 12.5, cy: (row + 0.5) * 12.5,
          r: 4.5, fill: 'none', stroke: color, 'stroke-width': 1.1 });
      }
      const line = svgShape('line', { 'data-kind': kind, stroke: color, 'stroke-opacity': 0.82,
        'stroke-width': 2.1, 'stroke-linecap': 'round', 'marker-end': 'url(#lgr-head-blue)' });
      paintArrow(line, visual, flipped);
      return line;
    });
    group.replaceChildren(...shapes);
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

  function extractMoveText(el) {
    let raw = '';
    for (const n of el.childNodes) {
      if (n.nodeType === 3) raw += n.textContent;
      else if (n.nodeType === 1 && !n.classList?.contains('lgr-mv-badge') && !n.matches?.('glyph, eval, comment')) {
        raw += n.textContent;
      }
    }
    return raw.trim();
  }

  function parseMoveToken(el) {
    const raw = extractMoveText(el);
    const numMatch = /^(\d+)(\.{1,3})\s*(.+)$/.exec(raw);
    let branchLen = null;
    let san = raw;
    if (numMatch) {
      branchLen = (Number(numMatch[1]) - 1) * 2 + (numMatch[2].length >= 2 ? 1 : 0);
      san = numMatch[3].trim();
    }
    san = san.replace(/[!?]+$/, '').trim();
    return { san, branchLen };
  }

  function parseIndexBranchLen(text) {
    const m = /^(\d+)(\.{1,3})$/.exec(text.trim());
    if (!m) return null;
    return (Number(m[1]) - 1) * 2 + (m[2].length >= 2 ? 1 : 0);
  }

  /** Reconstruct SAN through the selected hypothetical move, including continuations of the game. */
  function readVariationSans(mainPlies, mainMoves, mainPly) {
    const readPrefix = (length) => {
      const sans = mainPlies.slice(0, length).map((p) => p.san);
      sans.push(...mainMoves.slice(mainPlies.length, length).map((el) => parseMoveToken(el).san));
      return sans.length === length && sans.every(Boolean) ? sans : null;
    };
    // Lichess appends the first continuation to the displayed mainline.
    if (mainPly != null) return readPrefix(mainPly);

    const tview = document.querySelector('.tview2, rm6');
    const active = tview?.querySelector('move.active, move.a1t, kwdb.active, kwdb.a1t');
    if (!active) return null;

    // Walk upward through both <line> and <inline> variation containers up to .tview2
    const segments = [];
    let target = active;
    let container = active.closest('line, inline');
    while (container && tview.contains(container)) {
      const segMoves = [];
      let firstBranchLen = null;
      let pendingBranchLen = null;
      for (const child of container.children) {
        if (child.tagName === 'INDEX') {
          pendingBranchLen = parseIndexBranchLen(child.textContent || '');
        } else if (child.tagName === 'MOVE' || child.tagName === 'KWDB') {
          const tok = parseMoveToken(child);
          const bl = tok.branchLen ?? pendingBranchLen;
          pendingBranchLen = null;
          if (firstBranchLen == null && bl != null) firstBranchLen = bl;
          if (tok.san) segMoves.push(tok.san);
          if (child === target || child.contains(target)) break;
        } else if (child === target || child.contains(target)) {
          break;
        }
      }
      if (segMoves.length) segments.unshift({ moves: segMoves, branchLen: firstBranchLen });
      target = container;
      container = container.parentElement?.closest('line, inline') || null;
    }
    if (!segments.length) return null;

    // Start from mainline prefix using the outermost variation's move number
    const rootBranch = segments[0].branchLen;
    if (rootBranch == null || rootBranch < 0) return null;
    let full = readPrefix(rootBranch);
    if (!full) return null;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (i > 0 && seg.branchLen != null && seg.branchLen <= full.length) {
        full = full.slice(0, seg.branchLen);
      }
      full.push(...seg.moves);
    }
    const activeTok = parseMoveToken(active);
    if (!full.length || (activeTok.san && full[full.length - 1] !== activeTok.san)) return null;
    return full;
  }

  function readLichessPosition(moves = getLichessMoves()) {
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
    const settings = globalThis.lgrSettings;
    let preferences = settings.defaults;
    const ownColor = meta?.spectating ? null : meta?.color;
    const errorLabels = new Set(['mistake', 'miss', 'blunder']);
    const keyIndices = () => plies.flatMap((p, index) => {
      const { reviewScope } = preferences;
      const included = reviewScope === 'errors' ? errorLabels.has(p.label)
        : p.keyMoment && (reviewScope === 'both' || !ownColor || p.color === ownColor);
      return included ? [index + 1] : [];
    });
    let currentPly = 0;
    let inVariation = false;
    let activeVarPly = null;
    let activeVarKey = null;
    let varReqToken = 0;
    const varCache = new Map();
    let bestArrowOverride = false;
    let beforeHint = false;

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
    function decorateLichessMoves(moves = getLichessMoves()) {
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
          el.append(badge);
        }
        const title = `${info.name}: ${(preferences.coachComments && p.explanation) || p.san}`;
        if (badge.title !== title) badge.title = title;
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
      svg.arrows { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
      .best-arrow[hidden] { display: none; }
      .badge { position: absolute; border-radius: 50%;
        display: flex; align-items: center; justify-content: center;
        color: #fff; font: 900 22px/1 system-ui, -apple-system, "Segoe UI", sans-serif;
        letter-spacing: -0.04em;
        box-shadow: 0 2px 6px rgba(0,0,0,.42);
        transform: translate(-55%, -35%); }
      .badge[hidden] { display: none; }
    </style>
    <div class="overlay" hidden>
      <svg class="arrows" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          ${Object.entries(ARROW_COLORS).map(([name, hex]) =>
            `<marker id="lgr-head-${name}" markerWidth="4" markerHeight="4" refX="2.4" refY="2" orient="auto">
              <polygon points="0 0, 4 2, 0 4" fill="${hex}" fill-opacity="0.88" />
            </marker>`).join('')}
        </defs>
        <g class="coach-visuals"></g>
        <line class="best-arrow" x1="0" y1="0" x2="0" y2="0" stroke="#5fae3e" stroke-opacity="0.82"
          stroke-width="2.1" stroke-linecap="round" marker-end="url(#lgr-head-green)" hidden />
      </svg>
      <div class="badge" hidden></div>
    </div>`;
    const overlayEl = boardRoot.querySelector('.overlay');
    const badgeEl = boardRoot.querySelector('.badge');
    const arrowEl = boardRoot.querySelector('.best-arrow');
    const visualsEl = boardRoot.querySelector('.coach-visuals');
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
            <div class="coach-best" hidden></div>
            <div class="coach-extra" hidden>
              <button class="coach-action" type="button">Return to game</button>
            </div>
          </div>
          <div class="controls">
            <button class="btn key-prev" type="button" data-tip="Previous key moment (P)" aria-label="Previous key moment">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            </button>
            <button class="btn hint-btn" type="button" data-tip="Show best move (H)" aria-label="Show best move" aria-pressed="false">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path class="bulb-rays" d="M12 1.6v1.7M4.6 5.2l1.2 1.1M19.4 5.2l-1.2 1.1M2.6 10.4h1.7M19.7 10.4h1.7"/>
                <path class="bulb-body" d="M12 5.2a5.1 5.1 0 0 0-3.05 9.2c.58.44.85 1.02.85 1.8h4.4c0-.78.27-1.36.85-1.8A5.1 5.1 0 0 0 12 5.2z"/>
                <path d="M9.6 18.8h4.8M10.6 21.6h2.8"/>
              </svg>
            </button>
            <button class="btn key-next" type="button" data-tip="Next key moment (Space)" aria-label="Next key moment">
              <span>Next Moment</span>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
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
    const urlSide = location.pathname.match(/\/(white|black)\/?$/)?.[1];
    const viewerSide = !meta?.spectating && urlSide === meta?.color ? { white: 'w', black: 'b' }[urlSide] : null;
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

      const p = inVariation ? activeVarPly : (currentPly > 0 ? plies[currentPly - 1] : null);
      if (!p || !p.to) {
        document.documentElement.style.removeProperty('--lgr-move-tint');
        badgeEl.hidden = true;
        arrowEl.setAttribute('hidden', '');
        visualsEl.replaceChildren();
        return;
      }

      const wrap = board.closest('.cg-wrap');
      const flipped = Boolean(wrap?.classList.contains('orientation-black'));
      if (beforeHint) {
        document.documentElement.style.removeProperty('--lgr-move-tint');
        badgeEl.hidden = true;
        arrowEl.setAttribute('hidden', '');
        const visible = !suppressObserver && readLichessActivePly() === currentPly - 1;
        drawCoachVisuals(visualsEl, visible && preferences.coachingArrows && p.coachHint ? [p.coachHint] : [], flipped, 'before');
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

      const hint = hintMoveForPly(p);
      let arrow = preferences.coachingArrows ? automaticHintArrow(p) : null;
      if (preferences.coachingArrows && bestArrowOverride && hint && !hint.before) {
        arrow = { from: hint.uci.slice(0, 2), to: hint.uci.slice(2, 4), color: 'green' };
      }
      // The existing hint has priority. Coaching previews stay on their witnessed board.
      drawCoachVisuals(visualsEl, !preferences.coachingArrows || arrow || isAnimating || suppressObserver ? [] : p.coachVisuals ?? [], flipped);
      if (arrow) {
        arrowEl.setAttribute('stroke', ARROW_COLORS[arrow.color] || ARROW_COLORS.green);
        arrowEl.setAttribute('marker-end', `url(#lgr-head-${arrow.color})`);
        paintArrow(arrowEl, arrow, flipped);
        arrowEl.removeAttribute('hidden');
      } else {
        arrowEl.setAttribute('hidden', '');
      }
    }

    let typeTimer = null;
    let typeToken = 0;
    const revealedPlies = new Set();

    function stopTypewriter() {
      typeToken++;
      if (typeTimer != null) {
        clearTimeout(typeTimer);
        typeTimer = null;
      }
    }

    function streamCoachText(coachNote, text, plyIdx, token) {
      if (!text) {
        coachNote.hidden = true;
        coachNote.textContent = '';
        return;
      }
      coachNote.hidden = false;
      if (revealedPlies.has(plyIdx)) {
        coachNote.textContent = text;
        return;
      }
      const words = text.split(' ');
      let i = 0;
      coachNote.textContent = '';
      const step = () => {
        if (token !== typeToken) return;
        i++;
        coachNote.textContent = words.slice(0, i).join(' ');
        if (i < words.length) {
          typeTimer = setTimeout(step, 22);
        } else {
          typeTimer = null;
          revealedPlies.add(plyIdx);
        }
      };
      step();
    }

    function renderCoachNote(coachNote, p, plyIdx) {
      stopTypewriter();
      if (!p || isAnimating) {
        coachNote.hidden = true;
        coachNote.textContent = '';
        return;
      }
      const token = typeToken;
      if (preferences.coachComments && typeof p.explanation === 'string') {
        streamCoachText(coachNote, p.explanation, plyIdx, token);
        return;
      }
      coachNote.hidden = true;
      coachNote.textContent = '';
      if (!p.explainArgs || typeof p.explanation === 'string') return;
      chrome.runtime.sendMessage({ type: 'explain', args: { ...p.explainArgs, gameId: meta?.gameId, viewerSide } }, (res) => {
        if (chrome.runtime.lastError) return;
        const text = typeof res?.text === 'string' ? res.text : '';
        p.explanation = text;
        p.explainBranch = res?.branch ?? null;
        p.coachVisuals = res?.visuals ?? [];
        p.coachHint = res?.bestPreview ?? null;
        if (token === typeToken && activeInstance?.destroy === destroy) renderState();
      });
    }

    function hintMoveForPly(p) {
      if (!p) return null;
      if (inVariation && p.reply) return { uci: p.reply, san: p.replySan, tip: 'best continuation' };
      const alternative = p.coachHint;
      if (!inVariation && alternative && alternative.uci !== p.uci) {
        return { uci: alternative.uci, san: alternative.uci === p.best ? p.bestSan : null, tip: 'best move', before: true };
      }
      return null;
    }

    function automaticHintArrow(p) {
      const arrow = arrowForPly(p, myColor);
      // A missed move belongs to the position before the played move.
      if (arrow?.color === 'green') return null;
      return p?.coachVisuals?.some((visual) => visual.kind === 'preview' && visual.at === 'after') ? null : arrow;
    }

    function renderState() {
      const p = inVariation ? activeVarPly : (currentPly > 0 ? plies[currentPly - 1] : null);
      // Keep Lichess's default Stockfish arrow suppressed while a variation is evaluating or classified
      document.documentElement.classList.toggle('lgr-in-variation', inVariation && !p && !activeVarKey);
      const coachIcon = $('.coach-icon');
      const coachMove = $('.coach-move');
      const evalPill = $('.eval-pill');
      const coachNote = $('.coach-note');
      const coachExtra = $('.coach-extra');

      if (inVariation && !p) {
        coachIcon.classList.remove('wide');
        coachIcon.innerHTML = ICONS.branch;
        coachIcon.style.background = '#6e6a64';
        coachMove.textContent = activeVarKey ? 'Evaluating…' : 'Variation';
        coachMove.style.color = isLight ? '#5c5853' : '#c7c5c1';
        evalPill.hidden = true;
        stopTypewriter();
        coachNote.hidden = true;
        coachExtra.hidden = false;
      } else if (!p) {
        coachIcon.classList.remove('wide');
        coachIcon.innerHTML = ICONS.best;
        coachIcon.style.background = '#3f7a2b';
        coachMove.textContent = 'Start';
        coachMove.style.color = isLight ? '#33302d' : '#e8e6e3';
        evalPill.hidden = false;
        evalPill.textContent = '+0.2';
        stopTypewriter();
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
        renderCoachNote(coachNote, p, inVariation ? activeVarKey : currentPly);
        coachExtra.hidden = !inVariation;
      }

      const keys = keyIndices();
      const nextKey = keys.find((k) => k > currentPly);
      const prevKey = keys.findLast((k) => k < currentPly);
      $('.review-view .key-prev').disabled = isAnimating || prevKey == null;
      $('.review-view .key-next').disabled = isAnimating || nextKey == null;

      const controlsEl = $('.review-view .controls');
      const hintBtn = $('.review-view .hint-btn');
      const hint = hintMoveForPly(p);
      const hasBest = Boolean(hint);
      const automatic = preferences.bestMoveReveal === 'automatic';
      const canToggle = hasBest && (!automatic || preferences.coachingArrows);
      const showingBest = hasBest && (bestArrowOverride || beforeHint);
      const bestNote = $('.coach-best');
      const showBestNote = !isAnimating && hasBest && (showingBest || automatic);
      bestNote.hidden = !showBestNote;
      bestNote.textContent = showBestNote
        ? `${hint.before ? 'Best move' : 'Best continuation'}: ${hint.san || hint.uci}` : '';
      hintBtn.hidden = !canToggle;
      controlsEl.classList.toggle('has-hint', canToggle);
      hintBtn.disabled = isAnimating || !canToggle;
      hintBtn.classList.toggle('active', showingBest);
      hintBtn.setAttribute('aria-pressed', String(showingBest));
      const hintAction = automatic && preferences.coachingArrows
        ? (showingBest ? 'Hide hint on board' : 'Show hint on board')
        : (showingBest ? `Hide ${hint.tip}` : `Show ${hint?.tip || 'best move'}`);
      hintBtn.dataset.tip = `${hintAction} (H)`;
      hintBtn.setAttribute('aria-label', hintAction);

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

    function goToPly(ply, driveLichess) {
      const clamped = Math.max(0, Math.min(plies.length, ply));
      currentPly = clamped;
      inVariation = false;
      activeVarPly = null;
      activeVarKey = null;
      varReqToken++;
      bestArrowOverride = false;
      beforeHint = false;
      if (driveLichess) suppressObserver = true;
      renderState();
      if (driveLichess) navigateAndSync(clamped);
    }

    function navigateAndSync(ply) {
      suppressObserver = true;
      navigateLichessToPly(ply);
      setTimeout(() => {
        suppressObserver = false;
        if (activeInstance?.destroy === destroy) syncFromLichess();
      }, 120);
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
      const next = keyIndices().find((k) => k > currentPly);
      if (next != null) animateToPly(next);
    }
    function prevKeyMoment() {
      if (isAnimating) return;
      const prev = keyIndices().findLast((k) => k < currentPly);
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
    function toggleBestArrow() {
      if (isAnimating) return;
      const p = inVariation ? activeVarPly : (currentPly > 0 ? plies[currentPly - 1] : null);
      const hint = hintMoveForPly(p);
      if (!hint || (!preferences.coachingArrows && preferences.bestMoveReveal === 'automatic')) return;
      if (hint.before && preferences.coachingArrows) {
        beforeHint = !beforeHint;
        navigateAndSync(currentPly - Number(beforeHint));
      } else bestArrowOverride = !bestArrowOverride;
      renderState();
    }

    $('.review-view .key-next').addEventListener('click', nextKeyMoment);
    $('.review-view .key-prev').addEventListener('click', prevKeyMoment);
    $('.review-view .hint-btn').addEventListener('click', toggleBestArrow);
    $('.coach-action').addEventListener('click', () => goToPly(currentPly, true));

    const onKeyDown = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { e.preventDefault(); destroy(); }
      else if (e.key === ' ' || e.key === 'n' || e.key === 'N') { e.preventDefault(); nextKeyMoment(); }
      else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); prevKeyMoment(); }
      else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); toggleBestArrow(); }
    };
    document.addEventListener('keydown', onKeyDown);

    // Sync automatically whenever Lichess's move list changes or re-renders
    const syncFromLichess = () => {
      const moves = getLichessMoves();
      decorateLichessMoves(moves);
      if (suppressObserver || animTimer != null) return;
      const pos = readLichessPosition(moves);
      if (!pos) {
        syncBoardOverlay();
        return;
      }
      if (beforeHint) {
        if (!pos.inVariation && pos.ply === currentPly - 1) {
          syncBoardOverlay();
          return;
        }
        beforeHint = false;
        renderState();
      }
      const pastGame = pos.ply > plies.length;
      if (pos.inVariation || pastGame) {
        const sans = readVariationSans(plies, moves, pastGame ? pos.ply : null);
        const key = sans ? sans.join(' ') : null;
        if (!inVariation || key !== activeVarKey) {
          if (pastGame) currentPly = plies.length;
          inVariation = true;
          activeVarKey = key;
          bestArrowOverride = false;
          varReqToken++;
          const token = varReqToken;
          if (key && varCache.has(key)) {
            activeVarPly = varCache.get(key);
            renderState();
          } else {
            activeVarPly = null;
            renderState();
            if (sans) {
              chrome.runtime.sendMessage({
                type: 'variation',
                sans,
                ratings: { white: meta?.white?.rating, black: meta?.black?.rating },
              }, (res) => {
                if (chrome.runtime.lastError) return;
                const vPly = res?.ply || null;
                if (vPly) varCache.set(key, vPly);
                if (token === varReqToken && activeInstance && inVariation) {
                  activeVarPly = vPly;
                  renderState();
                }
              });
            }
          }
        }
      } else if (inVariation || pos.ply !== currentPly) {
        inVariation = false;
        activeVarPly = null;
        activeVarKey = null;
        varReqToken++;
        currentPly = pos.ply;
        bestArrowOverride = false;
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

    const applyPreferences = (next) => {
      if (next.coachingArrows !== preferences.coachingArrows) bestArrowOverride = false;
      preferences = next;
      if (beforeHint && !next.coachingArrows) {
        beforeHint = false;
        navigateAndSync(currentPly);
      }
      renderState();
    };
    let updatedPreferences = {};
    const unsubscribe = settings.subscribe((changes) => {
      updatedPreferences = { ...updatedPreferences, ...changes };
      applyPreferences({ ...preferences, ...changes });
    });
    settings.read().then((saved) => {
      if (activeInstance?.destroy === destroy) applyPreferences({ ...saved, ...updatedPreferences });
    }, () => {});

    function destroy() {
      unsubscribe();
      stopAnimation();
      moveObserver.disconnect();
      orientObserver?.disconnect();
      resizeObserver?.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', syncBoardOverlay);
      window.removeEventListener('scroll', syncBoardOverlay, true);
      window.removeEventListener('hashchange', syncFromLichess);
      clearLichessMoves();
      if (sidebar) sidebar.classList.remove('lgr-summary-mode');
      document.documentElement.classList.remove('lgr-in-variation');
      document.documentElement.style.removeProperty('--lgr-move-tint');
      inlineStyle.remove();
      stopTypewriter();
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
    .coach-note, .coach-best { font-size: 14px; font-weight: 400; color: #dedcd8; line-height: 1.4; padding-left: 40px; }
    .coach-note[hidden], .coach-best[hidden] { display: none; }
    .coach-extra { display: flex; align-items: center; padding-left: 40px; }
    .coach-extra[hidden] { display: none; }
    .coach-action { border: 0; background: none; padding: 0; cursor: pointer; font-family: inherit;
      font-size: 13px; font-weight: 600; color: #7db4f0; text-decoration: none; }
    .coach-action:hover { text-decoration: underline; color: #9fc8f5; }
    .eval-pill { padding: 3px 7px; border-radius: 5px; background: #1e1c1a; color: #e8e6e3;
      font-size: 13px; font-weight: 600; line-height: 1.2;
      font-variant-numeric: tabular-nums; flex-shrink: 0; }
    .eval-pill[hidden] { display: none; }
    .controls { display: grid; grid-template-columns: 56px 1fr; gap: 8px; padding: 8px 10px 10px; background: #22201d; }
    .controls.has-hint { grid-template-columns: 48px 48px 1fr; }
    .hint-btn[hidden] { display: none; }
    .btn { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 40px;
      font-family: inherit; font-size: 14px; font-weight: 600; border: 0; outline: none; border-radius: 5px; cursor: pointer; color: #e8e6e3;
      background: linear-gradient(to bottom, #3d3a36 0%, #302d2a 100%);
      box-shadow: 0 2px 5px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.08), inset 0 -2px 0 rgba(0,0,0,.28);
      transition: background .12s, transform .06s, box-shadow .12s, color .12s; }
    .btn[data-tip]::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 7px); left: 50%;
      transform: translateX(-50%) translateY(2px); padding: 4px 8px; border-radius: 4px;
      background: #181614; color: #f0eeeb; border: 1px solid #45423d;
      font: 600 11.5px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap;
      pointer-events: none; opacity: 0; z-index: 20; box-shadow: 0 4px 12px rgba(0,0,0,.42);
      transition: opacity .12s ease, transform .12s ease; }
    .btn.key-prev[data-tip]::after { left: 0; transform: translateY(2px); }
    .btn.key-next[data-tip]::after { left: auto; right: 0; transform: translateY(2px); }
    .btn[data-tip]:hover:not(:disabled)::after,
    .btn[data-tip]:focus-visible:not(:disabled)::after { opacity: 1; transform: translateX(-50%) translateY(0); transition-delay: .18s; }
    .btn.key-prev[data-tip]:hover:not(:disabled)::after,
    .btn.key-prev[data-tip]:focus-visible:not(:disabled)::after,
    .btn.key-next[data-tip]:hover:not(:disabled)::after,
    .btn.key-next[data-tip]:focus-visible:not(:disabled)::after { transform: translateY(0); }
    .btn:focus-visible { box-shadow: 0 0 0 2px rgba(95,174,62,.7); }
    .btn:hover:not(:disabled) { background: linear-gradient(to bottom, #494540 0%, #383531 100%); color: #fff; }
    .btn:active:not(:disabled) { transform: translateY(1px); box-shadow: 0 1px 2px rgba(0,0,0,.35), inset 0 1px 2px rgba(0,0,0,.25); }
    .btn:disabled { opacity: .35; cursor: not-allowed; box-shadow: none; }
    .hint-btn .bulb-body { fill: transparent; transition: fill .12s; }
    .hint-btn .bulb-rays { opacity: 0; transition: opacity .12s; }
    .hint-btn.active { color: #6cc24a; background: linear-gradient(to bottom, #2f3f2a 0%, #243120 100%);
      box-shadow: 0 2px 5px rgba(0,0,0,.38), inset 0 0 0 1px rgba(108,194,74,.5); }
    .hint-btn.active .bulb-body { fill: currentColor; }
    .hint-btn.active .bulb-rays { opacity: 1; }
    .hint-btn.active:hover:not(:disabled) { color: #80d45d; background: linear-gradient(to bottom, #374a31 0%, #2b3a26 100%); }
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
    .bar.light .coach-note, .bar.light .coach-best { color: #423f3b; }
    .bar.light .coach-action { color: #2b6cb0; }
    .bar.light .coach-action:hover { color: #1d4f85; }
    .bar.light .eval-pill { background: #edebe9; color: #33302d; }
    .bar.light .controls { background: #f5f3f1; }
    .bar.light .btn[data-tip]::after { background: #262421; color: #ffffff; border-color: #262421; box-shadow: 0 4px 10px rgba(0,0,0,.2); }
    .bar.light .btn:not(.key-next) { color: #3d3a36;
      background: linear-gradient(to bottom, #ffffff 0%, #e7e4e0 100%);
      box-shadow: 0 1px 3px rgba(0,0,0,.16), inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(0,0,0,.12); }
    .bar.light .btn:not(.key-next):hover:not(:disabled) { background: linear-gradient(to bottom, #ffffff 0%, #dcd8d3 100%); color: #1f1d1a; }
    .bar.light .hint-btn.active { color: #3d8b28; background: linear-gradient(to bottom, #eef8ea 0%, #d8eed0 100%);
      box-shadow: 0 1px 3px rgba(0,0,0,.14), inset 0 0 0 1px rgba(61,139,40,.45); }
    .bar.light .hint-btn.active:hover:not(:disabled) { color: #2f731d; background: linear-gradient(to bottom, #e5f5df 0%, #cbe8c1 100%); }
  `;

  window.__lgrOpenReview = openReview;
})();
