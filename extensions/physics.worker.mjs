import RAPIER from '@dimforge/rapier2d-compat';
const vector = v => v && [v.x,v.y].every(n => Number.isFinite(n) && Math.abs(n) <= 10000);
self.onmessage = async ({ data }) => {
  let world;
  try {
    const { bodies, gravity, steps, dt, record = false } = data;
    if(typeof record!=='boolean')throw new TypeError('record must be boolean');
    if (!Array.isArray(bodies) || !bodies.length || bodies.length > 100 || !vector(gravity) || !Number.isInteger(steps) || steps < 1 || steps > 3600 || !Number.isFinite(dt) || dt <= 0 || dt > 1/30) throw new TypeError('Invalid bounded simulation');
    const ids=new Set();
    for (const b of bodies) {
      if (typeof b.id !== 'string' || !b.id || ids.has(b.id) || typeof b.fixed !== 'boolean' || !vector(b) || ![b.width,b.height].every(v=>Number.isFinite(v)&&v>0&&v<=1000) || (b.velocity && !vector(b.velocity)) || (b.impulse && !vector(b.impulse)) || (b.force && !vector(b.force))) throw new TypeError('Invalid body');
      ids.add(b.id);
    }
    await RAPIER.init(); world = new RAPIER.World(gravity); world.timestep = dt;
    const handles=bodies.map(b=>{
      const body=world.createRigidBody((b.fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(b.x,b.y));
      world.createCollider(RAPIER.ColliderDesc.cuboid(b.width/2,b.height/2),body);
      if(b.velocity)body.setLinvel(b.velocity,true);
      if(b.impulse)body.applyImpulse(b.impulse,true);
      if(b.force)body.addForce(b.force,true);
      return body;
    });
    const snapshot=()=>handles.map((b,i)=>({id:bodies[i].id,...b.translation(),angle:b.rotation(),velocity:b.linvel(),width:bodies[i].width,height:bodies[i].height,fixed:bodies[i].fixed}));
    const frames=[],stride=Math.ceil(steps/240);
    if(record)frames.push({step:0,seconds:0,bodies:snapshot()});
    for(let i=1;i<=steps;i++){world.step();if(record&&(i%stride===0||i===steps))frames.push({step:i,seconds:i*dt,bodies:snapshot()});}
    const output=snapshot();
    if(output.some(b=>![b.x,b.y,b.angle,b.velocity.x,b.velocity.y].every(Number.isFinite)))throw new Error('Non-finite simulation result');
    self.postMessage({status:'simulated',bodies:output,seconds:steps*dt,...(record?{frames}:{}),message:'Fixed-step simulation snapshot; contacts use numerical tolerances, not exact layout constraints'});
  } catch(error) {self.postMessage({status:error instanceof TypeError?'invalid-model':'error',message:error.message});}
  finally {world?.free();}
};
