// In-page Game Review integrated directly into Lichess's Analysis Board & move list.
// - Embeds move-quality badges inline into Lichess's native move list (.tview2 / rm6).
// - Docks a compact Coach Card + Key Moment fast-forward bar at the top of Lichess's sidebar.
// - Renders the active move's icon badge and best-move arrow over cg-board.
// Exposes window.__lgrOpenReview({ review, meta, onClose }) for content.js.
(() => {
  const META_LABELS = {
    brilliant:  { name: 'Brilliant',  glyph: '!!', color: '#1fb5a8' },
    great:      { name: 'Great',      glyph: '!',  color: '#4b8fd6' },
    best:       { name: 'Best',       glyph: '★',  color: '#5fae3e' },
    excellent:  { name: 'Excellent',  glyph: '✓',  color: '#86b84a' },
    good:       { name: 'Good',       glyph: '✓',  color: '#9bb37a' },
    book:       { name: 'Book',       glyph: '≡',  color: '#a88865' },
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
  const SUMMARY_CATS = ['brilliant', 'great', 'best', 'miss', 'blunder'];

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
      const main = [...tview.querySelectorAll('kwdb, move')].filter((el) =>
        !el.closest('lines, .tview2-branch, interrupt') &&
        !el.querySelector('kwdb, move') &&
        el.textContent.trim() &&
        !/^\d+\.+$/.test(el.textContent.trim()));
      if (main.length) return main;
    }
    return [];
  }

  function readLichessActivePly() {
    const moves = getLichessMoves();
    const idx = moves.findIndex((el) => el.classList.contains('a1t') || el.classList.contains('active'));
    if (idx >= 0) return idx + 1;
    if (moves.length) return 0;
    const h = /^#(\d+)$/.exec(location.hash);
    if (h) return Number(h[1]);
    return null;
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
        box-shadow: inset 2px 0 0 var(--lgr-key-color, #5fae3e) !important;
        color: var(--lgr-key-color) !important;
        font-weight: 600 !important;
        align-items: center !important;
      }
      .lgr-key-move.a1t,
      .lgr-key-move.active {
        background: color-mix(in srgb, var(--lgr-key-color, #5fae3e) 22%, #2e2b28) !important;
        color: var(--lgr-key-color) !important;
      }
      cg-board square.last-move {
        background-color: var(--lgr-move-tint, rgba(155, 199, 0, 0.41)) !important;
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
          badge.className = `lgr-inline-badge${info.glyph.length > 1 ? ' lgr-wide' : ''}`;
          badge.textContent = info.glyph;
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
        <line class="best-arrow" x1="0" y1="0" x2="0" y2="0" stroke="#5fae3e" stroke-opacity="0.82"
          stroke-width="2.1" stroke-linecap="round" marker-end="url(#lgr-head-green)" hidden />
      </svg>
      <div class="badge" hidden></div>
    </div>`;
    const overlayEl = boardRoot.querySelector('.overlay');
    const badgeEl = boardRoot.querySelector('.badge');
    const arrowEl = boardRoot.querySelector('.best-arrow');
    document.body.append(boardHost);

    // ---- 3. Compact docked Game Review bar inside Lichess's sidebar ----
    const sidebar = document.querySelector('.analyse__tools, .round__app__table');
    const panelHost = document.createElement('div');
    panelHost.id = 'lgr-review-bar-host';
    const docked = Boolean(sidebar);
    const root = panelHost.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${BAR_CSS}</style>
      <section class="bar ${docked ? 'docked' : 'floating'}" aria-label="Game Review">
        <header class="head">
          <div class="head-title"><span class="star">★</span> Game Review</div>
          <div class="summary-chips"></div>
          <button class="close" type="button" title="Close Game Review (Esc)">×</button>
        </header>
        <div class="coach">
          <span class="coach-icon">★</span>
          <div class="coach-body">
            <div class="coach-line">
              <span class="coach-move">Start of game</span>
              <span class="eval-pill">0.00</span>
            </div>
            <div class="coach-text">Press Next Key Moment to begin.</div>
          </div>
        </div>
        <div class="controls">
          <button class="btn key-prev" type="button" title="Previous key moment (P)">← Prev</button>
          <button class="btn key-next" type="button" title="Next key moment (Space / N)">Next Key Moment →</button>
        </div>
      </section>`;
    if (sidebar) sidebar.prepend(panelHost);
    else document.body.append(panelHost);

    const $ = (s) => root.querySelector(s);

    // Compact summary counts in header
    const myColor = meta?.color || 'white';
    const counts = review.summary?.[myColor]?.counts || {};
    $('.summary-chips').innerHTML = SUMMARY_CATS.filter((cat) => (counts[cat] || 0) > 0 || cat === 'brilliant' || cat === 'blunder')
      .slice(0, 4)
      .map((cat) => {
        const info = META_LABELS[cat];
        return `<span class="chip" title="${info.name} (${myColor})">
          <span class="chip-dot" style="background:${info.color}">${info.glyph}</span>${counts[cat] || 0}
        </span>`;
      }).join('');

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

      const p = currentPly > 0 ? plies[currentPly - 1] : null;
      if (!p || !p.to) {
        document.documentElement.style.removeProperty('--lgr-move-tint');
        badgeEl.hidden = true;
        arrowEl.setAttribute('hidden', '');
        return;
      }

      const wrap = board.closest('.cg-wrap');
      const flipped = Boolean(wrap?.classList.contains('orientation-black'));
      const info = META_LABELS[p.label] || META_LABELS.best;
      document.documentElement.style.setProperty('--lgr-move-tint', `color-mix(in srgb, ${info.color} 48%, transparent)`);
      const { col, row } = squareToCoords(p.to, flipped);

      const sqSize = r.width / 8;
      const badgeSize = Math.round(sqSize * 0.42);
      const fontSize = Math.round(badgeSize * (info.glyph.length > 1 ? 0.54 : 0.66));
      badgeEl.hidden = false;
      badgeEl.textContent = info.glyph;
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
      const p = currentPly > 0 ? plies[currentPly - 1] : null;
      const coachIcon = $('.coach-icon');
      const coachMove = $('.coach-move');
      const evalPill = $('.eval-pill');
      const coachText = $('.coach-text');

      if (!p) {
        coachIcon.textContent = '★';
        coachIcon.style.background = '#3f7a2b';
        coachMove.textContent = `Start of game · ${keyIndices.length} key moments`;
        evalPill.textContent = '0.00';
        coachText.textContent = 'Click "Next Key Moment" or any move in Lichess below.';
      } else {
        const info = META_LABELS[p.label] || META_LABELS.best;
        const moveNum = Math.ceil(p.ply / 2);
        const movePrefix = p.color === 'white' ? `${moveNum}.` : `${moveNum}...`;
        coachIcon.textContent = info.glyph;
        coachIcon.style.background = info.color;
        const keyPos = keyIndices.indexOf(p.ply);
        const keyTag = keyPos >= 0 ? ` · Key ${keyPos + 1}/${keyIndices.length}` : '';
        coachMove.textContent = `${movePrefix} ${p.san} · ${info.name}${keyTag}`;
        evalPill.textContent = formatEval(p.evalAfter) || '—';
        coachText.textContent = p.explanation || `${p.san}.`;
      }

      const nextKey = keyIndices.find((k) => k > currentPly);
      const prevKey = [...keyIndices].reverse().find((k) => k < currentPly);
      const keyNextBtn = $('.key-next');
      const keyPrevBtn = $('.key-prev');
      keyPrevBtn.disabled = prevKey == null;
      if (nextKey != null) {
        const idx = keyIndices.indexOf(nextKey) + 1;
        keyNextBtn.disabled = false;
        keyNextBtn.textContent = currentPly === 0
          ? `Start Key Moments (1/${keyIndices.length}) →`
          : `Next Key Moment (${idx}/${keyIndices.length}) →`;
      } else {
        keyNextBtn.disabled = true;
        keyNextBtn.textContent = 'Review Complete ✓';
      }

      decorateLichessMoves();
      syncBoardOverlay();
    }

    let suppressObserver = false;
    let animTimer = null;

    function stopAnimation() {
      if (animTimer != null) {
        clearTimeout(animTimer);
        animTimer = null;
      }
    }

    function goToPly(ply, driveLichess) {
      const clamped = Math.max(0, Math.min(plies.length, ply));
      currentPly = clamped;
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
      const tick = () => {
        if (!activeInstance || currentPly === target) { animTimer = null; return; }
        goToPly(currentPly + dir, true);
        if (currentPly !== target) animTimer = setTimeout(tick, stepMs);
        else animTimer = null;
      };
      tick();
    }

    function nextKeyMoment() {
      const next = keyIndices.find((k) => k > currentPly);
      if (next != null) animateToPly(next);
    }
    function prevKeyMoment() {
      const prev = [...keyIndices].reverse().find((k) => k < currentPly);
      if (prev != null) animateToPly(prev);
    }

    $('.close').addEventListener('click', () => destroy());
    $('.key-next').addEventListener('click', nextKeyMoment);
    $('.key-prev').addEventListener('click', prevKeyMoment);

    const onKeyDown = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { e.preventDefault(); destroy(); }
      else if (e.key === ' ' || e.key === 'n' || e.key === 'N') { e.preventDefault(); nextKeyMoment(); }
      else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); prevKeyMoment(); }
    };
    document.addEventListener('keydown', onKeyDown);

    // Sync automatically whenever Lichess's move list changes or re-renders
    const syncFromLichess = () => {
      decorateLichessMoves();
      if (suppressObserver || animTimer != null) return;
      const p = readLichessActivePly();
      if (p != null && p !== currentPly && p <= plies.length) {
        currentPly = p;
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
      moveObserver.disconnect();
      orientObserver?.disconnect();
      resizeObserver?.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', syncBoardOverlay);
      window.removeEventListener('scroll', syncBoardOverlay, true);
      window.removeEventListener('hashchange', syncFromLichess);
      clearLichessMoves();
      document.documentElement.style.removeProperty('--lgr-move-tint');
      inlineStyle.remove();
      boardHost.remove();
      panelHost.remove();
      if (activeInstance?.destroy === destroy) activeInstance = null;
      onClose?.();
    }

    activeInstance = { destroy };
    // Start cleanly at ply 0 (beginning of the game)
    goToPly(0, true);
    setTimeout(() => { if (activeInstance && currentPly === 0 && readLichessActivePly() !== 0) goToPly(0, true); }, 250);
    return activeInstance;
  }

  const BAR_CSS = `
    :host { all: initial; display: block; width: 100%; }
    .bar { background: #262421; color: #e8e6e3; font: 13px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
      border-bottom: 1px solid #3a3733; box-sizing: border-box; }
    .bar.docked { width: 100%; border-radius: 4px 4px 0 0; }
    .bar.floating { position: fixed; right: 16px; top: 64px; width: 320px; z-index: 2147483000;
      border-radius: 10px; border: 1px solid #3a3733; box-shadow: 0 12px 32px rgba(0,0,0,.5); overflow: hidden; }
    .head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; background: #1f1d1a;
      border-bottom: 1px solid #35322e; }
    .head-title { font-size: 13px; font-weight: 800; display: flex; align-items: center; gap: 5px; white-space: nowrap; }
    .star { color: #5fae3e; }
    .summary-chips { display: flex; align-items: center; gap: 6px; margin-left: auto; }
    .chip { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; font-weight: 700; color: #d7d5d1; }
    .chip-dot { width: 16px; height: 16px; border-radius: 50%; color: #fff; font-size: 9px; font-weight: 900;
      display: inline-flex; align-items: center; justify-content: center; }
    .close { border: 0; background: none; color: #9a9894; font-size: 19px; line-height: 1; cursor: pointer; padding: 0 4px; }
    .close:hover { color: #fff; }
    .coach { display: flex; align-items: flex-start; gap: 9px; padding: 9px 10px; background: #2e2b27; }
    .coach-icon { width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; color: #fff;
      font-size: 13px; font-weight: 900; display: inline-flex; align-items: center; justify-content: center; margin-top: 1px; }
    .coach-body { flex: 1; min-width: 0; }
    .coach-line { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .coach-move { font-size: 13px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .eval-pill { padding: 2px 6px; border-radius: 5px; background: #1e1c1a; color: #e8e6e3;
      font: 700 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; flex-shrink: 0; }
    .coach-text { margin-top: 3px; font-size: 12px; color: #c7c5c1; }
    .controls { display: grid; grid-template-columns: 74px 1fr; gap: 6px; padding: 8px 10px; background: #22201d; }
    .btn { border: 0; border-radius: 6px; padding: 7px 10px; font: 700 12px/1.1 inherit; cursor: pointer;
      background: #33302c; color: #e8e6e3; transition: background .12s; }
    .btn:hover:not(:disabled) { background: #423e39; }
    .btn:disabled { opacity: .4; cursor: not-allowed; }
    .key-next { background: #3f7a2b; color: #fff; }
    .key-next:hover:not(:disabled) { background: #4c9134; }
  `;

  window.__lgrOpenReview = openReview;
})();
