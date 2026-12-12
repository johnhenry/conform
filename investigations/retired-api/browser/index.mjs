/** Browser integration for the Rust GSS compiler and solver. */

const controllerMetadata = new WeakMap();
const connections = new Set();
const internalBinding = binding => ['variable', 'virtual'].includes(binding?.kind);
const numericType = binding => binding?.value_type === 'number' ? 'number' : 'length';

const propertyOwners = new WeakMap();
const rootControllers = new WeakMap();
const writtenStyles = new WeakMap();
const emptySpan = { offset: 0, line: 1, column: 1 };
const geometryProperties = new Set(['inline-start', 'block-start', 'inline-size', 'block-size']);
const defaultLoader = () => import('../../../dist/wasm/gss_layout.js');
let settings = { moduleLoader: defaultLoader };
let modulePromise;

/** A source-aware compiler, solver, or browser-integration error. */
export class LayoutError extends Error {
  constructor(diagnostic) {
    super(diagnostic.message);
    this.name = 'LayoutError';
    this.diagnostic = diagnostic;
    this.code = diagnostic.code;
    this.span = diagnostic.span ?? emptySpan;
  }
}

const failure = (code, message, span = emptySpan) => new LayoutError({ code, message, span });

const asError = (error, span = emptySpan) => {
  if (error instanceof LayoutError) return error;
  try {
    const diagnostic = JSON.parse(typeof error === 'string' ? error : error.message);
    if (typeof diagnostic.message === 'string' && typeof diagnostic.code === 'string') {
      return new LayoutError(diagnostic);
    }
  } catch { /* JavaScript errors do not carry Rust diagnostics. */ }
  return failure('BROWSER_ERROR', String(error?.message ?? error), span);
};

/**
 * Configure Wasm loading before mounting layouts. Existing controllers are unaffected.
 * @example configure({ wasmUrl: '/assets/gss_layout_bg.wasm' });
 */
export const configure = (options = {}) => {
  settings = { moduleLoader: defaultLoader, ...options };
  modulePromise = undefined;
};

const loadModule = () => {
  if (!modulePromise) {
    const current = settings;
    modulePromise = Promise.resolve().then(current.moduleLoader).then(async (module) => {
      await module.default(current.wasmUrl ? { module_or_path: current.wasmUrl } : undefined);
      return module;
    }).catch((error) => {
      modulePromise = undefined;
      throw asError(error);
    });
  }
  return modulePromise;
};

const validateProgram = (program) => {
  if (![1, 2, 3, 4].includes(program?.version) || !Array.isArray(program.layouts) || typeof program.css !== 'string') {
    throw failure('PROGRAM_VERSION', 'Expected a version 1, 2, 3, or 4 GSS program with css and layouts.');
  }
};

/**
 * Compile source with the Rust compiler in Wasm. Build integrations compile ahead of time.
 * @example const program = await compile('@layout .card { a: one(.a); a.width == 200px; }');
 */
export const compile = async (source) => {
  const module = await loadModule();
  try {
    const program = JSON.parse(module.compile_gss(source));
    validateProgram(program);
    return program;
  } catch (error) { throw asError(error); }
};

const pixel = (value) => Number.parseFloat(value) || 0;
const cssPixels = (value) => `${Math.abs(value) < 0.00001 ? 0 : Number(value.toFixed(5))}px`;
const styleValue = (element, property) => ({
  value: element.style.getPropertyValue(property),
  priority: element.style.getPropertyPriority(property),
});
const sameStyle = (left, right) => left.value === right.value && left.priority === right.priority;
const currentStyleText = (element) => element.getAttribute('style');
const isSelfMutation = (record) => record.type === 'attributes' && (
  record.attributeName === 'data-gss-ready'
  || record.attributeName === 'data-gss-error'
  || record.attributeName === 'data-gss-active'
  || (record.attributeName === 'style' && writtenStyles.has(record.target)
    && writtenStyles.get(record.target) === currentStyleText(record.target))
);

const scopedSelector = (selector) => /^[>+~]/.test(selector.trim()) ? `:scope ${selector}` : selector;

