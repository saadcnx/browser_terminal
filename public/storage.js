'use strict';

(function () {
  function makeSafe(getStore) {
    return {
      get(key) {
        try { return getStore().getItem(key); }
        catch (_) { return null; }
      },
      set(key, value) {
        try { getStore().setItem(key, value); }
        catch (_) { /* storage unavailable */ }
      },
      remove(key) {
        try { getStore().removeItem(key); }
        catch (_) { /* storage unavailable */ }
      },
    };
  }

  window.TermStorage = {
    local: makeSafe(() => window.localStorage),
    session: makeSafe(() => window.sessionStorage),
  };
})();