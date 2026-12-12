import flowRegistration from './lab.gss';
import initialRegistration, { program as initialProgram } from './studio.gss';
import initialSource from './studio.gss?raw';
import { compile, register, mount } from '../../../investigations/retired-api/browser/index.mjs';
import '../../../investigations/retired-api/browser/auto.mjs';
import { LayoutEngine } from '../../../dist/wasm/gss_layout.js';

const $ = (selector) => document.querySelector(selector);
const stage = $('.studio');
const notes = $('.studio-notes');
const editor = $('#source');
const state = $('#lab-state');
let studio = initialRegistration;
let activeProgram = initialProgram;
let activeSource = initialSource;
let running = true;
let duplicate;
let inlineStyle = $('#inline-source');
let thirds = false;
let sourceRevision = 0;
editor.value = initialSource;

const diagnosticOf = (error) => {
  if (error.diagnostic) return error.diagnostic;
  try { return JSON.parse(String(error)); }
  catch { return { code: 'DEMO_ERROR', message: error.message ?? String(error), span: { line: 1, column: 1 } }; }
};
const displayDiagnostic = (diagnostic) => {
  state.dataset.state = 'error';
  state.textContent = `${diagnostic.code} · holding the last stable layout`;
  $('#diagnostic').textContent = `${diagnostic.code} at ${diagnostic.span?.line ?? 1}:${diagnostic.span?.column ?? 1}\n${diagnostic.message}`;
};
const render = (solution) => {
  if (!running) return;
  state.dataset.state = 'ready';
  state.textContent = `${solution.violations.length} relaxed preferences · ${stage.getBoundingClientRect().width.toFixed(0)}px available`;
  $('#diagnostic').textContent = 'No active diagnostic.';
  $('#geometry').replaceChildren(...Object.entries(solution.boxes).map(([name, box]) => {
    const row = document.createElement('tr');
    for (const value of [name, box.inline_start, box.block_start, box.inline_size, box.block_size]) {
      const cell = document.createElement('td');
      cell.textContent = typeof value === 'number' ? value.toFixed(1) : value;
      row.append(cell);
    }
    return row;
  }));
  $('#violations').replaceChildren(...solution.violations.map((violation) => {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = `${violation.strength.toUpperCase()} · ${violation.error.toFixed(1)}px away`;
    const source = document.createElement('code');
    source.textContent = activeSource.split('\n')[violation.span.line - 1]?.trim() ?? violation.constraint_id;
    item.append(label, source);
    return item;
  }));
  if (!solution.violations.length) $('#violations').textContent = 'Every preference is satisfied.';
  $('#solution-json').textContent = JSON.stringify(solution, null, 2);
};
stage.addEventListener('gss:layout', (event) => render(event.detail));
stage.addEventListener('gss:error', (event) => displayDiagnostic(event.detail));
$('.inline-stage').addEventListener('gss:layout', (event) => {
  $('#inline-status').textContent = `Rust compiled inline source · ${event.detail.boxes.box.inline_size.toFixed(1)}px wide`;
});

$('#canvas-width').addEventListener('input', (event) => {
  stage.style.width = `${event.target.value}px`;
  $('#canvas-width-value').value = `${event.target.value}px`;
});
$('#font-size').addEventListener('input', (event) => {
  stage.style.fontSize = `${event.target.value}px`;
  $('#font-size-value').value = `${event.target.value}px`;
});
$('#show-bounds').addEventListener('change', (event) => stage.classList.toggle('show-bounds', event.target.checked));
$('#change-copy').addEventListener('click', () => {
  const caption = $('.studio-caption');
  caption.textContent = caption.textContent.length > 100
    ? 'The best routes leave a little room for the unexpected.'
    : 'The best routes leave a little room for the unexpected. A wrong turn, an open door, a conversation that lasts until sunset. The browser wraps this text while Rust keeps its edges connected to the image above.';
});

