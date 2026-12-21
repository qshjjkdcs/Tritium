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
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    p.setDefaultTimeout(4000);
    await p.goto(pathToFileURL(join(dir,'index.html')).href);
    assert.equal(await p.locator('nav a').count(),7);
    for(const id of Object.keys(expected)){
      await p.locator('a[href="'+id+'.html"]').click();
      assert.equal(await p.locator('h1').innerText(),id==="fusion"?"TRITIUM FUSION":id.toUpperCase());
      if(id==='xenon'){
        assert.equal(await p.locator('h1').evaluate(el=>getComputedStyle(el).color),'rgb(255, 90, 90)');
        assert.equal(await p.locator('canvas').evaluate(el=>el.getContext('2d').fillStyle),'#ff5a5a');
      }
      assert.ok(await p.locator('.logo').evaluate(img=>img.naturalWidth>0));
      assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
      assert.equal(await p.locator('nav a').count(),1);
      await p.getByRole('link',{name:'Attach'}).click();
      await p.locator('#download:visible').waitFor();
      assert.match(await p.locator('#download').innerText(),/Plugins/);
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
