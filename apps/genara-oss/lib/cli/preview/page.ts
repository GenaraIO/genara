// The preview page; it renders whatever snapshot /events sends.
export const PREVIEW_PAGE = /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Declaration preview</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{--bg:#f3f6f8;--card:#fff;--ink:#172029;--mute:#5c6b77;--acc:#146c7a;--bad:#b3261e;--warn:#9a5b00;--ok:#2e7d4f;--line:#dde4e9}
@media(prefers-color-scheme:dark){:root{--bg:#0f1519;--card:#18222a;--ink:#e6edf2;--mute:#93a3ae;--acc:#5fc1d1;--bad:#ff7b72;--warn:#e3b341;--ok:#7ee2a2;--line:#2a3843}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,sans-serif}
header{display:flex;gap:16px;align-items:baseline;padding:14px 20px;border-bottom:1px solid var(--line);background:var(--card);position:sticky;top:0}
header h1{font-size:15px;margin:0}header .m{color:var(--mute)}header label{margin-left:auto;color:var(--mute)}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;padding:16px 20px}
@media(max-width:900px){main{grid-template-columns:1fr}}
section{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
section+section{margin-top:16px}
h2{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mute);margin:0 0 10px}
pre{margin:0;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-all}
.f{margin:0 0 10px}.f b{display:block;font-weight:600;font-size:12px;color:var(--mute)}
.f pre{background:var(--bg);padding:6px 8px;border-radius:4px}
.ph{color:var(--acc);font-weight:600}.ph.bad{color:var(--bad);text-decoration:underline wavy}
.ws{color:var(--mute);opacity:.55}
.issue{padding:6px 8px;border-left:3px solid var(--warn);margin:0 0 6px;background:var(--bg);border-radius:0 4px 4px 0}
.issue.error{border-color:var(--bad)}.issue code{font-weight:600}
.render{margin:0 0 14px}.render b{display:block;font-size:12px;color:var(--mute);margin-bottom:4px}
.render pre{background:var(--bg);padding:8px 10px;border-radius:4px}.render pre.err{color:var(--bad)}
.ok{color:var(--ok)}.empty{color:var(--mute);font-style:italic}
</style></head><body>
<header><h1 id="t">…</h1><span class="m" id="s"></span><label><input type="checkbox" id="ws"> show whitespace</label></header>
<main>
 <div>
  <section><h2>Manifest</h2><div id="errors"></div></section>
  <section><h2>Placeholders &amp; lint</h2><div id="lint"></div></section>
  <section><h2>modelDeclaration</h2><div id="decl"></div></section>
 </div>
 <div><section><h2>Rendered against demo types</h2><div id="out"></div></section></div>
</main>
<script>
const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const showWs=()=>document.getElementById('ws').checked;
const ws=s=>showWs()?s.replace(/ /g,'<span class="ws">·</span>').replace(/\\t/g,'<span class="ws">→</span>').replace(/\\n/g,'<span class="ws">↵</span>\\n'):s;
const mark=(text,known)=>ws(esc(text)).replace(/\\{([A-Za-z_][A-Za-z0-9_]*)\\}/g,(m,n)=>'<span class="ph'+(known.includes(n)?'':' bad')+'">'+m+'</span>');
let snap=null;
function render(){ if(!snap)return; const d=snap;
 document.getElementById('t').textContent=d.id?d.id+'@'+d.version:'(no manifest)';
 document.getElementById('s').textContent=(d.language?d.language+' · ':'')+'style '+(d.styleId||'—')+' · '+new Date(d.at).toLocaleTimeString();
 document.getElementById('errors').innerHTML=d.manifestErrors.length?d.manifestErrors.map(e=>'<div class="issue error">'+esc(e)+'</div>').join(''):'<div class="ok">valid</div>';
 const L=d.lint||[];document.getElementById('lint').innerHTML=L.length?L.map(i=>'<div class="issue '+i.severity+'"><code>'+i.field+'</code> — '+esc(i.message)+'</div>').join(''):(d.declaration?'<div class="ok">no issues</div>':'');
 const D=d.declaration;const P=d.placeholders;
 document.getElementById('decl').innerHTML=D?Object.keys(P).filter(k=>typeof D[k]==='string').map(k=>'<div class="f"><b>'+k+' <span class="ws">'+P[k].map(p=>'{'+p+'}').join(' ')+'</span></b><pre>'+(D[k]===''?'<span class="empty">(empty)</span>':mark(D[k],P[k]))+'</pre></div>').join('')+(d.imports&&d.imports.length?'<div class="f"><b>imports</b><pre>'+esc(d.imports.join('\\n'))+'</pre></div>':''):'';
 document.getElementById('out').innerHTML=(d.renders||[]).map(r=>'<div class="render"><b>'+r.name+'</b><pre'+(r.error?' class="err"':'')+'>'+(r.error?esc(r.error):ws(esc(r.code)))+'</pre></div>').join('');
}
document.getElementById('ws').onchange=render;
new EventSource('/events').onmessage=e=>{snap=JSON.parse(e.data);render();};
</script></body></html>`;
