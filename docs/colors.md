# Color relationships

```js
import {createPalette,share,equal} from '@johnhenry/constrain';
const palette=createPalette({colors:{
  brand:{lightness:.65,chroma:.08,hue:30},
  accent:{lightness:.65,chroma:.08,hue:210},
}});
const brand=palette.color('brand'), accent=palette.color('accent');
palette.add(share([brand.lightness,accent.lightness]),
  share([brand.chroma,accent.chroma]),
  equal(accent.hue,brand.hue.plus(180)));
palette.edit(brand.hue,70);
element.style.background=palette.css('accent');
```

`createPalette` accepts explicit OKLCH channels, not arbitrary CSS strings. Lightness is 0–1, chroma is nonnegative, hue is degrees, and alpha defaults to 1 with bounds 0–1. `color(nameOrOriginalObject)` returns stable owned references; `variable('brand.hue')` returns the same hue reference. Other groups and offsets use ordinary `share` and `equal`; use inequalities for channel ranges. There is no separate complementary-color helper or color-only constraint syntax.

Hue remains an unwrapped affine number. CSS serialization wraps it into [0,360). For example, hue 580 serializes as 220. The solver does not choose the shortest angular path or solve modulo equations: three exact +120° offsets forming a cycle are contradictory as ordinary affine equalities. Explicitly choose which wrap/branch your application means. Hue remains editable even at zero chroma, where it does not visibly affect the color.

Default `gamut: 'srgb'` validates the candidate’s linear sRGB channels before committing. Out-of-gamut candidates return `{ ok: false, outcome: 'rejected', reason: 'domain', category: 'conflict', message, values }` and leave values, rules, and undo history intact. An initially out-of-gamut palette throws. This is post-solve validation, not gamut-constrained optimization: another feasible in-gamut palette might exist, but the model does not search for it. Reduce chroma, change the relationship, or use a different policy explicitly.

`gamut: 'css'` permits out-of-sRGB OKLCH output and delegates display conversion to the browser. Browser gamut mapping can change the displayed channel relationships; the library does not silently clip its accepted values. Conversion matrices and a linear-channel tolerance of 1e-7 follow [CSS Color 4 conversion reference](https://www.w3.org/TR/css-color-4/#color-conversion-code). Required affine constraints are separately checked at normalized tolerance 1e-6.

A 180° hue offset means an OKLCH hue complement. It does not guarantee visual harmony or readable contrast. Contrast depends nonlinearly on the rendered foreground, background, alpha/compositing, and chosen metric; this API does not solve it. No arbitrary CSS-color parser, automatic gamut optimization, cyclic-angle solver, or contrast solver is included.

Use CSS relative colors, custom properties, and color-mix for one-way derivation from one source. Use this model when multiple values are independently editable, relationships persist bidirectionally, and the application needs atomic failure recovery. Keep typography, presentation, and ordinary layout in CSS.

## Atomic edits and gestures

`palette.edit(brand, {hue:70, chroma:.06})` accepts a color facade, its original registered object, or its name. All provided channels become simultaneous strong edit preferences; required relationships and bounds can limit the accepted values. A patch must be a nonempty plain object of known numeric channels. If the combined candidate fails gamut validation, no channel or history entry is committed.

`palette.edit(brand.hue,70)` and `palette.edit('brand.hue',70)` remain scalar edits. `palette.beginEdit(brand)` takes channel patches in `update`; `palette.beginEdit(brand.hue)` takes numbers. `commit` records one undo operation and `cancel` restores the initial palette. Closed gestures throw; wrong update shapes return an invalid result. For example, changing lightness and chroma to zero together can yield valid black even if changing lightness alone would be rejected by gamut validation.
