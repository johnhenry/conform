import {readFileSync} from 'node:fs';
const families={packing:'01 / Rectangle packing',diagram:'02 / Diagram layout and routing',quadratic:'03 / Smooth quadratic preferences',nonlinear:'04 / Distances and angles',physics:'05 / Bodies and contacts'};
/** Generate five sections from one accessible, ID-scoped template.
 * @example solverSections() // HTML transform, before client scripts run
 */
export const solverSections=()=>{
 const template=readFileSync(new URL('../site/solver-section.html',import.meta.url),'utf8');
 return `<div id="lab-workspace">${Object.entries(families).map(([family,title])=>`<section class="solver-family" id="${family}" data-family="${family}"><h2>${title}</h2>${template.replaceAll('{{family}}',family)}</section>`).join('')}</div>`;
};
