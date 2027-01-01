// A swipe includes the momentum after the finger lifts. Track it without measuring layout.
var scrollingUntil = 0, touching = false;
if (window.matchMedia && matchMedia('(pointer: coarse)').matches) {
  addEventListener('scroll', function () { scrollingUntil = performance.now() + 100; }, { passive: true });
  ['touchstart', 'touchend', 'touchcancel'].forEach(function (event) {
    addEventListener(event, function (e) { touching = e.touches.length > 0; }, { passive: true });
  });
}

// The pen. It writes down the words in `words`, and the stain they leave in `under`, in about `total` milliseconds.
function scribe(words, under, total, after) {
  var HURRY = 9, clock = 0, next = 0, time = 0, last = 0, pace = 1, haste = 1, done = false, word = null, block = null;
  var painted = 0;
  // One entry per pull of the pen: its pieces, their lengths, and when it starts and stops. Like a hand, long strokes
  // go faster than short ones, and the pen rests a little between letters, more between words, most between lines.
  var twins = under ? under.querySelectorAll('.pen g') : [];
  var pulls = [].map.call(words.querySelectorAll('.pen g'), function (g, i) {
    var pen = g.closest('.pen'), line = pen.closest('h1, h2, p, dt, dd, small'), length = 0;
    var care = line.tagName === 'H1' ? 3.2 : line.className === 'lead' || line.tagName === 'H2' ? 1.5 : 0.8;   // the name slowest, the contacts dashed off
    var pieces = [].map.call(g.children, function (p, j) {
      var l = p.getTotalLength(); length += l; return [twins[i] ? [p, twins[i].children[j]] : [p], l];
    });
    clock += pen === word ? 0.16 * care : line === block ? 0.5 * care : 1.3; word = pen; block = line;
    var pull = { groups: twins[i] ? [g, twins[i]] : [g], pieces: pieces, length: length, start: clock, at: 0, drawn: 0 };
    clock += (0.22 + Math.pow(length / 1000, 0.75)) * care; pull.stop = clock;
    return pull;
  });
  function ink(pull, reach) {                                      // reach: how far along the pull the pen has come
    if (reach >= pull.length) {
      // A fast frame can cross several whole strokes. Reveal each in one go.
      pull.groups.forEach(function (g) { g.classList.add('on'); });
      if (pull.partial) { pull.partial.forEach(function (p) { p.style.strokeDasharray = ''; }); }
      return;
    }
    while (pull.at < pull.pieces.length) {
      var piece = pull.pieces[pull.at], left = reach - pull.drawn;
      if (left <= 0) { return; }
      var dash = left < piece[1] ? left + ' 9999' : '';
      piece[0].forEach(function (p) {
        if (!pull.partial) { p.classList.add('on'); }
        if (dash || pull.partial) { p.style.strokeDasharray = dash; }
      });
      pull.partial = dash ? piece[0] : null;
      if (dash) { return; }
      pull.drawn += piece[1]; pull.at++;
    }
  }
  function finish() {
    if (done) { return; }
    done = true;
    // Removing the writing class reveals everything, including on an early finish.
    // Only the current path can still have a dash to clear.
    if (next < pulls.length && pulls[next].partial) { ink(pulls[next], Infinity); }
    after();
  }
  requestAnimationFrame(function draw(now) {
    if (done) { return; }
    var passed = last ? now - last : 0; last = now;
    pace += (haste - pace) * (1 - Math.exp(-passed / 120));                        // the hand quickens, it does not jump
    time += passed * pace / total * clock;
    if (time >= clock) { finish(); return; }
    // Keep the same pen clock during a swipe, but paint at most about 30 times a
    // second while the page moves. A tap alone still runs at full frame rate.
    if (now < scrollingUntil && now - painted < 32) { requestAnimationFrame(draw); return; }
    painted = now;
    while (next < pulls.length && pulls[next].stop <= time) { ink(pulls[next++], Infinity); }
    var p = pulls[next], u = (time - p.start) / (p.stop - p.start);
    if (u > 0) { ink(p, p.length * (0.45 * u + 0.55 * u * u * (3 - 2 * u))); }     // sets off slowly, eases to a stop
    requestAnimationFrame(draw);
  });
  return { hurry: function () { haste = HURRY; }, finish: finish };
}

