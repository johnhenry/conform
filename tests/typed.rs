use gss_layout::{Rect, Session, Snapshot, ValueType, compile, solve};
use std::collections::BTreeMap;

fn snapshot() -> Snapshot {
    Snapshot {
        inputs: BTreeMap::new(),
        root: Rect {
            inline_size: 600.0,
            block_size: 400.0,
            ..Rect::default()
        },
        boxes: BTreeMap::from([(
            "card".into(),
            Rect {
                inline_size: 100.0,
                block_size: 60.0,
                ..Rect::default()
            },
        )]),
        rem: 16.0,
        em: 16.0,
        viewport_inline_size: 1000.0,
        viewport_block_size: 700.0,
    }
}
fn near(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-5, "{actual} != {expected}");
}

#[test]
fn external_inputs_update_one_session_without_changing_the_program() {
    let program=compile("@layout .canvas positioned explicit { input pointerX: length; card: one(.card); output card.x; card.x == pointerX !strong; card.x >= 0px; }").unwrap();
    assert_eq!(program.version, 4);
    let mut session = Session::new(program.layouts[0].clone());
    let mut input = snapshot();
    assert_eq!(session.solve(&input).unwrap_err().code, "missing-input");
    for (value, expected) in [(42.0, 42.0), (-20.0, 0.0), (123.0, 123.0)] {
        input.inputs.insert("pointerX".into(), value);
        let result = session.solve(&input).unwrap();
        near(result.boxes["card"].inline_start, expected);
        near(result.boxes["pointerX"].inline_size, value);
        assert!(!result.owned.contains_key("pointerX"));
    }
    input.inputs.insert("pointerX".into(), f64::NAN);
    assert_eq!(session.solve(&input).unwrap_err().code, "invalid-input");
    near(
        session.last_solution().unwrap().boxes["card"].inline_start,
        123.0,
    );
}

#[test]
fn scalar_and_signed_lengths_keep_dimensions_and_signs() {
    let program=compile("@layout .box explicit { input factor: number; var amount: number; var offset: signed-length; output amount as --amount; output offset as --offset; amount == factor / 2; offset == -20px; }").unwrap();
    let mut input = snapshot();
    input.inputs.insert("factor".into(), -0.5);
    let solution = solve(&program.layouts[0], &input).unwrap();
    near(solution.values["amount"].value, -0.25);
    near(solution.values["offset"].value, -20.0);
    assert_eq!(solution.values["amount"].value_type, ValueType::Number);
    assert_eq!(
        solution.values["offset"].value_type,
        ValueType::SignedLength
    );
    assert!(compile("@layout .box { var a: number; a == 10px; }").is_err());
    assert!(compile("@layout .box { var a: number; var b: number; a * b == 2; }").is_err());
    let legacy = compile("@layout .box { var gap: length; gap == -1px; }").unwrap();
    assert!(solve(&legacy.layouts[0], &snapshot()).is_err());
}

#[test]
fn virtual_rectangles_have_signed_positions_nonnegative_sizes_and_no_measurements() {
    let program=compile("@layout .canvas positioned explicit { virtual area: rect; card: one(.card); output card.x; output card.y; input card.width; input card.height; area.left == -20px; area.top == 30px; area.width == root.width / 2; area.height == 200px; center-inline(card, area); center-block(card, area); }").unwrap();
    let solution = solve(&program.layouts[0], &snapshot()).unwrap();
    near(solution.boxes["area"].inline_start, -20.0);
    near(solution.boxes["area"].inline_size, 300.0);
    near(solution.boxes["card"].inline_start, 80.0);
    near(solution.boxes["card"].block_start, 100.0);
    let invalid = compile("@layout .x { virtual area: rect; area.width == -1px; }").unwrap();
    assert!(solve(&invalid.layouts[0], &snapshot()).is_err());
}

#[test]
fn inputs_are_read_only_and_numeric_values_are_not_rectangles() {
    assert!(compile("@layout .x { input x: length; output x; }").is_err());
    assert!(compile("@layout .x { var x: number; x.height == 1px; }").is_err());
    let program = compile("@layout .x { input x: number; x == 2; }").unwrap();
    let mut input = snapshot();
    input.inputs.insert("x".into(), 3.0);
    assert_eq!(
        solve(&program.layouts[0], &input).unwrap_err().code,
        "unsatisfiable"
    );
}

#[test]
fn typed_inputs_work_in_measured_functions_and_linear_coefficients() {
    let program=compile("@layout .x explicit { input width: length; input ratio: number; card: one(.card); output card.width; card.width == min(width, root.width) * ratio; }").unwrap();
    let mut input = snapshot();
    input.inputs.insert("width".into(), 800.0);
    input.inputs.insert("ratio".into(), 0.5);
    near(
        solve(&program.layouts[0], &input).unwrap().boxes["card"].inline_size,
        300.0,
    );
}
