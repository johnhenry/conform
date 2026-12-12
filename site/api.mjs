import {complementary} from '../model/recipes.mjs';
import {createLayout,createModel,createPalette,distribute,share,equal,sum} from '../model/index.mjs';
const $=selector=>document.querySelector(selector);
const ids=['left','center','right'];let panels,axis='width';
const initial=()=>{panels=createLayout({bounds:{width:10000,height:10000},inset:0,minSize:1,objects:Object.fromEntries(ids.map((id,i)=>[id,{x:0,y:0,width:i?150:300,height:i?150:300}]))});panels.add(distribute(ids.map(id=>panels.object(id)[axis]),{total:600,min:80,ratio:[2,1,1]}));};
const showPanels=result=>{
 const rule=panels.snapshot.rules[0],sizes=Object.fromEntries(ids.map(id=>[id,panels.values[id][axis]])),total=Object.values(sizes).reduce((a,b)=>a+b,0);
 $('#panels').style.cssText=`display:flex;flex-direction:${axis==='width'?'row':'column'};width:${axis==='width'?total:280}px;height:${axis==='height'?total:160}px;min-height:0`;
 $('#total').value=rule.total.constant;$('#ratio').value=rule.ratio.join(',');$('#requested-width').max=total;$('#requested-label').textContent=`${$('#requested-width').value}px`;
 for(const [id,size]of Object.entries(sizes)){const el=$(`[data-panel="${id}"]`);el.style.width=axis==='width'?`${size}px`:'100%';el.style.height=axis==='height'?`${size}px`:'100%';el.querySelector('strong').textContent=`${Math.round(size)}px`;}
 $('#panel-undo').disabled=!panels.canUndo;$('#panel-status').dataset.error=String(!result.ok);$('#panel-status').textContent=result.ok?`Accepted · ${Object.values(sizes).map(n=>n.toFixed(1)).join(' + ')} = ${total.toFixed(1)}px`:result.message+' · accepted sizes retained';
 $('#allocation-code').textContent=`const [a, b, c] = ["left", "center", "right"].map(id => layout.object(id));\nconst group = layout.add(distribute([a.${axis}, b.${axis}, c.${axis}], {\n  total: ${rule.total.constant}, min: 80, ratio: [${rule.ratio.join(', ')}],\n}));\n\n// Change one preferred size, preserving the required sum:\nlayout.edit(a.${axis}, 400);\n// Replace the whole group atomically with layout.replace(group.handle, …).`;
};
const configure=total=>showPanels(panels.replace(panels.snapshot.rules[0].id,distribute(ids.map(id=>panels.object(id)[axis]),{total,min:80,ratio:$('#ratio').value.split(',').map(Number)})));
initial();showPanels({ok:true});
$('#axis').onchange=()=>{axis=$('#axis').value;initial();showPanels({ok:true});};
$('#allocate').onclick=()=>configure(Number($('#total').value));
$('#requested-width').oninput=()=>{$('#requested-label').textContent=`${$('#requested-width').value}px`;};
$('#request-width').onclick=()=>showPanels(panels.edit(panels.object($('#selected-panel').value)[axis],Number($('#requested-width').value)));
$('#panel-undo').onclick=()=>showPanels(panels.undo());$('#impossible').onclick=()=>configure(200);
const scalar=createModel({values:{left:300,right:300},bounds:{left:{min:80},right:{min:80}}});
scalar.add(equal(sum([scalar.variable('left'),scalar.variable('right')]),600));
$('#run-affine').onclick=()=>{const result=scalar.edit('left',400);$('#affine-status').textContent=JSON.stringify(result);};
const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210},muted:{lightness:.65,chroma:.03,hue:30}}});
const brand=palette.color('brand'),accent=palette.color('accent'),muted=palette.color('muted');
palette.add(share([brand.lightness,accent.lightness,muted.lightness]),share([brand.chroma,accent.chroma]),complementary(accent,brand),share([brand.hue,muted.hue]));
const paintPalette=result=>{
 for(const id of ['brand','accent','muted']){$(`[data-swatch="${id}"]`).style.background=palette.css(id);$(`[data-color-value="${id}"]`).textContent=palette.css(id);}
 $('#color-status').textContent=result.ok?'Accepted: shared lightness and complementary hue offset.':`${result.reason}: ${result.message}`;
 $('#color-undo').disabled=!palette.canUndo;
};
$('#color-apply').onclick=()=>paintPalette(palette.edit(brand,{hue:Number($('#color-hue').value),chroma:Number($('#color-chroma').value)}));
$('#color-invalid').onclick=()=>paintPalette(palette.add(equal(brand.chroma,.5)));
$('#color-undo').onclick=()=>paintPalette(palette.undo());paintPalette({ok:true});
globalThis.apiDemo={get layout(){return panels;},get axis(){return axis;},scalar,palette};