// Only the ink is duplicated. The stain has no text to read, links to follow or targets to focus.
function soaked(words, soak) {
  var stain = words.cloneNode(true);
  [].forEach.call(stain.querySelectorAll('.pen > span'), function (t) { t.remove(); });
  [].forEach.call(stain.querySelectorAll('[id], a'), function (e) { e.removeAttribute('id'); e.removeAttribute('href'); });
  soak.appendChild(stain);
}

// The words are ink that is already on the page. When motion is welcome they are written down once per visit, stroke by
// stroke; the links work from the first moment, and any click, key or scroll makes the pen hurry to the end.
// Runs before the first paint so nothing flashes.
(function () {
  var root = document.documentElement, upright = window.matchMedia && matchMedia('(max-aspect-ratio: 1/1)');
  // The ink follows the grooves of the paint once that picture's relief has arrived; until then it is plain ink.
  function feel() {
    root.classList.remove('soaked');
    return new Promise(function (go) {
      var relief = new Image(), src = upright && upright.matches ? '/creep-tall.avif' : '/creep.avif';
      relief.onload = function () { if (feel.src === src) { root.classList.add('soaked'); } go(); };
      relief.onerror = go; feel.src = src; relief.src = src;
    });
  }
  var felt = feel();
  document.addEventListener('DOMContentLoaded', function () {
    var soak = document.querySelector('.soak'), words = document.querySelector('.words');
    if (!soak || !words) { return; }
    soaked(words, soak);
    // Give each note its mask now, but leave its second set of strokes until the note is due.
    [].forEach.call(document.querySelectorAll('.note'), function (note) {
      var stain = document.createElement('div'), run = document.createElement('div'), text = document.createElement('div');
      stain.className = 'stain'; run.className = 'soak'; stain.setAttribute('aria-hidden', 'true');
      while (note.firstChild) { text.appendChild(note.firstChild); }
      stain.appendChild(run); note.appendChild(stain); note.appendChild(text);
    });
    // The typed words under the ink are what gets selected and copied: make each as wide as its handwriting.
    if (document.fonts) { document.fonts.ready.then(function () {
      [].map.call(document.querySelectorAll('.pen > span'), function (t) { return [t, t.parentNode.offsetWidth / t.offsetWidth]; })
        .forEach(function (f) { if (isFinite(f[1])) { f[0].style.transform = 'scaleX(' + f[1].toFixed(3) + ')'; } });
    }); }
  });
  if (upright) { upright.addEventListener('change', feel); }
  if (!window.matchMedia || !matchMedia('(prefers-reduced-motion: no-preference)').matches) { return; }
  try { if (sessionStorage.getItem('written')) { return; } } catch (e) { /* storage refused: write it again */ }
  root.classList.add('writing');
  function write() {
    function remember() { try { sessionStorage.setItem('written', '1'); } catch (e) { /* nothing to remember it with */ } }
    var inputs = ['pointerdown', 'keydown', 'wheel', 'touchmove', 'scroll'];
    var still = matchMedia('(prefers-reduced-motion: reduce)');
    function stopListening() {
      inputs.forEach(function (k) { removeEventListener(k, hurry); });
    }
    var hand = scribe(document.querySelector('.ink > .words'), document.querySelector('.stain'), 12000, function () {
      stopListening(); still.removeEventListener('change', hand.finish);
      root.classList.remove('writing'); remember();
    });
    function hurry() { stopListening(); hand.hurry(); remember(); }
    inputs.forEach(function (k) { addEventListener(k, hurry, { passive: true }); });
    if (scrollY > 0) { hurry(); }
    if (still.matches) { hand.finish(); }
    else { still.addEventListener('change', hand.finish, { once: true }); }
  }
  document.addEventListener('DOMContentLoaded', function () {
    // Let the canvas arrive first, but never keep the reader waiting for it.
    var img = document.querySelector('.canvas img'), wait = new Promise(function (go) { setTimeout(go, 700); });
    Promise.race([Promise.all([felt, img && img.decode ? img.decode().catch(function () {}) : wait]), wait]).then(write);
  });
})();

