# Release-readiness audit

Status: **private alpha candidate; not production-ready or approved for public release**. The npm package remains `private: true` and the Rust crate remains `publish = false`. No publication or deployment was performed.

This audit builds on `dd6e233`. It is an implementation-team audit with independently calculated test expectations, **not an independent human code review**. The results below are a local macOS ARM64 snapshot using Node 26.7.0 (plus isolated package verification on Node 22.12.0), Chromium 159.0.8154.6, Firefox 159.0, and Playwright WebKit 27.2. CI is configured for Node 24/Linux; that configuration is not evidence of a completed remote CI run. Narrow viewports are not real mobile devices.

## Reproduced defects and fixes

| Finding | Fix and regression |
| --- | --- |
| `npm pack` excluded `dist/wasm`, producing an unusable installation | Explicit package allowlist, prepack artifact check, and isolated tarball installation/build test |
| Build integration depended on a host-specific native executable | Tooling defaults to the packaged Wasm compiler under Node; `compileFile(path, { binary })` retains explicit native use |
| A binding named `__proto__` disappeared from DOM measurements | Null-prototype measurement dictionary; browser regression in all three engines |
| Generated Vite JavaScript interpreted a `__proto__` key as an object-literal prototype setter | Emit the program through `JSON.parse`; installed consumer exercises that binding name |
| `register(program, { signal })` did not cancel the whole registration | Respect pre-aborted signals and dispose controllers, observations, and injected CSS on abort |
| Disposing inside an activation event allowed execution to continue with a freed engine | Stop after disposal and suppress subsequent diagnostic/callback work; reentrant disposal regression |
| `connect()` accepted paths such as `value..invalid` | Exact bare-variable path validation |
| Serialized binding metadata could reclassify DOM geometry as an internal type | Validate the binding kind/selector/type combination before expansion and solving |
| Locked `serde_json` 1.0.154 was covered by RUSTSEC-2026-0649 and RUSTSEC-2026-0650 | Require 1.0.157, update the lockfile, rebuild artifacts, and rescan |

These findings demonstrate why successful demos alone were insufficient release evidence. The audit is bounded and does not establish that no defects remain.

## Evidence

- `npm run check`: formatting, Clippy, Rust integration tests, rustdoc, and Node tests pass.
- `tests/adversarial.rs`: 256 seeded two-variable systems checked against a closed-form solution, failed replacement rollback, 128 priority-allocation cases checked against a clamped analytic optimum, malformed typed model rejection, and 2,000 bounded random source strings without compiler panic. This is deterministic regression testing, not coverage-guided fuzzing or proof over arbitrary LPs.
- `npm run test:release`: seven adversarial/lifecycle cases in three browsers, including 120 mount/dispose cycles and 50 immediate detach/unregister cycles per engine. Exact style restoration and absence of retained markers are checked; this is not a long-duration leak study.
- Existing browser, lab, workspace, pure-CSS comparison, observatory, site, typed-input, and native-CSS capability suites run in all three engines. The matched pure-CSS suite now covers 102 geometry cases.
- Public-site and fixture production builds succeed. Production browser, typed-input, site, lab, workspace, pure, and observatory suites pass in all three engines. After the serde_json patch, Rust/Node checks, adversarial lifecycle tests, the installed package, and the production typed/site suites were repeated.
- `npm run test:package` packs the real artifact, installs it with lifecycle scripts disabled into a temporary application, compiles a stylesheet through the installed package, builds with installed Vite, and serves under `/audit/`. Browser checks cover emitted Wasm URLs, constraint-driven panel allocation, group changes, focus preservation, and CSS restoration. No symlink to the library checkout or host-native GSS binary is used. Tooling dependencies are installed from npm's populated local cache; this is not an empty-cache/offline-install guarantee.
- `cargo audit` initially found two `serde_json` advisories. After updating to 1.0.157, it reports zero vulnerabilities and no warnings against the fetched RustSec database. The initial database revision was `b5747e8b3a855e37e7667a550df07110e553de13`; no advisories were ignored.
- `npm audit --json` reported zero known advisories for the npm lockfile in this run. Dependency notices are generated from Cargo metadata and upstream license files and included in the tarball. Neither an advisory scan nor license metadata is a security/compliance certification.

The separate consumer in `tests/fixtures/consumer/` is a working integration test, not a deployed customer application. It proves installation and behavior, **not lower development cost than a specialized CSS/JavaScript implementation**.

## Performance snapshot

Run `npm run bench:release`. Full machine-readable results are saved in `test-results/release-performance.json`; CI uploads JSON evidence. This benchmark has no hard timing pass/fail threshold because host scheduling and browser timer precision vary.

Core Wasm is **926,426 bytes raw / 316,967 bytes gzip**, excluding browser runtime/glue JavaScript. Native-Wasm measurements below run the Wasm module in Node, include JSON input/output, and use 10 warmups followed by 30 samples. Each system has nonnegative numeric variables, strong preferred values, and a required shared budget.

