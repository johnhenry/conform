import registration from './collections.gss';
import source from './collections.gss?raw';
const $ = selector => document.querySelector(selector);
const ribbon = $('.ribbon');
$('#source').textContent = source;
let serial = 4;
let removedField;
let badge;
const controller = selector => registration.controllers.find(controller => controller.root.matches(selector));
const card = () => {
  const element = document.createElement('article'); element.className = 'card';
  const number = document.createElement('span'); number.className = 'number'; number.textContent = `${String(++serial).padStart(2, '0')} / FIELD`;
  const title = document.createElement('strong'); title.textContent = 'Another perspective.';
  element.append(number, title, document.createElement('output'));
  return element;
};
const add = () => { if (ribbon.children.length < 8) ribbon.append(card()); };
const render = solution => {
  $('#status').dataset.error = 'false';
  $('#status').textContent = `${ribbon.children.length} cards · ${ribbon.getBoundingClientRect().width.toFixed(0)}px available · gap ${solution.boxes.gap.inline_size.toFixed(1)}px`;
  [...ribbon.children].forEach((element, index) => { element.querySelector('output').textContent = `${solution.boxes[`@cards/${index}`].inline_size.toFixed(1)}px`; });
  $('#violations').replaceChildren(...solution.violations.map(violation => {
    const item = document.createElement('li'); item.textContent = `${violation.constraint_id} · ${violation.strength} · ${violation.error.toFixed(1)}px relaxed`; return item;
  }));
  const inspection = controller('.ribbon')?.inspect();
  if (inspection) {
    $('#inspection').textContent = JSON.stringify({ outputs: inspection.outputs, groups: inspection.groups }, null, 2);
    $('#group-status').textContent = `generous group: ${inspection.groups.generous ? 'enabled' : 'disabled'} · ${inspection.constraints.length} expanded constraints`;
  }
};
ribbon.addEventListener('gss:layout', event => render(event.detail));
ribbon.addEventListener('gss:error', event => {
  $('#status').dataset.error = 'true';
  $('#status').textContent = `${event.detail.code}: ${event.detail.message}`;
  $('#inspection').textContent = JSON.stringify(event.detail, null, 2);
});
$('#width').addEventListener('input', event => { ribbon.style.width = `${event.target.value}px`; $('#width-value').value = `${event.target.value}px`; });
$('#add').addEventListener('click', add);
$('#remove').addEventListener('click', () => ribbon.lastElementChild?.remove());
$('#reorder').addEventListener('click', () => { if (ribbon.firstElementChild) ribbon.append(ribbon.firstElementChild); });
$('#clear').addEventListener('click', () => ribbon.replaceChildren());
$('#restore').addEventListener('click', () => { ribbon.replaceChildren(...Array.from({ length: 4 }, card)); ribbon.style.width = '1040px'; $('#width').value = '1040'; $('#width-value').value = '1040px'; });
$('#batch').addEventListener('click', () => controller('.ribbon').batch(() => { add(); add(); ribbon.firstElementChild?.remove(); }));
$('#generous').addEventListener('change', event => controller('.ribbon').setGroup('generous', event.target.checked));
$('#long-label').addEventListener('click', () => { const label = $('.measured'); label.textContent = label.textContent === 'Fieldnotes' ? 'A longer name for the collection' : 'Fieldnotes'; });
$('.pair-room').addEventListener('gss:error', event => { $('#zip-status').textContent = `${event.detail.code}: ${event.detail.message}`; });
$('.pair-room').addEventListener('gss:layout', () => { $('#zip-status').textContent = 'Three pairs. Every width follows its own label.'; });
$('#break-zip').addEventListener('click', () => {
  if (removedField) { $('.pair-row').append(removedField); removedField = undefined; $('#break-zip').textContent = 'Remove one field'; }
  else { removedField = $('.pair-value'); removedField.remove(); $('#break-zip').textContent = 'Restore field'; }
});
$('#toggle-badge').addEventListener('click', () => {
  if (badge) { $('.optional-room').append(badge); badge = undefined; $('#toggle-badge').textContent = 'Remove badge'; }
  else { badge = $('.badge'); badge.remove(); $('#toggle-badge').textContent = 'Restore badge'; }
});
globalThis.gssCollections = { registration, controller };
await registration.ready;
if (controller('.ribbon')?.lastSolution) render(controller('.ribbon').lastSolution);