// The painting is a still image first. The loop is laid over it only when motion is welcome, fades in once it is really
// playing, and never holds back the name or the links.
document.addEventListener('DOMContentLoaded', function () {
  var canvas = document.querySelector('[data-loop]');
  if (!canvas || !window.matchMedia) { return; }
  var still = matchMedia('(prefers-reduced-motion: reduce)'), upright = matchMedia('(max-aspect-ratio: 1/1)');
  var saving = navigator.connection && navigator.connection.saveData, video = null;
  var loaded = document.readyState === 'complete', nearby = true;

  function remove() {
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null; }
  }
  function playback() {
    if (still.matches || saving || !loaded) { return; }
    if (!nearby || document.hidden) {
      if (video && !video.paused) { video.pause(); }
      return;
    }
    if (!video) {
      var img = canvas.querySelector('img'), v = video = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
      v.setAttribute('aria-hidden', 'true'); v.tabIndex = -1;
      v.poster = img.currentSrc || img.src;
      v.addEventListener('playing', function () { v.classList.add('is-ready'); }, { once: true });
      v.addEventListener('error', function () { if (v === video) { remove(); } }, { once: true });
      v.src = canvas.getAttribute(upright.matches ? 'data-loop-tall' : 'data-loop');
      canvas.appendChild(v);
    }
    // Resume without seeking. These seamless loops have only one keyframe.
    if (video.paused) { video.play().catch(function () { /* the still remains */ }); }
  }
  // Start decoding just before the canvas comes back into view.
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      nearby = entries[entries.length - 1].isIntersecting;
      playback();
    }, { rootMargin: '48px 0px' }).observe(canvas);
  }
  document.addEventListener('visibilitychange', playback);
  still.addEventListener('change', function () { if (still.matches) { remove(); } else { playback(); } });
  upright.addEventListener('change', function () { remove(); playback(); });
  if (loaded) { playback(); }
  else { window.addEventListener('load', function () { loaded = true; playback(); }, { once: true }); }
});

// The cue that there is more below: it comes up after a moment, and only for someone who has not scrolled yet on this visit.
(function () {
  var root = document.documentElement, scrolled = false;
  try { scrolled = !!sessionStorage.getItem('scrolled'); } catch (e) { /* storage refused: it can only tell within the page */ }
  root.classList.add('cues');
  if (scrolled) { return; }
  function seen() {
    scrolled = true; root.classList.remove('cue');
    try { sessionStorage.setItem('scrolled', '1'); } catch (e) { /* nothing to remember it with */ }
  }
  addEventListener('scroll', seen, { once: true, passive: true });
  document.addEventListener('DOMContentLoaded', function () {
    var more = document.querySelector('.more');
    if (!more) { return; }
    setTimeout(function () { if (!scrolled) { root.classList.add('cue'); } }, 2600);
    more.addEventListener('click', function () {             // glide there, but leave every other jump on the page alone
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
      root.style.scrollBehavior = 'smooth'; setTimeout(function () { root.style.scrollBehavior = ''; }, 1500);
    });
  });
})();