| Solved numeric values | Median solve | p95 solve |
| --- | --- | --- |
| 8 | 0.54 ms | 0.69 ms |
| 24 | 1.23 ms | 1.40 ms |
| 48 | 3.05 ms | 3.19 ms |

The browser workload adds 24 actual DOM width outputs coupled to 24 numeric values. Each sample changes the shared budget and waits for reconciliation. After 5 warmups, 30 updates were measured.

| Browser | Input to stable event, median / p95 | Input to next frame opportunity, median / p95 |
| --- | --- | --- |
| Chromium | 37.7 / 40.1 ms | 50.0 / 51.0 ms |
| Firefox | 20.0 / 29.0 ms | 25.0 / 29.0 ms |
| WebKit | 39.0 / 40.0 ms | 50.0 / 51.0 ms |

The largest observed stable-event latency was 104 ms in Firefox (Chromium 40.1 ms; WebKit 41 ms). That outlier is retained in the JSON report. A stable event is not a guaranteed completed paint. These are local headless synthetic results, not a browser ranking, target-device SLA, or evidence of superiority over CSS. They do not justify a 60-fps dragging claim. The core still rebuilds its LP; no incremental tableau reuse was introduced.

Four batches of 150 repeated 24-variable solves each reached the same Wasm linear-memory size, 1,572,864 bytes. This is an allocator high-water mark, not live-heap measurement, JavaScript memory coverage, or proof that leaks are absent.

## Remaining gates

Before a public alpha:

1. **Independent review:** a reviewer who did not author this implementation should inspect solver validation, ownership restoration, reentrant events, connections, and package boundaries. Reproduce this report from a clean checkout; record findings and disposition. No such reviewer has signed off.
2. **Physical devices:** run Safari on an actual iPhone/iPad and Chrome on an Android device, covering font/image loading, viewport changes, focus, scrolling, and low-powered interaction latency. Desktop emulation is insufficient.
3. **Real product trial:** use the library in a maintained application with an actual changing-constraint requirement; compare implementation/change effort, recovery, accessibility, and runtime cost with its CSS/JavaScript alternative. The isolated fixture is a starting point, not this evidence.
4. **Distribution matrix:** execute CI on Linux/Node 24 and test the Windows consumer workflow before claiming those environments are verified. The isolated package test passes on macOS ARM64 with Node 22.12.0 and 26.7.0. The portable tarball removes host-binary dependence but is not itself cross-platform test evidence.
5. **Sustained/adversarial coverage:** add coverage-guided Rust/Wasm fuzzing, large ill-conditioned systems, longer browser sessions, and broader memory profiling. Current input-size limits do not provide a wall-clock execution budget for the main-thread solver.

Before production readiness, additionally define supported browsers, API/version compatibility, performance budgets, accessibility requirements, release provenance, security reporting, and maintenance ownership. Core recovery-policy options remain proposals; consumers must choose an application-level failure strategy.

## Reproduction

From a source checkout with the README build prerequisites:

```sh
npm ci
npm run build
npx playwright install chromium firefox webkit
npm run check
npm audit
cargo install cargo-audit --version 0.23.0 --locked
cargo audit
npm run test:release
npm run test:package
npm run bench:release
npm run test:browser
npm run test:lab
npm run test:workspace
npm run test:pure
npm run test:observatory
npm run test:typed
npm run test:site
npm run test:css
npm run build:example
npm run build:fixtures
GSS_TEST_PRODUCTION=1 npm run test:browser
GSS_TEST_PRODUCTION=1 npm run test:typed
GSS_TEST_PRODUCTION=1 npm run test:site
```

After dependency changes, run `cargo fetch --locked` and `npm run licenses`; review the resulting notices. For the complete production matrix see `.github/workflows/ci.yml`. Generated binaries, browser screenshots, and JSON results remain ignored; source tests and this qualified report are versioned.

## Scope added after the core audit

The optional solver laboratory and `extensions/` adapters add separate dependencies and numerical contracts. The earlier core audit does not establish production readiness for these additions. Their dedicated Rust, worker-protocol, and three-engine browser suites are documented in [solver extensions](solver-extensions.md). Independent numerical review, physical-device testing, solver-specific benchmarks, other bundlers/CSP configurations, and downstream license review remain outstanding.

The follow-up integration pass connects all five families to actual GSS scenes and adds numerical seeded cases, independent result validation, rendered-geometry checks, stale/cancelled draft cleanup, CSS/GSS failure retention, and repeated replacement tests. This strengthens the implementation evidence without closing independent review, physical-device, long-running memory, or general numerical certification gates.

The optional-engine tarball test now passes all five families in Chromium, Firefox, and WebKit under `/nested/solvers/` and a response-header CSP allowing same-origin scripts/workers/fetches plus Wasm compilation. This covers that explicit policy and Vite production packaging, not other bundlers, inline stylesheet injection, or all CSP deployments.
