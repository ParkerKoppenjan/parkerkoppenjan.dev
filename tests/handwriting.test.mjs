import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const home = readFileSync(new URL('../edge/public/home.js', import.meta.url), 'utf8');

// Replay the same pen clock with and without a swipe. Only the frames that
// reach the SVG may differ, never the position on the stroke or finish time.
function write(coarse, scroll) {
  const events = new EventTarget(), frames = [], writes = [];
  let now = 0, finished;
  const page = {
    window: events, document: {documentElement: {classList: {add() {}, remove() {}}}, addEventListener() {}},
    matchMedia: query => ({matches: query === '(pointer: coarse)' && coarse, addEventListener() {}}),
    addEventListener: events.addEventListener.bind(events),
    performance: {now: () => now}, Image: class {}, requestAnimationFrame: f => frames.push(f)
  };
  events.matchMedia = page.matchMedia;
  vm.runInNewContext(home, page);
  const path = {classList: new Set(), getTotalLength: () => 3000,
    style: {set strokeDasharray(value) { if (value) writes.push([now, value]); }}};
  const pen = {closest: () => ({tagName: 'H1'})};
  const group = {children: [path], classList: new Set(), closest: () => pen};
  const hand = page.scribe({querySelectorAll: () => [group]}, null, 12000, () => { finished = now; });
  hand.hurry();
  for (now = 8; frames.length && now < 3000; now += 8) {
    if (scroll && now < 1000) events.dispatchEvent(new Event('scroll'));
    frames.shift()(now);
  }
  assert.ok(finished > 1000 && finished < 1600);
  return {writes, finished};
}

test('touch scrolling frees frames without slowing or skipping the pen clock', () => {
  const tap = write(true, false), swipe = write(true, true);
  assert.deepEqual(write(false, true), tap);
  assert.equal(swipe.finished, tap.finished);
  const normal = new Map(tap.writes);
  for (const [time, dash] of swipe.writes) assert.equal(dash, normal.get(time));
  const during = result => result.writes.filter(([time]) => time < 1000);
  const after = result => result.writes.filter(([time]) => time >= 1120);
  assert.ok(during(swipe).length > 0 && during(swipe).length < during(tap).length / 2);
  assert.ok(after(tap).length > 0);
  assert.deepEqual(after(swipe), after(tap));
});
