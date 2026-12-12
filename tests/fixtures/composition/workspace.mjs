import './workspace.css';
import initialRegistration, { program as initialProgram } from './workspace.gss';
import originalSource from './workspace.gss?raw';
import { compile, register } from '../../../investigations/retired-api/browser/index.mjs';

const $ = selector => document.querySelector(selector);
const root = $('.workspace');
let registration = initialRegistration;
let program = initialProgram;
let enabled = true;
let busy = false;
const displaySource = source => { $('#source').textContent = source.split('/* A direct dimension')[0].trim(); };
displaySource(originalSource);

/** Show only values returned by the solver; CSS owns all placement.
 * @example render(controller.lastSolution);
 */
const render = solution => {
  if (!solution || !enabled) return;
  $('#status').textContent = `Constraints active · ${root.getBoundingClientRect().width.toFixed(0)}px available · CSS Grid places all three columns`;
  $('#sidebar-width').textContent = `${solution.boxes.sidebar.inline_size.toFixed(0)}px`;
  $('#inspector-width').textContent = `${solution.boxes.inspector.inline_size.toFixed(0)}px`;
  $('#violations').replaceChildren(...solution.violations.map(violation => {
    const item = document.createElement('li');
    item.textContent = `${violation.constraint_id} · ${violation.strength} · ${violation.error.toFixed(0)}px relaxed`;
    return item;
  }));
  if (!solution.violations.length) $('#violations').textContent = 'Both panel preferences fit. No compromise needed.';
};
const inactive = () => {
  $('#status').textContent = enabled ? 'Below 720px · GSS released its outputs · CSS container query owns the single-column layout' : 'Native CSS only · solver outputs released';
  $('#sidebar-width').textContent = 'CSS'; $('#inspector-width').textContent = 'CSS';
  $('#violations').textContent = enabled ? 'Inactive: there are no solver preferences to relax.' : 'Paused: the CSS fallback track widths are in use.';
};
root.addEventListener('gss:layout', event => render(event.detail));
root.addEventListener('gss:activation', event => { if (!event.detail.active) inactive(); });
root.addEventListener('gss:error', event => { $('#status').textContent = `${event.detail.code}: ${event.detail.message}`; });
$('.measurement').addEventListener('gss:layout', event => {
  const { label, button } = event.detail.boxes;
  $('#measurement-status').textContent = `Read label: ${label.inline_size.toFixed(1)}px → write button: ${button.inline_size.toFixed(1)}px. The label has no engine-owned styles.`;
});
$('#width').addEventListener('input', event => {
  $('.workspace-shell').style.width = `${event.target.value}px`;
  $('#width-value').value = `${event.target.value}px`;
});
$('#change-label').addEventListener('click', () => {
  const label = $('.measured-label');
  label.textContent = label.textContent === 'Explore the collection' ? 'An everyday adventure' : 'Explore the collection';
});
const setBusy = value => {
  busy = value; $('#toggle').disabled = value; $('#priority').disabled = value;
};
const settle = async () => {
  await registration.ready;
  const controller = registration.controllers.find(controller => controller.root === root);
  if (controller?.lastSolution) render(controller.lastSolution);
  else if (!controller?.active) inactive();
};
$('#priority').addEventListener('change', async event => {
  if (busy) return;
  setBusy(true);
  try {
    const source = event.target.value === 'sidebar'
      ? originalSource.replace('240px !medium', '240px !strong').replace('280px !strong', '280px !medium')
      : originalSource;
    const next = await compile(source);
    registration(); program = next;
    if (enabled) { registration = register(program, { css: false }); await settle(); }
    displaySource(source);
  } catch (error) { $('#status').textContent = error.message; }
  finally { setBusy(false); }
});
$('#toggle').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  try {
    enabled = !enabled;
    if (enabled) { registration = register(program, { css: false }); await settle(); }
    else { registration(); inactive(); $('#measurement-status').textContent = 'Paused: original button and label styles restored.'; }
    $('#toggle').textContent = enabled ? 'Use native CSS only' : 'Enable constraints';
  } finally { setBusy(false); }
});
globalThis.gssWorkspace = { get registration() { return registration; }, get program() { return program; } };
await settle();
