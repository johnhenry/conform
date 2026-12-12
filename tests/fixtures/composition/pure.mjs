import demoSource from './pure.mjs?raw';
import initialRegistration from './pure.gss';
import gssSource from './pure.gss?raw';
import cssSource from './pure-native.css?raw';
import sharedSource from './pure-common.css?raw';
import metrics from '../../../dist/metrics.json';
import { compile, register } from '../../../investigations/retired-api/browser/index.mjs';

const $ = selector => document.querySelector(selector);
const examples = [...document.querySelectorAll('.example')];
let registration = initialRegistration;
let revision = 0;
let pending = false;
const sectionSource = (source, name) => source.split(`/* example: ${name} */`)[1].split('/* example:')[0].trim();
const showSources = source => examples.forEach(example => {
  example.querySelector('.css-source').textContent = sectionSource(cssSource, example.dataset.example);
  example.querySelector('.gss-source').textContent = sectionSource(source, example.dataset.example);
});
const markup = examples.map(example => {
  const root = example.querySelector('.css');
  const copy = root.cloneNode(true);
  copy.classList.remove('css');
  return `<!-- ${example.dataset.example}: both sides share this structure -->\n${copy.outerHTML}`;
}).join('\n\n');
$('#shared-css').textContent = sharedSource;
$('#policy-glue').textContent = demoSource.slice(demoSource.lastIndexOf('const updatePolicy = '), demoSource.indexOf("\n$('#priority').addEventListener"));
$('#shared-markup').textContent = markup;
$('#payload').textContent = `Current Wasm artifact: ${(metrics.wasmBytes / 1000).toFixed(1)} kB raw / ${(metrics.wasmGzipBytes / 1000).toFixed(1)} kB gzip, plus JavaScript runtime and glue. The CSS side needs none of those dependencies.`;
showSources(gssSource);

/** Read geometry for comparison only; never allocate CSS-side dimensions.
 * @example const boxes = geometry(document.querySelector('.css.image'));
 */
const geometry = root => {
  const origin = root.getBoundingClientRect();
  return [...root.children].map(child => {
    const box = child.getBoundingClientRect();
    return [box.left - origin.left, box.top - origin.top, box.width, box.height];
  });
};
const compare = () => {
  pending = false;
  for (const example of examples) {
    const left = example.querySelector('.css'), right = example.querySelector('.gss');
    const output = example.querySelector('.match');
    const controller = registration.controllers.find(controller => controller.root === right);
    if (controller?.lastDiagnostic) {
      output.dataset.match = 'false'; output.textContent = `${controller.lastDiagnostic.code}: ${controller.lastDiagnostic.message}`; continue;
    }
    if (!controller?.lastSolution) { output.dataset.match = 'pending'; output.textContent = 'Waiting for GSS to settle…'; continue; }
    const a = geometry(left), b = geometry(right);
    const delta = a.length === b.length ? Math.max(0, ...a.flatMap((box, i) => box.map((value, j) => Math.abs(value - b[i][j])))) : Infinity;
    output.dataset.match = String(delta < 0.1);
    output.textContent = delta < 0.1 ? `Match · largest position/size difference ${delta.toFixed(3)}px` : `Settling or mismatch · largest difference ${delta.toFixed(3)}px`;
  }
};
const scheduleCompare = () => { if (!pending) { pending = true; requestAnimationFrame(compare); } };
const observer = new ResizeObserver(scheduleCompare);
examples.forEach(example => {
  for (const root of example.querySelectorAll('.canvas')) observer.observe(root);
  example.querySelector('input[type=range]').addEventListener('input', event => {
    const width = event.target.value;
    example.querySelector('.controls output').value = `${width}px`;
    // This changes the shared demo viewport, not any child's allocated width.
    example.querySelectorAll('.canvas').forEach(root => { root.style.width = `${width}px`; });
    scheduleCompare();
  });
});
document.addEventListener('gss:layout', scheduleCompare);
document.addEventListener('gss:error', scheduleCompare);
$('.copy-toggle').addEventListener('click', () => {
  const caption = $('.css.image figcaption');
  const text = caption.textContent.length > 50 ? 'A little room for the unexpected.' : 'A little room for the unexpected. A new path, a longer conversation, and enough space to let the browser wrap the words naturally.';
  document.querySelectorAll('.image figcaption').forEach(el => { el.textContent = text; });
  scheduleCompare();
});
const updateNavigation = add => {
  const count = $('.css.navigation').children.length;
  if ((add && count >= 6) || (!add && count <= 1)) return;
  document.querySelectorAll('.navigation').forEach(root => {
    if (add) { const button = document.createElement('button'); button.textContent = `Page ${count + 1}`; root.append(button); }
    else root.lastElementChild.remove();
  });
  scheduleCompare();
};
$('#add-item').addEventListener('click', () => updateNavigation(true));
$('#remove-item').addEventListener('click', () => updateNavigation(false));
const updatePolicy = async () => {
  const current = ++revision;
  const example = $('[data-example=panels]');
  example.dataset.priority = $('#priority').value;
  example.dataset.equal = String($('#equal').checked);
  $('#priority').disabled = true; $('#equal').disabled = true;
  let source = gssSource;
  if ($('#priority').value === 'nav') source = source.replaceAll('!strong', '!temporary').replaceAll('!medium', '!strong').replaceAll('!temporary', '!medium');
  if ($('#equal').checked) source = source.replace('/* optional equality */', 'nav.width == inspector.width;');
  try {
    const program = await compile(source);
    if (current !== revision) return;
    registration(); registration = register(program, { css: false });
    showSources(source);
    await registration.ready; scheduleCompare();
  } catch (error) { example.querySelector('.match').textContent = error.message; example.querySelector('.match').dataset.match = 'false'; }
  finally { if (current === revision) { $('#priority').disabled = false; $('#equal').disabled = false; } }
};
$('#priority').addEventListener('change', updatePolicy);
$('#equal').addEventListener('change', updatePolicy);
globalThis.gssPure = { get registration() { return registration; }, geometry, compare };
await registration.ready;
compare();
