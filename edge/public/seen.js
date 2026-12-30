// Tells this site, and nobody else, that a page was really read: seconds in view, how far down, and whether anyone moved,
// scrolled or pressed something. Nothing is stored on the visitor's device, and the number below is new on every page load.
// Presses on the email addresses are deliberately not reported.
(function () {
  if (!navigator.sendBeacon || !window.JSON) { return; }
  var load = '', seconds = 0, since = 0, depth = 0, acted = 0, used = {}, last = '';
  for (var i = 0; i < 4; i++) { load += ('000' + Math.floor(Math.random() * 65536).toString(16)).slice(-4); }
  function now() { return Date.now() / 1000; }
  function tally() { if (since) { seconds += Math.max(0, now() - since); since = now(); } }
  function send() {
    tally();
    var from = '', q = new URLSearchParams(location.search);
    try { from = new URL(document.referrer).hostname; } catch (e) { /* came straight here */ }
    var body = JSON.stringify({ load: load, page: location.pathname, link: q.get('r') || q.get('ref') || q.get('utm_source') || '', from: from,
      seconds: Math.min(3600, Math.round(seconds)), depth: depth, acted: acted, used: Object.keys(used).sort().join(' '),
      device: matchMedia('(pointer: coarse)').matches ? (Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet') : 'computer',
      driven: navigator.webdriver ? 1 : 0 });
    if (body !== last && navigator.sendBeacon('/seen', body)) { last = body; }
  }
  function act(e) { if (e.isTrusted) { acted = 1; } }
  function far() {
    var all = document.documentElement.scrollHeight;
    depth = Math.max(depth, Math.min(100, Math.round((scrollY + innerHeight) / all * 100)));
  }
  ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(function (k) { addEventListener(k, act, { passive: true }); });
  addEventListener('scroll', far, { passive: true });
  addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : null;
    if (!t || !e.isTrusted) { return; }
    if (t.closest('.screen')) { used.sample = 1; }
    else if (t.closest('a[href="#projects"]')) { used.projects = 1; }
    else if (t.closest('a[href="/status"]')) { used.status = 1; }
  }, true);
  function look() {
    if (document.hidden) { send(); since = 0; }
    else if (!since) { since = now(); }
  }
  document.addEventListener('visibilitychange', look);
  addEventListener('pagehide', function () { send(); since = 0; });
  addEventListener('pageshow', look);
  addEventListener('load', far);
  look();
  // An early word in case the last one never gets out, and two more for a page left open.
  [3, 30, 120].forEach(function (s) { setTimeout(function () { if (!document.hidden) { send(); } }, s * 1000); });
})();