const resolveBindings = (root, layout) => {
  const bindings = new Map();
  const seen = new Set();
  for (const [name, binding] of Object.entries(layout.bindings)) {
    if (internalBinding(binding) || binding.kind === 'input') continue;
    let matches;
    try { matches = root.querySelectorAll(scopedSelector(binding.selector)); }
    catch { throw failure('INVALID_SELECTOR', `Invalid selector for ${name}: ${binding.selector}`, binding.span); }
    const kind = binding.kind ?? 'one';
    if ((kind === 'one' && matches.length !== 1) || (kind === 'optional' && matches.length > 1)) {
      throw failure('BINDING_CARDINALITY', `${name}: ${kind}(${binding.selector}) found ${matches.length} elements.`, binding.span);
    }
    if (matches.length + bindings.size > 128) throw failure('COLLECTION_LIMIT', 'A region supports at most 128 matched elements.', binding.span);
    for (const [index, element] of [...matches].entries()) {
      if (seen.has(element)) throw failure('DUPLICATE_BINDING', `${name} selects an already bound element.`, binding.span);
      if (layout.mode === 'positioned' && element.parentElement !== root) throw failure('NESTED_POSITIONED_BOX', `${name} must select direct children.`, binding.span);
      seen.add(element);
      bindings.set(kind === 'all' ? `@${name}/${index}` : name, element);
    }
  }
  return bindings;
};

const checkCoordinates = (root, bindings, win, span) => {
  const inspected = new Set();
  for (const element of [root, ...bindings.values()]) {
    const computed = win.getComputedStyle(element);
    if (computed.writingMode !== 'horizontal-tb' || computed.direction !== 'ltr') {
      throw failure('UNSUPPORTED_WRITING_MODE', 'The browser adapter currently supports horizontal-tb with direction: ltr.', span);
    }
    for (let ancestor = element; ancestor && !inspected.has(ancestor); ancestor = ancestor.parentElement) {
      inspected.add(ancestor);
      const style = win.getComputedStyle(ancestor);
      const transformed = ['transform', 'translate', 'rotate', 'scale', 'perspective']
        .some((property) => style[property] && style[property] !== 'none');
      if (transformed || (style.zoom && style.zoom !== 'normal' && Number(style.zoom) !== 1)) {
        throw failure('UNSUPPORTED_TRANSFORM', 'Layout measurements require untransformed elements and ancestors (including CSS zoom).', span);
      }
    }
  }
};

const measure = (root, bindings, win) => {
  const style = win.getComputedStyle(root);
  const bounds = root.getBoundingClientRect();
  const paddingInline = pixel(style.paddingLeft);
  const paddingBlock = pixel(style.paddingTop);
  const originInline = bounds.left + pixel(style.borderLeftWidth) + paddingInline;
  const originBlock = bounds.top + pixel(style.borderTopWidth) + paddingBlock;
  const rootRect = {
    inline_start: 0,
    block_start: 0,
    inline_size: Math.max(0, bounds.width - pixel(style.borderLeftWidth) - pixel(style.borderRightWidth)
      - paddingInline - pixel(style.paddingRight)
      - Math.max(0, root.offsetWidth - root.clientWidth - pixel(style.borderLeftWidth) - pixel(style.borderRightWidth))),
    block_size: Math.max(0, bounds.height - pixel(style.borderTopWidth) - pixel(style.borderBottomWidth)
      - paddingBlock - pixel(style.paddingBottom)
      - Math.max(0, root.offsetHeight - root.clientHeight - pixel(style.borderTopWidth) - pixel(style.borderBottomWidth))),
  };
  const boxes = Object.create(null);
  for (const [name, element] of bindings) {
    const box = element.getBoundingClientRect();
    boxes[name] = {
      inline_start: box.left - originInline + root.scrollLeft,
      block_start: box.top - originBlock + root.scrollTop,
      inline_size: box.width,
      block_size: box.height,
    };
  }
  return {
    snapshot: {
      root: rootRect,
      boxes,
      rem: pixel(win.getComputedStyle(root.ownerDocument.documentElement).fontSize),
      em: pixel(style.fontSize),
      viewport_inline_size: win.innerWidth,
      viewport_block_size: win.innerHeight,
    },
    paddingInline,
    paddingBlock,
  };
};

