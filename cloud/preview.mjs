// Run the real public Worker on this computer:  python cloud/build.py && node cloud/preview.mjs [port]
// The status feed is read from the live site's already-public JSON. Nothing is published.
import './binary-modules.mjs';
import {createServer} from 'node:http';
const {serve}=await import('./worker.mjs');
const port=Number(process.argv[2]||18090), env={PUBLIC_HOST:'preview.test',ORIGIN_HOST:'parkerkoppenjan.dev'};
const kept=new Map(), cache={match:async k=>kept.get(k.url)?.clone(),put:async(k,v)=>{kept.set(k.url,v.clone());}};
createServer(async(q,s)=>{
  const r=await serve(new Request('https://preview.test'+q.url,{method:q.method,headers:q.headers}),env,{},cache,fetch);
  s.writeHead(r.status,Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'));
