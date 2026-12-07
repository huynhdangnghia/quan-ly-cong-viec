// Apply the saved (or system) theme before the page paints, so dark mode never flashes white.
(function () {
  try {
    var ns = (new URLSearchParams(location.search).get('ns') || '').replace(/[^\w-]/g, '').slice(0, 40);
    var raw = localStorage.getItem('qlcv:v1' + (ns ? ':' + ns : ''));
    var theme = raw ? (JSON.parse(raw).prefs || {}).theme : null;
    if (theme !== 'dark' && theme !== 'light') {
      theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {
    // Unreadable storage: keep the light theme from the markup; app.js reports the problem.
  }
})();
