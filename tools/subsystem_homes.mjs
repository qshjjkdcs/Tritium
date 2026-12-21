// Build a portable offline gallery beside the Windows preview executable.
// Read the desktop catalog so a new name or tagline cannot drift across homes.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve, join} from 'node:path';

const output=process.argv[2];
if (!output) throw new Error('Usage: node tools/subsystem_homes.mjs OUTPUT_DIRECTORY');
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const catalog=read('src/subsystems.h').toString();
const modules=[...catalog.matchAll(/\{"([a-z]+)", L"([^"]+)", L"([A-Z ]+)", L"([^"]+)", L"([^"]+)", (\d+)\}/g)];
if(!modules.length || new Set(modules.map(m=>m[1])).size!==modules.length) throw new Error('Check desktop catalog');
const home=read('website/deuterium/index.html').toString();
const destination=resolve(output);
mkdirSync(destination,{recursive:true});
const save=(file,data)=>writeFileSync(join(destination,file),data);
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const cards=[];
for(const [,id,name,word,tagline,check] of modules){
  const src=id+'.png';
  save(src,read('assets/icons/subsystems/'+src));
  let page=home
    .replace(/<title>.*?<\/title>/,'<title>'+name+' | Tritium</title>')
    .replace(/<svg class="logo"[\s\S]*?<\/svg>/,'<img class="logo" alt="" src="'+src+'">')
    .replaceAll('DEUTERIUM',word).replaceAll('Deuterium',name)
    .replace(/<p class="tagline">.*?<\/p>/,'<p class="tagline">'+escape(tagline)+'</p>')
    .replace(/<h2 id="get">[\s\S]*?(?=<a class="back")/,
      '<h2 id="get">Open '+name+'</h2><p>'+escape(check)+'</p>'+
      '<p>Open Tritium.exe on Windows. In Configure settings, choose Plugins, then '+name+' and Attach.</p>'+
      '<small>This offline check leaves playing settings unchanged.<br><a href="index.html">All subsystems</a></small>')
    .replaceAll('eyes.', 'eyes?.');
  if (id==='xenon') {
    page=page.replace('</style>', `h1{color:#ff5a5a}
.tagline{color:#ffa0a0}
.primary{background:#ff5a5a;border-color:#ff5a5a;color:#080808}
.primary:hover{background:#ff9090}
.logo{filter:drop-shadow(0 0 28px #ff5a5a55)}
a:focus-visible{outline-color:#ff5a5a}
</style>`).replace("ctx.fillStyle='#fff'","ctx.fillStyle='#ff5a5a'")
      .replace('This offline check leaves playing settings unchanged.',
        'Normal mode is available. Boost and Maximum are experimental.');
  }
  if(/deuterium|practice\.html/i.test(page) || !page.includes('class="logo" alt=""')) throw new Error('Home template changed');
  save(id+'.html',page);
  cards.push('<a href="'+id+'.html"><img src="'+src+'" alt=""><strong>'+name+'</strong><span>'+escape(tagline)+'</span></a>');
}
save('index.html',`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tritium | Subsystems</title><style>
*{box-sizing:border-box}body{background:#030303;color:white;font:1rem "Segoe UI",sans-serif;margin:0;text-align:center}
main{min-height:100svh;display:grid;align-content:center;padding:3rem 5vw}
h1{font-size:clamp(1.2rem,4vw,3rem);font-weight:400;letter-spacing:.23em;margin:0 0 2rem}
nav{display:flex;justify-content:center;flex-wrap:wrap;gap:1rem}
a{color:inherit;text-decoration:none;display:grid;justify-items:center;align-content:start;width:13rem;padding:1.5rem .4rem;border-radius:1rem}
a:hover,a:focus-visible{background:#161616}img{width:9rem}strong{font-weight:500;letter-spacing:.1em;margin:1rem 0 .7rem}
span{color:#aaa;font-size:.7rem;letter-spacing:.12em;line-height:1.6}
@media(max-width:550px){a{width:100%;grid-template-columns:5rem 1fr;align-items:center;text-align:left;justify-items:start;padding:.5rem}img{width:4rem;grid-row:span 2}strong{margin:0}}
</style><main><h1>SUBSYSTEMS</h1><nav>${cards.join('')}</nav></main></html>`);
