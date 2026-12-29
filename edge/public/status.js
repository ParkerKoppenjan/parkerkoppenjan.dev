// Wide screens: the chart's plot is sized so its card ends level with the headline and 30-day readout beside it.
var chartHeightLast = 260;
// Wide screens: how the window height left below the headline, readout and chart is shared out so the first screen ends
// 40px above the fold. The 30-day band gets up to 104px, then up to 64px more gap above it, then up to 56px more band
// (160px in all), then up to 200px more chart height; anything beyond that goes back to the band.
function firstScreen() {
  var top = document.querySelector('.top'), intro = document.querySelector('.intro'), ro = document.getElementById('readout');
  var sec = document.getElementById('trend'), svg = sec && sec.querySelector('svg');
  if (window.innerWidth < 980 || !top || !intro || !sec || sec.hidden || !svg) { return { chart: 0, gap: 0, band: 132 }; }
  var left = intro.offsetHeight + (ro && !ro.hidden ? ro.offsetHeight + 48 : 0);
  var chrome = sec.offsetHeight - svg.getBoundingClientRect().height + 48;   // heading, key, axis and the base gap above
  var room = window.innerHeight - (top.getBoundingClientRect().top + window.pageYOffset) - 40;
  var fill = Math.max(0, Math.round(room - left - chrome)), take = function (n) { var t = Math.min(fill, n); fill -= t; return t; };
  var band = take(104), gap = take(64); band += take(56); var chart = take(200);
  return { chart: chart, gap: gap, band: Math.max(72, band + fill) };
}
function chartHeight(w) {
  var top = document.querySelector('.top');
  if (window.innerWidth < 980) { return w < 480 ? 210 : 250; }
  var intro = document.querySelector('.intro'), ro = document.getElementById('readout'), card = document.querySelector('.pxa-card'), wrap = document.querySelector('.pxa-plotwrap');
  if (!intro || !card || !wrap || !wrap.offsetHeight) { return chartHeightLast; }
  // The chart matches the left column (headline plus 30-day readout), plus any extra height firstScreen() gives it.
  var left = intro.offsetHeight + (ro && !ro.hidden ? ro.offsetHeight + 48 : 0);
  chartHeightLast = Math.max(240, left + firstScreen().chart - (card.offsetHeight - wrap.offsetHeight));
  return chartHeightLast;
}
if (document.fonts && document.fonts.ready) { document.fonts.ready.then(function () { window.dispatchEvent(new Event('resize')); }); }
PixelActivity.mount(document.getElementById('activity'), { feed: function (range) { return 'data/activity-' + range + '.json'; }, note: 'Average across eight cores. Memory excludes cache. Local time.', style: 'dots', tableInPlace: true, height: chartHeight });

