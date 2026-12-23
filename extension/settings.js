(() => {
  const defaults = Object.freeze({
    postGamePopup: true,
    popupStats: 'best',
    cornerReviewButton: true,
    coachComments: true,
    coachingArrows: true,
    bestMoveReveal: 'on-request',
    reviewScope: 'mine',
  });
  const keys = Object.keys(defaults);
  const choices = {
    popupStats: ['best', 'highlights', 'mistakes'],
    bestMoveReveal: ['on-request', 'automatic'],
    reviewScope: ['mine', 'both', 'errors'],
  };
  const normalize = (key, value) => (choices[key]
    ? choices[key].includes(value)
    : typeof value === 'boolean') ? value : defaults[key];

  globalThis.lgrSettings = {
    defaults,
    async read() {
      const saved = await chrome.storage.local.get(keys);
      return Object.fromEntries(keys.map((key) => [key, normalize(key, saved[key])]));
    },
    write(key, value) {
      return chrome.storage.local.set({ [key]: normalize(key, value) });
    },
    subscribe(callback) {
      const listener = (changes, area) => {
        if (area !== 'local') return;
        const changed = keys.filter((key) => Object.hasOwn(changes, key));
        if (changed.length) callback(Object.fromEntries(changed.map((key) => [key, normalize(key, changes[key].newValue)])));
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    },
  };
})();
