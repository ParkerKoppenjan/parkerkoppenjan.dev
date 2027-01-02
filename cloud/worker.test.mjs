import test from 'node:test';
import assert from 'node:assert/strict';
import './binary-modules.mjs';
const {serve, validate} = await import('./worker.mjs');
const env={PUBLIC_HOST:'public.test',ORIGIN_HOST:'origin.test'};
const data=()=>{let n=Math.floor(Date.now()/1000);return {schema:1,range:'24h',bucket_s:300,span_s:86400,generated:n,latest:[n,4,42],points:[[n-n%300,4,5,42]]};};
class Cache { constructor(){this.value=null;} async match(){return this.value?.clone();} async put(k,v){this.value=v.clone();} }
const request=(p='/',h='public.test')=>new Request('https://'+h+p);
test('public assets/hosts/paths: no console or private links',async()=>{
  const cache=new Cache(); const never=()=>{throw Error('no origin');};
  let r=await serve(request(),env,{},cache,never);
  assert.equal(r.status,200);const home=await r.text();
  assert.equal(home.match(/<h1 id="name">(.*?)<\/h1>/)[1].replace(/<[^>]+>/g,''),'Parker Koppenjan');assert.match(home.replace(/<svg.*?<\/svg>/gs,'').replace(/<\/?span[^>]*>/g,''),/href="\/status">Server Status</);
  for(const a of ['me','press']) assert.match(home,new RegExp('href="mailto:'+a+'@parkerkoppenjan\\.dev"'));
  r=await serve(request('/status'),env,{},cache,never);
  assert.equal(r.status,200);const status=await r.text();for(const id of ['activity','readout','trend']) assert.match(status,new RegExp('id="'+id+'"'));
  for(const p of ['/projects.json','/constructor','/status.html','/home.css?x=1','/jobs','/query','/datasette/','/artifacts/x','/data/activity-24h.json?x=1','/__aggregate_cache/24h']) assert.equal((await serve(request(p),env,{},cache,never)).status,404);
  assert.equal((await serve(request('/','evil.test'),env,{},cache,never)).status,404);
  assert.equal((await serve(request('/','www.public.test'),env,{},cache,never)).status,308);
});
test('live, cache, outage, eviction and malicious upstream',async()=>{
  const cache=new Cache(); let calls=0;const p=data();
  const fetcher=async(url,options)=>{calls++;assert.equal(options.redirect,'manual');return new Response(JSON.stringify(p));};
  let r=await serve(request('/data/activity-24h.json'),env,{},cache,fetcher);
  assert.deepEqual(await r.json(),p);
  await serve(request('/data/activity-24h.json'),env,{},cache,fetcher); assert.equal(calls,1);
  cache.value=new Response(JSON.stringify(p),{headers:{'x-px-fetched':'0'}});
  r=await serve(request('/data/activity-24h.json'),env,{},cache,async()=>{throw Error('private URL + secret');});
  assert.deepEqual(await r.json(),p); // original ages never refreshed
  const empty=new Cache();
  r=await serve(request('/data/activity-24h.json'),env,{},empty,async()=>new Response(JSON.stringify({...p,jobs:['LEAK_SENTINEL']})));
  assert.equal(r.status,503); assert.equal(await r.text(),'');assert.equal(await empty.value.clone().text(),'');
  r=await serve(request('/data/activity-24h.json'),env,{},empty,async()=>new Response('secret'.repeat(30000)));
  assert.equal(r.status,503);
  assert.throws(()=>validate({...p,latest:[p.generated+600,3,40]},'24h'));
});

test('redirects fail closed with only a bounded availability code',async()=>{
  const r=await serve(request('/data/activity-24h.json'),env,{},new Cache(),async()=>
    new Response('private upstream error',{status:302,headers:{Location:'https://private.test/'}}));
  assert.equal(r.status,503);assert.equal(await r.text(),'');
  assert.equal(r.headers.get('x-px-feed-state'),'origin-http-302');
  assert.equal(r.headers.get('location'),null);
});

