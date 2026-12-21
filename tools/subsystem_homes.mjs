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
const tritiumDownload=home.match(/href="([^"]+\/Tritium-[^"]+\.exe)"/)?.[1];
if(!tritiumDownload) throw new Error('Missing canonical Tritium release link');
save('deuterium.html',home.replace('<a class="back" href="#home">','<small><a href="index.html">All subsystems</a></small><a class="back" href="#home">'));
save('deuterium.png',read('assets/icons/deuterium.png'));
const cards=['<a href="deuterium.html"><img src="deuterium.png" alt=""><strong>Deuterium</strong><span>Adaptive chess training sub-engine</span></a>'];
for(const [,id,name,word,tagline,check] of modules){
  const src=id+'.png';
  save(src,read('assets/icons/subsystems/'+src));
  const direct=id==='xenon' || id==='fusion';
  const download=direct?tritiumDownload.replace(/\/Tritium-/, '/'+name+'-'):tritiumDownload;
  // Keep the native animated ring and cube on their web homes. The PNGs
  // remain the static gallery thumbnails.
  const logo=id==='xenon'?
    '<svg class="logo" viewBox="0 0 200 200" aria-hidden="true"><g fill="none" stroke-linejoin="round" stroke-linecap="round">'+
    '<path class="xenon-ring" stroke="#370016" stroke-width="22"/>'+
    '<path class="xenon-ring" stroke="#780828" stroke-width="14"/>'+
    '<path class="xenon-ring" stroke="#0096be" stroke-width="7" transform="translate(-2.8 0)"/>'+
    '<path class="xenon-ring" stroke="#c81ea0" stroke-width="7" transform="translate(2.8 0)"/>'+
    '<path class="xenon-ring" stroke="#ff405c" stroke-width="6"/>'+
    '<path class="xenon-ring" stroke="#ffbeaa" stroke-width="2"/></g>'+
    '<g id="eyes" fill="#ff5064"><rect x="73" y="72" width="15" height="32" rx="7.5"/><rect x="112" y="72" width="15" height="32" rx="7.5"/></g></svg>':
    id==='fusion'?
    '<svg class="logo" viewBox="0 0 200 200" aria-hidden="true">'+
    '<path d="M100 27 163 63 163 137 100 173 37 137 37 63 100 27 M100 27 V100 M37 137 100 100 163 137" fill="none" stroke="#55ff99" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'+
    '<g id="eyes" fill="#baffd2"><rect x="79" y="109" width="13" height="24" rx="6.5"/><rect x="108" y="109" width="13" height="24" rx="6.5"/></g></svg>':
    '<img class="logo" alt="" src="'+src+'">';
  let page=home
    .replace(/<title>.*?<\/title>/,'<title>'+name+' | Tritium</title>')
    .replace(/<svg class="logo"[\s\S]*?<\/svg>/,logo)
    .replaceAll('DEUTERIUM',word).replaceAll('Deuterium',name)
    .replace(/<p class="tagline">.*?<\/p>/,'<p class="tagline">'+escape(tagline)+'</p>')
    .replace(/<h2 id="get">[\s\S]*?(?=<a class="back")/,
      '<h2 id="get">Open '+name+'</h2><p>'+escape(check)+'</p>'+
      '<p>Open '+(direct?name+'.exe, then Attach. You can also open Tritium, choose Plugins and '+name+'.':'Tritium.exe on Windows. In Configure settings, choose Plugins, then '+name+' and Attach.')+'</p>'+
      '<a class="primary" href="'+download+'" download>Download '+(direct?name:'Tritium')+' for Windows ↓</a>'+
      '<small>This offline check leaves playing settings unchanged.<br><a href="index.html">All subsystems</a></small>')
    .replace("const wavePattern='deuterium';","const wavePattern='"+id+"';")
    .replaceAll('eyes.', 'eyes?.');
  if (id==='xenon') {
    page=page.replace('</style>', `h1{color:#ff5a5a}
.tagline{color:#ffa0a0}
.primary{background:#ff5a5a;border-color:#ff5a5a;color:#080808}
.primary:hover{background:#ff9090}
.logo{filter:drop-shadow(0 0 28px #ff5a5a55)}
a:focus-visible{outline-color:#ff5a5a}
</style>`)
      .replace('This offline check leaves playing settings unchanged.',
        'Normal mode is available. Boost and Maximum are experimental.');
  }
  if (id==='fusion') {
    page=page.replace('</style>', 'h1{color:#55ff99}.tagline{color:#96e6b4}.primary{background:#55ff99;color:#080808;border-color:#55ff99}</style>');
  }
  if(/deuterium|practice\.html/i.test(page.split('<script>')[0]) || !page.includes(logo)) throw new Error('Home template changed');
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
