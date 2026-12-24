// Builds the app as one file, dist/xenstudio/index.html, with every module, style and library inside. It opens
// from disk with no server and no connection. The published site is the same file (build-site.mjs).
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {copyFile,readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const top=new URL('../',import.meta.url),root=fileURLToPath(top);
const out=new URL('dist/xenstudio/',top);
const [page,license]=await Promise.all([
  readFile(new URL('index.html',top),'utf8'),readFile(new URL('LICENSE',top),'utf8')
]);
// Every stylesheet goes into the page, in the same order.
let html=page;
for(const [link,href] of page.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)){
  const css=await readFile(new URL(href,top),'utf8');
  html=html.replace(link,()=>'<style>'+css+'</style>');
}
let commit='source-unidentified';
const ciCommit=process.env.GITHUB_SHA;
if(/^[0-9a-f]{40}$/.test(ciCommit??''))commit=ciCommit;
else try {
  commit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  if(execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim())commit+='-working-tree';
} catch {}
const result=await build({absWorkingDir:root,entryPoints:['src/app.mjs'],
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
for(const name of ['SECOR-SIGNS-OFL.txt','FONTS-OFL.txt'])await copyFile(new URL('src/'+name,top),new URL(name,out));
await writeFile(new URL('README.txt',out),'XenStudio, the whole app in one file.\n\nOpen index.html in a browser. It needs no server, connection or installation.\nTo keep your work, save it as a file: the automatic working copy depends on the browser\'s storage.\n\nhttps://github.com/NickVuci/XenStudio\n');
console.log('Built dist/xenstudio/index.html ('+Buffer.byteLength(standalone)+' bytes).');
