import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const root = resolve('test-results/guide-examples');
await mkdir(root, { recursive: true });
const snippets = async name => {
  const markdown = await readFile('docs/' + name + '.md', 'utf8');
  return [...markdown.matchAll(/```js\n([\s\S]*?)```/g)].map(match => match[1]);
};
const runners = await snippets('runners');
await writeFile(resolve(root, 'double.worker.mjs'), runners[2]);
const examples = [
  ...await snippets('solvers'), ...await snippets('expressions'),
  runners[0], runners[1] + `
const view = createPreview(() => true, items => console.log(items.length), console.warn);
await view.pack({kind:'packing',width:20,height:20,gap:0,budget:10,items:[{id:'x',width:5,height:5}]});
view.dispose();`, runners[3], ...await snippets('specialized-solvers')
];
await writeFile(resolve(root, 'index.html'), '<script type="module" src="./main.mjs"></script>');
await writeFile(resolve(root, 'main.mjs'), examples.map((_,i) =>
  'await import("./example-' + i + '.mjs");'
).join('\n') + '\nwindow.finished = true;');
for (const [index, source] of examples.entries()) {
  await writeFile(resolve(root, 'example-' + index + '.mjs'), source);
}
// Resolve the checkout through its own package exports before bundling.
const imports = new Set(examples.flatMap(source =>
  [...source.matchAll(/from ['"](@johnhenry\/constrain[^'"]*)['"]/g)].map(match => match[1])
));
const alias = [...imports].map(name => ({
  find: new RegExp('^' + name + '$'), replacement: fileURLToPath(import.meta.resolve(name))
}));
const config = { root, resolve:{alias}, configFile:false, logLevel:'error', build:{target:'esnext'} };
await build(config);
const server = await preview({...config, preview:{host:'127.0.0.1',port:0}});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.results = [];
    console.log = console.table = (...args) => window.results.push(args);
    console.warn = (...args) => { throw new Error(args.join(' ')); };
  });
  page.on('pageerror', error => console.error(error.message));
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  await page.waitForFunction(() => window.finished);
  const values = await page.evaluate(() => window.results.map(args => args[0]));
  assert.equal(values.length,11);
  const [net,right,side,nodes,count,double,placements,graph,sizes,points,seconds] = values;
  const near = (actual,expected) => assert.ok(Math.abs(actual-expected)<0.001);
  near(net,200); near(right,200); near(side,3);
  assert.equal(nodes[0].id,'start');
  assert.equal(count,1);
  assert.equal(double,42);
  assert.equal(placements.length,2);
  assert.equal(graph.children.length,2);
  near(sizes[0],140); near(sizes[1],100);
  assert.equal(points.length,3);
  near(seconds,2);
  console.log('All solver guide examples passed');
} finally {
  await browser.close();
  await server.close();
}