const clearFailure = () => {
  stage.style.width = `${$('#canvas-width').value}px`;
  stage.style.transform = '';
  stage.removeAttribute('dir');
  stage.classList.remove('override-size');
  notes.classList.add('studio-notes');
  duplicate?.remove(); duplicate = undefined;
  studio.refresh();
};
$('#restore-layout').addEventListener('click', clearFailure);
$('#break-layout').addEventListener('click', () => {
  if (!running) { $('#diagnostic').textContent = 'Re-enable constraints before triggering a failure.'; return; }
  clearFailure();
  switch ($('#failure-kind').value) {
    case 'bounds': stage.style.width = '240px'; break;
    case 'binding': notes.classList.remove('studio-notes'); break;
    case 'duplicate': duplicate = notes.cloneNode(true); stage.append(duplicate); break;
    case 'rtl': stage.dir = 'rtl'; break;
    case 'transform': stage.style.transform = 'scale(0.95)'; break;
    case 'override': stage.classList.add('override-size'); break;
  }
  studio.refresh();
});
$('#toggle-native').addEventListener('click', async () => {
  if (running) {
    clearFailure(); studio(); running = false;
    state.dataset.state = 'native'; state.textContent = 'Native CSS · all engine-owned properties released';
    $('#toggle-native').textContent = 'Enable constraints';
  } else {
    running = true;
    studio = register(activeProgram, { css: false });
    $('#toggle-native').textContent = 'Show native CSS';
    await studio.ready;
    const controller = studio.controllers[0];
    if (controller?.lastSolution) render(controller.lastSolution);
  }
});

/** Measure this unpadded demo region for an atomic Rust preflight.
 * @example const inputs = snapshotFor(stage, program.layouts[0]);
 */
const snapshotFor = (root, layout) => {
  const origin = root.getBoundingClientRect();
  const boxes = {};
  for (const [name, binding] of Object.entries(layout.bindings)) {
    const selector = binding.selector.trim().startsWith('>') ? `:scope ${binding.selector}` : binding.selector;
    const matches = root.querySelectorAll(selector);
    if (matches.length !== 1) throw { diagnostic: { code: 'BINDING_CARDINALITY', message: `${name} needs exactly one element; found ${matches.length}.`, span: binding.span } };
    const bounds = matches[0].getBoundingClientRect();
    boxes[name] = { inline_start: bounds.left - origin.left + root.scrollLeft, block_start: bounds.top - origin.top + root.scrollTop, inline_size: bounds.width, block_size: bounds.height };
  }
  return {
    root: { inline_start: 0, block_start: 0, inline_size: origin.width, block_size: origin.height }, boxes,
    rem: parseFloat(getComputedStyle(document.documentElement).fontSize), em: parseFloat(getComputedStyle(root).fontSize),
    viewport_inline_size: innerWidth, viewport_block_size: innerHeight,
  };
};
const applySource = async () => {
  const revision = ++sourceRevision;
  $('#apply-source').disabled = true;
  try {
    const source = editor.value;
    const program = await compile(source);
    if (program.layouts.length !== 1 || program.layouts[0].selector !== '.studio' || program.css.trim()) {
      throw new Error('This editor accepts one @layout .studio block. Keep page styling in lab.gss.');
    }
    const engine = new LayoutEngine(JSON.stringify(program.layouts[0]));
    try { engine.solve(JSON.stringify(snapshotFor(stage, program.layouts[0]))); }
    finally { engine.free(); }
    if (revision !== sourceRevision) return;
    const previousProgram = activeProgram;
    const previousSource = activeSource;
    studio(); running = true; activeProgram = program; activeSource = source;
    studio = register(program, { css: false });
    await studio.ready;
    const controller = studio.controllers[0];
    if (controller?.lastDiagnostic) {
      const diagnostic = controller.lastDiagnostic;
      studio(); activeProgram = previousProgram; activeSource = previousSource;
      studio = register(previousProgram, { css: false });
      await studio.ready;
      throw { diagnostic };
    }
    $('#editor-result').textContent = `Applied ${program.layouts[0].constraints.length} expanded constraints. The browser is using this program.`;
    $('#editor-result').dataset.state = 'success';
    $('#toggle-native').textContent = 'Show native CSS';
    if (controller?.lastSolution) render(controller.lastSolution);
  } catch (error) {
    const diagnostic = diagnosticOf(error);
    $('#editor-result').textContent = `${diagnostic.code} · ${diagnostic.span?.line ?? 1}:${diagnostic.span?.column ?? 1}\n${diagnostic.message}\nThe previous program was retained.`;
    $('#editor-result').dataset.state = 'error';
  } finally { if (revision === sourceRevision) $('#apply-source').disabled = false; }
};
$('#apply-source').addEventListener('click', applySource);
$('#bad-source').addEventListener('click', () => {
  editor.value = initialSource.replace('photo.block-size == photo.inline-size * 0.65;', 'photo.block-size == photo.inline-size * notes.inline-size;');
  applySource();
});
$('#reset-source').addEventListener('click', () => { editor.value = initialSource; clearFailure(); applySource(); });

