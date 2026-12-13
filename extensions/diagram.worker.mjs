import ELK from 'elkjs/lib/elk.bundled.js';
self.onmessage = async ({ data }) => {
  try {
    const { nodes, edges, direction = 'RIGHT' } = data;
    if (!Array.isArray(nodes) || !nodes.length || nodes.length > 200 || !Array.isArray(edges) || edges.length > 500 || !['RIGHT','LEFT','UP','DOWN'].includes(direction)) throw new TypeError('Invalid graph size or direction');
    const ids = new Set();
    for (const n of nodes) {
      if (typeof n.id !== 'string' || !n.id || n.id === '__constrain_graph_root__' || ids.has(n.id) || ![n.width,n.height].every(v => Number.isFinite(v) && v > 0 && v <= 10000)) throw new TypeError('Invalid node or duplicate ID');
      ids.add(n.id);
    }
    const edgeIds = new Set();
    for (const e of edges) {
      if (typeof e.id !== 'string' || !e.id || e.id === '__constrain_graph_root__' || ids.has(e.id) || edgeIds.has(e.id) || !ids.has(e.source) || !ids.has(e.target)) throw new TypeError('Invalid edge ID or endpoint');
      edgeIds.add(e.id);
    }
    const graph = await new ELK().layout({ id: '__constrain_graph_root__', layoutOptions: { 'elk.algorithm':'layered', 'elk.direction':direction, 'elk.edgeRouting':'ORTHOGONAL' }, children:nodes.map(({id,width,height})=>({id,width,height})), edges:edges.map(({id,source,target})=>({id,sources:[source],targets:[target]})) });
    self.postMessage({status:'feasible', graph, message:'ELK layered placement and orthogonal routes; no global readability optimum claimed'});
  } catch(error) { self.postMessage({ status:error instanceof TypeError ? 'invalid-model':'error', message:error.message }); }
};
