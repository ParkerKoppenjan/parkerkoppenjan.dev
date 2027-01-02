// Public shell survives a disconnected phone. Only numeric schema-checked metrics
// can enter the cache or response; errors never include upstream text/headers.
import { assets, files, versions } from './assets.mjs';
const ranges = {'24h':[86400,300], '7d':[604800,1800], '30d':[2592000,7200]};
const keys = ['schema','range','bucket_s','span_s','generated','latest','points'];
const percent = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100;
export function validate(p, range, now = Math.floor(Date.now()/1000)) {
  if (!p || typeof p !== 'object' || Object.keys(p).sort().join() !== [...keys].sort().join()) throw Error('schema');
  const [span,bucket] = ranges[range];
  if (p.schema !== 1 || p.range !== range || p.span_s !== span || p.bucket_s !== bucket ||
      !Number.isInteger(p.generated) || p.generated < 1700000000 || p.generated > now + 120 ||
      !Array.isArray(p.points) || p.points.length > 800) throw Error('schema');
  let prev = 0;
  for (const q of p.points) {
    if (!Array.isArray(q) || q.length !== 4 || !Number.isInteger(q[0]) || q[0] % bucket || q[0] <= prev ||
        q[0] > p.generated + bucket || p.generated-q[0] > span+bucket || !q.slice(1).every(percent) || q[2]+0.051<q[1]) throw Error('point');
    prev = q[0];
  }
  const l = p.latest;
  if (l !== null && (!Array.isArray(l) || l.length !== 3 || !Number.isInteger(l[0]) || l[0] > p.generated+5 || !l.slice(1).every(percent))) throw Error('latest');
  return p;
}
const security = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'X-Frame-Options':'DENY',
  'Cross-Origin-Resource-Policy':'same-origin', 'Strict-Transport-Security':'max-age=31536000'
};
function reply(body, status=200, type='text/plain', extra={}) {
  return new Response(body,{status,headers:{...security,'Content-Type':type,'Cache-Control':'no-store',...extra}});
}
// Fonts, pictures and the film. Safari plays video only from a server that answers byte ranges.
function binary(request, [type, data, tag]) {
  const etag = '"'+tag+'"', size = data.byteLength, head = request.method==='HEAD';
  // An address with a fingerprint always means the same bytes, so a returning visitor need not ask again.
  const lasting = /-[0-9a-f]{8}\.\w+$/.test(new URL(request.url).pathname);
  const extra = {'Cache-Control':lasting ? 'public, max-age=31536000, immutable' : 'public, max-age=3600','ETag':etag,'Accept-Ranges':'bytes'};
  if (request.headers.get('If-None-Match') === etag) return reply(null,304,type,extra);
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
  const condition = request.headers.get('If-Range');
  if (range && (range[1] || range[2]) && (!condition || condition === etag)) {
    const start = range[1] ? Number(range[1]) : Math.max(0,size-Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]),size-1) : size-1;
    if (start >= size || start > end) return reply(null,416,type,{...extra,'Content-Range':'bytes */'+size});
    // View the requested bytes without copying a potentially whole film first.
    return reply(head ? null : new Uint8Array(data,start,end-start+1),206,type,{...extra,'Content-Range':'bytes '+start+'-'+end+'/'+size,'Content-Length':String(end-start+1)});
  }
  return reply(head ? null : data,200,type,{...extra,'Content-Length':String(size)});
}
const robots = /bot|crawl|spider|slurp|preview|monitor|scan|fetch|http|curl|wget|python|java\/|headless|lighthouse|facebookexternalhit|whatsapp/i;
const clean = (x, n = 100) => String(x ?? '').replace(/[^\x20-\x7e\u00a0-\u024f]/g,'').trim().slice(0,n);
const robot = agent => !agent || robots.test(agent) ? 'bot' : '';
// The owner's own browsers carry this cookie, set by opening /?mine=on in each. No other visitor is ever given one.
const mine = request => /(?:^|;\s*)mine=1(?:;|$)/.test(request.headers.get('Cookie') || '') ? 'mine' : '';
const marking = {on:'mine=1; Max-Age=34560000; Path=/; Secure; HttpOnly; SameSite=Lax', off:'mine=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax'};
// One private row per page view. No IP address, cookie, user agent or full referring address is kept.
export function record(request, env, url) {
  try {
    if (!env.VISITS || request.method !== 'GET' || /prefetch|prerender/i.test(request.headers.get('Sec-Purpose') || '')) return;
    let from = '';
    try { from = new URL(request.headers.get('Referer')).hostname; } catch {}
    if (from === env.PUBLIC_HOST) from = '';
    const q = url.searchParams, agent = request.headers.get('User-Agent'), cf = request.cf || {};
    // The order of these is the table's schema: add at the end, never rearrange.
    env.VISITS.writeDataPoint({indexes:[url.pathname], blobs:[url.pathname, clean(q.get('r') || q.get('ref') || q.get('utm_source'),64).toLowerCase(),
      clean(from), clean(cf.country,2), clean(cf.asOrganization), robot(agent), mine(request)]});
  } catch {} // counting must never cost a visitor the page
}
// The text of a body, given up on once it passes 1000 bytes. Not every browser says the length first.
async function small(body) {
  const bytes = []; let n = 0;
  for await (const part of body) { n += part.length; if (n > 1000) return ''; bytes.push(...part); }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
// What seen.js reports about a page that was opened in a real browser. Several rows can share one load; the largest counts.
// The answer is always the same, so a sender learns nothing.
async function seen(request, env) {
  try {
    // This site sends no referrer, so Safari and Firefox blank the Origin too. Sec-Fetch-Site, which no page can forge, then says it came from here.
    const origin = request.headers.get('Origin'), ours = origin === 'https://'+env.PUBLIC_HOST ||
      ((!origin || origin === 'null') && request.headers.get('Sec-Fetch-Site') === 'same-origin');
    if (env.READS && ours && Number(request.headers.get('Content-Length') || 0) <= 1000) {
      const text = await small(request.body), p = text.length <= 1000 ? JSON.parse(text) : {}, cf = request.cf || {};
      const whole = (x, top) => Number.isInteger(x) && x >= 0 ? Math.min(x,top) : 0;
      if (/^[0-9a-f]{16}$/.test(p.load) && ['/','/status'].includes(p.page)) {
        const from = clean(p.from);
        // The order of these is the table's schema: add at the end, never rearrange.
        env.READS.writeDataPoint({indexes:[p.load], blobs:[p.load, p.page, clean(p.link,64).toLowerCase(), from === env.PUBLIC_HOST ? '' : from,
          clean(cf.country,2), clean(cf.asOrganization), p.driven ? 'bot' : robot(request.headers.get('User-Agent')), mine(request),
          ['phone','tablet','computer'].includes(p.device) ? p.device : '',
          String(p.used ?? '').split(' ').filter(x => ['projects','sample','status'].includes(x)).join(' ')],
          doubles:[whole(p.seconds,3600), whole(p.depth,100), p.acted === 1 ? 1 : 0]});
      }
    }
  } catch {}
  return reply(null,204);
}
export async function serve(request, env, ctx, cache = caches.default, fetcher = fetch) {
  const url = new URL(request.url);
  if (![env.PUBLIC_HOST, 'www.'+env.PUBLIC_HOST].includes(url.hostname)) return reply('',404);
  if (request.method === 'POST' && url.pathname === '/seen' && !url.search && url.hostname === env.PUBLIC_HOST) return seen(request,env);
  if (!['GET','HEAD'].includes(request.method)) return reply('',405);
  if (url.hostname.startsWith('www.') || url.protocol !== 'https:') {
    return reply(null,308,'text/plain',{'Location':'https://'+env.PUBLIC_HOST+url.pathname});
  }
  if (url.pathname === '/status/') return reply(null,308,'text/plain',{'Location':'https://'+env.PUBLIC_HOST+'/status'});
  // Shared links arrive with tracking parameters; the two pages ignore them, everything else still refuses.
  if (url.search && !['/','/status'].includes(url.pathname)) return reply('',404);
  if (Object.hasOwn(files,url.pathname)) return binary(request,files[url.pathname]);
  const versioned = Object.hasOwn(versions,url.pathname);
  const path = versioned ? versions[url.pathname] : url.pathname;
  if (Object.hasOwn(assets,path)) {
    const [type,body,tag] = assets[path];
    const page = path==='/' || path==='/status';
    if (page) record(request,env,url);
    // Keep shared-link parameters out of caches. A plain page always checks
    // back with this Worker, including for visit counting and new releases.
    const mark = marking[url.searchParams.get('mine')];
    if (url.search) return reply(request.method==='HEAD' ? null : body,200,type,page && typeof mark === 'string' ? {'Set-Cookie':mark} : {});
    const etag = 'W/"'+tag+'"';
    const headers = {'ETag':etag, 'Cache-Control':versioned ? 'public, max-age=31536000, immutable' :
      page ? 'private, no-cache' : 'public, no-cache'};
    if (request.headers.get('If-None-Match')===etag) return reply(null,304,type,headers);
    return reply(request.method==='HEAD' ? null : body,200,type,headers);
  }
  const match = /^\/data\/activity-(24h|7d|30d)\.json$/.exec(url.pathname);
  if (!match) return reply('',404);
  const range = match[1], now = Math.floor(Date.now()/1000);
  const key = new Request('https://'+env.PUBLIC_HOST+'/__aggregate_cache/'+range);
  let cached = await cache.match(key);
  // Each edge location fetches at most once per minute when requests succeed.
  // Cache eviction is allowed: no cached data means Unavailable, never fabricated history.
  if (!cached || now-Number(cached.headers.get('x-px-fetched')) >= 60) {
    let availability = 'origin-unreachable';
    try {
      const upstream = await fetcher('https://'+env.ORIGIN_HOST+url.pathname, {
        // Workers supports manual/follow; reject 3xx through the status check.
        signal:AbortSignal.timeout(5000), redirect:'manual', headers:{'Accept':'application/json'}
      });
      availability = 'origin-http-'+upstream.status;
      if (!upstream.ok) throw Error('unavailable');
      availability = 'origin-stream-unavailable';
      const reader = upstream.body.getReader(); let n=0, chunks=[];
      while (true) { const {done,value}=await reader.read(); if(done) break; n+=value.length;
        if(n>120000) { await reader.cancel(); throw Error('size'); } chunks.push(value); }
      const raw = new Uint8Array(n); let pos=0; for(const c of chunks) {raw.set(c,pos);pos+=c.length;}
      availability = 'aggregate-invalid';
      const payload = validate(JSON.parse(new TextDecoder().decode(raw)),range,now);
      // Preserve collector timestamps on outage and cache hits; never stamp old samples as live.
      const next = new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json',
        'Cache-Control':'public, max-age=604800','x-px-fetched':String(now)}});
      await cache.put(key,next.clone()); cached=next;
    } catch {
      // Negative/backoff cache: an outage must not cause one origin request per
      // visitor. This timestamp controls retries only, never sample freshness.
      const retry = new Response(cached ? await cached.text() : '', {headers:{
        'Cache-Control':'public, max-age=604800','x-px-fetched':String(now), 'x-px-feed-state':availability}});
      await cache.put(key,retry.clone()); cached=retry;
    }
  }
  if (!cached) return reply('',503);
  const body=await cached.text();
  // Bounded availability codes contain no exception text, logs or request data.
  if (!body) return reply('',503,'text/plain',{'X-PX-Feed-State':cached.headers.get('x-px-feed-state') || 'unavailable'});
  return reply(request.method==='HEAD'?null:body,200,'application/json');
}
export default {fetch:serve};