// 30-day readout: summary figures and one cell per day showing the share of two-hour buckets that reported.
(function () {
  var box = document.getElementById('readout');
  if (!box || !window.fetch) return;
  fetch('data/activity-30d.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !d.points || !d.points.length) return;
    var pts = d.points, cpu = [], peak = [], mem = [];
    pts.forEach(function (p) { if (p[1] != null) cpu.push(p[1]); if (p[2] != null) peak.push(p[2]); if (p[3] != null) mem.push(p[3]); });
    var avg = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
    var pct = function (v) { return v == null ? '–' : v.toFixed(1) + '%'; };
    var b = d.bucket_s || 7200, per = Math.round(86400 / b), end = Math.floor(d.generated / b) * b, days = [];
    for (var i = 0; i < 30; i++) days.push(0);
    pts.forEach(function (p) { if (p[1] == null) return; var k = 29 - Math.floor((end - p[0]) / 86400); if (k >= 0 && k < 30) days[k]++; });
    var reported = days.reduce(function (x, y) { return x + Math.min(y, per); }, 0);
    var set = function (k, v) { box.querySelector('[data-k="' + k + '"]').textContent = v; };
    set('cpu', pct(avg(cpu))); set('peak', pct(peak.length ? Math.max.apply(null, peak) : null)); set('mem', pct(avg(mem)));
    set('up', pct(reported / (30 * per) * 100));
    var row = box.querySelector('.days');
    days.forEach(function (n, i) {
      var f = Math.min(n, per) / per, c = document.createElement('i');
      c.className = f >= 0.95 ? 'on' : f > 0 ? 'part' : '';
      c.title = (29 - i ? (29 - i) + ' days ago' : 'Today') + ': ' + Math.round(f * 100) + '% reported';
      row.appendChild(c);
    });
    box.hidden = false;
    trend(d);
    window.dispatchEvent(new Event('resize'));   // the chart re-matches its height to the taller left column
  }).catch(function () {});

  // 30 days by time of day: one slim borderless segment per local day and three-hour slot, like a hardware level meter: the
  // accent green at six muted strengths for average CPU busy, a faint stub where there is no reading, the latest slot in ink. On wide
  // screens its height is whatever the window has left below the headline, readout and chart (at least 96px), so the
  // first screen ends 40px above the fold and contact starts just below it.
  function trend(d) {
    var sec = document.getElementById('trend'), svg = sec && sec.querySelector('svg');
    if (!svg) { return; }
    var NS = 'http://www.w3.org/2000/svg', STEPS = [5, 7.5, 10, 15, 25], LABEL = 52, ROWS = 8, SLOT = 24 / ROWS, SEG = 5;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var cells = {}, last = null;
    d.points.forEach(function (q) {
      if (q[1] == null) { return; }
      var t = new Date(q[0] * 1000), day = new Date(t); day.setHours(0, 0, 0, 0);
      var c = 29 - Math.round((today - day) / 86400000), r = Math.floor(t.getHours() / SLOT);
      if (c < 0 || c > 29) { return; }
      var k = c + ':' + r, o = cells[k] || (cells[k] = { s: 0, n: 0, t: t });
      o.s += q[1]; o.n++; last = k;
    });
    function hour(h) { h = ((h % 24) + 24) % 24; return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); }
    function size() {
      var f = firstScreen();
      sec.style.marginTop = window.innerWidth < 980 ? '' : (48 + f.gap) + 'px';
      return f.band;
    }
    function el(name, attrs, text) { var e = document.createElementNS(NS, name); for (var k in attrs) { e.setAttribute(k, attrs[k]); } if (text) { e.textContent = text; } return e; }
    function draw() {
      var W = svg.getBoundingClientRect().width, H = size();
      if (!W) { return; }
      segs = []; geom = { W: W, H: H };
      var cw = (W - LABEL) / 30, ch = H / ROWS, sh = Math.max(2, Math.min(SEG, ch * 0.5)), every = Math.max(1, Math.round(ROWS / 4));
      svg.style.height = H + 'px'; svg.setAttribute('viewBox', '0 0 ' + W.toFixed(1) + ' ' + H);
      while (svg.firstChild) { svg.removeChild(svg.firstChild); }
      for (var r0 = 0; r0 < ROWS; r0 += every) {
        svg.appendChild(el('text', { 'class': 'tl', x: 0, y: (r0 + 0.5) * ch, 'dominant-baseline': 'central' }, hour(r0 * SLOT)));
      }
      for (var c = 0; c < 30; c++) {
        for (var r = 0; r < ROWS; r++) {
          var o = cells[c + ':' + r], lv = -1, v = o ? o.s / o.n : null;
          if (o) { lv = 0; while (lv < STEPS.length && v >= STEPS[lv]) { lv++; } }
          var cls = !o ? 'lx' : (c + ':' + r === last ? 'now' : 'l' + lv), x0 = LABEL + c * cw + 3, w = cw - 6, y = (r + 0.5) * ch - sh / 2;
          var g = el('g', { 'class': cls });
          g.setAttribute('data-c', c); g.setAttribute('data-r', r); segs[c * ROWS + r] = { g: g, o: o, v: v, r: r };
          if (!o) { g.appendChild(el('rect', { x: (x0 + (w - 6) / 2).toFixed(1), y: y.toFixed(1), width: 6, height: sh.toFixed(1), rx: 1 })); }
          else { g.appendChild(el('rect', { x: x0.toFixed(1), y: y.toFixed(1), width: w.toFixed(1), height: sh.toFixed(1), rx: 1 })); }
          svg.appendChild(g);
        }
      }
    }
    // Hover (or tap): the slot under the pointer lights in ink, its day and time of day stay at full strength while the
    // rest dims, and the band's header reads out the slot in place of the key.
    var segs = [], geom = null, hit = -1, key = sec.querySelector('.trend-key'), read = sec.querySelector('.trend-read');
    function point(e) {
      if (!geom) { return; }
      var b = svg.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      var c = Math.floor((x - LABEL) / ((geom.W - LABEL) / 30)), r = Math.floor(y / (geom.H / ROWS));
      if (c < 0 || c > 29 || r < 0 || r >= ROWS) { clear(); return; }
      var i = c * ROWS + r;
      if (i === hit) { return; }
      hit = i; svg.classList.add('hovering');
      segs.forEach(function (s, j) {
        s.g.classList.toggle('x', Math.floor(j / ROWS) === c || s.r === r);
        s.g.classList.toggle('hit', j === i);
      });
      var s = segs[i], day = new Date(today); day.setDate(day.getDate() - (29 - c));
      read.textContent = day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' \u00b7 ' + hour(r * SLOT) + '\u2013' + hour(r * SLOT + SLOT) + ' \u00b7 ' + (s && s.o ? 'CPU ' + s.v.toFixed(1) + '%' : 'No reading');
      key.hidden = true; read.hidden = false;
    }
    function clear() {
      if (hit < 0) { return; }
      hit = -1; svg.classList.remove('hovering');
      segs.forEach(function (s) { s.g.classList.remove('x', 'hit'); });
      key.hidden = false; read.hidden = true;
    }
    svg.addEventListener('pointermove', point);
    svg.addEventListener('pointerdown', point);
    svg.addEventListener('pointerleave', clear);

    sec.hidden = false;
    var queued = false;
    window.addEventListener('resize', function () { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; hit = -1; svg.classList.remove('hovering'); key.hidden = false; read.hidden = true; draw(); }); } });
    draw();
  }
})();

