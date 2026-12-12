/** Solve the three-panel piecewise-linear objective by enumerating its vertices.
 * This deliberately supports three panels, not an arbitrary LP language.
 * @example solvePanels({total:600,min:[80,80,80],ratio:[2,1,1],previous:[300,150,150],selected:0,target:400});
 */
export const objective = (widths,model) => [
  model.selected==null?0:Math.abs(widths[model.selected]-model.target),
  Math.abs(widths[0]/model.ratio[0]-widths[1]/model.ratio[1])+Math.abs(widths[1]/model.ratio[1]-widths[2]/model.ratio[2]),
  widths.reduce((sum,width,i)=>sum+[4,2,1][i]*Math.abs(width-model.previous[i]),0),
];
export const compare = (a,b) => {
  for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>1e-6)return a[i]-b[i];
  return 0;
};
export const solvePanels = model => {
  const {total,min,ratio,previous,selected,target}=model;
  if(total<min.reduce((a,b)=>a+b,0)-1e-7)throw Object.assign(new Error('Minimum widths exceed available space'),{code:'infeasible'});
  // Substitute c = total - a - b. Include bounds and all objective kink lines.
  const coordinate=(index,value)=>index===0?[1,0,value]:index===1?[0,1,value]:[1,1,total-value];
  const lines=min.map((value,index)=>coordinate(index,value));
  lines.push([1/ratio[0],-1/ratio[1],0],[1/ratio[2],1/ratio[1]+1/ratio[2],total/ratio[2]]);
  previous.forEach((value,index)=>lines.push(coordinate(index,value)));
  if(selected!=null)lines.push(coordinate(selected,target));
  let best,cost;
  for(let i=0;i<lines.length;i++)for(let j=i+1;j<lines.length;j++){
    const [a,b,c]=lines[i],[d,e,f]=lines[j],det=a*e-b*d;
    if(Math.abs(det)<1e-12)continue;
    const x=(c*e-b*f)/det,y=(a*f-c*d)/det,widths=[x,y,total-x-y];
    if(widths.some((value,index)=>value<min[index]-1e-7))continue;
    const candidate=objective(widths,model);
    if(!best||compare(candidate,cost)<0){best=widths;cost=candidate;}
  }
  if(!best)throw new Error('No feasible vertex found');
  return best;
};
