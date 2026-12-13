// Diagnostic only. Do not change accepted fixture assertions.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {verifyIndexedRecovery} from './indexed-recovery-browser.mjs';
import {verifyNativeCanvas} from './native-canvas-browser.mjs';
import {verifyFileRecoveryHost} from './file-recovery-host-browser.mjs';
import {verifyTonalHost} from './tonal-host-browser.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const out=resolve(root,'dist/b04-chromium');
await mkdir(out,{recursive:true});
const pw=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const server=spawn('python3',[resolve(root,'apps/workstation/serve.py'),'--port','0'],{cwd:resolve(root,'apps/workstation'),stdio:['ignore','pipe','inherit']});
const results=[];
try {
 const url=await new Promise((ok,fail)=>{
  let data='';const timer=setTimeout(()=>fail(Error('server timeout')),10000);
  server.stdout.on('data',chunk=>{data+=chunk;if(data.includes('\n')){clearTimeout(timer);ok(data.split('\n')[0].trim());}});
  server.once('error',fail);server.once('exit',code=>fail(Error('server exited '+code)));
 });
 for(const mode of ['isolated','ordered'])for(let i=0;i<3;i++){
  const browser=await pw.chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
  const record={mode,iteration:i+1,version:browser.version(),ok:false};
  try{
   if(mode==='ordered'){await verifyIndexedRecovery(browser,url);await verifyNativeCanvas(browser,url);await verifyFileRecoveryHost(browser,url);}
   await verifyTonalHost(browser,url);
   record.ok=true;
  }catch(e){record.error=String(e.stack??e);console.error(record.error);}
  finally{await browser.close();results.push(record);await writeFile(resolve(out,'results.json'),JSON.stringify(results,null,2));}
 }
 if(results.some(r=>!r.ok))throw Error('One or more strict fixture runs failed; inspect results.json.');
}finally{if(server.exitCode===null&&server.signalCode===null){const exited=once(server,'exit');server.kill();await exited;}}