test('pages: shared-link parameters, one status address, every linked asset served',async()=>{
  const get=p=>serve(request(p),env,{},new Cache(),()=>{throw Error('no origin');});
  for(const p of ['/?utm_source=x','/status?fbclid=1']) assert.equal((await get(p)).status,200);
  const r=await get('/status/');assert.equal(r.status,308);assert.equal(r.headers.get('location'),'https://public.test/status');
  for(const p of ['/','/status']){
    const text=await (await get(p)).text();
    const refs=[...text.matchAll(/(?:src|href|data-loop|data-loop-tall)="([^":]+)"/g)].map(m=>m[1]).concat([...text.matchAll(/srcset="([^"]+)"/g)].flatMap(m=>m[1].split(',').map(s=>s.trim().split(' ')[0])));
    assert.ok(refs.length>4);
    for(const u of refs) assert.equal((await get(new URL(u,'https://public.test'+p).pathname)).status,200,p+' -> '+u);
    for(const s of text.matchAll(/href="([^"]+\.css)"/g)){
      const css=await (await get(new URL(s[1],'https://public.test'+p).pathname)).text();
      for(const u of css.matchAll(/url\(["']?([^)"']+)/g)) assert.equal((await get(new URL(u[1],'https://public.test/').pathname)).status,200,s[1]+' -> '+u[1]);
    }
  }
});

test('film: whole, partial, conditional and impossible ranges',async()=>{
  const ask=(path,headers={},method='GET')=>serve(new Request('https://public.test'+path,{headers,method}),env,{},new Cache(),null);
  const film=(await (await ask('/')).text()).match(/data-loop="([^"]+)"/)[1];
  assert.match(film,/^\/three-sisters-[0-9a-f]{8}\.mp4$/);
  assert.equal((await ask(film)).headers.get('cache-control'),'public, max-age=31536000, immutable');
  assert.equal((await ask('/caslon.woff2')).headers.get('cache-control'),'public, max-age=3600');
  const get=(headers,method)=>ask(film,headers,method);
  let r=await get();const all=new Uint8Array(await r.arrayBuffer()),etag=r.headers.get('etag');
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'video/mp4');assert.equal(r.headers.get('accept-ranges'),'bytes');
  assert.match(r.headers.get('content-security-policy'),/media-src 'self'/);
  r=await get({Range:'bytes=0-1'});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),`bytes 0-1/${all.length}`);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),all.slice(0,2));
  r=await get({Range:'bytes=-5'});assert.deepEqual(new Uint8Array(await r.arrayBuffer()),all.slice(-5));
  r=await get({Range:'bytes=10-'});assert.equal((await r.arrayBuffer()).byteLength,all.length-10);
  assert.equal((await get({Range:`bytes=${all.length}-`})).status,416);
  assert.equal((await get({Range:'bytes=0-1','If-Range':'"old"'})).status,200);
  assert.equal((await get({'If-None-Match':etag})).status,304);
  r=await get({},'HEAD');assert.equal(r.headers.get('content-length'),String(all.length));assert.equal((await r.arrayBuffer()).byteLength,0);
});

test('visits: one private row per page view, and never at the cost of the page',async()=>{
  const rows=[], VISITS={writeDataPoint:x=>rows.push(x)};
  const get=(p,headers={},cf={},method='GET',binding=VISITS,host='public.test')=>{
    const q=new Request('https://'+host+p,{method,headers});Object.defineProperty(q,'cf',{value:cf});
    return serve(q,{...env,VISITS:binding},{},new Cache(),()=>{throw Error('no origin');});
  };
  const person={'User-Agent':'Mozilla/5.0 Firefox/140.0','CF-Connecting-IP':'203.0.113.9'};
  const r=await get('/?r=Acme%1b[31m&secret=1',{...person,Referer:'https://news.test/private?q=1'},{country:'US',asOrganization:'Example University'});
  assert.equal(r.status,200);
  assert.deepEqual(rows,[{indexes:['/'],blobs:['/','acme[31m','news.test','US','Example University','','']}]);
  assert.doesNotMatch(JSON.stringify([...r.headers])+await r.text(),/Example University|VISITS|homepage_visits/);
  await get('/status',{'User-Agent':'Googlebot/2.1',Referer:'https://public.test/'});
  assert.deepEqual(rows[1].blobs,['/status','','','','','bot','']);
  await get('/home.css',person);await get('/nothing',person);await get('/',person,{},'HEAD');
  await get('/',{...person,'Sec-Purpose':'prefetch'});await get('/',person,{},'GET',VISITS,'www.public.test');
  assert.equal(rows.length,2);
  assert.equal((await get('/',person,{},'GET',{writeDataPoint(){throw Error('full');}})).status,200);
  assert.equal((await get('/',person,{},'GET',undefined)).status,200);
});

