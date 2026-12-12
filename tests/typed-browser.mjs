import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
const configFile=fileURLToPath(new URL('./fixtures/composition/vite.config.mjs',import.meta.url));
const server=process.env.GSS_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});
if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/typed.html`;
try{
  for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]){
    const browser=await type.launch();
    try{
      const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>globalThis.gssTypedApi);
      await page.evaluate(async()=>{
        const {compile,mount,connect}=gssTypedApi;
        document.body.innerHTML='<div id="source" style="position:relative;width:400px;height:200px;--alpha:.9"><button style="width:80px;height:40px">Card</button></div><div id="target" style="width:300px;height:100px"></div>';
        const program=await compile(`@layout #source positioned explicit when(min-width: 200px) {
          input x: length; input factor: number; input shift: length;
          virtual safe: rect; safe.left == -20px; safe.top == 0px; safe.width == 200px; safe.height == 120px;
          card: one(> button); input card.width; input card.height; output card.left; output card.top;
          contain(card, safe); card.left == x !strong; card.top == 10px;
          var level: number; var delta: signed-length; output level as --alpha; output delta as --delta;
          factor >= 0; factor <= 1; level == factor; delta == shift;
        }`);
        const target=await compile('@layout #target explicit { input incoming: number; var shade: number; output shade as --shade; shade == incoming; }');
        const a=await mount(document.querySelector('#source'),program.layouts[0],{inputs:{x:40,factor:.5,shift:-12}});
        const b=await mount(document.querySelector('#target'),target.layouts[0],{inputs:{incoming:0}});
        await Promise.all([a.ready,b.ready]);globalThis.check={a,b,link:connect({from:a,output:'level',to:b,input:'incoming'}),program};
      });
      await page.waitForFunction(()=>check.b.lastSolution?.values.shade.value===.5);
      const first=await page.evaluate(()=>({alpha:check.a.root.style.getPropertyValue('--alpha'),delta:check.a.root.style.getPropertyValue('--delta'),children:check.a.root.children.length,virtual:check.a.inspect().virtuals.safe,inputs:check.a.inputs}));
      assert.equal(first.alpha,'0.5');assert.equal(first.delta,'-12px');assert.equal(first.children,1);assert.equal(first.virtual.inline_start,-20);
      const guards=await page.evaluate(()=>{
        const attempt=fn=>{try{fn();return 'accepted';}catch(e){return e.code;}};
        const codes=[attempt(()=>check.a.setInputs({x:99,factor:NaN})),attempt(()=>check.a.setInputs({noSuchInput:1})),attempt(()=>check.b.setInputs({incoming:.1})),attempt(()=>gssTypedApi.connect({from:check.b,output:'shade',to:check.a,input:'factor'})),attempt(()=>gssTypedApi.connect({from:check.a,output:'level',to:check.a,input:'x'}))];
        return {codes,x:check.a.inputs.x};
      });
      assert.deepEqual(guards.codes,['INVALID_INPUT','UNKNOWN_INPUT','INPUT_OWNED','CONNECTION_CYCLE','CONNECTION_TYPE']);assert.equal(guards.x,40);
      await page.locator('#source button').focus();
      await page.evaluate(()=>{check.originalController=check.a;check.a.batch(()=>{check.a.setInputs({x:-10});check.a.setInputs({factor:.8,shift:-25});});});
      await page.waitForFunction(()=>check.b.lastSolution?.values.shade.value===.8&&Math.abs(check.a.lastSolution.boxes.card.inline_start+10)<.01);
      assert.ok(await page.evaluate(()=>check.a===check.originalController&&document.activeElement===check.a.root.firstElementChild));
      await page.evaluate(()=>check.a.setInputs({factor:2}));await page.waitForFunction(()=>check.a.lastDiagnostic?.code==='unsatisfiable'&&check.link.state==='stale');assert.equal(await page.evaluate(()=>check.b.inputs.incoming),.8);
      await page.evaluate(()=>check.a.setInputs({factor:.3}));await page.waitForFunction(()=>check.b.lastSolution?.values.shade.value===.3&&check.link.state==='connected');
      await page.evaluate(()=>{check.a.root.style.width='100px';});await page.waitForFunction(()=>!check.a.active&&check.link.state==='stale');
      await page.evaluate(()=>{check.a.root.style.width='400px';});await page.waitForFunction(()=>check.a.active&&check.link.state==='connected');
      await page.evaluate(()=>check.link.dispose());await page.evaluate(()=>check.b.setInputs({incoming:.6}));await page.waitForFunction(()=>check.b.lastSolution?.values.shade.value===.6);
      await page.evaluate(()=>{check.link=gssTypedApi.connect({from:check.a,output:'level',to:check.b,input:'incoming'});check.a.dispose();});
      assert.equal(await page.evaluate(()=>check.link.state),'disposed');assert.equal(await page.locator('#source').evaluate(el=>el.style.getPropertyValue('--alpha')),'.9');assert.equal(await page.locator('#source').evaluate(el=>el.style.getPropertyValue('--delta')),'');
      await page.evaluate(()=>check.b.setInputs({incoming:.2}));await page.waitForFunction(()=>check.b.lastSolution?.values.shade.value===.2);
      await page.evaluate(()=>check.b.dispose());assert.deepEqual(errors,[]);
      console.log(`${name}: typed inputs, atomic validation, negative lengths, virtuals, scalar serialization, controller identity, connection types/cycles/ownership, stale recovery, activation, and disposal passed`);
    }finally{await browser.close();}
  }
}finally{if(server.close)await server.close();else await new Promise(resolve=>server.httpServer.close(resolve));}
