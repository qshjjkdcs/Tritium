// Explicit browser gate. Requires Playwright and Edge (or BROWSER_CHANNEL).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const {chromium}=require('playwright');

const url=pathToFileURL(join(__dirname,'../website/deuterium/index.html')).href;
test('Deuterium landing, navigation, pointer response and reduced motion',async t=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  t.after(()=>browser.close());
  for(const [width,height] of [[1672,944],[390,844],[320,568],[740,360]]){
    await t.test(width+' x '+height,async()=>{
      const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
      p.setDefaultTimeout(5000);
      const errors=[],requests=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('request',r=>{if (r.url().startsWith('http'))requests.push(r.url())});
      await p.goto(url);
      const view=id=>p.locator('#'+id);
      await view('home').waitFor();
      assert.equal(await p.locator('h1').innerText(),'DEUTERIUM');
      assert.equal(await p.locator('.tagline').textContent(),'Adaptive Chess Training Sub-Engine');
      const logo=p.locator('.logo');
      const rest=await logo.boundingBox();
      const stamp=()=>p.evaluate(()=>document.querySelector('canvas').toDataURL().slice(200,12000));
      const before=await stamp();
      await p.mouse.move(20,40);
      assert.equal(await stamp(),before);
      assert.deepEqual(requests,[]);
      assert.equal(await view('eyes').getAttribute('transform'),null);
      assert.deepEqual(await logo.boundingBox(),rest);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      const buttons=await p.locator('nav a').all();
      assert.equal(buttons.length,1);
      assert.equal(await buttons[0].innerText(),'Attach');
      for(const a of buttons){
        const box=await a.boundingBox();
        assert.ok(box.x>=0 && box.x+box.width<=width && box.height>=44);
      }
      await p.keyboard.press('Tab');
      await p.keyboard.press('Enter');
      await view('download').waitFor();
      const link=view('download').getByRole('link',{name:/Download for Windows/});
      assert.equal(await link.getAttribute('href'),
        'https://github.com/qshjjkdcs/Tritium/releases/download/v0.1.33/Deuterium.exe');
      assert.ok(await view('download').evaluate(el=>document.activeElement===el));
      if(process.env.VERIFY_DEUTERIUM_DOWNLOAD==='1' && width===1672){
        const [download]=await Promise.all([
          p.waitForEvent('download',{timeout:30000}),link.click({noWaitAfter:true})
        ]);
        assert.equal(download.suggestedFilename(),'Deuterium.exe');
        const bytes=require('node:fs').readFileSync(await download.path());
        assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
          '79983e49e1db629a35b26a0cce89bfe62e3d8db5633b555d5a3623d93d70d75b');
        requests.length=0;
      }
      await p.goBack();await view('home').waitFor();
      await buttons[0].click();await view('download').waitFor();
      await view('download').getByText('Try 30 offline exercises').click();
      await p.locator('#board button').first().waitFor();
      assert.equal(await p.locator('#board button').count(),64);
      await p.locator('#hint').click();
      await p.locator('#next').click();
      await p.goBack();await view('download').waitFor();
      await view('download').getByText(/Back to home/).click();
      await view('home').waitFor();
      await p.emulateMedia({reducedMotion:'no-preference'});
      const title=await p.locator('h1').boundingBox();
      for(const side of [-1,1]){
        await p.mouse.move(side===1?width-2:2,height-2);
        await p.waitForFunction(({rest,side})=>{
          const box=document.querySelector('.logo').getBoundingClientRect();
          return (box.left-rest.x)*side>rest.width*.13;
        },{rest,side});
        const pose=await logo.boundingBox();
        assert.ok(pose.y+pose.height<title.y);
        assert.deepEqual(await p.locator('h1').boundingBox(),title);
      }
      await p.waitForFunction(()=>document.querySelector('#eyes').hasAttribute('transform'));
      await p.waitForFunction(()=>last>0);
      assert.notEqual(await stamp(),before);
      await p.emulateMedia({reducedMotion:'reduce'});
      await p.waitForFunction(()=>!document.querySelector('.logo').style.transform);
      assert.deepEqual(await logo.boundingBox(),rest);
      await p.emulateMedia({reducedMotion:'no-preference'});
      await buttons[0].click();
      await p.waitForFunction(()=>wave && Number.isFinite(wave.x) && Number.isFinite(wave.y));
      await p.waitForFunction(()=>wave===null);
      await p.reload();await view('download').waitFor();
      assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
      await p.close();
    });
  }
});