$('#add-flow').addEventListener('click', () => {
  const room = document.createElement('div'); room.className = 'flow-room narrow';
  const count = $('#flow-list').children.length + 1;
  room.innerHTML = `<div class="flow-primary"><span>${String(count).padStart(2, '0')} / MAIN</span><strong>Another independent room.</strong></div><div class="flow-secondary"><span>SIDEBAR</span><p>Same constraints.</p></div>`;
  room.style.width = `${360 + (count % 3) * 90}px`;
  $('#flow-list').append(room);
});
$('#remove-flow').addEventListener('click', () => { if ($('#flow-list').children.length > 1) $('#flow-list').lastElementChild.remove(); });

const updateInline = () => {
  const denominator = thirds ? 3 : 2;
  inlineStyle.textContent = `@layout .inline-stage { box: one(> .inline-box); box.width == root.width / ${denominator}; }`;
  $('#inline-rule').textContent = `box.width == root.width / ${denominator};`;
  $('.inline-box').textContent = thirds ? '⅓ of this room' : '½ of this room';
  $('#edit-inline').textContent = thirds ? 'Use one half' : 'Use one third';
};
$('#edit-inline').addEventListener('click', () => { thirds = !thirds; updateInline(); });
$('#toggle-inline').addEventListener('click', () => {
  if (inlineStyle.isConnected) {
    inlineStyle.remove(); $('#toggle-inline').textContent = 'Restore stylesheet';
    $('#inline-status').textContent = 'Stylesheet removed · native 120px width restored.';
  } else { document.body.append(inlineStyle); $('#toggle-inline').textContent = 'Remove stylesheet'; }
});

