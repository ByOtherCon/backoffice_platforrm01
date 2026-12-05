// Light or dark, set before the page draws (so it never flashes the wrong colours): the person's own choice on this
// device, or else their phone or computer setting (the stylesheet follows that when nothing was chosen).
(function () {
  try { var t = localStorage.getItem('theme'); if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); } catch (e) { /* private window: the device setting is used */ }
  try { var dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', dark ? '#101318' : '#1B1462'); } catch (e) { /* no matter */ }
})();