const makePatches = (root, bindings, layout, solution, measurements, win) => {
  const patches = [];
  const add = (element, property, value) => patches.push({ element, property, value, priority: '' });
  let positions = false;
  for (const [name, properties] of Object.entries(solution.owned)) {
    const element = bindings.get(name);
    const box = solution.boxes[name];
    const variable = internalBinding(layout.bindings[name]);
    if ((!element && !variable) || !box) throw failure('INVALID_SOLUTION', `Solver returned an unknown box: ${name}.`, layout.span);
    for (const property of properties) {
      if (!geometryProperties.has(property)) throw failure('INVALID_SOLUTION', `Unknown owned property: ${property}.`, layout.span);
      const value = box[property.replaceAll('-', '_')];
      if (!Number.isFinite(value)) throw failure('INVALID_SOLUTION', `Solver returned a non-finite ${name}.${property}.`, layout.span);
      const target = (solution.outputs ?? layout.access)?.find(entry => entry.output && entry.binding === name && entry.property === property)?.css_variable;
      if (target) {
        add(root, target, numericType(layout.bindings[name]) === 'number' ? String(value) : cssPixels(value));
      } else if (variable) {
        // Internal variables have no DOM geometry to patch.
        continue;
      } else if (property.endsWith('size')) {
        add(element, 'box-sizing', 'border-box');
        add(element, property, cssPixels(value));
      } else {
        if (layout.mode !== 'positioned') {
          throw failure('POSITION_IN_FLOW', 'Position constraints require an explicitly positioned layout.', layout.span);
        }
        positions = true;
        add(element, 'position', 'absolute');
        if (property === 'inline-start') {
          add(element, 'left', cssPixels(value + measurements.paddingInline));
          add(element, 'right', 'auto');
          add(element, 'margin-left', '0px');
          add(element, 'margin-right', '0px');
        } else {
          add(element, 'top', cssPixels(value + measurements.paddingBlock));
          add(element, 'bottom', 'auto');
          add(element, 'margin-top', '0px');
          add(element, 'margin-bottom', '0px');
        }
      }
    }
  }
  if (positions && win.getComputedStyle(root).position === 'static') add(root, 'position', 'relative');
  return patches;
};

/**
 * Mount one compiled layout. Positioned coordinates use the root content box;
 * element sizes use border boxes. Normal stylesheet consumers should use register().
 * @example const controller = await mount(root, program.layouts[0]); await controller.ready;
 */
