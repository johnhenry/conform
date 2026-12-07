//! Constraint layout with a CSS-like compiler and a platform-independent solver.
//!
//! ```
//! use gss_layout::{compile, solve, Rect, Snapshot};
//! use std::collections::BTreeMap;
//!
//! let program = compile("@layout .card { image: one(.image); image.inline-size == root.inline-size / 2; }")?;
//! let snapshot = Snapshot {
//!     inputs: BTreeMap::new(),
//!     root: Rect { inline_size: 600.0, block_size: 400.0, ..Rect::default() },
//!     boxes: BTreeMap::from([("image".into(), Rect { inline_size: 100.0, block_size: 80.0, ..Rect::default() })]),
//!     rem: 16.0, em: 16.0, viewport_inline_size: 1200.0, viewport_block_size: 800.0,
//! };
//! let solution = solve(&program.layouts[0], &snapshot)?;
//! assert!((solution.boxes["image"].inline_size - 300.0).abs() < 1e-5);
//! # Ok::<(), gss_layout::Diagnostic>(())
//! ```

pub mod compiler;
pub mod model;
pub mod solver;

pub use compiler::compile;
pub use model::*;
pub use solver::{Session, solve};

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use wasm_bindgen::prelude::*;

    fn js_error(error: impl std::fmt::Display) -> JsValue {
        JsValue::from_str(&error.to_string())
    }

    fn diagnostic(error: Diagnostic) -> JsValue {
        JsValue::from_str(&serde_json::to_string(&error).unwrap_or_else(|_| error.to_string()))
    }

    #[wasm_bindgen]
    pub fn compile_gss(source: &str) -> Result<String, JsValue> {
        serde_json::to_string(&compile(source).map_err(diagnostic)?).map_err(js_error)
    }

    #[wasm_bindgen]
    pub struct LayoutEngine {
        session: Session,
    }

    #[wasm_bindgen]
    impl LayoutEngine {
        #[wasm_bindgen(constructor)]
        pub fn new(layout_json: &str) -> Result<LayoutEngine, JsValue> {
            let layout = serde_json::from_str(layout_json).map_err(js_error)?;
            Ok(Self {
                session: Session::new(layout),
            })
        }

        pub fn solve(&mut self, snapshot_json: &str) -> Result<String, JsValue> {
            let snapshot = serde_json::from_str(snapshot_json).map_err(js_error)?;
            let solution = self.session.solve(&snapshot).map_err(diagnostic)?;
            serde_json::to_string(&solution).map_err(js_error)
        }

        pub fn replace(
            &mut self,
            layout_json: &str,
            snapshot_json: &str,
        ) -> Result<String, JsValue> {
            let layout = serde_json::from_str(layout_json).map_err(js_error)?;
            let snapshot = serde_json::from_str(snapshot_json).map_err(js_error)?;
            let solution = self
                .session
                .replace(layout, &snapshot)
                .map_err(diagnostic)?;
            serde_json::to_string(&solution).map_err(js_error)
        }

        pub fn last_solution(&self) -> Result<String, JsValue> {
            serde_json::to_string(&self.session.last_solution()).map_err(js_error)
        }
    }
}
