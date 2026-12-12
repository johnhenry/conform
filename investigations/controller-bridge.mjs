/** Apply an accepted result to a GSS controller in one input transaction.
 * The caller supplies its CURRENT revision, not the result's revision.
 * @example commitInputs(controller, result, { revision, map: r => ({ targetX: r.placements[0].x }) });
 */
export const commitInputs = (controller, result, { revision, map, allowSimulation = false }) => {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError('A current revision is required');
  if (!result || result.revision !== revision || !['optimal', 'feasible', ...(allowSimulation ? ['simulated'] : [])].includes(result.status)) return false;
  const inputs = map(result);
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs) || Object.values(inputs).some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new TypeError('Mapped inputs must be finite numbers');
  controller.setInputs(inputs);
  return true;
};
