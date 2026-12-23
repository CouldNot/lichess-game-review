// Shows the post-game summary for your own games and offers manual reviews on the
// Analysis Board. The service worker verifies eligibility before starting analysis.
(() => {
  // lichess game & analysis URLs:
  //   /game/{gameId}, /game/{gameId}/{white|black}, /game/{fullId}
  //   /{gameId}, /{gameId}/{white|black}, /{fullId}  (analysis board & direct game links)
  const GAME_PATH = /^\/(?:game\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4}|\/(?:white|black)(?:\/analysis)?)?\/?$/;
  const NON_GAME_SLUGS = new Set([
    'training', 'practice', 'analysis', 'settings', 'timeline', 'streamer',
    'features', 'security', 'sponsors', 'messages', 'insights', 'calendar',
  ]);
  // Step-by-step logging, off by default. Turn on from the extension's service-worker console:
  //   chrome.storage.local.set({ debug: true })
  const pending = [];
  let debug = null; // unknown until storage answers; buffer until then
  chrome.storage.local.get('debug').then(({ debug: on }) => {
    debug = Boolean(on);
    if (debug) pending.forEach((a) => console.info('[lichess-game-review]', ...a));
    pending.length = 0;
  });
  const log = (...a) => (debug === null ? pending.push(a) : debug && console.info('[lichess-game-review]', ...a));
  const match = location.pathname.match(GAME_PATH);
  const colorHint = location.pathname.match(/\/(white|black)(?:\/analysis)?\/?$/)?.[1] ?? null;
  const user = document.body?.dataset.user; // lichess sets <body data-user="{userId}"> when logged in
  const isBareSlug = match && !location.pathname.startsWith('/game/');
  const isGamePage = Boolean(match) && (!isBareSlug || (!NON_GAME_SLUGS.has(match[1].toLowerCase()) && Boolean(document.querySelector('cg-board, .analyse__board, .round__app__board'))));
  log('loaded on', location.pathname, isGamePage ? '(game/analysis page)' : '(not a game page)');
  if (!isGamePage) return;
  const gameId = match[1];
  const isAnalysisPage = () => Boolean(document.querySelector('.analyse__board, .analyse__tools, .tview2'));
  const settings = globalThis.lgrSettings;
  let cornerReviewButton;
  let popupStats = settings.defaults.popupStats;
  let activeCard = null;
  let reviewEntryOffered = false;
  settings.read().then((s) => { popupStats = s.popupStats; activeCard?.renderTiles(); }, () => {});
  settings.subscribe((changes) => {
    if (Object.hasOwn(changes, 'cornerReviewButton')) {
      cornerReviewButton = changes.cornerReviewButton;
      syncReviewEntry();
    }
    if (Object.hasOwn(changes, 'popupStats')) {
      popupStats = changes.popupStats;
      activeCard?.renderTiles();
    }
  });
  log('game page', gameId, 'user', user, 'analysis:', isAnalysisPage(), 'playing:', document.body.classList.contains('playing'),
    'finished at load:', Boolean(document.querySelector('.result-wrap')));

  const ICONS = {
    brilliant: `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><rect x="6.5" y="4.5" width="3.4" height="9.8" rx="1.7" fill="currentColor"/><circle cx="8.2" cy="17.9" r="1.85" fill="currentColor"/><rect x="14.1" y="4.5" width="3.4" height="9.8" rx="1.7" fill="currentColor"/><circle cx="15.8" cy="17.9" r="1.85" fill="currentColor"/></svg>`,
    great:     `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><rect x="10.2" y="4.2" width="3.6" height="10.2" rx="1.8" fill="currentColor"/><circle cx="12" cy="18.1" r="2.0" fill="currentColor"/></svg>`,
    best:      `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M12 4.3 L14.4 9.1 L19.7 9.9 L15.8 13.6 L16.8 18.9 L12 16.4 L7.2 18.9 L8.2 13.6 L4.3 9.9 L9.6 9.1 Z" fill="currentColor"/></svg>`,
    check:     `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M6.2 12.6 L10.2 16.6 L17.8 7.8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    book:      `<svg viewBox="0 0 24 24" width="68%" height="68%" fill="currentColor" aria-hidden="true"><path d="M11.2 6.4C9.7 5.2 7.4 4.6 4.5 4.6c-.8 0-1.5.7-1.5 1.5v11.4c0 .8.7 1.5 1.5 1.5 2.7 0 4.9.5 6.7 1.6V6.4zm1.6 0v14.2c1.8-1.1 4-1.6 6.7-1.6.8 0 1.5-.7 1.5-1.5V6.1c0-.8-.7-1.5-1.5-1.5-2.9 0-5.2.6-6.7 1.8z"/></svg>`,
    inaccuracy: `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M6.6 9.0 C6.6 7.1 7.9 5.9 9.6 5.9 C11.3 5.9 12.5 7.0 12.5 8.5 C12.5 9.9 11.5 10.6 10.5 11.3 C9.8 11.8 9.6 12.3 9.6 13.3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="9.6" cy="17.5" r="1.55" fill="currentColor"/><rect x="15.9" y="5.0" width="2.8" height="8.8" rx="1.4" fill="currentColor"/><circle cx="17.3" cy="17.5" r="1.55" fill="currentColor"/></svg>`,
    mistake:    `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M8.6 8.7 C8.6 6.6 10.1 5.2 12.1 5.2 C14.1 5.2 15.5 6.4 15.5 8.1 C15.5 9.7 14.3 10.6 13.1 11.4 C12.3 11.9 11.9 12.5 11.9 13.6" fill="none" stroke="currentColor" stroke-width="3.0" stroke-linecap="round"/><circle cx="11.9" cy="18.3" r="1.85" fill="currentColor"/></svg>`,
    miss:       `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M7.2 7.2 L16.8 16.8 M16.8 7.2 L7.2 16.8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>`,
    blunder:    `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M4.9 9.1 C4.9 7.3 6.1 6.1 7.8 6.1 C9.5 6.1 10.6 7.1 10.6 8.6 C10.6 9.9 9.6 10.6 8.6 11.3 C7.9 11.8 7.7 12.3 7.7 13.3" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="7.7" cy="17.4" r="1.5" fill="currentColor"/><path d="M13.4 9.1 C13.4 7.3 14.6 6.1 16.3 6.1 C18.0 6.1 19.1 7.1 19.1 8.6 C19.1 9.9 18.1 10.6 17.1 11.3 C16.4 11.8 16.2 12.3 16.2 13.3" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="16.2" cy="17.4" r="1.5" fill="currentColor"/></svg>`,
  };
  const LABELS = {
    brilliant:  { name: 'Brilliant',  glyph: '!!', svg: ICONS.brilliant,  color: '#1fb5a8' },
    great:      { name: 'Great',      glyph: '!',  svg: ICONS.great,      color: '#4b8fd6' },
    best:       { name: 'Best',       glyph: '★',  svg: ICONS.best,       color: '#5fae3e' },
    excellent:  { name: 'Excellent',  glyph: '✓',  svg: ICONS.check,      color: '#86b84a' },
    good:       { name: 'Good',       glyph: '✓',  svg: ICONS.check,      color: '#9bb37a' },
    book:       { name: 'Book',       glyph: '≡',  svg: ICONS.book,       color: '#a88865' },
    inaccuracy: { name: 'Inaccuracy', glyph: '?!', svg: ICONS.inaccuracy, color: '#e6b422' },
    mistake:    { name: 'Mistake',    glyph: '?',  svg: ICONS.mistake,    color: '#e58f2a' },
    miss:       { name: 'Miss',       glyph: '✕',  svg: ICONS.miss,       color: '#e05a47' },
    blunder:    { name: 'Blunder',    glyph: '??', svg: ICONS.blunder,    color: '#cc3333' },
  };
  const POPUP_ORDERS = {
    best: ['brilliant', 'great', 'best', 'excellent', 'good', 'book'],
    highlights: ['brilliant', 'blunder', 'great', 'miss', 'mistake', 'best', 'inaccuracy', 'excellent', 'good', 'book'],
    mistakes: ['blunder', 'miss', 'mistake', 'inaccuracy'],
  };
  const selectPopupCounters = (summary, mode) => {
    const counts = summary?.counts;
    if (!counts) return summary?.popup ?? [];
    const order = POPUP_ORDERS[mode] ?? POPUP_ORDERS.best;
    return order.filter((l) => counts[l] > 0).slice(0, 3).map((l) => ({ label: l, count: counts[l] }));
  };
  const STATUS_TEXT = {
    mate: 'By checkmate', resign: 'By resignation', outoftime: 'On time', timeout: 'Opponent left the game',
    stalemate: 'By stalemate', draw: 'By agreement', insufficientMaterialClaim: 'Insufficient material',
    cheat: 'Cheat detected', variantEnd: 'Variant ending', noStart: 'Game did not start', unknownFinish: '',
  };
  const ERROR_TEXT = {
    'rate-limited': 'lichess is rate-limiting requests. Try again in a minute.',
    'not-found': 'lichess could not find this game.',
    'lichess-error': 'Could not load the game from lichess.',
    engine: 'The engine failed to analyse this game.',
    unexpected: 'Something went wrong.',
  };

  let port = null;
  function connect() {
    if (!port) {
      port = chrome.runtime.connect({ name: 'review' });
      port.onDisconnect.addListener(() => { port = null; });
    }
    return port;
  }

  // Game page: div.result-wrap in the move list. Analysis page (finished games opened via
  // /game/{id}, imported games): div.result + div.status, rendered by script after load.
  const resultShown = () => document.querySelector('.result-wrap, div.result');
  const playing = () => document.body.classList.contains('playing');

  function offerSummary() {
    if (isAnalysisPage()) {
      showPill();
    } else if (user && document.querySelector(`main a[href$="/@/${CSS.escape(user)}" i]`)) {
      offerPostGamePopup(false);
    }
  }

  async function offerPostGamePopup(justEnded) {
    const { postGamePopup } = await settings.read().catch(() => settings.defaults);
    if (postGamePopup) startReview(justEnded);
    else showPill();
  }

  // Check if we just navigated here from the post-game popup's "Game Review" button.
  function consumeAutoOpen() {
    try {
      const raw = sessionStorage.getItem('lgr:autoOpen');
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (data.gameId !== gameId || Date.now() - data.ts > 30_000) return false;
      sessionStorage.removeItem('lgr:autoOpen');
      return true;
    } catch { return false; }
  }

  function findAnalysisUrl(color) {
    // Prefer Lichess's own "Analysis board" link on the post-game page if present.
    const candidates = document.querySelectorAll('.follow-up a, .rcontrols a, a.fbt');
    for (const a of candidates) {
      if (a.href && a.href.includes(`/${gameId}`) && /analysis/i.test(a.textContent || '')) {
        return a.href;
      }
    }
    return `${location.origin}/${gameId}${color === 'black' ? '/black' : ''}`;
  }

  if (isAnalysisPage() && consumeAutoOpen()) {
    startReview(false, { autoOpenReview: true });
  } else if (resultShown()) {
    offerSummary();
  } else {
    const wasPlaying = Boolean(user) && playing();
    if (wasPlaying) connect().postMessage({ type: 'warm' }); // loads the engine; sends no position
    const observer = new MutationObserver(() => {
      if (!resultShown()) return;
      observer.disconnect();
      const ownControls = Boolean(user) && !isAnalysisPage()
        && (wasPlaying || Boolean(document.querySelector('.rcontrols, .follow-up')));
      log('result appeared; post-game controls:', ownControls);
      if (ownControls) offerPostGamePopup(true);
      else offerSummary(); // e.g. an analysis page that rendered after load
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function detectLightTheme() {
    if (document.documentElement.classList.contains('light') || document.body.classList.contains('light')) return true;
    if (document.documentElement.classList.contains('dark') || document.body.classList.contains('dark')
      || document.documentElement.classList.contains('transp') || document.body.classList.contains('transp')) return false;
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    return m && m.length >= 3 ? (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) > 140 : false;
  }

  async function showPill() {
    reviewEntryOffered = true;
    if (cornerReviewButton === undefined) {
      const saved = await settings.read().catch(() => settings.defaults);
      cornerReviewButton ??= saved.cornerReviewButton;
    }
    syncReviewEntry();
  }

  function syncReviewEntry() {
    if (!reviewEntryOffered) return;
    // Only dock inside Lichess's sidebar on the Analysis Board (.analyse__tools is a flex column;
    // .round__app__table on a finished game page is a CSS grid where prepending overlaps player names).
    const analysisSidebar = document.querySelector('.analyse__tools');
    const existing = document.getElementById('lgr-entry-host');
    if (!analysisSidebar && !cornerReviewButton) {
      existing?.remove();
      return;
    }
    if (existing) return;
    const isLight = detectLightTheme();
    const host = document.createElement('div');
    host.id = 'lgr-entry-host';
    const root = host.attachShadow({ mode: 'open' });
    if (analysisSidebar) {
      root.innerHTML = `<style>
        :host { all: initial; display: block; width: 100%; flex: 0 0 auto; box-sizing: border-box;
          padding: 8px 10px; background: ${isLight ? '#f0eeec' : '#1f1d1a'};
          border-bottom: 1px solid ${isLight ? '#dcd9d5' : '#35322e'}; }
        button { width: 100%; height: 36px; display: flex; align-items: center; justify-content: center; gap: 7px;
          border: 0; outline: none; border-radius: 5px; cursor: pointer; color: #fff;
          font: 600 13px/1 "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          background: linear-gradient(to bottom, #4e9235 0%, #3c7726 100%);
          box-shadow: 0 2px 5px rgba(0,0,0,${isLight ? '.18' : '.38'}), inset 0 1px 0 rgba(255,255,255,.16), inset 0 -2px 0 rgba(0,0,0,.22);
          transition: background .12s, transform .06s; }
        button:hover { background: linear-gradient(to bottom, #5aa43e 0%, #44852b 100%); }
        button:active { transform: translateY(1px); }
      </style><button type="button"><span>★</span><span>Game Review</span></button>`;
      analysisSidebar.prepend(host);
    } else {
      root.innerHTML = `<style>
        :host { all: initial; }
        button { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;
          display: inline-flex; align-items: center; gap: 8px; padding: 11px 16px;
          border-radius: 6px; cursor: pointer; outline: none;
          font: 600 13.5px/1 "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          color: ${isLight ? '#2e2b28' : '#e8e6e3'};
          background: ${isLight ? 'linear-gradient(to bottom, #ffffff 0%, #f0eeec 100%)' : 'linear-gradient(to bottom, #33302c 0%, #262421 100%)'};
          border: 1px solid ${isLight ? '#d4d1cd' : '#43403b'};
          box-shadow: 0 6px 20px rgba(0,0,0,${isLight ? '.18' : '.48'}), inset 0 1px 0 rgba(255,255,255,${isLight ? '.9' : '.08'});
          transition: background .12s, transform .06s, box-shadow .12s; }
        button:hover {
          background: ${isLight ? 'linear-gradient(to bottom, #ffffff 0%, #e7e4e0 100%)' : 'linear-gradient(to bottom, #3d3935 0%, #2e2b28 100%)'};
          box-shadow: 0 8px 24px rgba(0,0,0,${isLight ? '.22' : '.55'}); }
        button:active { transform: translateY(1px); }
        .star { width: 20px; height: 20px; border-radius: 50%; background: #4b8f33; color: #fff;
          display: inline-flex; align-items: center; justify-content: center; font-size: 11px; }
      </style><button type="button"><span class="star">★</span><span>Game Review</span></button>`;
      document.body.append(host);
    }
    root.querySelector('button').addEventListener('click', () => {
      reviewEntryOffered = false;
      host.remove();
      startReview(false, { autoOpenReview: isAnalysisPage() });
    });
  }

  function createInlineLoader() {
    const sidebar = document.querySelector('.analyse__tools, .round__app__table');
    if (!sidebar) return null;
    const isLight = detectLightTheme();
    const host = document.createElement('div');
    host.id = 'lgr-loading-host';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host { all: initial; display: block; width: 100%; flex: 0 0 auto; box-sizing: border-box;
        padding: 8px 10px; background: ${isLight ? '#f0eeec' : '#1f1d1a'};
        border-bottom: 1px solid ${isLight ? '#dcd9d5' : '#35322e'}; }
      .bar { position: relative; width: 100%; height: 36px; border-radius: 5px; overflow: hidden;
        background: ${isLight ? '#e2dfdb' : '#2e2b28'};
        box-shadow: inset 0 1px 3px rgba(0,0,0,${isLight ? '.12' : '.35'}); }
      .fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0%;
        background: ${isLight ? '#2e2b28' : '#ffffff'}; transition: width .15s linear; }
      .pct { position: relative; z-index: 1; height: 100%; display: flex; align-items: center; justify-content: center;
        font: 700 13px/1 "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-variant-numeric: tabular-nums; color: #ffffff; mix-blend-mode: difference; }
    </style><div class="bar"><div class="fill"></div><div class="pct">0%</div></div>`;
    sidebar.prepend(host);
    return {
      setProgress(done, total) {
        const pct = total ? Math.round((100 * done) / total) : 0;
        root.querySelector('.fill').style.width = `${pct}%`;
        root.querySelector('.pct').textContent = `${pct}%`;
      },
      remove() { host.remove(); },
    };
  }

  function startReview(justEnded, { autoOpenReview = false } = {}) {
    const card = autoOpenReview ? null : createCard();
    const loader = autoOpenReview ? createInlineLoader() : null;
    let autoMeta = null;
    const p = connect();
    const onMessage = (msg) => {
      log('message', msg.type, msg.type === 'progress' ? `${msg.done}/${msg.total}` : (msg.reason ?? msg.detail ?? ''));
      if (msg.type === 'ineligible') {
        p.onMessage.removeListener(onMessage);
        card?.remove();
        loader?.remove();
        if (!justEnded) showPill();
      }
      else if (msg.type === 'meta') { autoMeta = msg.meta; card?.setMeta(msg.meta); }
      else if (msg.type === 'progress') { card?.setProgress(msg.done, msg.total); loader?.setProgress(msg.done, msg.total); }
      else if (msg.type === 'result') {
        p.onMessage.removeListener(onMessage);
        loader?.remove();
        if (autoOpenReview && typeof window.__lgrOpenReview === 'function') {
          window.__lgrOpenReview({ review: msg.review, meta: autoMeta, onClose: () => showPill() });
        } else {
          card?.setResult(msg.review);
        }
      }
      else if (msg.type === 'error') {
        console.warn('[lichess-game-review]', msg.reason, msg.detail ?? '');
        loader?.remove();
        if (card) card.setError(ERROR_TEXT[msg.reason] || ERROR_TEXT.unexpected);
        else showPill();
        p.onMessage.removeListener(onMessage);
      }
    };
    p.onMessage.addListener(onMessage);
    log('requesting review', { gameId, justEnded, autoOpenReview });
    p.postMessage({ type: 'review', gameId, user, justEnded, colorHint, allowSpectator: autoOpenReview });
  }

  function createCard() {
    const host = document.createElement('div');
    host.id = 'lgr-card-host';
    const root = host.attachShadow({ mode: 'open' });
    const isLight = detectLightTheme();
    root.innerHTML = `<style>${CSS_TEXT}</style>
      <div class="backdrop" hidden>
        <div class="card${isLight ? ' light' : ''}" role="dialog" aria-label="Game Review">
          <button class="close" type="button" aria-label="Close">×</button>
          <h2 class="title"></h2>
          <p class="subtitle"></p>
          <div class="rating" hidden><span class="value"></span><span class="diff"></span></div>
          <div class="tiles"></div>
          <div class="progress" hidden><div class="bar"><div class="fill"></div><div class="pct">0%</div></div></div>
          <p class="error" hidden></p>
          <button class="review" type="button" disabled>Game Review</button>
        </div>
      </div>`;
    const $ = (s) => root.querySelector(s);
    const backdrop = $('.backdrop');
    const card = $('.card');
    let myColor = null;
    let lastMeta = null;
    let lastReview = null;
    let spinTimer = null;
    const SPIN_ORDERS = [
      ['brilliant', 'best', 'book', 'great', 'excellent', 'good'],
      ['great', 'excellent', 'brilliant', 'good', 'book', 'best'],
      ['book', 'good', 'great', 'best', 'brilliant', 'excellent'],
    ];

    const stopSpin = () => {
      if (spinTimer != null) { clearInterval(spinTimer); spinTimer = null; }
    };

    function startSpin() {
      stopSpin();
      const tiles = $('.tiles');
      tiles.innerHTML = '';
      const slots = SPIN_ORDERS.map((order) => {
        const tile = document.createElement('div');
        tile.className = 'tile spinning';
        const icon = document.createElement('span');
        icon.className = 'icon';
        tile.append(icon);
        tiles.append(tile);
        return { icon, order, idx: 0 };
      });
      const renderSlots = () => {
        for (const s of slots) {
          const l = LABELS[s.order[s.idx % s.order.length]];
          s.icon.style.background = l.color;
          if (l.svg) s.icon.innerHTML = l.svg;
          else s.icon.textContent = l.glyph;
          s.idx++;
        }
      };
      renderSlots();
      spinTimer = setInterval(renderSlots, 220);
    }

    const remove = () => {
      stopSpin();
      if (activeCard === api) activeCard = null;
      host.remove();
      document.removeEventListener('keydown', onKey);
    };
    const dismiss = () => { remove(); if (!isAnalysisPage()) showPill(); };
    const onKey = (e) => { if (e.key === 'Escape') dismiss(); };
    $('.close').addEventListener('click', dismiss);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) dismiss(); });
    $('.review').addEventListener('click', () => {
      if (!lastReview || typeof window.__lgrOpenReview !== 'function') return;
      remove();
      if (isAnalysisPage()) {
        window.__lgrOpenReview({ review: lastReview, meta: lastMeta, onClose: () => showPill() });
      } else {
        try { sessionStorage.setItem('lgr:autoOpen', JSON.stringify({ gameId, ts: Date.now() })); } catch {}
        location.href = findAnalysisUrl(myColor || colorHint || 'white');
      }
    });
    document.addEventListener('keydown', onKey);

    function place() {
      // Backdrop centers the dialog cleanly over the viewport, just like native Lichess modals.
    }

    document.body.append(host);
    const api = {
      remove,
      setMeta(meta) {
        lastMeta = meta;
        myColor = meta.color;
        const won = meta.winner === meta.color;
        $('.title').textContent = meta.winner == null ? 'Draw' : won ? 'You won!' : 'You lost';
        $('.subtitle').textContent = STATUS_TEXT[meta.status] ?? '';
        const me = meta[meta.color];
        if (meta.rated && typeof me.rating === 'number') {
          const diff = me.ratingDiff ?? 0;
          $('.rating').hidden = false;
          $('.rating .value').textContent = String(me.rating + diff);
          $('.rating .diff').textContent = me.ratingDiff == null ? '' : diff >= 0 ? `+${diff}` : `−${-diff}`;
          $('.rating .diff').classList.toggle('neg', diff < 0);
        }
        startSpin();
        $('.progress').hidden = false;
        backdrop.hidden = false;
        place();
      },
      setProgress(done, total) {
        $('.progress').hidden = false;
        const pct = total ? Math.round((100 * done) / total) : 0;
        $('.fill').style.width = `${pct}%`;
        $('.pct').textContent = `${pct}%`;
      },
      renderTiles() {
        if (!lastReview || !myColor) return;
        const counters = selectPopupCounters(lastReview.summary[myColor], popupStats);
        const tiles = $('.tiles');
        tiles.innerHTML = '';
        if (!counters.length) {
          tiles.innerHTML = popupStats === 'mistakes'
            ? '<p class="empty">No mistakes or misses this game!</p>'
            : '<p class="empty">No standout moves this time.</p>';
        }
        counters.forEach(({ label, count }, idx) => {
          const l = LABELS[label];
          const tile = document.createElement('div');
          tile.className = 'tile settle';
          tile.style.animationDelay = `${idx * 75}ms`;
          tile.dataset.label = label;
          tile.innerHTML = `<div class="top"><span class="icon" style="background:${l.color}">${l.svg || l.glyph}</span><span class="count"></span></div><span class="name" style="color:${l.color}"></span>`;
          tile.querySelector('.count').textContent = String(count);
          tile.querySelector('.name').textContent = l.name;
          tiles.append(tile);
        });
      },
      setResult(review) {
        stopSpin();
        lastReview = review;
        $('.progress').hidden = true;
        api.renderTiles();
        $('.review').disabled = false;
        backdrop.hidden = false;
      },
      setError(text) {
        stopSpin();
        $('.tiles').innerHTML = '';
        $('.progress').hidden = true;
        $('.error').hidden = false;
        $('.error').textContent = text;
        backdrop.hidden = false;
        place();
      },
    };
    activeCard = api;
    return api;
  }

  const CSS_TEXT = `
    :host { all: initial; }
    .backdrop { position: fixed; inset: 0; z-index: 2147483000;
      display: flex; align-items: center; justify-content: center;
      background: transparent; }
    .backdrop[hidden] { display: none; }
    .card { position: relative; width: 344px; max-width: calc(100vw - 24px); box-sizing: border-box;
      padding: 22px 20px 18px; border-radius: 10px; text-align: center;
      background: #262421; color: #e8e6e3; border: 1px solid #3a3733;
      font: 400 14px/1.4 "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      box-shadow: 0 16px 46px rgba(0, 0, 0, 0.55); }
    .close { position: absolute; top: 10px; right: 12px; border: 0; background: none; color: #8c8984;
      font-size: 22px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: 4px;
      transition: color .12s, background .12s; }
    .close:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
    .title { margin: 0; font-size: 23px; font-weight: 700; letter-spacing: -.01em; color: #f0eeeb; }
    .subtitle { margin: 3px 0 14px; color: #a7a5a1; font-size: 13px; font-weight: 400; }
    .subtitle:empty { display: none; }
    .rating { display: inline-flex; align-items: baseline; justify-content: center; gap: 6px;
      margin: 0 auto 14px; padding: 5px 14px; border-radius: 6px; background: #1f1d1a; border: 1px solid #35322e; }
    .rating[hidden] { display: none; }
    .rating .value { font-size: 20px; font-weight: 700; color: #f0eeeb; font-variant-numeric: tabular-nums; }
    .rating .diff { font-size: 14px; font-weight: 600; color: #6fb844; font-variant-numeric: tabular-nums; }
    .rating .diff.neg { color: #e05a47; }
    .tiles { display: flex; gap: 8px; justify-content: center; min-height: 0; }
    .tile { flex: 1; max-width: 102px; padding: 11px 6px 9px; border-radius: 6px;
      background: #2f2c28; border: 1px solid #3a3733; }
    .tile.spinning { display: flex; align-items: center; justify-content: center; min-height: 46px; }
    .tile.spinning .icon { width: 28px; height: 28px; font-size: 14px; transition: background .12s ease; }
    .tile.settle { animation: lgr-settle .3s cubic-bezier(.22, 1, .36, 1) both; }
    @keyframes lgr-settle {
      from { opacity: 0; transform: translateY(6px) scale(.92); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .progress { margin-top: 10px; }
    .tile .top { display: flex; align-items: center; justify-content: center; gap: 6px; }
    .icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
      border-radius: 50%; color: #fff; font: 900 13px/1 system-ui, sans-serif; }
    .count { font-size: 20px; font-weight: 700; color: #f0eeeb; font-variant-numeric: tabular-nums; }
    .name { display: block; margin-top: 4px; font-weight: 500; font-size: 12.5px; }
    .empty { margin: 6px 0; color: #a7a5a1; font-size: 13px; }
    .progress[hidden], .error[hidden] { display: none; }
    .bar { position: relative; height: 34px; border-radius: 5px; background: #1f1d1a; overflow: hidden;
      box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.35); }
    .fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0%; background: #ffffff; transition: width .15s linear; }
    .pct { position: relative; z-index: 1; height: 100%; display: flex; align-items: center; justify-content: center;
      font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; color: #ffffff; mix-blend-mode: difference; }
    .error { margin: 8px 0 0; color: #e0807c; font-size: 13px; }
    .review { margin-top: 16px; width: 100%; height: 42px; border: 0; outline: none; border-radius: 6px;
      background: linear-gradient(to bottom, #4e9235 0%, #3c7726 100%);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.16), inset 0 -2px 0 rgba(0, 0, 0, 0.24);
      color: #fff; font-family: inherit; font-size: 15px; font-weight: 600; line-height: 1; cursor: pointer;
      transition: background .12s, transform .06s; }
    .review:hover:not(:disabled) { background: linear-gradient(to bottom, #5aa43e 0%, #44852b 100%); }
    .review:active:not(:disabled) { transform: translateY(1px); }
    .review:disabled { opacity: .4; cursor: not-allowed; box-shadow: none; }
    /* Lichess Light theme */
    .card.light { background: #ffffff; color: #2e2b28; border-color: #d8d5d1; box-shadow: 0 14px 40px rgba(0, 0, 0, 0.22); }
    .card.light .close { color: #78746e; }
    .card.light .close:hover { color: #1f1d1a; background: rgba(0, 0, 0, 0.06); }
    .card.light .title, .card.light .rating .value, .card.light .count { color: #262421; }
    .card.light .subtitle, .card.light .empty { color: #6e6a64; }
    .card.light .rating, .card.light .tile { background: #f4f2f0; border-color: #e2dfdb; }
    .card.light .bar { background: #e2dfdb; box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.12); }
    .card.light .fill { background: #2e2b28; }
  `;
})();
