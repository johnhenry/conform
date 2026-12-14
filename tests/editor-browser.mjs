import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.CONSTRAIN_TEST_PRODUCTION?await preview({configFile,preview:{port:0,strictPort:false}}):await createServer({configFile,server:{port:0,strictPort:false}});if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/workspace.html`;
const settled=page=>page.waitForFunction(()=>globalThis.workflow&&!workflow.pending);
const near=(a,b)=>assert.ok(Math.abs(a-b)<.05,`${a} != ${b}`);
const drag=async(page,selector,dx,dy)=>{const box=await page.locator(selector).boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+dx,box.y+box.height/2+dy,{steps:8});await page.mouse.up();await settled(page);};
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
try{for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await settled(page);
 const initial=await page.evaluate(()=>workflow.model);assert.equal(initial.version,2);assert.equal(await page.locator('#rule-amount').isDisabled(),true);
 await drag(page,'.card[data-id="a"]',60,30);let model=await page.evaluate(()=>workflow.model);near(model.nodes[0].x,92);near(model.nodes[1].x,model.nodes[0].x+model.nodes[0].width+24);assert.equal(await page.evaluate(()=>workflow.historyLength),1);
 await page.click('#undo');assert.deepEqual(await page.evaluate(()=>workflow.model),initial);await page.click('#redo');
 await drag(page,'.card[data-id="b"] .resize-handle',40,20);model=await page.evaluate(()=>workflow.model);near(model.nodes[0].width,180);near(model.nodes[1].width,180);
 const x=model.nodes[0].x;await page.locator('.card[data-id="a"]').focus();await page.keyboard.press('ArrowRight');await settled(page);near((await page.evaluate(()=>workflow.model)).nodes[0].x,x+4);
 const beforeConflict=await page.evaluate(()=>workflow.model);await page.locator('#rule-refs').fill('a.left, b.left');await page.click('#add-rule');await settled(page);assert.equal(await page.locator('#status').getAttribute('data-state'),'rejected');assert.deepEqual(await page.evaluate(()=>workflow.model),beforeConflict);
 await page.getByRole('button',{name:'Remove r1 and retry draft',exact:true}).click();await settled(page);model=await page.evaluate(()=>workflow.model);near(model.nodes[0].x,model.nodes[1].x);await page.click('#undo');
 await page.locator('.card[data-id="c"]').focus();await page.click('#remove');await settled(page);assert.deepEqual((await page.evaluate(()=>workflow.model)).nodes.map(n=>n.id),['a','b']);await page.click('#undo');
 await page.locator('#canvas-width').fill('100');await page.click('#resize-canvas');await settled(page);assert.equal(await page.locator('#status').getAttribute('data-state'),'rejected');await page.click('#discard');
 const persisted=await page.evaluate(()=>workflow.model);await page.reload();await settled(page);assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);
 const box=await page.locator('.card[data-id="a"]').boundingBox();await page.mouse.move(box.x+20,box.y+20);await page.mouse.down();await page.mouse.move(box.x+70,box.y+50,{steps:5});await settled(page);await page.keyboard.press('Escape');await page.mouse.up();await settled(page);assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);
 const replay=await page.evaluate(()=>workflow.replay());assert.equal(replay.steps.length,9);assert.equal(replay.drag.solver.samples,40);assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);
 for(const preset of ['edges','budget']){await page.selectOption('#preset',preset);await page.click('#load-preset');await settled(page);model=await page.evaluate(()=>workflow.model);if(preset==='edges'){const right=model.nodes[0].x+model.nodes[0].width;for(const n of model.nodes)near(n.x+n.width,right);}else{near(model.nodes.reduce((sum,n)=>sum+n.width,0),600);assert.match(await page.locator('#design-code').inputValue(),/distribute/);}await page.click('#undo');}
 await page.selectOption('#preset','budget');await page.click('#load-preset');await settled(page);
 await page.focus('.card[data-id="a"]');await page.keyboard.press('Shift+ArrowRight');await settled(page);
 near((await page.evaluate(()=>workflow.model)).nodes[0].width,304);
 // The generated control: labelled inputs built from describeCommands; a value goes through the core and the usual command path.
 await page.selectOption('#preset','free');await page.click('#load-preset');await settled(page);
 assert.equal(await page.getByRole('form',{name:'Move a value'}).count(),1);
 await page.getByLabel('Value (required)',{exact:true}).selectOption('a.x');
 assert.equal(await page.getByLabel('New value (required)',{exact:true}).inputValue(),String(Math.round((await page.evaluate(()=>workflow.model)).nodes[0].x*100)/100));
 await page.getByLabel('New value (required)',{exact:true}).fill('130');await page.getByRole('button',{name:'Move a value'}).click();await settled(page);
 near((await page.evaluate(()=>workflow.model)).nodes[0].x,130);
 assert.match(await page.innerText('#control-status'),/Applied/);
 assert.equal(await page.getByLabel('New value (required)',{exact:true}).inputValue(),'130');          // the control shows the accepted value again: round trip
 await page.getByLabel('New value (required)',{exact:true}).fill('90000');await page.getByRole('button',{name:'Move a value'}).click();await settled(page);
 assert.match(await page.innerText('#control-status'),/Adjusted: asked for 90000/);
 assert.equal(await page.locator('#command-list li[data-command="remove"]').getAttribute('data-availability'),'disabled');
 assert.match(await page.innerText('#command-list li[data-command="remove"]'),/There are no rules to remove/);
 // The canvas recording: what the user does on the real canvas (a key press, a drag, an undo) is mirrored onto a live copy and recorded, then replays to the live design.
 await page.click('#record-canvas');
 await page.focus('.card[data-id="a"]');await page.keyboard.press('ArrowLeft');await settled(page);   // card a sits at its largest x after the control test
 const grab=await page.locator('.card[data-id="b"]').boundingBox();
 await page.mouse.move(grab.x+20,grab.y+20);await page.mouse.down();await page.mouse.move(grab.x+90,grab.y+50,{steps:5});await page.mouse.up();await settled(page);
 await page.click('#undo');await settled(page);
 await page.click('#show-canvas');
 assert.equal(await page.locator('#recording-rows tr').count(),3,await page.innerText('#recording-status')+' '+JSON.stringify(await page.evaluate(()=>recordingDemo.log.entries)));
 assert.match(await page.innerText('#recording-status'),/Canvas recording: 3 entries/);
 await page.click('#replay-button');
 const replayed=await page.evaluate(()=>recordingDemo.lastReplay.values),liveNodes=await page.evaluate(()=>workflow.model.nodes);
 for(const node of liveNodes)for(const key of ['x','y','width','height'])near(replayed[node.id][key],node[key]);
 // The add control composes a rule from rows; an empty form says what is wrong and marks the field invalid.
 await page.locator('details[data-command="add"] summary').click();
 const addForm=page.locator('#add-control');
 await addForm.getByRole('button',{name:'Add rules'}).click();
 assert.equal(await addForm.locator('#add-control-rules').getAttribute('aria-invalid'),'true');
 assert.match(await addForm.locator('#add-control-rules-error').innerText(),/Fill in at least one row/);
 await addForm.getByLabel('Rule 1: kind').selectOption('atMost');await addForm.getByLabel('Rule 1: properties').fill('a.width');await addForm.getByLabel('Rule 1: offset, constant or total').fill('100');
 await addForm.getByRole('button',{name:'Add rules'}).click();await settled(page);
 assert.match(await page.innerText('#control-status'),/Applied|Adjusted/);
 const withRule=await page.evaluate(()=>workflow.model);assert.equal(withRule.rules.length,1);assert.ok(withRule.nodes[0].width<=100.05);
 // That control cannot be replayed as a command on the copy, so the recording says its segment ended and why.
 await page.click('#show-canvas');
 assert.match(await page.innerText('#recording-status'),/1 earlier segment ended: the add control/);
 await page.click('#record-canvas');
 // Record, replay and report.
 await page.click('#record-sample');
 assert.equal(await page.locator('#recording-rows tr').count(),5);
 assert.match(await page.innerText('#recording-attempts'),/refused as infeasible after entry 4/);
 await page.fill('#replay-to','2');await page.click('#replay-button');
 assert.match(await page.innerText('#recording-status'),/Replayed 2 of 5 entries/);
 await page.click('#make-report');
 assert.match(await page.innerText('#recording-status'),/Review it/);
 await page.click('#verify-report');
 assert.match(await page.innerText('#recording-status'),/report matches/);
 const tampered=JSON.parse(await page.inputValue('#report-text'));tampered.expected.snapshot.nodes[0].x+=9;
 await page.fill('#report-text',JSON.stringify(tampered));await page.click('#verify-report');
 assert.match(await page.innerText('#recording-status'),/differs: final/);
 await page.fill('#report-text','{ nope');await page.click('#verify-report');
 assert.match(await page.innerText('#recording-status'),/not valid JSON/);
 await page.selectOption('#preset','budget');await page.click('#load-preset');await settled(page);
 await page.focus('.card[data-id="a"]');await page.keyboard.press('Shift+ArrowRight');await settled(page);
 await page.click('#apply-code');await page.waitForFunction(()=>!document.querySelector('#apply-code').disabled);
 assert.match(await page.innerText('#code-status'),/Code applied/);
 near((await page.evaluate(()=>workflow.model)).nodes[0].width,304);
 await page.reload();await settled(page);near((await page.evaluate(()=>workflow.model)).nodes[0].width,304);
 const sample='const msg = "<b>plain text</b>"; // comment';
 await page.fill('#design-code',sample);
 assert.equal(await page.textContent('.js-editor pre'),sample);
 assert.equal(await page.locator('.js-editor pre b').count(),0);
 assert.equal(await page.innerText('.js-editor .hljs-comment'),'// comment');
 await page.fill('#design-code','while(true){}');await page.click('#apply-code');await page.click('#refresh-code');
 assert.match(await page.innerText('#code-status'),/matches/);
 const previous='gss-affine-workspace-v2',current='constrain-workspace-v2';
 const seed=async()=>page.evaluate(({previous,current,persisted})=>{
  localStorage.setItem(previous,JSON.stringify(persisted));
  localStorage.removeItem(current);
 },{previous,current,persisted});
 const readSaved=key=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 await page.evaluate(({previous,current})=>{
  localStorage.removeItem(current);
  localStorage.setItem(previous,'{"version":2,"nodes":[]}');
 },{previous,current});
 await page.reload();await settled(page);
 assert.deepEqual(await page.evaluate(()=>workflow.model),initial);
 assert.deepEqual(await readSaved(previous),{version:2,nodes:[]});
 await seed();
 await page.addInitScript(()=>{
  if(sessionStorage.getItem('deny-write')==='yes'){
   Storage.prototype.setItem=()=>{throw new DOMException('Full','QuotaExceededError');};
  }
 });
 await page.evaluate(()=>sessionStorage.setItem('deny-write','yes'));
 await page.reload();await settled(page);
 assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);
 assert.deepEqual(await readSaved(previous),persisted);
 assert.equal(await readSaved(current),null);
 await page.evaluate(()=>sessionStorage.removeItem('deny-write'));
 await page.reload();await settled(page);
 assert.deepEqual(await readSaved(current),persisted);
 assert.equal(await readSaved(previous),null);
 await page.evaluate(({previous,initial})=>localStorage.setItem(previous,JSON.stringify(initial)),{previous,initial});
 await page.reload();await settled(page);
 assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);
 const source=await page.locator('#design-code').inputValue();await page.locator('#design-code').fill(source+'\nlayout.edit(refs.a.width, 160);');await page.click('#apply-code');await page.waitForFunction(()=>document.querySelector('#code-status').textContent.startsWith('Code applied'));near((await page.evaluate(()=>workflow.model)).nodes[0].width,160);await page.click('#undo');
 const recipeSource=source.replaceAll('@johnhenry/constrain/model','@johnhenry/constrain')+'\nimport { equalSize as matchSize } from "@johnhenry/constrain/recipes";\nlayout.add(matchSize([refs.a, refs.c]));';
 await page.locator('#design-code').fill(recipeSource);await page.click('#apply-code');await page.waitForFunction(()=>document.querySelector('#code-status').textContent.startsWith('Code applied'));const matched=await page.evaluate(()=>workflow.model);near(matched.nodes[0].width,matched.nodes[2].width);near(matched.nodes[0].height,matched.nodes[2].height);await page.click('#undo');assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);
 for(const bad of ['const layout = ;',source+'\nlayout.add(equal(refs.a.width, -1));','while(true){}']){await page.locator('#design-code').fill(bad);await page.click('#apply-code');await page.waitForFunction(()=>!document.querySelector('#apply-code').disabled);assert.deepEqual(await page.evaluate(()=>workflow.model),persisted);}
 await page.locator('#design-code').fill('// draft');await page.selectOption('#preset','free');await page.click('#load-preset');await settled(page);assert.equal(await page.locator('#design-code').inputValue(),'// draft');await page.click('#undo');await page.click('#refresh-code');
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:`test-results/model-workspace-${name}.png`,fullPage:true});assert.deepEqual(errors,[]);console.log(`${name}: generic property rules, editing, replay, code, history, failure recovery and mobile passed`);
 }finally{await browser.close();}
}}finally{await server.close();}
