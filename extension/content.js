// Content script on lichess.org. Watches one of your own games; when it ends, shows the
// summary card. It never sends anything to the engine itself: the service worker checks
// with lichess's API that the game is finished and yours before any analysis runs.
(() => {
  // lichess game & analysis URLs:
  //   /game/{gameId}, /game/{gameId}/{white|black}, /game/{fullId}
  //   /{gameId}, /{gameId}/{white|black}, /{fullId}  (analysis board & direct game links)
  const GAME_PATH = /^\/(?:game\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4}|\/(?:white|black))?\/?$/;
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
  const colorHint = location.pathname.match(/\/(white|black)\/?$/)?.[1] ?? null;
  const user = document.body?.dataset.user; // lichess sets <body data-user="{userId}"> when logged in
  const isBareSlug = match && !location.pathname.startsWith('/game/');
  const isGamePage = Boolean(match) && (!isBareSlug || (!NON_GAME_SLUGS.has(match[1].toLowerCase()) && Boolean(document.querySelector('cg-board, .analyse__board, .round__app__board'))));
  log('loaded on', location.pathname, isGamePage ? '(game/analysis page)' : '(not a game page)');
  if (!isGamePage) return;
  if (!user) return log('not logged in (no body[data-user]); doing nothing');
  const gameId = match[1];
  const isAnalysisPage = () => Boolean(document.querySelector('.analyse__board, .analyse__tools, .tview2'));
  log('game page', gameId, 'user', user, 'analysis:', isAnalysisPage(), 'playing:', document.body.classList.contains('playing'),
    'finished at load:', Boolean(document.querySelector('.result-wrap')));

  const BOOK_SVG = `<svg viewBox="0 0 24 24" width="66%" height="66%" fill="currentColor" aria-hidden="true"><path d="M11.2 6.4C9.7 5.2 7.4 4.6 4.5 4.6c-.8 0-1.5.7-1.5 1.5v11.4c0 .8.7 1.5 1.5 1.5 2.7 0 4.9.5 6.7 1.6V6.4zm1.6 0v14.2c1.8-1.1 4-1.6 6.7-1.6.8 0 1.5-.7 1.5-1.5V6.1c0-.8-.7-1.5-1.5-1.5-2.9 0-5.2.6-6.7 1.8z"/></svg>`;
  const LABELS = {
    brilliant: { name: 'Brilliant', glyph: '!!', color: '#1fb5a8' },
    great: { name: 'Great', glyph: '!', color: '#4b8fd6' },
    best: { name: 'Best', glyph: '★', color: '#5fae3e' },
    excellent: { name: 'Excellent', glyph: '✓', color: '#86b84a' },
    good: { name: 'Good', glyph: '✓', color: '#9bb37a' },
    book: { name: 'Book', glyph: '≡', svg: BOOK_SVG, color: '#a88865' },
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
    // Finished game: offer the summary on demand. Test mode (chrome.storage.local.testMode)
    // offers it on any finished game.
    const mine = document.querySelector(`main a[href$="/@/${CSS.escape(user)}" i]`);
    chrome.storage.local.get('testMode').then(({ testMode }) => {
      log('finished game; your name on the page:', Boolean(mine), 'test mode:', Boolean(testMode));
      if (mine || testMode) showPill();
    });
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
  } else if (resultShown() || isAnalysisPage()) {
    offerSummary();
  } else {
    if (playing()) connect().postMessage({ type: 'warm' }); // loads the engine; sends no position
    const wasPlaying = playing();
    const observer = new MutationObserver(() => {
      if (!resultShown()) return;
      observer.disconnect();
      const ownControls = wasPlaying || Boolean(document.querySelector('.rcontrols, .follow-up'));
      log('result appeared; your game just ended:', ownControls);
      if (ownControls) startReview(true);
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

  function showPill() {
    if (document.getElementById('lgr-entry-host')) return;
    const sidebar = document.querySelector('.analyse__tools, .round__app__table');
    const isLight = detectLightTheme();
    const host = document.createElement('div');
    host.id = 'lgr-entry-host';
    const root = host.attachShadow({ mode: 'open' });
    if (sidebar) {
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
      sidebar.prepend(host);
    } else {
      root.innerHTML = `<style>
        button { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; border: 0; border-radius: 6px;
          padding: 10px 16px; font: 700 13px/1 "Noto Sans", system-ui, sans-serif; color: #fff;
          background: linear-gradient(to bottom, #4e9235 0%, #3c7726 100%);
          box-shadow: 0 4px 14px rgba(0,0,0,.35); cursor: pointer; }
        button:hover { background: linear-gradient(to bottom, #5aa43e 0%, #44852b 100%); }
      </style><button type="button">★ Game Review</button>`;
      document.body.append(host);
    }
    root.querySelector('button').addEventListener('click', () => {
      host.remove();
      // On the Analysis Board, open Game Review directly (with Summary tab) instead of an intermediate popup.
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
        padding: 10px 12px; background: ${isLight ? '#f0eeec' : '#1f1d1a'};
        border-bottom: 1px solid ${isLight ? '#dcd9d5' : '#35322e'};
        color: ${isLight ? '#474440' : '#c7c5c1'}; font: 700 12px/1.3 "Noto Sans", system-ui, sans-serif; }
      .row { display: flex; justify-content: space-between; margin-bottom: 6px; }
      .bar { height: 5px; border-radius: 3px; background: ${isLight ? '#dcd9d5' : '#3a3835'}; overflow: hidden; }
      .fill { height: 100%; width: 0; background: #5fae3e; transition: width .15s linear; }
    </style><div class="row"><span>★ Reviewing game…</span><span class="pct"></span></div><div class="bar"><div class="fill"></div></div>`;
    sidebar.prepend(host);
    return {
      setProgress(done, total) {
        const pct = total ? Math.round((100 * done) / total) : 0;
        root.querySelector('.fill').style.width = `${pct}%`;
        root.querySelector('.pct').textContent = total ? `${pct}%` : '';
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
      if (msg.type === 'ineligible') { card?.remove(); loader?.remove(); if (!justEnded) showPill(); }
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
    p.postMessage({ type: 'review', gameId, user, justEnded, colorHint });
  }

  function createCard() {
    const host = document.createElement('div');
    host.id = 'lgr-card-host';
    const root = host.attachShadow({ mode: 'open' });
    const isLight = detectLightTheme();
    root.innerHTML = `<style>${CSS_TEXT}</style>
      <div class="card${isLight ? ' light' : ''}" role="dialog" aria-label="Game summary" hidden>
        <button class="close" type="button" aria-label="Close">×</button>
        <h2 class="title"></h2>
        <p class="subtitle"></p>
        <div class="rating" hidden><span class="value"></span><span class="diff"></span><span class="label">Rating</span></div>
        <div class="tiles"></div>
        <div class="progress" hidden><div class="bar"><div class="fill"></div></div><p class="ptext">Reviewing your game…</p></div>
        <p class="error" hidden></p>
        <button class="review" type="button" disabled>Game Review</button>
      </div>`;
    const $ = (s) => root.querySelector(s);
    const card = $('.card');
    let myColor = null;
    let lastMeta = null;
    let lastReview = null;

    const remove = () => { host.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') remove(); };
    $('.close').addEventListener('click', remove);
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
      // Centre over the board when we can find it, otherwise over the viewport.
      const board = document.querySelector('cg-wrap, .round__app__board');
      const r = board?.getBoundingClientRect();
      if (r && r.width > 200) {
        card.style.left = `${r.left + r.width / 2}px`;
        card.style.top = `${Math.max(16, r.top + r.height / 2)}px`;
      }
    }

    document.body.append(host);
    return {
      remove,
      setMeta(meta) {
        lastMeta = meta;
        myColor = meta.color;
        const won = meta.winner === meta.color;
        const side = meta.color === 'white' ? 'White' : 'Black';
        $('.title').textContent = meta.spectating
          ? (meta.winner == null ? 'Draw' : `${meta.winner === 'white' ? 'White' : 'Black'} won`)
          : meta.winner == null ? 'Draw' : won ? 'You won!' : 'You lost';
        if (meta.spectating) $('.subtitle').dataset.prefix = `Test mode · ${side}'s moves`;
        $('.subtitle').textContent = [$('.subtitle').dataset.prefix, STATUS_TEXT[meta.status]].filter(Boolean).join(' · ');
        const me = meta[meta.color];
        if (meta.rated && typeof me.rating === 'number') {
          const diff = me.ratingDiff ?? 0;
          $('.rating').hidden = false;
          $('.rating .value').textContent = String(me.rating + diff);
          $('.rating .diff').textContent = me.ratingDiff == null ? '' : diff >= 0 ? `+${diff}` : `−${-diff}`;
          $('.rating .diff').classList.toggle('neg', diff < 0);
        }
        $('.progress').hidden = false;
        card.hidden = false;
        place();
      },
      setProgress(done, total) {
        $('.progress').hidden = false;
        $('.fill').style.width = `${total ? Math.round((100 * done) / total) : 0}%`;
        $('.ptext').textContent = `Reviewing your game… ${done}/${total}`;
      },
      setResult(review) {
        lastReview = review;
        $('.progress').hidden = true;
        const counters = review.summary[myColor].popup;
        const tiles = $('.tiles');
        tiles.innerHTML = '';
        if (!counters.length) {
          tiles.innerHTML = '<p class="empty">No standout moves this time.</p>';
        }
        for (const { label, count } of counters) {
          const l = LABELS[label];
          const tile = document.createElement('div');
          tile.className = 'tile';
          tile.dataset.label = label;
          tile.innerHTML = `<div class="top"><span class="icon" style="background:${l.color}">${l.svg || l.glyph}</span><span class="count"></span></div><span class="name" style="color:${l.color}"></span>`;
          tile.querySelector('.count').textContent = String(count);
          tile.querySelector('.name').textContent = l.name;
          tiles.append(tile);
        }
        $('.review').disabled = false;
        card.hidden = false;
      },
      setError(text) {
        $('.progress').hidden = true;
        $('.error').hidden = false;
        $('.error').textContent = text;
        card.hidden = false;
        place();
      },
    };
  }

  const CSS_TEXT = `
    :host { all: initial; }
    .card { position: fixed; left: 50%; top: 45%; transform: translate(-50%, -50%); z-index: 2147483000;
      width: 340px; box-sizing: border-box; padding: 22px 20px 18px; border-radius: 14px;
      background: #262421; color: #e8e6e3; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
      box-shadow: 0 18px 50px rgba(0,0,0,.55); text-align: center; }
    .card[hidden] { display: none; }
    .close { position: absolute; top: 8px; right: 10px; border: 0; background: none; color: #9a9894;
      font-size: 24px; line-height: 1; cursor: pointer; padding: 4px 6px; }
    .close:hover { color: #fff; }
    .title { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -.01em; }
    .subtitle { margin: 2px 0 14px; color: #a7a5a1; font-weight: 600; }
    .subtitle:empty { display: none; }
    .rating { display: grid; grid-template-columns: auto auto; justify-content: center; column-gap: 6px;
      align-items: baseline; margin-bottom: 16px; }
    .rating[hidden] { display: none; }
    .rating .value { font-size: 30px; font-weight: 800; }
    .rating .diff { font-weight: 700; color: #7fb94a; }
    .rating .diff.neg { color: #d9534f; }
    .rating .label { grid-column: 1 / -1; color: #a7a5a1; font-weight: 600; }
    .tiles { display: flex; gap: 8px; justify-content: center; min-height: 0; }
    .tile { flex: 1; max-width: 100px; padding: 10px 6px 8px; border-radius: 10px; background: #33312e; }
    .tile .top { display: flex; align-items: center; justify-content: center; gap: 6px; }
    .icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
      border-radius: 50%; color: #fff; font-weight: 900; font-size: 13px; }
    .count { font-size: 22px; font-weight: 800; }
    .name { display: block; margin-top: 2px; font-weight: 700; font-size: 13px; }
    .empty { margin: 4px 0; color: #a7a5a1; }
    .progress[hidden], .error[hidden] { display: none; }
    .bar { height: 6px; border-radius: 3px; background: #3a3835; overflow: hidden; }
    .fill { height: 100%; width: 0; background: #5fae3e; transition: width .15s linear; }
    .ptext { margin: 8px 0 0; color: #a7a5a1; font-size: 13px; }
    .error { margin: 8px 0 0; color: #e0807c; }
    .review { margin-top: 16px; width: 100%; padding: 11px; border: 0; border-radius: 10px;
      background: #3f7a2b; color: #fff; font: 700 16px/1.2 inherit; font-family: inherit; cursor: pointer; }
    .review:hover:not(:disabled) { background: #4c9134; }
    .review:disabled { opacity: .55; cursor: not-allowed; }
    /* Lichess Light theme */
    .card.light { background: #ffffff; color: #33302d; box-shadow: 0 16px 44px rgba(0,0,0,.22); border: 1px solid #dcd9d5; }
    .card.light .close { color: #78746e; }
    .card.light .close:hover { color: #1f1d1a; }
    .card.light .subtitle, .card.light .rating .label, .card.light .empty, .card.light .ptext { color: #6e6a64; }
    .card.light .tile { background: #f2f0ee; }
    .card.light .bar { background: #e3e0dc; }
  `;
})();
