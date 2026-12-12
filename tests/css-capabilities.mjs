import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';

/** Exercise computed geometry, not just CSS parser support.
 * @example node tests/css-capabilities.mjs
 */
const probe = async page => {
  await page.setContent(`<style>
    * {box-sizing:border-box} body{margin:0}
    #grid{display:grid;grid-template-columns:max-content 1fr;width:500px;gap:10px}
    .row{display:grid;grid-template-columns:subgrid;grid-column:1/-1}
    #container{container-type:inline-size;width:400px}
    #responsive{display:grid;grid-template-columns:1fr}
    @container(min-width:300px){#responsive{grid-template-columns:1fr 1fr}}
    #viewport{width:50dvw;height:50dvh}
    #count>i{display:block;width:calc(10px * sibling-count());height:calc(10px * sibling-index())}
    #state:has(input:checked){padding-left:23px}
    #cycle{--a:calc(var(--b) + 20px);--b:calc(var(--a) / 2);width:var(--a,7px)}
    #anchorbox{position:relative;width:300px;height:200px}
    #anchor{anchor-name:--trigger;position:absolute;left:260px;top:60px;width:30px;height:20px}
    #popup{position:absolute;position-anchor:--trigger;left:anchor(right);top:anchor(top);width:anchor-size(width);height:20px;position-try-fallbacks:--left}
    @position-try --left{left:auto;right:anchor(left)}
  </style>
  <div id="grid"><div class="row"><span id="label">Short</span><span id="value1">One</span></div><div class="row"><span>A longer label</span><span id="value2">Two</span></div></div>
  <div id="container"><div id="responsive"><i>A</i><i>B</i></div></div>
  <div id="viewport"></div><div id="count"><i></i><i></i><i></i></div>
  <div id="state"><input type="checkbox"></div><div id="cycle"></div>
  <div id="anchorbox"><button id="anchor"></button><div id="popup"></div></div>`);
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < .1, `${actual} != ${expected}`);
  const rect = selector => page.locator(selector).evaluate(el => {const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right};});
  const results = {};
  const before=await rect('#value1');near(before.x,(await rect('#value2')).x);
  await page.locator('#label').evaluate(el=>{el.textContent='A considerably longer dynamically changed label';});
  const after=await rect('#value1');near(after.x,(await rect('#value2')).x);assert.ok(after.x>before.x);results.subgrid='geometry passed after content change';
  near((await rect('#responsive i:first-child')).width,200);
  await page.locator('#container').evaluate(el=>{el.style.width='240px';});
  near((await rect('#responsive i:first-child')).width,240);results.containerQueries='geometry passed after resize';
  for(const [width,height] of [[800,600],[1000,700]]){
    await page.setViewportSize({width,height});const r=await rect('#viewport');near(r.width,width/2);near(r.height,height/2);
  }results.dynamicViewportUnits='desktop viewport resizing passed; mobile browser chrome not tested';
  await page.locator('#state input').check();near(await page.locator('#state').evaluate(el=>parseFloat(getComputedStyle(el).paddingLeft)),23);results.has='checked-state selector passed';
  near((await rect('#cycle')).width,7);results.customPropertyCycles='cycle invalidated; fallback 7px used, not simultaneous solution 40px';
  const siblings=await page.evaluate(()=>CSS.supports('width','calc(10px * sibling-count())')&&CSS.supports('height','calc(10px * sibling-index())'));
  if(siblings){near((await rect('#count i:nth-child(2)')).width,30);near((await rect('#count i:nth-child(2)')).height,20);await page.locator('#count').evaluate(el=>el.append(document.createElement('i')));near((await rect('#count i:nth-child(2)')).width,40);results.siblings='count/index geometry passed after insertion';}
  else results.siblings='unsupported in this installed browser';
  const anchors=await page.evaluate(()=>CSS.supports('position-anchor','--trigger')&&CSS.supports('width','anchor-size(width)')&&CSS.supports('position-try-fallbacks','--left'));
  if(anchors){const a=await rect('#anchor'),p=await rect('#popup');near(p.width,a.width);near(p.right,a.x);near(p.y,a.y);results.anchors='anchor size and overflow-triggered alternate placement passed';}
  else results.anchors='unsupported in this installed browser';
  return results;
};
const report={};
for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]){
  const browser=await type.launch();
  try{const page=await browser.newPage({viewport:{width:800,height:600}});report[name]={version:browser.version(),...await probe(page)};console.log(name,report[name]);}
  finally{await browser.close();}
}
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
await writeFile(new URL('../test-results/css-capabilities.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
