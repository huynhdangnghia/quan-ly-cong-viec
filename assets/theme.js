// Apply the saved (or system) theme before the page paints, so dark mode never flashes white.
// Runs right after core.js, which knows the storage key of the board in the address (?ns=…).
(function () {
  try {
    var raw = localStorage.getItem(window.TaskCore.storageKey(location.search));
    var theme = raw ? (JSON.parse(raw).prefs || {}).theme : null;
    if (theme !== 'dark' && theme !== 'light') {
      theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {
    // Unreadable storage: keep the light theme from the markup; app.js reports the problem.
  }
})();
