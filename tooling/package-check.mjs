import { access } from 'node:fs/promises';
const files=['THIRD_PARTY_NOTICES.md','model/index.mjs','model/index.d.mts','dist/geometry/constrain_geometry.js','dist/geometry/constrain_geometry_bg.wasm','extensions/index.mjs'];
for(const file of files){try{await access(new URL(`../${file}`,import.meta.url));}catch{throw new Error(`Missing ${file}. Run npm run build and npm run build:extensions in the source checkout before packing.`);}}
