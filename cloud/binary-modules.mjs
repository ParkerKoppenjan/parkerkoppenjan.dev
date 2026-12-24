// Lets Node import the picture, film and font modules the way the Workers runtime does. Tests and preview only.
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
const binary=/\/([\w-]+\.(?:woff2|avif|webp|jpg|mp4))$/;
registerHooks({
  resolve(specifier,context,next){
    const m=binary.exec(specifier);
    return m ? {url:new URL(m[1].startsWith('work-') ? '../edge/work/'+m[1].slice(5) : '../edge/public/'+m[1],import.meta.url).href,format:'module',shortCircuit:true} : next(specifier,context);
  },
  load(url,context,next){
    if(!binary.test(url)) return next(url,context);
    const data=readFileSync(new URL(url)).toString('base64');
    return {format:'module',shortCircuit:true,source:`const b=Buffer.from(${JSON.stringify(data)},'base64');export default b.buffer.slice(b.byteOffset,b.byteOffset+b.length);`};
  }
});
