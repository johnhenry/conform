import { compileAndRegister } from './index.mjs';

/**
 * Track inline text/gss styles, including source changes and removed stylesheets.
 * @example const stop = observeStyles(document); stop();
 */
export const observeStyles = (document) => {
  const states = new Map();
  let disposed = false;
  let queued = false;
  const scan = () => {
    queued = false;
    if (disposed) return;
    const elements = new Set(document.querySelectorAll('style[type="text/gss"]'));
    for (const [element, state] of states) {
      if (!elements.has(element)) {
        state.unregister?.();
        states.delete(element);
      }
    }
    for (const element of elements) {
      const source = element.textContent;
      const nonce = element.nonce || undefined;
      const existing = states.get(element);
      if (existing?.source === source && existing.nonce === nonce) continue;
      existing?.unregister?.();
      const state = { source, nonce, unregister: null };
      states.set(element, state);
      compileAndRegister(source, { document, nonce }).then((unregister) => {
        if (disposed || states.get(element) !== state) unregister();
        else state.unregister = unregister;
      }).catch((error) => {
        if (disposed || states.get(element) !== state) return;
        element.dispatchEvent(new document.defaultView.CustomEvent('gss:error', {
          detail: error.diagnostic ?? { code: 'BROWSER_ERROR', message: String(error), span: { line: 1, column: 1, offset: 0 } },
          bubbles: true,
        }));
      });
    }
  };
  const observer = new document.defaultView.MutationObserver(() => {
    if (disposed || queued) return;
    queued = true;
    queueMicrotask(scan);
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, attributes: true, attributeFilter: ['type', 'nonce'], subtree: true });
  scan();
  return () => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    for (const state of states.values()) state.unregister?.();
    states.clear();
  };
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => observeStyles(document), { once: true });
  else observeStyles(document);
}