// Projects: as you scroll to them a print comes up and is nailed to the canvas, and the pen writes the note beside it, once
// per visit. It hurries on any click or key, or when its note is about to leave. Without this script it is all simply there.
document.addEventListener('DOMContentLoaded', function () {
  var work = document.querySelector('.work'), still = matchMedia('(prefers-reduced-motion: reduce)');
  if (!work) { return; }
  var notes = work.querySelectorAll('.note');
  function stainNote(e) {
    var run = e.querySelector('.soak');
    if (!run.firstChild) { soaked(e.lastElementChild, run); }
  }
  if (still.matches || !window.IntersectionObserver) { notes.forEach(stainNote); return; }
  var LINE = 0.88, PACE = 4200, parts = new Set(), hands = new Set(), read = 0;      // LINE: how far down the window things wake
  try { read = +sessionStorage.getItem('noted') || 0; } catch (e) { /* storage refused: write them again */ }

  // Avoid rasterizing the curved print and cloning hundreds of paths in the
  // middle of a flick. Bound the wait so a long, slow drag still reveals them.
  function afterSwipe(wait, run) {
    var deadline = performance.now() + wait + 700;
    setTimeout(function ready() {
      var now = performance.now(), idle = touching ? Math.max(scrollingUntil, now + 50) : scrollingUntil;
      var delay = Math.min(deadline, idle) - now;
      if (delay > 0) { setTimeout(ready, delay); return; }
      run();
    }, wait);
  }
  function show(e, wait) {
    var img = e.querySelector('img');
    eye.unobserve(e);
    if (!parts.delete(e)) { return; }
    if (e.classList.contains('unwritten')) {
      afterSwipe(wait, function () {
        if (!e.classList.contains('unwritten')) { return; }
        stainNote(e); setTimeout(function () { note(e); }, 250);
      });
      return;
    }
    function reveal() { if (e.classList.contains('arrives')) { e.classList.add('is-here'); } }
    if (img && !img.complete) { img.addEventListener('load', function () { afterSwipe(0, reveal); }, { once: true }); return; }
    afterSwipe(wait, reveal);
  }
  function note(e) {
    if (!e.classList.contains('unwritten')) { return; }
    var hand = scribe(e.lastElementChild, e.querySelector('.stain'), PACE, function () {
      hands.delete(hand);
      e.classList.remove('unwritten');
      try { sessionStorage.setItem('noted', Math.max(+sessionStorage.getItem('noted') || 0, e.number)); } catch (x) { /* nothing to remember it with */ }
    });
    hand.note = e; hands.add(hand);
  }
  var eye = new IntersectionObserver(function (seen) {
    seen.filter(function (s) { return s.isIntersecting || s.boundingClientRect.top < 0; }).forEach(function (s, i) { show(s.target, i * 90); });
  }, { rootMargin: '0px 0px -' + Math.round((1 - LINE) * 100) + '% 0px' });

  notes.forEach(function (e, i) { e.number = i + 1; });
  // Read all positions before changing any of them. Restored and previously read notes are already visible.
  work.querySelectorAll('.picture, .note, .older li').forEach(function (e) {
    if ((!e.number || e.number > read) && e.getBoundingClientRect().top >= innerHeight) { parts.add(e); }
  });
  notes.forEach(function (e) { if (!parts.has(e)) { stainNote(e); } });
  parts.forEach(function (e) {
    e.classList.add(e.number ? 'unwritten' : 'arrives'); eye.observe(e);
  });
  // Prepare only the first interactive print, once its type has settled.
  // If the reader has already swiped to it, leave the normal reveal alone.
  var first = work.querySelector('.full > li:first-child .live');
  if (parts.has(first) && document.fonts && matchMedia('(pointer: coarse)').matches) {
    document.fonts.ready.then(function () {
      if (parts.has(first) && !touching && performance.now() >= scrollingUntil) { first.classList.add('prepared'); }
    });
  }
  addEventListener('scroll', function () {
    if (parts.size && innerHeight + scrollY >= document.documentElement.scrollHeight - 4) { parts.forEach(function (e) { show(e, 0); }); }   // nothing can come any nearer
    hands.forEach(function (h) { if (h.note.getBoundingClientRect().top < innerHeight * 0.06) { h.hurry(); } });
  }, { passive: true });
  ['pointerdown', 'keydown'].forEach(function (k) { addEventListener(k, function () { hands.forEach(function (h) { h.hurry(); }); }, { passive: true }); });
  function finish() {
    hands.forEach(function (h) { h.finish(); });
    eye.disconnect();
    notes.forEach(stainNote);
    work.querySelectorAll('.arrives, .unwritten').forEach(function (e) { e.classList.remove('arrives', 'unwritten'); });
    parts.clear();
  }
  addEventListener('beforeprint', finish);
  still.addEventListener('change', function () { if (still.matches) { finish(); } });
});