test('versioned assets are immutable, plain URLs revalidate and shared links stay private',async()=>{
  const rows=[], binding={...env,VISITS:{writeDataPoint:r=>rows.push(r)}};
  const get=(path,headers={},method='GET')=>serve(new Request('https://public.test'+path,{headers,method}),binding,{},new Cache(),null);
  for (const url of ['/','/status']) {
    const page=await get(url), etag=page.headers.get('etag'), html=await page.text();
    assert.equal(page.headers.get('cache-control'),'private, no-cache');
    assert.ok(etag);
    const match={'If-None-Match':etag};
    const cached=await get(url,match);
    assert.equal(cached.status,304);
    assert.equal(await cached.text(),'');
    assert.equal(cached.headers.get('etag'),etag);
    assert.equal((await get(url,{'If-None-Match':'W/"old"'})).status,200);
    assert.equal((await get(url+'?r=shared',match)).headers.get('cache-control'),'no-store');
    assert.equal(rows.filter(r=>r.indexes[0]===url).length,4);
    const refs=[...html.matchAll(/(?:href|src)="(\/[^"]+\.(?:css|js|svg))"/g)].map(m=>m[1]);
    assert.ok(refs.length>=5);
    for (const ref of refs) {
      assert.match(ref,/-[0-9a-f]{16}\./);
      const plain=ref.replace(/-[0-9a-f]{16}\./,'.');
      const full=await get(ref), alias=await get(plain);
      assert.equal(full.status,200);
      assert.equal(full.headers.get('cache-control'),'public, max-age=31536000, immutable');
      assert.equal(alias.headers.get('cache-control'),'public, no-cache');
      assert.equal(await full.text(),await alias.text());
      const head=await get(ref,{},'HEAD');
      assert.equal(head.headers.get('etag'),full.headers.get('etag'));
      assert.equal(await head.text(),'');
      assert.equal((await get(ref+'?v=1')).status,404);
    }
  }
  assert.equal((await get('/home-deadbeefdeadbeef.js')).status,404);
  assert.match(await (await get('/home.css')).text(),/url\(\/arrow-[0-9a-f]{16}\.svg\)/);
});

test('reads: only honest reports from this site are kept, and only the owner is ever given a cookie',async()=>{
  const rows=[], binding={...env,READS:{writeDataPoint:x=>rows.push(x)},VISITS:{writeDataPoint:x=>rows.push(x)}};
  const good={load:'0123456789abcdef',page:'/',link:'Acme',from:'news.test',seconds:42,depth:80,acted:1,used:'sample press email projects',device:'phone',driven:0};
  const post=async(body,headers={},path='/seen',bind=binding,host='public.test')=>{
    const text=typeof body==='string'?body:JSON.stringify(body);
    const q=new Request('https://'+host+path,{method:'POST',body:text,
      headers:{'Content-Length':String(text.length),Origin:'https://public.test','User-Agent':'Mozilla/5.0 Firefox/140.0','CF-Connecting-IP':'203.0.113.9',...headers}});
    Object.defineProperty(q,'cf',{value:{country:'US',asOrganization:'Example University',city:'Smalltown'}});
    return serve(q,bind,{},new Cache(),()=>{throw Error('no origin');});
  };
  const r=await post(good);
  assert.equal(r.status,204);assert.equal(r.headers.get('set-cookie'),null);
  assert.deepEqual(rows.pop(),{indexes:[good.load],blobs:[good.load,'/','acme','news.test','US','Example University','','','phone','sample projects'],doubles:[42,80,1]});
  await post({...good,driven:1,seconds:1e9,depth:-4,acted:'yes',device:'<b>',from:'public.test'},{Cookie:'a=b; mine=1'});
  assert.deepEqual(rows.pop(),{indexes:[good.load],blobs:[good.load,'/','acme','','US','Example University','bot','mine','','sample projects'],doubles:[3600,0,0]});
  await post(good,{Origin:'null','Sec-Fetch-Site':'same-origin'});  // Safari and Firefox
  assert.equal(rows.pop().doubles[0],42);
  await post(good,{'Content-Length':''});
  assert.equal(rows.pop().doubles[0],42);
  await post('{"x":"'+'x'.repeat(5000)+'"}',{'Content-Length':''});
  for (const [b,h] of [[good,{Origin:'https://evil.test'}],[good,{Origin:'https://evil.test','Sec-Fetch-Site':'same-origin'}],[good,{Origin:'null'}],[good,{Origin:'null','Sec-Fetch-Site':'cross-site'}],['{',{}],['null',{}],[{...good,load:'x'},{}],[{...good,page:'/secret'},{}],[{...good,link:'x'.repeat(2000)},{}]])
    assert.equal((await post(b,h)).status,204);
  assert.equal(rows.length,0);
  for (const [path,host] of [['/'],['/seen?x=1'],['/home.js'],['/seen','www.public.test']]) assert.equal((await post(good,{},path,binding,host)).status,405);
  assert.equal((await post(good,{},'/seen',env)).status,204);
  assert.equal((await post(good,{},'/seen',{...env,READS:{writeDataPoint(){throw Error('full');}}})).status,204);
  const get=(p,headers={})=>serve(new Request('https://public.test'+p,{headers}),binding,{},new Cache(),null);
  assert.equal((await get('/seen')).status,404);
  for (const p of ['/','/status','/?r=acme','/?mine=1','/?mine=constructor']) assert.equal((await get(p)).headers.get('set-cookie'),null,p);
  assert.match((await get('/?mine=on')).headers.get('set-cookie'),/^mine=1; .*Secure; HttpOnly; SameSite=Lax$/);
  assert.match((await get('/?mine=off')).headers.get('set-cookie'),/^mine=; Max-Age=0;/);
  await get('/',{Cookie:'mine=1'});assert.equal(rows.at(-1).blobs[6],'mine');
  await get('/',{Cookie:'determine=1'});assert.equal(rows.at(-1).blobs[6],'');
});
