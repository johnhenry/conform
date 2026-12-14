// node tooling/history-fixtures/run.mjs [--compare]
// Runs the shared history fixtures against Constrain, and with --compare against Window Algebra too (set WINDOW_ALGEBRA to its checkout).
import {readFile} from 'node:fs/promises';
import * as constrain from './constrain-adapter.mjs';
import {adapterFor} from './window-algebra-adapter.mjs';
import {runFixtures} from './runner.mjs';

const fixtures=JSON.parse(await readFile(new URL('./fixtures.json',import.meta.url),'utf8'));
const adapters=[constrain];
if(process.argv.includes('--compare'))adapters.push(await adapterFor());
const table=new Map(fixtures.fixtures.map(f=>[f.id,{}]));
for(const adapter of adapters){
 for(const result of await runFixtures(fixtures,adapter)){
  table.get(result.id)[adapter.name]=result.status==='pass'?(result.differs?'pass (differs)':'pass'):result.status==='na'?'n/a':'FAIL '+JSON.stringify(result.failures);
 }
}
const width=Math.max(...fixtures.fixtures.map(f=>f.id.length));
console.log('fixture'.padEnd(width),'|',adapters.map(a=>a.name.padEnd(16)).join('|'));
for(const [id,row] of table)console.log(id.padEnd(width),'|',adapters.map(a=>(row[a.name]??'').padEnd(16)).join('|'));
process.exitCode=[...table.values()].some(row=>Object.values(row).some(v=>v.startsWith('FAIL')))?1:0;
