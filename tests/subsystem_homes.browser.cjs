const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {execFileSync,spawnSync}=require('node:child_process');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');

const expected={
  protium:/8902 nodes/, helium:/e7e5 leads among 20 replies/,
  beryllium:/White score: [1-9]\d+/, boron:/\d+ threads?.*\d+ MB hash/,
  argon:/deviation: [1-9]\d+/, fusion:/Tritium Fusion trainer shell/, xenon:/Normal mode ready/
};

test('all seven offline homes use the shared navigation and work without a network',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'tritium-homes-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  execFileSync(process.execPath,[join(__dirname,'../tools/subsystem_homes.mjs'),dir]);
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  t.after(()=>browser.close());
  for(const width of [320,1440]){
    const p=await browser.newPage({viewport:{width,height:width===320?568:900},reducedMotion:'reduce',offline:true});
    const errors=[], patterns=new Set();
    p.on('pageerror',err=>errors.push(err.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    p.setDefaultTimeout(4000);
    await p.goto(pathToFileURL(join(dir,'index.html')).href);
    assert.equal(await p.locator('nav a').count(),8);
    for(const id of Object.keys(expected)){
      await p.locator('a[href="'+id+'.html"]').click();
      assert.equal(await p.locator('h1').innerText(),id==="fusion"?"TRITIUM FUSION":id.toUpperCase());
      assert.equal(await p.evaluate(()=>wavePattern),id);
      const samples=await p.evaluate(()=>Array.from({length:36},(_,i)=>
        pluginBand((i%6+.5)/6,(Math.floor(i/6)+.5)/6,0).toFixed(5)).join(','));
      assert.ok(!patterns.has(samples),id+' duplicates another pattern');
      patterns.add(samples);
      if(id==='xenon'){
        assert.equal(await p.locator('h1').evaluate(el=>getComputedStyle(el).color),'rgb(255, 90, 90)');
        assert.equal(await p.locator('canvas').evaluate(el=>el.getContext('2d').fillStyle),'#ff5a5a');
        const changed=await p.evaluate(()=>{
          ringPose(0);const first=xenonRings[0].getAttribute('d');
          ringPose(.8);return first!==xenonRings[0].getAttribute('d');
        });
        assert.ok(changed);
      }
      assert.ok(await p.locator('.logo').evaluate(el=>el.tagName==='IMG'?el.naturalWidth>0:el.getBoundingClientRect().width>0));
      assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
      assert.equal(await p.locator('nav a').count(),1);
      await p.emulateMedia({reducedMotion:'no-preference'});
      const movement=await p.evaluate(async()=>{
        draw(0);
        const first=canvas.toDataURL();
        draw(1200);
        return first!==canvas.toDataURL();
      });
      assert.ok(movement,id+' wave did not animate');
      await p.emulateMedia({reducedMotion:'reduce'});
      await p.getByRole('link',{name:'Attach'}).click();
      await p.locator('#download:visible').waitFor();
      assert.match(await p.locator('#download').innerText(),/Plugins/);
      const download=await p.locator('#download a[download]').getAttribute('href');
      assert.match(download,/releases\/download\/v0\.1\.57\//);
      await p.getByText('All subsystems').click();
    }
    await p.close();
    assert.deepEqual(errors,[]);
  }
});

test('embedded offline checks and unknown module rejection',{skip:!process.env.TRITIUM},()=>{
  for(const [id,pattern] of Object.entries(expected)){
    const result=execFileSync(process.env.TRITIUM,['--subsystem-check',id],{encoding:'utf8',timeout:5000});
    assert.match(result,pattern);
  }
  assert.equal(spawnSync(process.env.TRITIUM,['--subsystem-check','unknown'],{timeout:5000}).status,2);
});
