import {createScalarModel} from './scalars.mjs';
import {finite} from './expressions.mjs';
import {problem} from './outcome.mjs';
const channels=['lightness','chroma','hue','alpha'];
/** The range the model enforces for each channel. Hue is absent on purpose: it wraps, so every number is a hue. Command descriptions read these, so they cannot drift from the model. */
export const PALETTE_RANGES=Object.freeze({lightness:Object.freeze({min:0,max:1}),chroma:Object.freeze({min:0}),alpha:Object.freeze({min:0,max:1})});
const multiply=(matrix,vector)=>matrix.map(row=>row.reduce((sum,n,i)=>sum+n*vector[i],0));
// D65 OKLab → XYZ → linear sRGB matrices from CSS Color 4, section 19.
const linearRGB=({lightness,chroma,hue})=>{
 const radians=hue*Math.PI/180,lab=[lightness,chroma*Math.cos(radians),chroma*Math.sin(radians)];
 const lms=multiply([[1,.3963377773761749,.2158037573099136],[1,-.1055613458156586,-.0638541728258133],[1,-.0894841775298119,-1.2914855480194092]],lab).map(n=>n**3);
 const xyz=multiply([[1.2268798758459243,-.5578149944602171,.2813910456659647],[-.0405757452148008,1.112286803280317,-.0717110580655164],[-.0763729366746601,-.4214933324022432,1.5869240198367816]],lms);
 return multiply([[12831/3959,-329/214,-1974/3959],[-851781/878810,1648619/878810,36519/878810],[705/12673,-2585/12673,705/667]],xyz);
};
/** Create persistent OKLCH relationships with explicit output gamut policy.
 * @example const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210}}});
 * palette.add(equal(palette.color('accent').hue,palette.color('brand').hue.plus(180)));
 */
export const createPalette=options=>makePalette(options);
const makePalette=({colors,gamut='srgb',history},saved,sequence)=>{
 if(!['srgb','css'].includes(gamut))throw new TypeError('Use gamut: srgb or css');
 if(!colors||Object.getPrototypeOf(colors)!==Object.prototype||!Object.keys(colors).length)throw new TypeError('Provide named OKLCH colors');
 const originals=new Map(Object.entries(colors)),references=new Map(),values={},bounds={};
 if(new Set(originals.values()).size!==originals.size)throw new TypeError('Register each original color only once');
 for(const [name,color]of originals){
  if(!color||Object.keys(color).some(key=>!channels.includes(key)))throw new TypeError('Use lightness, chroma, hue, and optional alpha');
  values[name]={lightness:finite(color.lightness),chroma:finite(color.chroma),hue:finite(color.hue),alpha:finite(color.alpha??1)};
  if(Object.entries(PALETTE_RANGES).some(([channel,{min,max=Infinity}])=>{const n=channel==='alpha'?color.alpha??1:color[channel];return n<min||n>max;}))throw new TypeError('Invalid OKLCH channels');
  for(const [channel,range] of Object.entries(PALETTE_RANGES))bounds[`${name}.${channel}`]={...range};
 }
 const model=createScalarModel({values,bounds,history},candidate=>{
  if(gamut==='srgb')for(const [name,color]of Object.entries(candidate))if(linearRGB(color).some(n=>n< -1e-7||n>1+1e-7))throw Object.assign(new Error(`${name} is outside sRGB. The previous palette is retained; reduce chroma or change the relationship.`),{code:'domain'});
 },target=>color(target),{saved,gamut,sequence,from:createPalette.from});
 const resolve=target=>{if(typeof target==='string'&&originals.has(target))return target;for(const [name,original]of originals)if(target===original||target===references.get(name))return name;throw problem('unknown-target','Unknown color reference');};
 for(const name of originals.keys())references.set(name,model.refs[name]);
 const color=target=>references.get(resolve(target));
 Object.defineProperties(model,{
  color:{value:color,enumerable:true},
  css:{value:target=>{const c=model.values[resolve(target)],h=((c.hue%360)+360)%360;return `oklch(${c.lightness} ${c.chroma} ${h} / ${c.alpha})`;},enumerable:true},
  gamut:{value:gamut,enumerable:true},
 });
 return model;
};
createPalette.from=(saved,{history,sequence}={})=>{
 if(saved?.version!==1||saved.kind!=='palette'||!saved.gamut)throw new TypeError('Invalid palette snapshot');
 return makePalette({colors:saved.values,gamut:saved.gamut,history},saved,sequence);
};