// Scrambling headline: on arrival each letter cycles through random characters and locks into place left to right;
// every so often it scrambles over to the live CPU and memory readings and back.
(function () {
  var h1 = document.querySelector('h1[data-scramble]');
  if (!h1 || !window.requestAnimationFrame) { return; }
  var POOL = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghkmnpqrstuvwxyz0123456789%#*+=/<>', TITLE = ['Server', 'status'];
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var box = document.createElement('span'); box.className = 'scr'; box.setAttribute('aria-hidden', 'true');
  var lines = [document.createElement('span'), document.createElement('span')];
  lines.forEach(function (l) { l.className = 'scr-line'; box.appendChild(l); });
  h1.appendChild(box); h1.classList.add('scrambled');
  var shown = ['', ''], run = 0;
  function esc(ch) { return ch === '<' ? '&lt;' : (ch === '>' ? '&gt;' : (ch === '&' ? '&amp;' : ch)); }
  function show(target) {
    if (still) { target.forEach(function (t, r) { lines[r].textContent = shown[r] = t; }); return; }
    var id = ++run, t0 = performance.now();
    var plan = target.map(function (t, r) {
      var n = Math.max(t.length, shown[r].length), out = [];
      for (var i = 0; i < n; i++) { out.push({ to: t.charAt(i), from: shown[r].charAt(i), start: r * 140 + i * 55, end: r * 140 + i * 55 + 260 + Math.random() * 260, ch: '' }); }
      return out;
    });
    var previous = [];
    function frame(now) {
      if (id !== run) { return; }
      var t = now - t0, busy = false;
      plan.forEach(function (cells, r) {
        var html = '';
        cells.forEach(function (c) {
          if (t < c.start) { html += esc(c.from); busy = true; }
          else if (t < c.end) { if (!c.ch || Math.random() < 0.5) { c.ch = POOL.charAt((Math.random() * POOL.length) | 0); } html += '<i>' + esc(c.ch) + '</i>'; busy = true; }
          else { html += esc(c.to); }
        });
        if (previous[r] !== html) { lines[r].innerHTML = html; previous[r] = html; }
      });
      if (busy) { requestAnimationFrame(frame); } else { shown = target.slice(); }
    }
    requestAnimationFrame(frame);
  }
  show(TITLE);
  if (still) { return; }

  function pct(v) { return Math.round(v) + '%'; }   // whole percent: the dot face draws a decimal point as a small cross
  function later(fn, ms) { setTimeout(function () { if (document.hidden) { later(fn, 2000); } else { fn(); } }, ms); }
  function cycle() {
    fetch('data/activity-24h.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (d) {
      var l = d && d.latest;
      if (!l || Date.now() / 1000 - l[0] > 900 || l[1] == null || l[2] == null) { later(cycle, 12000); return; }   // no current reading: keep the title
      show(['CPU', pct(l[1])]);
      later(function () { show(['Memory', pct(l[2])]); later(function () { show(TITLE); later(cycle, 14000); }, 5500); }, 5500);
    });
  }
  later(cycle, 9000);
})();
