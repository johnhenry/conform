# Conform — property relationships in JavaScript

Use CSS for ordinary layout. Use Conform when changing relationships between objects must survive edits, or report a rejected request explicitly.

```js
import {createLayout, share, equal} from '@johnhenry/conform';
const layout = createLayout({bounds:{width:760,height:420},objects:{
  photo:{x:32,y:60,width:140,height:90},
  caption:{x:196,y:60,width:100,height:80},
}});
const {photo,caption}=layout.refs;
layout.add(share([photo.width,caption.width]),
  equal(caption.left,photo.right.plus(24)));
layout.edit(photo.width,180);
console.log(layout.values);
```

`share` makes properties equal. `distribute` divides a total among expressions. Derived edges and centers are expressions too. There is one geometry model, one transaction/history API, and one JavaScript affine engine. Original objects and names both identify members; the library does not mutate those objects or bind DOM elements automatically.

[Live workspace](https://johnhenry.github.io/conform/) · [API examples](https://johnhenry.github.io/conform/api.html) · [Solver lab](https://johnhenry.github.io/conform/extensions.html)

## Run

Node.js 22.12+ and npm are required for the main demos.

```sh
npm ci
npm run dev
```

[Workspace](http://127.0.0.1:4173/) is the landing page: forms and editable code, presets, drag/resize, undo, and conflict recovery. [API](http://127.0.0.1:4173/api.html) explains the property model with a complete method reference. [Solver lab](http://127.0.0.1:4173/extensions.html) covers specialized algorithms; some adapters require separately generated assets, as explained in its guide.

## Verify

```sh
npm run test:model
npm run test:types
npm run build:example
GSS_TEST_PRODUCTION=1 npm run test:demo-shell
GSS_TEST_PRODUCTION=1 npm run test:editor
GSS_TEST_PRODUCTION=1 npm run test:api
```

Install browser engines with `npx playwright install chromium firefox webkit`. Production output is `site/dist/`.

Experimental local package. This is a breaking API cleanup: the package root and `@johnhenry/conform/model` now export the same property model. The old `/relationships`, `/affine`, `/compiler`, `/vite`, and `/auto` entry points are no longer exported. Old helpers are not compatibility aliases.

`createModel` adds nested scalar variables; `createPalette` adds OKLCH channel references backed by the same model. All use `share`, `equal`, `atLeast`, `atMost`, `distribute`, and `sum`, with atomic edits and history. See [colors](docs/colors.md) for gamut and hue limitations.

[Documentation](docs/README.md) · [Model and migration](docs/model.md) · [Workspace](docs/editor.md) · [Solver lab](docs/solver-lab.md)

Optional [recipes](docs/recipes.md) live in `@johnhenry/conform/recipes`: alignment, equal dimensions, directional gaps, centering, and hue complements. They return the same rule descriptors; no separate solver or editing policy.

Signature conventions: collection recipes take arrays; directional recipes take `(subject, reference, options)`; preferences live in the final options object. `add` and `replace` accept nested rule groups directly. Palette color patches are atomic, and gestures distinguish object patches from scalar numbers.

Specialized runners support automatic disposal: `using runner = createGeometryRunner();` followed by `await runner.run(model)` inside the same scope. See [runner lifetime and runtime requirements](docs/solver-lab.md#automatic-runner-disposal).
