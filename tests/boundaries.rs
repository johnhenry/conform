use gss_layout::{Rect, Snapshot, compile, solve};
use std::collections::BTreeMap;

fn snapshot() -> Snapshot {
    Snapshot {
        inputs: BTreeMap::new(),
        root: Rect {
            inline_size: 600.0,
            block_size: 400.0,
            ..Rect::default()
        },
        boxes: BTreeMap::from_iter(["a", "b", "c"].map(|name| {
            (
                name.into(),
                Rect {
                    inline_size: 100.0,
                    block_size: 40.0,
                    ..Rect::default()
                },
            )
        })),
        rem: 16.0,
        em: 16.0,
        viewport_inline_size: 1000.0,
        viewport_block_size: 700.0,
    }
}

fn source(extra: &str) -> String {
    format!(
        "@layout .workspace explicit {{
        a: one(.a); b: one(.b); c: one(.c);
        output a.width; output b.width; output c.width;
        budget: a.width + b.width + c.width == root.width;
        ratio: a.width == 2 * b.width;
        offset: c.width == a.width - 60px;
        {extra}
    }}"
    )
}

#[test]
fn simultaneous_relationships_can_be_solved_or_algebraically_eliminated() {
    let program = compile(&source("")).unwrap();
    for budget in [300.0, 600.0, 900.0] {
        let mut input = snapshot();
        input.root.inline_size = budget;
        let result = solve(&program.layouts[0], &input).unwrap();
        // A fixed system also has closed-form expressions usable in CSS calc().
        let b = (budget + 60.0) / 5.0;
        for (name, expected) in [("a", 2.0 * b), ("b", b), ("c", 2.0 * b - 60.0)] {
            assert!((result.boxes[name].inline_size - expected).abs() < 1e-5);
        }
    }
}

#[test]
fn impossible_required_rule_differs_from_unmet_preference() {
    let hard = compile(&source("cap: a.width <= 200px;")).unwrap();
    assert_eq!(
        solve(&hard.layouts[0], &snapshot()).unwrap_err().code,
        "unsatisfiable"
    );
    let soft = compile(&source("cap: a.width <= 200px !strong;")).unwrap();
    let solution = solve(&soft.layouts[0], &snapshot()).unwrap();
    let violation = solution
        .violations
        .iter()
        .find(|v| v.constraint_id == "cap")
        .unwrap();
    assert!((violation.error - 64.0).abs() < 1e-5);
}

#[test]
fn changing_relationship_graphs_recomputes_the_solution() {
    for (rules, expected) in [
        (source(""), [264.0, 132.0, 204.0]),
        (
            source("").replace("a.width == 2 * b.width", "a.width == b.width"),
            [220.0, 220.0, 160.0],
        ),
        (
            source("").replace("c.width == a.width - 60px", "c.width == b.width"),
            [300.0, 150.0, 150.0],
        ),
    ] {
        let program = compile(&rules).unwrap();
        let solution = solve(&program.layouts[0], &snapshot()).unwrap();
        for (name, width) in ["a", "b", "c"].into_iter().zip(expected) {
            assert!((solution.boxes[name].inline_size - width).abs() < 1e-5);
        }
    }
}
