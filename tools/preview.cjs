// Standalone desktop preview of the same AIUI stage. No runtime dependencies.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(base,'../雨后站台.html'));
const assets = {};
for (const name of fs.readdirSync(path.join(base,'assets'))) {
  if (!/\.(?:bin|png|json)$/.test(name)) continue;
  assets[name] = fs.readFileSync(path.join(base,'assets',name)).toString('base64');
}
// Topological order. Each module keeps its private names in its own scope.
const modules = ['story','cat','look','backdrop','renderer'].map(name => {
  const symbols=[];
  const code=fs.readFileSync(path.join(base,name+'.js'),'utf8')
    .replace(/^import .*?;\s*$/gm,'')
    .replace(/^export ((?:async )?(?:function|class) (\w+))/gm,(_,decl,symbol)=>{
      symbols.push(symbol);
      return decl;
    });
  const names = '{'+symbols.join(',')+'}';
  return 'const '+names+'=(()=>{\n'+code+'\nreturn '+names+';})();';
}).join('\n');
const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src blob: data:">
<title>雨后站台 · 狙击手</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:black;color:#00ed00;display:grid;place-items:center;min-height:100vh;min-height:100svh;font:14px system-ui,sans-serif}
main{width:min(960px,96vw,calc(150svh - 212px));min-width:min(90vw,320px);padding:12px 0}
header,nav,footer{display:flex;align-items:center;justify-content:space-between;gap:14px}
header{padding:0 10px 12px;border-bottom:1px solid #004000}
h1{font:600 21px "Songti SC","Noto Serif CJK SC",serif;letter-spacing:.22em;margin:0}
small{font:13px ui-monospace,monospace;letter-spacing:.08em;color:#009d00}
canvas{display:block;width:100%;aspect-ratio:3/2;cursor:grab;touch-action:none;user-select:none}
canvas:active{cursor:grabbing}
nav{margin:10px 0 0;border-top:1px solid #004000;padding:9px 0 0}
button{border:none;color:#00db00;background:black;font:inherit;cursor:pointer;padding:10px}
button:hover,button:focus-visible{color:#00ff00;outline:1px solid #008700}
input{flex:1;min-width:36px;appearance:none;background:linear-gradient(#007800,#007800) center/100% 1px no-repeat;height:32px;cursor:pointer;accent-color:#00dc00}
input::-webkit-slider-thumb{appearance:none;width:13px;height:13px;transform:rotate(45deg);background:#00dc00;border:3px solid black;outline:1px solid #00da00}
footer{padding:0 10px;color:#009d00;font-size:13px}
footer button{font-size:13px;color:#00c400;white-space:nowrap;padding-right:0}
@media(max-width:520px){nav{gap:3px}footer{font-size:12px;gap:4px}small{font-size:11px}h1{font-size:18px}}
</style>
<main>
<header><h1>雨后站台</h1><small>狙击手　/　深圳</small></header>
<canvas width="960" height="640" aria-label="左右拖动观察雨后站台"></canvas>
<nav aria-label="视角"><button id="west">← 钟楼</button><input aria-label="向右转动视角" id="pan" type="range" min="0" max="1000" value="245"><button id="east">检票口 →</button></nav>
<footer><span id="hint" role="status">正在打开站台…</span><button id="reset">重新开始</button></footer>
</main>
<script type="module">
const files=${JSON.stringify(assets)};
const fetch=async url=>{
  const name=url.slice('/assets/'.length);
  if(!files[name])throw Error('缺少站台素材 '+name);
  const raw=atob(files[name]), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return new Response(bytes,{headers:{'Content-Type':name.endsWith('.png')?'image/png':'application/octet-stream'}});
};
${modules}
const q=id=>document.getElementById(id), canvas=document.querySelector('canvas');
const ctx=canvas.getContext('2d',{alpha:false}),look=new StreetLook(),story=new StationStory();
const pan=q('pan'),hint=q('hint');
let last=0,t=0,drag=null;
function aim(x){look.target=Math.max(0,Math.min(1,x));pan.value=Math.round(look.target*1000)}
pan.oninput=()=>aim(+pan.value/1000);
q('west').onclick=()=>aim(.245);
q('east').onclick=()=>aim(.805);
q('reset').onclick=()=>{story.reset();t=0;last=0;aim(.245);look.pan=look.target};
document.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();aim(look.target+(e.key==='ArrowRight'?.14:-.14));
};
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId);
  drag={x:e.clientX,pan:look.pan,id:e.pointerId};
};
canvas.onpointermove=e=>{
  if(drag&&e.pointerId===drag.id)aim(drag.pan+(drag.x-e.clientX)/canvas.clientWidth);
};
canvas.onlostpointercapture=()=>{drag=null};
document.onvisibilitychange=()=>{last=0};
loadStreet().then(stage=>{
  const welcome='左右拖动，在钟楼或检票口停留两秒';
  hint.textContent=welcome;
  function frame(at){
    const dt=last?Math.max(0,(at-last)/1000):0;
    last=at;t+=dt;
    const view=look.update(Math.min(.25,dt));
    const cue=story.sample(view,t);
    stage.draw(ctx,canvas.width,canvas.height,view,t,cue);
    const label=cue?.moonrise&&cue.age>=5.3?'两只纸鹤都飞向了月亮，抬头看看':
      cue&&cue.age<5.3?'跟着纸鹤，看看它要飞去哪里':
      story.visited===1?'去检票口停一会儿，找另一只纸鹤':
      story.visited===2?'到钟楼下停一会儿，找另一只纸鹤':welcome;
    if(hint.textContent!==label)hint.textContent=label;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.addEventListener('pagehide',e=>{if(!e.persisted)stage.release()});
}).catch(e=>{hint.textContent='站台打开失败，请重新载入';console.error(e)});
</script></html>`;
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,html);
console.log(out);