export const mount = async (root, layout, options = {}) => {
  if (!root?.ownerDocument?.defaultView || root.nodeType !== 1) {
    throw failure('INVALID_ROOT', 'mount() expects a DOM element.');
  }
  if (!layout || !['flow', 'positioned'].includes(layout.mode) || !layout.bindings) {
    throw failure('INVALID_LAYOUT', 'mount() expects one compiled Layout, not a whole Program.');
  }
  const win = root.ownerDocument.defaultView;
  if (!win.ResizeObserver || !win.MutationObserver) {
    throw failure('BROWSER_SUPPORT', 'GSS requires ResizeObserver and MutationObserver.', layout.span);
  }
  const module = await loadModule();
  if (options.signal?.aborted) throw failure('MOUNT_CANCELLED', 'The layout mount was cancelled.', layout.span);
  if (rootControllers.has(root)) {
    throw failure('LAYOUT_ROOT_CONFLICT', 'A layout is already mounted on this root. Dispose it before mounting another.', layout.span);
  }
  const maxPasses = options.maxPasses ?? 8;
  if (!Number.isInteger(maxPasses) || maxPasses < 1 || maxPasses > 64) {
    throw failure('INVALID_OPTIONS', 'maxPasses must be an integer between 1 and 64.', layout.span);
  }
  const inputOwners = new Map();
  const ownedLinks = new Set();
  const inputs = Object.create(null);
  const validateInputs = values => {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw failure('INPUT_VALUES', 'Inputs must be a record of named numbers.', layout.span);
    for (const [name, value] of Object.entries(values)) {
      if (layout.bindings[name]?.kind !== 'input') throw failure('UNKNOWN_INPUT', `No declared numeric input named ${name}.`, layout.span);
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e12) throw failure('INVALID_INPUT', `${name} must be finite and at most 1e12 in magnitude. Length inputs use CSS pixels.`, layout.span);
    }
  };
  const initialInputs = typeof options.inputs === 'function' ? options.inputs(root, layout) : (options.inputs ?? {});
  validateInputs(initialInputs); Object.assign(inputs, initialInputs);
  let engine;
  let currentLayout = structuredClone(layout);
  let policyChanged = false;
  let batchDepth = 0;
  try { engine = new module.LayoutEngine(JSON.stringify(layout)); }
  catch (error) { throw asError(error, layout.span); }
  const token = {};
  rootControllers.set(root, token);
  const saved = new Map();
  const signatures = new Set();
  let bindings = new Map();
  let frame = 0;
  let disposed = false;
  let suspended = false;
  let suspendedSizes;
  let pass = 0;
  let stableStyles;
  let lastSolution = null;
  let lastDiagnostic = null;
  let pendingSolution;
  let active = null;
  let readyResolve;
  let readyResolved = false;
  const ready = new Promise((resolve) => { readyResolve = resolve; });
  const finishReady = () => {
    if (!readyResolved) { readyResolved = true; readyResolve(); }
  };
  const setMarker = (name, value) => {
    if (value === null) root.removeAttribute(name);
    else if (root.getAttribute(name) !== value) root.setAttribute(name, value);
  };
  const rememberStyle = (element) => writtenStyles.set(element, currentStyleText(element));

  const releaseStyles = () => {
    for (const [element, properties] of saved) {
      for (const [property, record] of properties) {
        if (sameStyle(styleValue(element, property), record.last)) {
          if (record.original.value) element.style.setProperty(property, record.original.value, record.original.priority);
          else element.style.removeProperty(property);
        }
        const owners = propertyOwners.get(element);
        if (owners?.get(property) === token) owners.delete(property);
      }
      rememberStyle(element);
    }
    saved.clear();
  };

  const apply = (patches) => {
    for (const patch of patches) {
      const owner = propertyOwners.get(patch.element)?.get(patch.property);
      if (owner && owner !== token) throw failure('OWNERSHIP_CONFLICT', `Another layout already controls ${patch.property}.`, layout.span);
      const record = saved.get(patch.element)?.get(patch.property);
      if (record && !sameStyle(styleValue(patch.element, patch.property), record.last)) {
        throw failure('OWNERSHIP_CHANGED', `Application code changed the engine-owned ${patch.property}; dispose the layout before taking control.`, layout.span);
      }
    }
    let changed = false;
    for (const patch of patches) {
      let properties = saved.get(patch.element);
      if (!properties) { properties = new Map(); saved.set(patch.element, properties); }
      let record = properties.get(patch.property);
      if (!record) {
        const original = styleValue(patch.element, patch.property);
        record = { original, last: original };
        properties.set(patch.property, record);
        let owners = propertyOwners.get(patch.element);
        if (!owners) { owners = new Map(); propertyOwners.set(patch.element, owners); }
        owners.set(patch.property, token);
      }
      const desired = { value: patch.value, priority: patch.priority };
      const before = styleValue(patch.element, patch.property);
      if (!sameStyle(before, desired)) {
        patch.element.style.setProperty(patch.property, patch.value, patch.priority);
      }
      record.last = styleValue(patch.element, patch.property);
      // CSSOM may serialize fractional pixels differently from the input string.
      changed ||= !sameStyle(before, record.last);
      rememberStyle(patch.element);
    }
    return changed;
  };

  const restoreStable = () => {
    if (!stableStyles) {
      releaseStyles();
      setMarker('data-gss-ready', null);
      return;
    }
    for (const [element, properties] of stableStyles) {
      for (const [property, value] of properties) {
        const record = saved.get(element)?.get(property);
        if (record && sameStyle(styleValue(element, property), record.last)) {
          element.style.setProperty(property, value.value, value.priority);
          record.last = styleValue(element, property);
        }
      }
      rememberStyle(element);
    }
  };

  const report = (error) => {
    if (disposed) return;
    const normalized = asError(error, layout.span);
    restoreStable();
    pendingSolution = undefined;
    suspended = true;
    suspendedSizes = new Map([root, ...bindings.values()].map((element) => {
      const bounds = element.getBoundingClientRect();
      return [element, [bounds.width, bounds.height]];
    }));
    const changed = JSON.stringify(lastDiagnostic) !== JSON.stringify(normalized.diagnostic);
    lastDiagnostic = normalized.diagnostic;
    setMarker('data-gss-error', normalized.code);
    finishReady();
    if (changed) {
      root.dispatchEvent(new win.CustomEvent('gss:error', { detail: lastDiagnostic, bubbles: true }));
      if (!disposed) options.onDiagnostic?.(lastDiagnostic, root);
    }
  };

  const schedule = (external = true) => {
    if (disposed) return;
    if (external) { pass = 0; signatures.clear(); suspended = false; suspendedSizes = undefined; pendingSolution = undefined; }
    if (!batchDepth && !suspended && !frame) frame = win.requestAnimationFrame(run);
  };

  const resize = new win.ResizeObserver((entries) => {
    if (suspended) {
      // Ignore rollback notifications, but recover when actual geometry changes.
      if (entries.some(({ target }) => {
        const previous = suspendedSizes?.get(target);
        const bounds = target.getBoundingClientRect();
        return previous && (Math.abs(bounds.width - previous[0]) > 0.01 || Math.abs(bounds.height - previous[1]) > 0.01);
      })) schedule();
      return;
    }
    // Resizes caused by our own writes must share the reconciliation budget.
    schedule(pass === 0 && !frame && !suspended);
  });
  resize.observe(root);
  const mutations = new win.MutationObserver((records) => {
    if (records.some((record) => !isSelfMutation(record))) schedule();
  });
  mutations.observe(root, { attributes: true, childList: true, characterData: true, subtree: true });

  const run = () => {
    frame = 0;
    if (disposed || suspended) return;
    try {
      if (!root.isConnected) throw failure('DISCONNECTED_ROOT', 'The layout root is not connected to a document.', layout.span);
      if (layout.min_width != null && measure(root, new Map(), win).snapshot.root.inline_size < layout.min_width) {
        const wasActive = active;
        active = false;
        releaseStyles();
        for (const element of bindings.values()) resize.unobserve(element);
        bindings = new Map();
        stableStyles = undefined; pendingSolution = undefined; lastSolution = null; lastDiagnostic = null;
        pass = 0; signatures.clear();
        setMarker('data-gss-ready', null); setMarker('data-gss-error', null); setMarker('data-gss-active', 'false');
        finishReady();
        if (wasActive !== false) root.dispatchEvent(new win.CustomEvent('gss:activation', { detail: { active: false }, bubbles: true }));
        return;
      }
      if (active !== true) {
        active = true;
        setMarker('data-gss-active', 'true');
        root.dispatchEvent(new win.CustomEvent('gss:activation', { detail: { active: true }, bubbles: true }));
        if (disposed) return;
      }
      if (policyChanged) {
        releaseStyles(); stableStyles = undefined; pendingSolution = undefined; lastSolution = null;
        pass = 0; signatures.clear(); policyChanged = false;
      }
      const nextBindings = resolveBindings(root, currentLayout);
      const changedBindings = nextBindings.size !== bindings.size
        || [...nextBindings].some(([name, element]) => bindings.get(name) !== element);
      if (changedBindings) {
        releaseStyles();
        for (const element of bindings.values()) resize.unobserve(element);
        bindings = nextBindings;
        for (const element of bindings.values()) resize.observe(element);
        stableStyles = undefined;
        lastSolution = null;
        pendingSolution = undefined;
        pass = 0;
        signatures.clear();
      }
      checkCoordinates(root, bindings, win, layout.span);
      const measurements = measure(root, bindings, win);
      const assertGeometry = (expected) => {
        for (const [name, properties] of Object.entries(expected.owned)) {
          if (internalBinding(layout.bindings[name])) continue;
          for (const property of properties) {
            const key = property.replaceAll('-', '_');
            if (Math.abs(measurements.snapshot.boxes[name][key] - expected.boxes[name][key]) > 0.75) {
              throw failure('GEOMETRY_OVERRIDE', `Browser CSS prevented ${name}.${property} from reaching its solved value. Check min/max sizes, flex shrinking, transitions, and !important rules.`, layout.span);
            }
          }
        }
      };
      if (pendingSolution) assertGeometry(pendingSolution);
      for (const [name, binding] of Object.entries(currentLayout.bindings)) {
        if (internalBinding(binding) && lastSolution?.boxes[name]) measurements.snapshot.boxes[name] = lastSolution.boxes[name];
      }
      measurements.snapshot.inputs = { ...inputs };
      const solution = JSON.parse(engine.solve(JSON.stringify(measurements.snapshot)));
      const patches = makePatches(root, bindings, layout, solution, measurements, win);
      const changed = apply(patches);
      pendingSolution = solution;
      if (changed) {
        const signature = JSON.stringify(patches.map(({ property, value }) => [property, value]));
        if (++pass > maxPasses || signatures.has(signature)) {
          throw failure('LAYOUT_CYCLE', `Layout did not settle within ${maxPasses} measurement passes. The last stable layout was retained.`, layout.span);
        }
        signatures.add(signature);
        schedule(false);
      } else {
        assertGeometry(solution);
        const changedSolution = lastDiagnostic !== null || JSON.stringify(solution) !== JSON.stringify(lastSolution);
        lastSolution = solution;
        lastDiagnostic = null;
        stableStyles = new Map([...saved].map(([element, properties]) => [element,
          new Map([...properties].map(([property, record]) => [property, { ...record.last }]))]));
        pass = 0;
        signatures.clear();
        setMarker('data-gss-ready', '');
        setMarker('data-gss-error', null);
        finishReady();
        if (changedSolution) {
          root.dispatchEvent(new win.CustomEvent('gss:layout', { detail: solution, bubbles: true }));
          if (!disposed) options.onLayout?.(solution, root);
        }
      }
    } catch (error) { report(error); }
  };

  const refresh = () => schedule();
  const fonts = root.ownerDocument.fonts;
  win.addEventListener('resize', refresh);
  root.addEventListener('load', refresh, true);
  root.addEventListener('scroll', refresh, true);
  fonts?.addEventListener('loadingdone', refresh);
  fonts?.ready.then(() => { if (!disposed) refresh(); });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const disconnect of [...ownedLinks]) disconnect();
    if (frame) win.cancelAnimationFrame(frame);
    resize.disconnect();
    mutations.disconnect();
    win.removeEventListener('resize', refresh);
    root.removeEventListener('load', refresh, true);
    root.removeEventListener('scroll', refresh, true);
    fonts?.removeEventListener('loadingdone', refresh);
    options.signal?.removeEventListener('abort', dispose);
    releaseStyles();
    setMarker('data-gss-ready', null);
    setMarker('data-gss-error', null);
    setMarker('data-gss-active', null);
    engine.free?.();
    if (rootControllers.get(root) === token) rootControllers.delete(root);
    finishReady();
  };
  options.signal?.addEventListener('abort', dispose, { once: true });
  schedule();
  const setGroup = (name, enabled) => {
    if (disposed) throw failure('DISPOSED', 'This controller has been disposed.', layout.span);
    const group = currentLayout.blocks?.find(block => block.kind === 'group' && block.name === name);
    if (!group || typeof enabled !== 'boolean') throw failure('GROUP', 'setGroup requires an existing group name and a boolean.', layout.span);
    if (group.enabled === enabled) return;
    const next = structuredClone(currentLayout);
    next.blocks.find(block => block.kind === 'group' && block.name === name).enabled = enabled;
    const nextEngine = new module.LayoutEngine(JSON.stringify(next));
    engine.free?.(); engine = nextEngine; currentLayout = next; policyChanged = true; schedule();
  };
  const batch = (callback) => {
    if (disposed) throw failure('DISPOSED', 'This controller has been disposed.', layout.span);
    batchDepth++;
    try { return callback(); }
    finally { batchDepth--; if (!batchDepth) schedule(); }
  };
  const setInputsInternal = (values, owner) => {
    if (disposed) throw failure('DISPOSED', 'This controller has been disposed.', layout.span);
    validateInputs(values);
    for (const name of Object.keys(values)) if (inputOwners.has(name) && inputOwners.get(name) !== owner) throw failure('INPUT_OWNED', `${name} is supplied by a connection. Disconnect it before writing.`, layout.span);
    const changed = Object.entries(values).some(([name, value]) => inputs[name] !== value);
    if (changed) { Object.assign(inputs, values); schedule(); }
  };
  const setInputs = values => setInputsInternal(values);
  const inspect = () => structuredClone({
    inputs: { ...inputs },
    virtuals: Object.fromEntries(Object.entries(layout.bindings).filter(([, b]) => b.kind === 'virtual').map(([name]) => [name, lastSolution?.boxes[name] ?? null])),
    values: lastSolution?.values ?? {},

    active: active === true,
    groups: Object.fromEntries((currentLayout.blocks ?? []).filter(block => block.kind === 'group').map(block => [block.name, block.enabled])),
    bindings: [...bindings.keys()],
    outputs: Object.entries(lastSolution?.owned ?? {}).flatMap(([binding, properties]) => properties.map(property => ({
      binding, property, value: lastSolution.boxes[binding][property.replaceAll('-', '_')],
      target: lastSolution.outputs?.find(output => output.binding === binding && output.property === property)?.css_variable
        ?? (internalBinding(layout.bindings[binding]) ? 'internal' : property),
    }))),
    constraints: lastSolution?.constraints ?? [],
    violations: lastSolution?.violations ?? [], diagnostic: lastDiagnostic,
  });
  const controller = {
    root, layout, ready, refresh, dispose, setGroup, batch, inspect, setInputs,
    get inputs() { return { ...inputs }; },
    get active() { return active === true; },
    get lastSolution() { return lastSolution; },
    get lastDiagnostic() { return lastDiagnostic; },
  };
  controllerMetadata.set(controller, { disposed: () => disposed, inputOwners, ownedLinks, setInputsInternal });
  return controller;
};

