import {solverSections} from './solver-sections.mjs';
import {referenceMarkup,exampleMarkup} from './api-reference.mjs';
const pages=[
 {id:'home',file:'index.html',href:'./',label:'Start',description:'Bidirectional state for JavaScript applications.',links:[['Convert','#temperature'],['Budget','#budget'],['Examples','#examples'],['Split','#affine'],['Timeline','#timeline'],['Panels','#allocation'],['Colors','#colors'],['Area','#products'],['Layout guide','#layout'],['Snippets','#snippets']]},
 {id:'workspace',file:'workspace.html',href:'./workspace.html',label:'Workspace',description:'Drag, resize, edit relationships, and recover from conflicts with the JavaScript API.',links:[['Edit the model','#canvas-title'],['Edit code','#inspection'],['Replay edits','#comparison']]},
 {id:'extensions',file:'extensions.html',href:'./extensions.html',label:'Solver lab',description:'Specialized algorithms for packing, graph layout, optimization, and physics. Optional engines load on demand.',links:[['Packing','#packing'],['Diagrams','#diagram'],['Quadratic','#quadratic'],['Nonlinear','#nonlinear'],['Physics','#physics'],['Read the results','#result-key-title']]},
 {id:'windows',file:'windows.html',href:'./windows.html',label:'Windows',description:'Linked floating windows: drag, resize, undo, bypass and resize the desktop with Window Algebra.',links:[['Earth and Mars','#lab-title'],['The code','#code-title']]},
 {id:'compare',file:'compare.html',href:'./compare.html',label:'Compare',description:'An editor, a live preview and a console, with Window Algebra alone and with persistent relationships.',links:[['The desktop','#lab-title'],['Snapping','#snap-title'],['Inspector','#insp-title'],['Groups','#groups-title']]},
 {id:'api',file:'api.html',href:'./api.html',label:'API',description:'Signatures, arguments, return values, and failure behavior.',links:[]},
];
/** Render shared navigation at build/dev time, without a client-side navigation dependency.
 * @example demoShell() // add to the site Vite plugins
 */
export const demoShell=()=>({name:'constrain-demo-shell',transformIndexHtml:{order:'pre',handler:(html)=>{
 if(!html.includes('<!-- demo-shell:header -->'))return html;
 const id=html.match(/data-demo-page="([a-z]+)"/)?.[1],page=pages.find(p=>p.id===id);
 if(!page)throw new Error('Unknown demo page');
 const header=`<a class="demo-skip" href="#demo-main">Skip to content</a><header class="demo-header"><a class="demo-brand" href="./" aria-label="Constrain demos home">constrain</a><nav aria-label="Demo pages">${pages.map(p=>`<a href="${p.href}"${p.id===id?' aria-current="page"':''}>${p.label}</a>`).join('')}</nav></header><div class="demo-context"><div><span class="demo-section-label">${page.label}</span><p>${page.description}</p></div>${page.links.length?`<nav aria-label="On this page">${page.links.map(([label,href])=>`<a href="${href}">${label}</a>`).join('')}</nav>`:''}</div>`;
 const footer='<footer class="demo-footer-shell"><a href="./">Constrain / Start</a><span>JavaScript for relationships. CSS for presentation. Specialized solvers are optional.</span></footer>'+(id==='api'?'':'<script type="module" src="./syntax.mjs"></script>');
 return html.replace('<!-- demo-shell:header -->',header).replace('<!-- demo-shell:footer -->',footer).replace('<!-- api-reference -->',referenceMarkup).replace('<!-- method-examples -->',exampleMarkup).replace('<!-- solver-sections -->',solverSections());
}}});