const baseSnapshot = {
  root: { inline_start: 0, block_start: 0, inline_size: 400, block_size: 200 },
  boxes: {
    a: { inline_start: 0, block_start: 0, inline_size: 40, block_size: 30 },
    b: { inline_start: 0, block_start: 0, inline_size: 40, block_size: 30 },
  }, rem: 16, em: 16, viewport_inline_size: 1000, viewport_block_size: 800,
};
const programFor = async (rules) => compile(`@layout .probe { a: one(.a); b: one(.b); ${rules} }`);
const solveRules = async (rules) => {
  const program = await programFor(rules);
  const engine = new LayoutEngine(JSON.stringify(program.layouts[0]));
  try { return JSON.parse(engine.solve(JSON.stringify(baseSnapshot))); }
  finally { engine.free(); }
};
const close = (actual, expected) => {
  if (Math.abs(actual - expected) > 0.001) throw new Error(`Expected ${expected}, received ${actual}`);
};
const runChecks = async () => {
  $('#run-checks').disabled = true; $('#checks').replaceChildren();
  const checks = [
    ['Strong outranks 40 weak preferences', async () => {
      const result = await solveRules(`a.width == 180px !strong; ${'a.width == 90px !weak;'.repeat(40)}`);
      close(result.boxes.a.inline_size, 180);
    }],
    ['Coupled equations solve both unknowns', async () => {
      const result = await solveRules('a.width == b.width + 20px; a.width + b.width == root.width;');
      close(result.boxes.a.inline_size, 210); close(result.boxes.b.inline_size, 190);
    }],
    ['px, rem, em, vw, vh and calc agree', async () => {
      const result = await solveRules('a.width == calc(1rem + 2em + 3px + 1vw + 1vh);');
      close(result.boxes.a.inline_size, 69);
    }],
    ['min, max and clamp use measured inputs', async () => {
      const result = await solveRules('a.width == clamp(100px, max(20px, root.width / 2), min(300px, root.width));');
      close(result.boxes.a.inline_size, 200);
    }],
    ['Inequalities report the relaxed preference', async () => {
      const result = await solveRules('a.width >= 120px; a.width <= 180px; a.width == 250px !weak;');
      close(result.boxes.a.inline_size, 180); close(result.violations[0].error, 70);
    }],
    ['Failed Rust replacement is atomic', async () => {
      const program = await programFor('a.width == 160px;');
      const engine = new LayoutEngine(JSON.stringify(program.layouts[0]));
      try {
        const before = engine.solve(JSON.stringify(baseSnapshot));
        const bad = await programFor('a.width == 200px; a.width == 300px;');
        let rejected = false;
        try { engine.replace(JSON.stringify(bad.layouts[0]), JSON.stringify(baseSnapshot)); } catch { rejected = true; }
        if (!rejected || engine.last_solution() !== before) throw new Error('The failed replacement changed the session.');
        const next = await programFor('a.width == 200px;');
        close(JSON.parse(engine.replace(JSON.stringify(next.layouts[0]), JSON.stringify(baseSnapshot))).boxes.a.inline_size, 200);
      } finally { engine.free(); }
    }],
    ['Nonlinear input gives a source diagnostic', async () => {
      try { await programFor('a.width == b.width * a.height;'); }
      catch (error) { if (error.span?.line === 1 && error.code) return; throw error; }
      throw new Error('Nonlinear input was accepted.');
    }],
    ['Manual mount, refresh and dispose restore CSS', async () => {
      const root = document.createElement('div'); root.style.cssText = 'position:absolute;visibility:hidden;width:200px;height:30px;';
      root.innerHTML = '<div class="a" style="width:7px;height:10px"></div>'; document.body.append(root);
      let controller;
      try {
        const program = await compile('@layout .manual { a: one(> .a); a.width == root.width / 2; }');
        controller = await mount(root, program.layouts[0]); await controller.ready;
        if (controller.lastDiagnostic) throw { diagnostic: controller.lastDiagnostic };
        close(controller.lastSolution.boxes.a.inline_size, 100);
        controller.refresh(); controller.dispose();
        if (root.firstElementChild.style.inlineSize || root.firstElementChild.style.width !== '7px') throw new Error('Original styles were not restored.');
      } finally { controller?.dispose(); root.remove(); }
    }],
  ];
  let passed = 0;
  for (const [name, run] of checks) {
    const item = document.createElement('li');
    try { await run(); item.dataset.pass = 'true'; item.textContent = `✓ ${name}`; passed++; }
    catch (error) { item.dataset.pass = 'false'; item.textContent = `✕ ${name}: ${diagnosticOf(error).message}`; }
    $('#checks').append(item);
  }
  $('#run-checks').textContent = `${passed}/${checks.length} passed · run again`;
  $('#run-checks').disabled = false;
  return { passed, total: checks.length };
};
$('#run-checks').addEventListener('click', runChecks);
globalThis.gssLab = {
  get registration() { return studio; }, get program() { return activeProgram; },
  flowRegistration, runChecks, applySource,
};
await studio.ready;
if (studio.controllers[0]?.lastSolution) render(studio.controllers[0].lastSolution);
if (studio.controllers[0]?.lastDiagnostic) displayDiagnostic(studio.controllers[0].lastDiagnostic);