/**
 * Register a program and manage every matching root automatically. Safe during SSR.
 * @example const unregister = register(program); await unregister.ready; unregister();
 */
export const register = (program, options = {}) => {
  validateProgram(program);
  const document = options.document ?? globalThis.document;
  if (!document?.defaultView || options.signal?.aborted) {
    const noop = () => {};
    noop.ready = Promise.resolve();
    noop.refresh = noop;
    Object.defineProperty(noop, 'controllers', { get: () => [] });
    return noop;
  }
  const win = document.defaultView;
  const entries = program.layouts.map((layout) => ({ layout, roots: new Map() }));
  let disposed = false;
  let scanQueued = false;
  let css;
  if (options.css !== false && program.css) {
    css = document.createElement('style');
    css.dataset.gssStyles = '';
    if (options.nonce) css.nonce = options.nonce;
    css.textContent = program.css;
    (document.head ?? document.documentElement).append(css);
  }
  const diagnostic = (error, layout, root) => {
    if (disposed) return;
    const value = asError(error, layout.span).diagnostic;
    (root ?? document).dispatchEvent(new win.CustomEvent('gss:error', { detail: value, bubbles: true }));
    options.onDiagnostic?.(value, root);
  };
  const scan = () => {
    scanQueued = false;
    if (disposed) return [];
    const pending = [];
    for (const entry of entries) {
      let matches;
      try { matches = new Set(document.querySelectorAll(entry.layout.selector)); }
      catch (error) { diagnostic(failure('INVALID_SELECTOR', `Invalid layout selector: ${entry.layout.selector}`, entry.layout.span), entry.layout); continue; }
      for (const [root, state] of entry.roots) {
        if (!matches.has(root)) {
          state.cancelled = true;
          state.abort.abort();
          state.controller?.dispose();
          entry.roots.delete(root);
        }
      }
      for (const root of matches) {
        if (entry.roots.has(root)) continue;
        const state = { cancelled: false, controller: null, abort: new win.AbortController() };
        entry.roots.set(root, state);
        state.promise = mount(root, entry.layout, { ...options, signal: state.abort.signal }).then(async (controller) => {
          if (state.cancelled || disposed) { controller.dispose(); return; }
          state.controller = controller;
          await controller.ready;
        }).catch((error) => {
          if (!state.cancelled) diagnostic(error, entry.layout, root);
        });
        pending.push(state.promise);
      }
    }
    return pending;
  };
  const observer = new win.MutationObserver((records) => {
    if (disposed || scanQueued || records.every(isSelfMutation)) return;
    const external = records.filter((record) => !isSelfMutation(record));
    const stylesheetChanged = external.some((record) => {
      const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      return element?.closest?.('style') || [...(record.addedNodes ?? [])].some((node) => node.nodeType === 1 && node.matches('style, link[rel="stylesheet"]'));
    });
    for (const entry of entries) {
      for (const [root, state] of entry.roots) {
        if (stylesheetChanged || external.some((record) => record.type === 'attributes' && record.target !== root && record.target.contains(root))) {
          state.controller?.refresh();
        }
      }
    }
    scanQueued = true;
    queueMicrotask(scan);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
  const initial = scan();
  const unregister = () => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    options.signal?.removeEventListener('abort', unregister);
    for (const entry of entries) {
      for (const state of entry.roots.values()) { state.cancelled = true; state.abort.abort(); state.controller?.dispose(); }
      entry.roots.clear();
    }
    css?.remove();
  };
  options.signal?.addEventListener('abort', unregister, { once: true });
  if (options.signal?.aborted) unregister();
  unregister.ready = Promise.all(initial).then(() => undefined);
  unregister.refresh = () => {
    scan();
    for (const entry of entries) for (const state of entry.roots.values()) state.controller?.refresh();
  };
  Object.defineProperty(unregister, 'controllers', {
    get: () => entries.flatMap((entry) => [...entry.roots.values()].map((state) => state.controller).filter(Boolean)),
  });
  return unregister;
};

/**
 * Compile and register source for environments without a build integration.
 * @example const unregister = await compileAndRegister(source);
 */
export const compileAndRegister = async (source, options = {}) => register(await compile(source), options);


/** Connect a solved output to one numeric input. Links are typed, one-way, and acyclic.
 * @example const link = connect({from: toolbar, output: 'gap', to: canvas, input: 'gutter'}); link.dispose();
 */
export const connect = ({ from, output, to, input }) => {
  const source = controllerMetadata.get(from), target = controllerMetadata.get(to);
  if (!source || !target || source.disposed() || target.disposed()) throw failure('CONNECTION_CONTROLLER', 'Connect two live GSS controllers.');
  const declaration = to.layout.bindings[input];
  if (declaration?.kind !== 'input') throw failure('CONNECTION_INPUT', `Unknown target input ${input}.`);
  if (target.inputOwners.has(input)) throw failure('INPUT_OWNED', `${input} already has a connection.`);
  const aliases = {x:'inline-start',left:'inline-start',y:'block-start',top:'block-start',width:'inline-size',height:'block-size'};
  const [bindingName, field, ...rest] = String(output).split('.');
  const binding = from.layout.bindings[bindingName];
  let property;
  if (binding?.kind === 'variable' && field === undefined) property = 'inline-size';
  else if (field && rest.length === 0 && binding && ['one','virtual',undefined].includes(binding.kind)) {
    property = aliases[field] ?? field;
    if (!geometryProperties.has(property) || (binding.kind !== 'virtual' && !from.layout.access?.some(a => a.binding === bindingName && a.property === property && a.output))) property = undefined;
  }
  if (!property) throw failure('CONNECTION_OUTPUT', 'Use a solved numeric variable or an explicitly owned primitive box property.');
  if (numericType(binding) !== numericType(declaration)) throw failure('CONNECTION_TYPE', 'Connection input and output dimensions differ.');
  const reaches = (node, destination, seen = new Set()) => {
    if (node === destination) return true;
    if (seen.has(node)) return false;
    seen.add(node);
    return [...connections].some(edge => edge.from === node && reaches(edge.to, destination, seen));
  };
  if (reaches(to, from)) throw failure('CONNECTION_CYCLE', 'Two-way relationships belong in one layout; controller connections must be acyclic.');
  const edge = {from, to}; let state = 'waiting', disconnected = false;
  target.inputOwners.set(input, edge); connections.add(edge);
  const transfer = () => {
    if (disconnected) return;
    if (!from.active || from.lastDiagnostic || !from.lastSolution) { state = 'stale'; return; }
    const value = from.lastSolution.boxes[bindingName]?.[property.replaceAll('-', '_')];
    if (!Number.isFinite(value)) { state = 'stale'; return; }
    target.setInputsInternal({[input]:value}, edge); state = 'connected';
  };
  const listener = event => { if (event.target === from.root) transfer(); };
  const dispose = () => {
    if (disconnected) return;
    disconnected = true; state = 'disposed'; connections.delete(edge);
    if (target.inputOwners.get(input) === edge) target.inputOwners.delete(input);
    for (const name of ['gss:layout','gss:error','gss:activation']) from.root.removeEventListener(name, listener);
    source.ownedLinks.delete(dispose); target.ownedLinks.delete(dispose);
  };
  for (const name of ['gss:layout','gss:error','gss:activation']) from.root.addEventListener(name, listener);
  source.ownedLinks.add(dispose); target.ownedLinks.add(dispose);
  try { transfer(); } catch (error) { dispose(); throw error; }
  return { dispose, get state() { return state; } };
};
