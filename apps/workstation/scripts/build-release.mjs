import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {copyFile,readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const app=new URL('../',import.meta.url);
const out=new URL('../../../dist/workstation/',import.meta.url);
const [page,license]=await Promise.all([
  readFile(new URL('index.html',app),'utf8'),readFile(new URL('../../../LICENSE',import.meta.url),'utf8')
]);
// Every stylesheet goes into the page, in the same order.
let html=page;
for(const [link,href] of page.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)){
  const css=await readFile(new URL(href,app),'utf8');
  html=html.replace(link,()=>'<style>'+css+'</style>');
}
let commit='source-unidentified';
const ciCommit=process.env.GITHUB_SHA;
if(/^[0-9a-f]{40}$/.test(ciCommit??''))commit=ciCommit;
else try {
  commit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  if(execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim())commit+='-working-tree';
} catch {}
const result=await build({absWorkingDir:root,entryPoints:['apps/workstation/app.mjs'],
  bundle:true,format:'iife',platform:'browser',target:['es2022'],write:false,
  define:{__XENCORE_BUILD__:JSON.stringify(commit)},legalComments:'inline',minify:false});
const script=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const bootstrap='(function(){const status=document.getElementById("status");try{\n'+script+
  '\nstatus.dataset.error="false";status.textContent="Ready.";}catch(e){console.error(e);status.dataset.error="true";status.textContent="Startup failed: "+e.message;}}());';
const standalone=html.replace(/<script>[\s\S]*?<\/script>/,()=>'<script>'+bootstrap+'</script>');
await mkdir(out,{recursive:true});
await writeFile(new URL('index.html',out),standalone);
await writeFile(new URL('version.txt',out),commit+'\n');
await writeFile(new URL('LICENSE.txt',out),license);
await copyFile(new URL('SECOR-SIGNS-OFL.txt',app),new URL('SECOR-SIGNS-OFL.txt',out));
await writeFile(new URL('README.txt',out),'XenStudio v0.1.1 artifact (B.04 release candidate)\nOpen index.html in a modern browser that supports local HTML execution. No server, network, or installation required.\nUse Test Mode to open the guided Testing Centre in a separate scratch tab.\nSave the project JSON file for durable backups; recovery depends on browser storage permissions.\nSource: https://github.com/NickVuci/XenStudio\n');
console.log('Built dist/workstation/index.html ('+Buffer.byteLength(standalone)+' bytes).');
