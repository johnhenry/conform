const number = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e7;
const requireValue = (condition, message) => { if (!condition) throw new Error(message); };
const same = (a,b,tolerance=1e-5) => number(a) && number(b) && Math.abs(a-b)<=tolerance;
const point = p => p && number(p.x) && number(p.y);
const unique = items => new Set(items.map(p=>p.id)).size===items.length;

/** Validate an accepted engine result and convert it to CSS pixel geometry.
 * @example const scene = toScene('packing', model, result);
 */
export const toScene = (family, model, result) => {
  requireValue(result && ['optimal','feasible',...(family==='physics'?['simulated']:[])].includes(result.status),'Unaccepted result status');
  let nodes=[],lines=[],width=600,height=400;
  if(family==='packing'){
    const ps=result.placements;
    requireValue(Array.isArray(ps)&&Array.isArray(model.items)&&ps.length===model.items.length&&unique(ps),'Packing membership mismatch');
    requireValue(number(model.width)&&number(model.height)&&number(model.gap)&&model.gap>=0,'Invalid packing bounds');
    width=model.width;height=model.height;
    for(const p of ps){const item=model.items.find(i=>i.id===p.id);requireValue(item&&same(p.width,item.width)&&same(p.height,item.height)&&point(p)&&p.x>=0&&p.y>=0&&p.x+p.width<=width+1e-6&&p.y+p.height<=height+1e-6,'Packing bounds or dimensions changed');}
    for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++){const a=ps[i],b=ps[j],g=model.gap;requireValue(a.x+a.width+g<=b.x+1e-6||b.x+b.width+g<=a.x+1e-6||a.y+a.height+g<=b.y+1e-6||b.y+b.height+g<=a.y+1e-6,'Packing overlaps');}
    nodes=ps.map(p=>({...p,label:p.id,angle:0}));
  }else if(family==='diagram'){
    const g=result.graph;requireValue(g&&Array.isArray(g.children)&&Array.isArray(g.edges)&&g.children.length===model.nodes.length&&g.edges.length===model.edges.length&&unique(g.children)&&unique(g.edges),'Graph membership mismatch');
    width=g.width;height=g.height;
    for(const n of g.children){const input=model.nodes.find(p=>p.id===n.id);requireValue(input&&same(n.width,input.width)&&same(n.height,input.height)&&point(n)&&n.x>=0&&n.y>=0&&n.x+n.width<=width+1e-5&&n.y+n.height<=height+1e-5,'Invalid graph node');}
    for(const edge of g.edges){const input=model.edges.find(e=>e.id===edge.id);requireValue(input&&edge.sources?.length===1&&edge.targets?.length===1&&edge.sources[0]===input.source&&edge.targets[0]===input.target&&Array.isArray(edge.sections)&&edge.sections.length>0,'Missing graph route or changed endpoint');for(const s of edge.sections){const ps=[s.startPoint,...s.bendPoints??[],s.endPoint];requireValue(ps.length<=1000&&ps.every(p=>point(p)&&p.x>=-1e-5&&p.y>=-1e-5&&p.x<=width+1e-5&&p.y<=height+1e-5),'Invalid route coordinates');for(let i=1;i<ps.length;i++)requireValue(same(ps[i-1].x,ps[i].x)||same(ps[i-1].y,ps[i].y),'Nonorthogonal route');lines.push(ps);}}
    nodes=g.children.map(n=>({...n,label:n.id,angle:0}));
  }else if(family==='quadratic'){
    const values=result.values;requireValue(Array.isArray(values)&&values.length===model.variables&&values.every(number),'Quadratic dimension or finite-value mismatch');
    for(const c of model.constraints){requireValue(c.coefficients.length===values.length,'Invalid quadratic coefficients');const residual=c.coefficients.reduce((s,a,i)=>s+a*values[i],0)-c.bound;requireValue(Number.isFinite(residual)&&(c.equality?Math.abs(residual):residual)<=1e-5,'Quadratic constraint violated');}
    // Signed values are displayed on either side of a shared zero axis.
    const extent=Math.max(1,...values.map(Math.abs));width=2*extent+80;height=values.length*65+30;
    nodes=values.map((v,i)=>({id:`value${i}`,label:`${i}: ${v.toFixed(2)}`,x:extent+40+Math.min(0,v),y:15+i*65,width:Math.max(Math.abs(v),0.01),height:45,angle:0}));
    lines=[[{x:extent+40,y:0},{x:extent+40,y:height}]];
  }else if(family==='nonlinear'){
    const ps=result.points;requireValue(Array.isArray(ps)&&ps.length===model.points.length&&ps.every(point),'Nonlinear point mismatch');
    ps.forEach((p,i)=>{const original=model.points[i];requireValue(p.x>=original.min[0]&&p.x<=original.max[0]&&p.y>=original.min[1]&&p.y<=original.max[1]&&(!original.fixed||(same(p.x,original.x)&&same(p.y,original.y))),'Nonlinear bounds or fixed point violated');});
    for(const d of model.distances)requireValue(Math.abs(Math.hypot(ps[d.a].x-ps[d.b].x,ps[d.a].y-ps[d.b].y)-d.length)<=model.tolerance+1e-8,'Distance tolerance violated');
    for(const a of model.angles){const p=ps[a.a],v=ps[a.vertex],q=ps[a.b];requireValue(Math.hypot(p.x-v.x,p.y-v.y)>1e-8&&Math.hypot(q.x-v.x,q.y-v.y)>1e-8,'Undefined angle');const t=Math.atan2(q.y-v.y,q.x-v.x)-Math.atan2(p.y-v.y,p.x-v.x)-a.radians;requireValue(Math.abs(Math.atan2(Math.sin(t),Math.cos(t)))<=model.tolerance+1e-8,'Angle tolerance violated');}
    const pixels=ps.map(p=>({x:p.x*30,y:-p.y*30}));const minX=Math.min(...pixels.map(p=>p.x))-25,minY=Math.min(...pixels.map(p=>p.y))-25;
    nodes=pixels.map((p,i)=>({id:`point${i}`,label:String(i),x:p.x-minX-10,y:p.y-minY-10,width:20,height:20,angle:0}));
    lines=model.distances.map(d=>[d.a,d.b].map(i=>({x:pixels[i].x-minX,y:pixels[i].y-minY})));
    width=Math.max(...nodes.map(n=>n.x+40));height=Math.max(...nodes.map(n=>n.y+40));
  }else if(family==='physics'){
    requireValue(Array.isArray(result.bodies)&&result.bodies.length===model.bodies.length&&unique(result.bodies),'Physics membership mismatch');
    requireValue(same(result.seconds,model.steps*model.dt),'Simulation duration mismatch');
    nodes=result.bodies.map(b=>{const original=model.bodies.find(p=>p.id===b.id);requireValue(original&&point(b)&&point(b.velocity)&&number(b.angle)&&same(b.width,original.width)&&same(b.height,original.height)&&b.fixed===original.fixed,'Invalid simulation body');if(b.fixed)requireValue(same(b.x,original.x)&&same(b.y,original.y)&&same(b.angle,0),'Fixed body moved');return {id:b.id,label:b.id,x:300+b.x*35-b.width*17.5,y:350-b.y*35-b.height*17.5,width:b.width*35,height:b.height*35,angle:-b.angle};});
  }else throw new Error('Unsupported scene family');
  requireValue(nodes.length>0&&nodes.length<=32,'The interactive scene supports 1–32 objects');
  requireValue(number(width)&&number(height)&&width>0&&height>0&&width<=20000&&height<=20000,'Scene extent exceeds the interactive limit');
  requireValue(nodes.every(n=>point(n)&&number(n.width)&&number(n.height)&&n.width>0&&n.height>0&&number(n.angle)),'Invalid scene geometry');
  return {family,width,height,nodes,lines};
};
