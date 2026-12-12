const declarations = (style, indent = '  ') => Array.from(style, name => `${indent}${name}: ${style.getPropertyValue(name)}${style.getPropertyPriority(name) ? ' !important' : ''};`).join('\n');
const formatRule = rule => {
  if (rule.cssRules) {
    const heading=rule.cssText.slice(0,rule.cssText.indexOf('{')).trim();
    return `${heading} {\n${Array.from(rule.cssRules,formatRule).join('\n\n').split('\n').map(line=>`  ${line}`).join('\n')}\n}`;
  }
  if (rule.selectorText && rule.style) return `${rule.selectorText} {\n${declarations(rule.style)}\n}`;
  return rule.cssText;
};

/** Show the styles actually loaded by the page, including production bundles.
 * @example showStylesheet(document.querySelector('#stylesheet-source'));
 */
export const showStylesheet = target => {
  target.textContent=Array.from(document.styleSheets, sheet => Array.from(sheet.cssRules,formatRule).join('\n\n')).join('\n\n');
};
