import init, { solve_geometry } from '../dist/geometry/gss_geometry.js';
self.onmessage = async ({ data }) => {
  try { await init(); self.postMessage(JSON.parse(solve_geometry(JSON.stringify(data)))); }
  catch (error) { self.postMessage({ status: 'error', message: error.message }); }
};
