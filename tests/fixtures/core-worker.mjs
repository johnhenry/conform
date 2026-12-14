// Runs the pure core in a worker thread. Everything crosses the boundary as structured-clone data.
import {parentPort} from 'node:worker_threads';
import {createState,reduce,portableRules} from '../../model/core.mjs';
import {nonlinear} from '../../model/nonlinear.mjs';
import {alignLeft,rightOf} from '../../model/recipes.mjs';

const recipes={alignLeft:m=>alignLeft(['a','b'].map(m.object)),spaced:m=>rightOf(m.object('b'),m.object('a'),{gap:24})};
parentPort.on('message',({id,call,args,solver,recipe})=>{
 const options=solver?{solver:nonlinear()}:undefined;
 let result;
 if(call==='createState')result=createState(args[0],options);
 else if(call==='portableRules')result=portableRules(args[0],recipes[recipe],options);
 else result=reduce(args[0],args[1],{...options,...args[2]});
 parentPort.postMessage({id,result});
});
