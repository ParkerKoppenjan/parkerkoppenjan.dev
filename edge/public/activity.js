/* Server-activity chart: CPU busy share and memory in use over time, from an aggregate-only feed.
   No dependencies. Shared by the public page and the private console.
     PixelActivity.mount(rootElement, { feed: function (range) { return url; }, note?: text, missingCpu?: text })
   The feed returns {schema, range, bucket_s, span_s, generated, received?, latest, points:[[t, cpuAvg, cpuPeak, memAvg], ...]}.
   A reading the source did not report may be null (a Pi worker that predates CPU reporting); it is drawn as a gap, never as zero.
   Freshness is judged against the SERVER's clock (HTTP Date header), never the visitor's, and an old reading is never shown as live. */
(function (global) {
  'use strict';
  var RANGES = { '24h': { label: '24 hours', bucket: 300, span: 86400 }, '7d': { label: '7 days', bucket: 1800, span: 604800 }, '30d': { label: '30 days', bucket: 7200, span: 2592000 } };
  var LIVE_S = 150, STALE_S = 1800, GAP = 1.6, IDLE_CPU = 10;
  var NS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) { e.setAttribute(k, attrs[k]); }
    if (text != null) { e.textContent = text; }
    return e;
  }
  function s(tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs || {}) { e.setAttribute(k, attrs[k]); }
    if (text != null) { e.textContent = text; }
    return e;
  }
  function pct(v) { return v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1) + '%'; }
  function ago(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 90) { return sec + ' s ago'; }
    if (sec < 5400) { return Math.round(sec / 60) + ' min ago'; }
    if (sec < 172800) { return Math.round(sec / 3600) + ' h ago'; }
    return Math.round(sec / 86400) + ' days ago';
  }
  function dur(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 5400) { return Math.max(1, Math.round(sec / 60)) + ' minutes'; }
    if (sec < 172800) { return Math.round(sec / 3600) + ' hours'; }
    return Math.round(sec / 86400) + ' days';
  }
  function fmtTime(t, withDate) {
    var d = new Date(t * 1000);
    var tm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return withDate ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + tm : tm;
  }
  var ICONS = {
    live: '<svg class="pxa-icon" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="var(--pxa-good)"/><path d="M5 9.4l2.6 2.6L13 6.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    stale: '<svg class="pxa-icon" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 1.6L17 16H1z" fill="var(--pxa-warn)"/><path d="M9 6.6v4.6M9 13.2v.4" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>',
    loading: '<svg class="pxa-icon" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="none" stroke="var(--pxa-muted)" stroke-width="2" stroke-dasharray="4 3"/></svg>',
    unavailable: '<svg class="pxa-icon" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="var(--pxa-crit)"/><path d="M6 6l6 6M12 6l-6 6" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>'
  };

  function valid(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.points) || typeof p.bucket_s !== 'number' || typeof p.generated !== 'number') { return false; }
    for (var i = 0; i < p.points.length; i++) {
      var q = p.points[i];
      if (!Array.isArray(q) || q.length !== 4 || typeof q[0] !== 'number' || !isFinite(q[0])) { return false; }
      for (var j = 1; j < 4; j++) { if (q[j] !== null && (typeof q[j] !== 'number' || !isFinite(q[j]))) { return false; } }
    }
    return true;
  }

  function mount(root, opts) {
    opts = opts || {};
    var feed = opts.feed || function (r) { return 'data/activity-' + r + '.json'; };
    var st = { range: '24h', data: {}, err: {}, fetched: {}, busy: 0, skew: 0, idx: null, tableOpen: false };
    var fine = opts.style === 'dots', matrix = opts.style === 'matrix' || fine;
    root.classList.add('pxa'); if (matrix) { root.classList.add('pxa-matrix'); } if (fine) { root.classList.add('pxa-dots'); }
    root.textContent = '';

    var card = h('div', { 'class': 'pxa-card' });
    var top = h('div', { 'class': 'pxa-top' });
    var status = h('div', { 'class': 'pxa-status', role: 'status', 'aria-live': 'polite' });
    var statusIcon = h('span'); var statusLabel = h('span');
    status.appendChild(statusIcon); status.appendChild(statusLabel);
    var fresh = h('div', { 'class': 'pxa-fresh' });
    var left = h('div'); left.appendChild(status); left.appendChild(fresh);
    var ranges = h('div', { 'class': 'pxa-ranges', role: 'group', 'aria-label': 'Time range' });
    Object.keys(RANGES).forEach(function (r) {
      var b = h('button', { type: 'button', 'data-range': r, 'aria-pressed': r === st.range ? 'true' : 'false' }, RANGES[r].label);
      b.addEventListener('click', function () { st.range = r; st.idx = null; sync(); ensure(r, true); });
      ranges.appendChild(b);
    });
    top.appendChild(left); top.appendChild(ranges);

    var legend = h('div', { 'class': 'pxa-legend' });
    var cpuItem = h('span'), memItem = h('span');
    var cpuKey = h('i', { 'class': 'pxa-key s1' }), memKey = h('i', { 'class': 'pxa-key s2' });
    var cpuTxt = h('span'), memTxt = h('span');
    cpuItem.appendChild(cpuKey); cpuItem.appendChild(cpuTxt); memItem.appendChild(memKey); memItem.appendChild(memTxt);
    legend.appendChild(cpuItem);
    if (matrix && !fine) { var pkItem = h('span'); pkItem.appendChild(h('i', { 'class': 'pxa-key s3' })); pkItem.appendChild(h('span', null, 'Peak')); legend.appendChild(pkItem); }
    legend.appendChild(memItem);

    var hist = h('p', { 'class': 'pxa-note', hidden: '' });
    var wrap = h('div', { 'class': 'pxa-plotwrap' });
    var plot = s('svg', { 'class': 'pxa-plot', tabindex: '0', role: 'img' });
    var tip = h('div', { 'class': 'pxa-tip', hidden: '' });
    wrap.appendChild(plot); wrap.appendChild(tip);

    var note = h('p', { 'class': 'pxa-note' }, opts.note || 'CPU busy: average busy time across all eight cores (100% means every core fully busy). Memory: in use, excluding reclaimable cache. Totals only; times are in your local time zone.');
    var det = h('details'); var sum = h('summary', null, 'Show the data as a table');
    var scroll = h('div', { 'class': 'pxa-scroll' });
    det.appendChild(sum); det.appendChild(scroll);
    det.addEventListener('toggle', function () {
      st.tableOpen = det.open;
      if (opts.tableInPlace) {                    // swap the table into the chart's place at the same height, so the card does not grow
        if (det.open) { scroll.style.height = Math.max(160, wrap.offsetHeight + note.offsetHeight + 11) + 'px'; scroll.style.maxHeight = 'none'; }
        card.classList.toggle('pxa-tabled', det.open);
        sum.textContent = det.open ? 'Show the chart' : 'Show the data as a table';
      }
      if (det.open) { renderTable(); }
    });

    card.appendChild(top); card.appendChild(legend); card.appendChild(hist); card.appendChild(wrap); card.appendChild(note); card.appendChild(det);
    root.appendChild(card);

    function nowS() { return (Date.now() + st.skew) / 1000; }

    // ---------------------------------------------------------------- data
    function load(range) {
      st.busy++; wrap.setAttribute('data-busy', '1');
      return fetch(feed(range), { cache: 'no-store', credentials: 'same-origin' }).then(function (res) {
        var d = res.headers.get('Date');
        if (d) { var t = Date.parse(d); if (!isNaN(t)) { st.skew = t - Date.now(); } }
        if (!res.ok) { throw new Error('HTTP ' + res.status); }
        return res.json();
      }).then(function (p) {
        if (!valid(p)) { throw new Error('unexpected data'); }
        st.data[range] = p; st.err[range] = null;
      }).catch(function (e) {
        st.err[range] = String((e && e.message) || e);
      }).then(function () {
        st.fetched[range] = Date.now(); st.busy--; if (!st.busy) { wrap.removeAttribute('data-busy'); }
        sync();
      });
    }
    function ensure(range, force) {
      var every = range === '24h' ? 55000 : 290000;
      if (force && st.data[range] && Date.now() - (st.fetched[range] || 0) < 15000) { return; }
      if (!st.fetched[range] || Date.now() - st.fetched[range] >= every || force) { load(range); }
    }

    function freshness() {
      var p = st.data['24h'];
      if (!p && !st.err['24h'] && !st.fetched['24h']) { return { state: 'loading', label: 'Loading…', text: '' }; }
      if (!p) { return { state: 'unavailable', text: st.err['24h'] ? 'The data feed cannot be reached right now.' : 'Waiting for data…' }; }
      var rec = typeof p.received === 'number' ? p.received : p.generated;
      var lat = p.latest || (p.points.length ? [p.points[p.points.length - 1][0], p.points[p.points.length - 1][1], p.points[p.points.length - 1][3]] : null);
      var ageRec = Math.max(0, nowS() - rec);
      var ageSample = lat ? Math.max(0, nowS() - lat[0]) : Infinity;
      var age = Math.max(ageRec, ageSample);
      var state = age <= LIVE_S ? 'live' : (age <= STALE_S ? 'stale' : 'unavailable');
      var out = { state: state, age: age, latest: lat };
      var failing = st.err['24h'] ? ' The data feed is not responding.' : '';
      if (state === 'live') {
        var idle = lat && lat[1] != null && lat[1] < IDLE_CPU;
        out.label = lat && lat[1] == null ? 'Live' : 'Live · ' + (idle ? 'idle' : 'active');
        out.text = 'Updated ' + ago(age) + '.';
      } else if (state === 'stale') {
        out.label = 'Stale';
        out.text = 'Last reading ' + ago(age) + '; the server may be offline. Showing the last data received.' + failing;
      } else {
        out.label = 'Unavailable';
        out.text = (lat ? 'No recent data; the last reading was ' + ago(age) + '.' : 'No data yet.') + failing;
      }
      return out;
    }

    // ---------------------------------------------------------------- drawing
    var geom = null;
    var STEPS = [300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 432000, 864000];
    function ticks(x0, x1, narrow) {
      var maxN = narrow ? 4 : 6, step = STEPS[STEPS.length - 1], out = [], i;
      for (i = 0; i < STEPS.length; i++) { if ((x1 - x0) / STEPS[i] <= maxN) { step = STEPS[i]; break; } }
      function label(t) {
        var d = new Date(t * 1000);
        if (step > 86400) { return d.toLocaleDateString([], { month: 'short', day: 'numeric' }); }
        if (step === 86400) { return d.toLocaleDateString([], { weekday: 'short', day: 'numeric' }); }
        return narrow && step >= 3600 ? d.toLocaleTimeString([], { hour: 'numeric' }) : fmtTime(t);
      }
      if (step >= 86400) {
        var days = step / 86400, n = 0, d0 = new Date(x0 * 1000); d0.setHours(0, 0, 0, 0);
        for (var tt = d0.getTime(); tt / 1000 <= x1; n++) {
          if (tt / 1000 >= x0 && n % days === 0) { out.push([tt / 1000, label(tt / 1000)]); }
          var nx = new Date(tt); nx.setDate(nx.getDate() + 1); nx.setHours(0, 0, 0, 0); tt = nx.getTime();
        }
      } else {
        var off = -new Date(x0 * 1000).getTimezoneOffset() * 60;           // align to multiples of the step in LOCAL time
        for (var t = Math.ceil((x0 + off) / step) * step - off; t <= x1; t += step) { out.push([t, label(t)]); }
      }
      return out;
    }
    function draw() {
      var range = st.range, spec = RANGES[range], p = st.data[range];
      var W = Math.max(280, Math.floor(wrap.clientWidth || root.clientWidth || 600)), H = typeof opts.height === 'function' ? Math.max(160, Math.round(opts.height(W))) : (W < 480 ? 210 : 250);
      var ml = 40, mr = 12, mt = 10, mb = 24, pw = W - ml - mr, ph = H - mt - mb;
      plot.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      plot.textContent = '';
      var x1 = nowS(), x0 = x1 - spec.span, zoomed = false, covered = 0;
      if (p && p.points.length) {                  // a young history would be a thin sliver: start the axis at the first sample instead, and say so
        var firstC = p.points[0][0] + p.bucket_s / 2;
        covered = x1 - firstC;
        if (covered < spec.span * 0.2) { x0 = Math.max(x0, firstC - Math.max(covered * 0.06, p.bucket_s)); zoomed = true; }
      }
      var colUnit = 0;
      if (matrix && !fine && !zoomed) {                     // matrix columns sit on local calendar boundaries: 30 min, 6 hours or one day
        colUnit = spec.span <= 86400 ? 1800 : (spec.span <= 604800 ? 21600 : 86400);
        var off = -new Date(x1 * 1000).getTimezoneOffset() * 60, bl = Math.floor((x1 + off) / colUnit) * colUnit - off;
        x0 = bl - (Math.round(spec.span / colUnit) - 1) * colUnit; x1 = bl + colUnit;
      }
      hist.hidden = !zoomed;
      if (zoomed) { hist.textContent = 'Showing the ' + dur(covered) + ' recorded so far; the ' + spec.label + ' view fills out as history accumulates.'; }
      function X(t) { return ml + (t - x0) / (x1 - x0) * pw; }
      function Y(v) { return mt + ph * (1 - v / 100); }
      geom = { X: X, Y: Y, ml: ml, mr: mr, mt: mt, ph: ph, pw: pw, W: W, H: H, x0: x0, x1: x1, colUnit: colUnit };

      var grid = s('g', { 'class': 'pxa-grid' }), labels = s('g');
      [0, 25, 50, 75, 100].forEach(function (v) {
        grid.appendChild(s('line', { x1: ml, x2: W - mr, y1: Y(v), y2: Y(v) }));
        labels.appendChild(s('text', { x: ml - 6, y: Y(v) + 4, 'text-anchor': 'end' }, v + '%'));
      });
      if (!matrix) {
        plot.appendChild(grid);
        var axis = s('g', { 'class': 'pxa-axis' });
        axis.appendChild(s('line', { x1: ml, x2: W - mr, y1: Y(0), y2: Y(0) }));
        plot.appendChild(axis);
      }
      plot.appendChild(labels);
      var lastX = -1e9;
      ticks(x0, x1, W < 480).forEach(function (tk) {
        var x = X(tk[0]);
        if (x < ml + 14 || x > W - mr - 14 || x - lastX < 54) { return; }
        lastX = x;
        plot.appendChild(s('line', { x1: x, x2: x, y1: Y(0), y2: Y(0) + 4, stroke: 'var(--pxa-axis)' }));
        plot.appendChild(s('text', { x: x, y: H - 6, 'text-anchor': 'middle' }, tk[1]));
      });
      if (!p || !p.points.length) {
        plot.appendChild(s('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'class': 'pxa-empty' }, p ? 'No samples in this range yet.' : (st.err[range] ? 'Data not available.' : 'Loading…')));
        plot.setAttribute('aria-label', 'No activity data to show for the selected range.');
        return;
      }
      var pts = p.points.filter(function (q) { return q[0] + p.bucket_s / 2 >= x0 && q[0] <= x1; });
      geom.pts = pts; geom.bucket = p.bucket_s;
      if (fine) { drawDots(pts, p.bucket_s); return; }
      if (matrix) { drawMatrix(pts, p.bucket_s); return; }
      function series(col, cls, idx, area) {
        var segs = [], cur = [];
        pts.forEach(function (q, i) {
          var c = q[0] + p.bucket_s / 2;
          if (q[idx] == null) { if (cur.length) { segs.push(cur); cur = []; } return; }
          if (cur.length && c - cur[cur.length - 1][0] > p.bucket_s * GAP) { segs.push(cur); cur = []; }
          cur.push([c, q[idx]]);
        });
        if (cur.length) { segs.push(cur); }
        segs.forEach(function (sg) {
          if (sg.length === 1) { plot.appendChild(s('circle', { 'class': 'pxa-dot', cx: X(sg[0][0]), cy: Y(sg[0][1]), r: 4, fill: col })); return; }
          var d = sg.map(function (q, i) { return (i ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1); }).join('');
          if (area) { plot.appendChild(s('path', { 'class': 'pxa-area', d: d + 'L' + X(sg[sg.length - 1][0]).toFixed(1) + ' ' + Y(0) + 'L' + X(sg[0][0]).toFixed(1) + ' ' + Y(0) + 'Z', fill: col })); }
          plot.appendChild(s('path', { 'class': 'pxa-line ' + cls, d: d, stroke: col }));
        });
        var last = pts[pts.length - 1];
        if (last[idx] != null) { plot.appendChild(s('circle', { 'class': 'pxa-dot', cx: X(last[0] + p.bucket_s / 2), cy: Y(last[idx]), r: 4, fill: col })); }
      }
      series('var(--pxa-s1)', 'c', 1, true);
      series('var(--pxa-s2)', 'm', 3, false);
      var cross = s('line', { 'class': 'pxa-cross', y1: mt, y2: Y(0), x1: -10, x2: -10 });
      var dotC = s('circle', { 'class': 'pxa-dot', r: 4, cx: -10, cy: -10, fill: 'var(--pxa-s1)' });
      var dotM = s('circle', { 'class': 'pxa-dot', r: 4, cx: -10, cy: -10, fill: 'var(--pxa-s2)' });
      cross.setAttribute('visibility', 'hidden'); dotC.setAttribute('visibility', 'hidden'); dotM.setAttribute('visibility', 'hidden');
      plot.appendChild(cross); plot.appendChild(dotC); plot.appendChild(dotM);
      geom.cross = cross; geom.dotC = dotC; geom.dotM = dotM;
      var l = pts[pts.length - 1];
      plot.setAttribute('aria-label', 'CPU busy and memory in use over the last ' + spec.label + '. Latest bucket: CPU ' + pct(l[1]) + ', memory ' + pct(l[3]) + '. Use the arrow keys to read values, or open the data table.');
    }

    // Dot-matrix view: square cells in 5% rows; each column summarises a slice of time.
    // Filled: average CPU. Dim: one cell at the slice's peak. Outlined: memory in use. Unlit cells stay as a faint grid.
    function drawMatrix(pts, bucket) {
      var g = geom, R = 20, step = 100 / R, pitch = g.ph / R;
      var C = g.colUnit ? Math.round((g.x1 - g.x0) / g.colUnit) : Math.max(1, Math.min(Math.floor(g.pw / pitch), Math.floor((g.x1 - g.x0) / bucket)));
      var span = (g.x1 - g.x0) / C, cw = g.pw / C, size = Math.max(2, Math.min(pitch, cw) * 0.64);
      var cols = [], i;
      for (i = 0; i < C; i++) { cols.push({ n: 0, c: 0, cn: 0, pk: null, m: 0, mn: 0 }); }
      pts.forEach(function (q) {
        var k = Math.floor((q[0] + bucket / 2 - g.x0) / span); if (k < 0 || k >= C) { return; }
        var o = cols[k]; o.n++;
        if (q[1] != null) { o.c += q[1]; o.cn++; }
        var pk = q[2] != null ? q[2] : q[1]; if (pk != null && (o.pk == null || pk > o.pk)) { o.pk = pk; }
        if (q[3] != null) { o.m += q[3]; o.mn++; }
      });
      function lit(v) { return v == null ? 0 : Math.min(R, Math.max(v > 0 ? 1 : 0, Math.round(v / step))); }
      var paths = ['', '', '', ''], out = [];
      function cell(k, r, cls) {
        var cx = g.ml + (k + 0.5) * cw, cy = g.Y((r + 0.5) * step), a = cls === 3 ? size - 1.25 : size;
        paths[cls] += 'M' + (cx - a / 2).toFixed(1) + ' ' + (cy - a / 2).toFixed(1) + 'h' + a.toFixed(1) + 'v' + a.toFixed(1) + 'h-' + a.toFixed(1) + 'Z';
      }
      cols.forEach(function (o, k) {
        var cpu = o.cn ? o.c / o.cn : null, mem = o.mn ? o.m / o.mn : null;
        var nc = lit(cpu), np = Math.max(nc, lit(o.pk)), mr = mem == null ? -1 : Math.min(R - 1, Math.max(0, Math.ceil(mem / step) - 1));
        for (var r = 0; r < R; r++) {
          if (r === mr && r >= np) { cell(k, r, 3); } else { cell(k, r, r < nc ? 1 : (r === np - 1 ? 2 : 0)); }
        }
        if (o.n) { out.push([g.x0 + k * span, cpu, o.pk, mem]); }
      });
      paths.forEach(function (d, k) { if (d) { plot.appendChild(s('path', { 'class': 'pxa-m' + k, d: d })); } });
      geom.pts = out; geom.bucket = span;
      var cross = s('line', { 'class': 'pxa-cross', y1: g.mt, y2: g.Y(0), x1: -10, x2: -10 });
      var dotC = s('circle', { r: 0 }), dotM = s('circle', { r: 0 });
      cross.setAttribute('visibility', 'hidden');
      plot.appendChild(cross); plot.appendChild(dotC); plot.appendChild(dotM);
      geom.cross = cross; geom.dotC = dotC; geom.dotM = dotM;
      var l = out.length ? out[out.length - 1] : [0, null, null, null];
      plot.setAttribute('aria-label', 'CPU busy and memory in use over the last ' + RANGES[st.range].label + ', drawn as a dot matrix. Latest column: CPU ' + pct(l[1]) + ', memory ' + pct(l[3]) + '. Use the arrow keys to read values, or open the data table.');
    }

    // Fine dot view (opts.style = 'dots'): an LED-style field of small round dots in 2.5% rows.
    // CPU is a filled shape (bright top edge, dimmer body); memory is a single trace of dots; unlit dots form a faint field.
    function drawDots(pts, bucket) {
      var g = geom, R = g.ph / 40 >= 5.5 ? 40 : 25, step = 100 / R, pitch = g.ph / R;
      var C = Math.max(1, Math.min(Math.floor(g.pw / pitch), Math.floor((g.x1 - g.x0) / bucket)));
      var span = (g.x1 - g.x0) / C, cw = g.pw / C, rad = Math.max(0.9, Math.min(pitch, cw, 9) * 0.3), i;   // capped so a tall chart keeps fine dots
      var cols = [];
      for (i = 0; i < C; i++) { cols.push({ n: 0, c: 0, cn: 0, pk: null, m: 0, mn: 0 }); }
      pts.forEach(function (q) {
        var k = Math.floor((q[0] + bucket / 2 - g.x0) / span); if (k < 0 || k >= C) { return; }
        var o = cols[k]; o.n++;
        if (q[1] != null) { o.c += q[1]; o.cn++; }
        var pk = q[2] != null ? q[2] : q[1]; if (pk != null && (o.pk == null || pk > o.pk)) { o.pk = pk; }
        if (q[3] != null) { o.m += q[3]; o.mn++; }
      });
      // Each column shares an x coordinate and each row a y coordinate.
      // Format the two identical arcs once instead of once per dot.
      var paths = ['', '', '', ''], out = [], rows = [];
      var radius = rad.toFixed(2), diameter = (2 * rad).toFixed(2);
      var arc = 'a' + radius + ' ' + radius + ' 0 1 0 ';
      var circle = arc + diameter + ' 0' + arc + '-' + diameter + ' 0';
      for (i = 0; i < R; i++) { rows.push(g.Y((i + 0.5) * step).toFixed(1) + circle); }
      cols.forEach(function (o, k) {
        var x = 'M' + (g.ml + (k + 0.5) * cw - rad).toFixed(1) + ' ';
        var cpu = o.cn ? o.c / o.cn : null, mem = o.mn ? o.m / o.mn : null;
        var nc = cpu == null ? 0 : Math.min(R, Math.max(cpu > 0 ? 1 : 0, Math.round(cpu / step)));
        var mr = mem == null ? -1 : Math.min(R - 1, Math.max(0, Math.round(mem / step) - 1));
        for (var r = 0; r < R; r++) {
          var layer = r === mr ? 3 : r === nc - 1 ? 1 : r < nc ? 2 : 0;
          paths[layer] += x + rows[r];
        }
        if (o.n) { out.push([g.x0 + k * span, cpu, o.pk, mem]); }
      });
      paths.forEach(function (d, k) { if (d) { plot.appendChild(s('path', { 'class': 'pxa-d' + k, d: d })); } });
      geom.pts = out; geom.bucket = span; geom.colUnit = 0;
      var cross = s('line', { 'class': 'pxa-cross', y1: g.mt, y2: g.Y(0), x1: -10, x2: -10 });
      var dotC = s('circle', { r: 0 }), dotM = s('circle', { r: 0 });
      cross.setAttribute('visibility', 'hidden');
      plot.appendChild(cross); plot.appendChild(dotC); plot.appendChild(dotM);
      geom.cross = cross; geom.dotC = dotC; geom.dotM = dotM;
      var l = out.length ? out[out.length - 1] : [0, null, null, null];
      plot.setAttribute('aria-label', 'CPU busy and memory in use over the last ' + RANGES[st.range].label + ', drawn as a dot field. Latest column: CPU ' + pct(l[1]) + ', memory ' + pct(l[3]) + '. Use the arrow keys to read values, or open the data table.');
    }

    function showAt(i, px) {
      if (!geom || !geom.pts || !geom.pts.length) { return; }
      i = Math.max(0, Math.min(geom.pts.length - 1, i)); st.idx = i;
      var q = geom.pts[i], c = q[0] + geom.bucket / 2, x = geom.X(c);
      geom.cross.setAttribute('x1', x); geom.cross.setAttribute('x2', x); geom.cross.setAttribute('visibility', 'visible');
      geom.dotC.setAttribute('cx', x); geom.dotC.setAttribute('cy', geom.Y(q[1] || 0)); geom.dotC.setAttribute('visibility', q[1] == null ? 'hidden' : 'visible');
      geom.dotM.setAttribute('cx', x); geom.dotM.setAttribute('cy', geom.Y(q[3] || 0)); geom.dotM.setAttribute('visibility', q[3] == null ? 'hidden' : 'visible');
      tip.textContent = '';
      tip.appendChild(h('div', { 'class': 't' }, geom.colUnit >= 86400 ? new Date(q[0] * 1000).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : fmtTime(q[0], true) + '–' + fmtTime(q[0] + geom.bucket)));
      var r1 = h('div', { 'class': 'r' }), r2 = h('div', { 'class': 'r' });
      r1.appendChild(h('i', { 'class': 'pxa-key s1' })); r1.appendChild(h('b', null, pct(q[1]))); r1.appendChild(h('span', null, 'CPU busy')); if (q[2] != null) { r1.appendChild(h('small', null, 'peak ' + pct(q[2]))); }
      r2.appendChild(h('i', { 'class': 'pxa-key s2' })); r2.appendChild(h('b', null, pct(q[3]))); r2.appendChild(h('span', null, 'Memory in use'));
      tip.appendChild(r1); tip.appendChild(r2);
      tip.hidden = false;
      var scale = wrap.clientWidth / geom.W, left = x * scale + 12;
      if (left + 190 > wrap.clientWidth) { left = x * scale - 190 - 12; }
      tip.style.left = Math.max(4, left) + 'px'; tip.style.top = '8px';
    }
    function hide() {
      if (!geom || !geom.cross) { return; }
      geom.cross.setAttribute('visibility', 'hidden'); geom.dotC.setAttribute('visibility', 'hidden'); geom.dotM.setAttribute('visibility', 'hidden');
      tip.hidden = true; st.idx = null;
    }
    function onPointer(ev) {
      if (!geom || !geom.pts || !geom.pts.length) { return; }
      var r = plot.getBoundingClientRect(), x = (ev.clientX - r.left) * (geom.W / r.width), best = 0, bd = Infinity;
      for (var i = 0; i < geom.pts.length; i++) { var d = Math.abs(geom.X(geom.pts[i][0] + geom.bucket / 2) - x); if (d < bd) { bd = d; best = i; } }
      showAt(best);
    }
    plot.addEventListener('pointermove', onPointer);
    plot.addEventListener('pointerdown', onPointer);
    plot.addEventListener('pointerleave', hide);
    plot.addEventListener('blur', hide);
    plot.addEventListener('keydown', function (ev) {
      if (!geom || !geom.pts || !geom.pts.length) { return; }
      var i = st.idx == null ? geom.pts.length - 1 : st.idx;
      if (ev.key === 'ArrowLeft') { showAt(i - 1); ev.preventDefault(); } else if (ev.key === 'ArrowRight') { showAt(i + 1); ev.preventDefault(); } else if (ev.key === 'Home') { showAt(0); ev.preventDefault(); } else if (ev.key === 'End') { showAt(geom.pts.length - 1); ev.preventDefault(); } else if (ev.key === 'Escape') { hide(); }
    });

    // A successful fetch replaces the payload. Clock ticks and resizes only
    // change the chart and freshness label, not the table's hundreds of rows.
    var tableData = null;
    function renderTable() {
      var p = st.data[st.range];
      if (p === tableData && scroll.firstChild) { return; }
      tableData = p;
      scroll.textContent = '';
      if (!p || !p.points.length) { scroll.appendChild(h('p', { 'class': 'pxa-note pxa-pad' }, 'No samples in this range yet.')); return; }
      var t = h('table'), th = h('thead'), trh = h('tr');
      ['Period start', 'CPU busy (avg)', 'CPU busy (peak)', 'Memory in use'].forEach(function (c) { trh.appendChild(h('th', { scope: 'col' }, c)); });
      th.appendChild(trh); t.appendChild(th);
      var tb = h('tbody');
      p.points.slice().reverse().forEach(function (q) {
        var tr = h('tr'); tr.appendChild(h('td', null, fmtTime(q[0], true))); tr.appendChild(h('td', null, pct(q[1]))); tr.appendChild(h('td', null, pct(q[2]))); tr.appendChild(h('td', null, pct(q[3]))); tb.appendChild(tr);
      });
      t.appendChild(tb); scroll.appendChild(t);
    }

    function sync() {
      var f = freshness();
      statusIcon.innerHTML = ICONS[f.state];       // fixed trusted markup (no data in it)
      statusLabel.textContent = f.label || (f.state === 'unavailable' ? 'Unavailable' : 'Checking…');
      fresh.textContent = f.text;
      wrap.setAttribute('data-dim', f.state === 'live' ? '0' : '1');
      if (f.state === 'live') { wrap.removeAttribute('data-dim'); }
      Array.prototype.forEach.call(ranges.children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-range') === st.range ? 'true' : 'false'); });
      var lat = f.latest, suffix = f.state === 'live' ? ' now' : ' (last reading)';
      cpuTxt.textContent = ''; memTxt.textContent = '';
      cpuTxt.appendChild(document.createTextNode('CPU busy ')); memTxt.appendChild(document.createTextNode('Memory in use '));
      if (lat) {
        var pm = st.data['24h'] && st.data['24h'].points.length ? st.data['24h'].points[st.data['24h'].points.length - 1][3] : null;
        if (lat[1] == null) { cpuTxt.appendChild(document.createTextNode(opts.missingCpu || 'not reported')); } else { cpuTxt.appendChild(h('b', null, pct(lat[1]))); cpuTxt.appendChild(document.createTextNode(suffix)); }
        var memNow = lat.length > 2 ? lat[2] : pm;
        if (memNow != null) { memTxt.appendChild(h('b', null, pct(memNow))); memTxt.appendChild(document.createTextNode(suffix)); }
      }
      draw();
      if (st.tableOpen) { renderTable(); }
    }

    var resizeTimer = null;
    if (global.ResizeObserver) { new ResizeObserver(function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(sync, 80); }).observe(wrap); }
    if (typeof opts.height === 'function') { global.addEventListener('resize', function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(sync, 80); }); }
    var tick = setInterval(function () {
      if (document.hidden) { return; }
      ensure('24h', false); if (st.range !== '24h') { ensure(st.range, false); }
      sync();
    }, 15000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { ensure('24h', true); if (st.range !== '24h') { ensure(st.range, true); } } });

    sync();
    load('24h');
    return { refresh: function () { return load(st.range); }, destroy: function () { clearInterval(tick); root.textContent = ''; } };
  }

  global.PixelActivity = { mount: mount, _valid: valid };
})(window);
