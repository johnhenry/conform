use gss_layout::{BindingKind, Layout, Rect, Session, Snapshot, ValueType, compile, solve};
use std::collections::BTreeMap;

fn snapshot() -> Snapshot {
    Snapshot {
        inputs: BTreeMap::new(),
        boxes: BTreeMap::new(),
        root: Rect {
            inline_size: 800.0,
            block_size: 600.0,
            ..Rect::default()
        },
        rem: 16.0,
        em: 16.0,
        viewport_inline_size: 1200.0,
        viewport_block_size: 800.0,
    }
}
fn next(seed: &mut u64) -> u64 {
    *seed = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    *seed >> 32
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-5, "{a} != {b}");
}

#[test]
fn seeded_systems_match_independent_closed_form_and_preserve_failed_sessions() {
    let mut seed = 0x475353;
    for _ in 0..256 {
        let budget = 100.0 + (next(&mut seed) % 2000) as f64;
        let ratio = 1.0 + (next(&mut seed) % 9) as f64;
        let offset = (next(&mut seed) % 200) as f64 - 100.0;
        let program=compile(&format!("@layout .x {{ var a: number; var b: number; a + b == {budget}; a == {ratio} * b + {offset}; a == -100 !strong; b == 9000 !weak; }}")).unwrap();
        let layout: Layout =
            serde_json::from_str(&serde_json::to_string(&program.layouts[0]).unwrap()).unwrap();
        let mut session = Session::new(layout.clone());
        let input = snapshot();
        let result = session.solve(&input).unwrap();
        let b = (budget - offset) / (ratio + 1.0);
        near(result.values["b"].value, b);
        near(result.values["a"].value, budget - b);
        let mut invalid = layout.clone();
        invalid.constraints.push(invalid.constraints[0].clone());
        assert!(session.replace(invalid, &input).is_err());
        assert_eq!(session.last_solution(), Some(&result));
        assert_eq!(session.solve(&input).unwrap(), result);
    }
}

#[test]
fn seeded_priority_allocations_match_clamped_analytic_optimum() {
    let mut seed = 37;
    for _ in 0..128 {
        let budget = 100.0 + (next(&mut seed) % 1000) as f64;
        let wanted = (next(&mut seed) % 2000) as f64 - 300.0;
        let source = format!(
            "@layout .x {{ var a: number; var b: number; a >= 0; b >= 0; a + b == {budget}; a == {wanted} !strong; b == 100000 !weak(1000000); }}"
        );
        let layout = compile(&source).unwrap();
        let result = solve(&layout.layouts[0], &snapshot()).unwrap();
        near(result.values["a"].value, wanted.clamp(0.0, budget));
        near(result.values["b"].value, budget - wanted.clamp(0.0, budget));
    }
}

#[test]
fn malformed_typed_models_cannot_reclassify_dom_geometry() {
    let program = compile(
        "@layout .x positioned explicit { card: one(.card); output card.x; card.x == -20px; }",
    )
    .unwrap();
    for value_type in [
        ValueType::Rect,
        ValueType::Number,
        ValueType::SignedLength,
        ValueType::Length,
    ] {
        let mut layout = program.layouts[0].clone();
        layout.bindings.get_mut("card").unwrap().value_type = Some(value_type);
        let mut input = snapshot();
        input.boxes.insert("card".into(), Rect::default());
        assert!(
            solve(&layout, &input).is_err(),
            "DOM bindings cannot carry {value_type:?}"
        );
    }
    let input = compile("@layout .x { input value: number; var result: number; result == value; }")
        .unwrap();
    for (kind, value_type) in [
        (BindingKind::Input, None),
        (BindingKind::Input, Some(ValueType::Rect)),
        (BindingKind::Virtual, Some(ValueType::Number)),
        (BindingKind::Variable, Some(ValueType::Rect)),
    ] {
        let mut layout = input.layouts[0].clone();
        let binding = layout.bindings.get_mut("value").unwrap();
        binding.kind = kind;
        binding.value_type = value_type;
        let mut data = snapshot();
        data.inputs.insert("value".into(), 1.0);
        assert!(
            solve(&layout, &data).is_err(),
            "Invalid binding metadata accepted"
        );
    }
}

#[test]
fn bounded_source_mutations_never_panic() {
    let tokens = [
        "@layout",
        ".x",
        "{",
        "}",
        "var",
        "input",
        "virtual",
        ":",
        ";",
        "number",
        "rect",
        "one(.card)",
        "==",
        "<=",
        "!strong",
        "(",
        ")",
        "a",
        "a.width",
        "1e999",
        "-1",
        "/*",
        "*/",
        "é",
        "💥",
        "\"",
        "each(x in items)",
        "root.width",
        "+",
        "/",
    ];
    let mut seed = 0x1234;
    for _ in 0..2000 {
        let source = (0..(next(&mut seed) % 80 + 1))
            .map(|_| tokens[next(&mut seed) as usize % tokens.len()])
            .collect::<Vec<_>>()
            .join(" ");
        assert!(
            std::panic::catch_unwind(|| compile(&source)).is_ok(),
            "Compiler panicked on {source}"
        );
    }
}
