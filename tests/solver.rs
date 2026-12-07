use gss_layout::{
    BinaryOp, Expr, Layout, Mode, Property, Rect, Session, Snapshot, Unit, compile, solve,
};
use std::collections::BTreeMap;

fn layout(rules: &str) -> Layout {
    compile(&format!(
        "@layout .stage positioned {{\n a: one(.a);\n b: one(.b);\n{rules}\n}}"
    ))
    .unwrap()
    .layouts
    .remove(0)
}

fn snapshot() -> Snapshot {
    Snapshot {
        inputs: BTreeMap::new(),
        root: Rect {
            inline_size: 800.0,
            block_size: 600.0,
            ..Rect::default()
        },
        boxes: BTreeMap::from([
            (
                "a".into(),
                Rect {
                    inline_start: 10.0,
                    block_start: 20.0,
                    inline_size: 100.0,
                    block_size: 180.0,
                },
            ),
            (
                "b".into(),
                Rect {
                    inline_start: 30.0,
                    block_start: 40.0,
                    inline_size: 200.0,
                    block_size: 48.0,
                },
            ),
        ]),
        rem: 16.0,
        em: 20.0,
        viewport_inline_size: 1200.0,
        viewport_block_size: 900.0,
    }
}

fn near(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() < 1e-5,
        "expected {expected}, got {actual}"
    );
}

#[test]
fn root_geometry_is_a_fixed_input() {
    let result = solve(
        &layout("a.inline-size == root.inline-size / 2;"),
        &snapshot(),
    )
    .unwrap();
    near(result.boxes["a"].inline_size, 400.0);
    let error = solve(&layout("root.inline-size == 400px;"), &snapshot()).unwrap_err();
    assert_eq!(error.code, "unsatisfiable");
    assert!(error.message.contains("measured inputs"));
}

#[test]
fn many_weak_preferences_cannot_outvote_strong() {
    let mut rules = String::from("a.inline-size == 80px !strong;\n");
    for _ in 0..1200 {
        rules.push_str("a.inline-size == 20px !weak;\n");
    }
    let result = solve(&layout(&rules), &snapshot()).unwrap();
    near(result.boxes["a"].inline_size, 80.0);
    assert_eq!(result.violations.len(), 1200);
    for violation in result.violations {
        near(violation.error, 60.0);
    }
}

#[test]
fn tiers_are_optimized_in_order_before_stays() {
    let result = solve(&layout("a.inline-size >= 50px !strong; a.inline-size == 70px !medium; a.inline-size == 90px !weak;"), &snapshot()).unwrap();
    near(result.boxes["a"].inline_size, 70.0);
    assert_eq!(result.violations.len(), 1);
    near(result.violations[0].error, 20.0);
}

#[test]
fn algebraically_scaled_preferences_have_the_same_cost() {
    let mut input = snapshot();
    input.boxes.get_mut("a").unwrap().inline_size = 50.0;
    let result = solve(
        &layout("a.inline-size == 100px !weak; a.inline-size * 2 == 0px !weak;"),
        &input,
    )
    .unwrap();
    near(result.boxes["a"].inline_size, 50.0);
    near(result.violations[0].error, 50.0);
    near(result.violations[1].error, 100.0);
}

#[test]
fn compatible_cycles_are_solved_simultaneously() {
    let result = solve(
        &layout("a.inline-size == b.inline-size * 2; b.inline-size == a.inline-size - 100px;"),
        &snapshot(),
    )
    .unwrap();
    near(result.boxes["a"].inline_size, 200.0);
    near(result.boxes["b"].inline_size, 100.0);
}

#[test]
fn required_conflict_points_to_the_first_failing_prefix() {
    let problem =
        layout("a.inline-size == 100px;\na.inline-size == 200px;\nb.inline-size == 300px;");
    let error = solve(&problem, &snapshot()).unwrap_err();
    assert_eq!(error.code, "unsatisfiable");
    assert_eq!(error.span, problem.constraints[1].span);
    assert!(error.message.contains(&problem.constraints[1].id));
}

#[test]
fn sizes_cannot_be_negative() {
    let error = solve(&layout("a.inline-size == -10px;"), &snapshot()).unwrap_err();
    assert_eq!(error.code, "unsatisfiable");
    assert!(error.message.contains("nonnegative"));
}

#[test]
fn derived_edges_use_browser_height_when_height_is_not_owned() {
    let problem = layout(
        "a.inline-size == 384px; a.block-start == 32px; center-inline(a, root); below(b, a, gap: 16px); center-inline(b, a); match-inline-size(b, a);",
    );
    let result = solve(&problem, &snapshot()).unwrap();
    near(result.boxes["a"].inline_start, 208.0);
    near(result.boxes["b"].inline_start, 208.0);
    near(result.boxes["b"].block_start, 228.0);
    near(result.boxes["a"].block_size, 180.0);
    near(result.boxes["b"].block_size, 48.0);
    assert!(!result.owned["a"].contains(&Property::BlockSize));
}

#[test]
fn explicit_height_participates_in_derived_edges() {
    let problem = layout(
        "a.block-start == 10px; a.block-size == 200px; b.block-start == a.block-end + 20px;",
    );
    let result = solve(&problem, &snapshot()).unwrap();
    near(result.boxes["a"].block_size, 200.0);
    near(result.boxes["b"].block_start, 230.0);
}

#[test]
fn units_and_input_only_functions_are_evaluated() {
    let problem = layout(
        "a.inline-size == min(24rem, root.inline-size - 2rem); b.inline-size == clamp(5em, 10vw, 20rem); a.block-size == 10vh;",
    );
    let result = solve(&problem, &snapshot()).unwrap();
    near(result.boxes["a"].inline_size, 384.0);
    near(result.boxes["b"].inline_size, 120.0);
    near(result.boxes["a"].block_size, 90.0);
}

#[test]
fn required_inequality_uses_the_nearest_measured_value() {
    let result = solve(
        &layout("a.inline-size >= 120px; a.inline-size <= 140px;"),
        &snapshot(),
    )
    .unwrap();
    near(result.boxes["a"].inline_size, 120.0);
}

#[test]
fn preferences_for_inequalities_report_only_violations() {
    let result = solve(
        &layout(
            "a.inline-size == 100px; a.inline-size >= 120px !strong; a.inline-size <= 140px !weak;",
        ),
        &snapshot(),
    )
    .unwrap();
    assert_eq!(result.violations.len(), 1);
    near(result.violations[0].error, 20.0);
}

#[test]
fn invalid_measurements_are_rejected_before_the_lp() {
    let mut input = snapshot();
    input.root.inline_size = f64::NAN;
    assert_eq!(
        solve(&layout("a.inline-size == 100px;"), &input)
            .unwrap_err()
            .code,
        "invalid-measurement"
    );
    input = snapshot();
    input.boxes.get_mut("a").unwrap().block_size = -1.0;
    assert_eq!(
        solve(&layout("a.inline-size == 100px;"), &input)
            .unwrap_err()
            .code,
        "invalid-measurement"
    );
    input = snapshot();
    input.rem = 0.0;
    assert_eq!(
        solve(&layout("a.inline-size == 100px;"), &input)
            .unwrap_err()
            .code,
        "invalid-measurement"
    );
}

#[test]
fn missing_measurements_identify_the_binding() {
    let mut input = snapshot();
    input.boxes.remove("a");
    let error = solve(&layout("a.inline-size == 100px;"), &input).unwrap_err();
    assert_eq!(error.code, "missing-measurement");
    assert!(error.message.contains("'a'"));
}

#[test]
fn programmatic_models_cannot_bypass_expression_validation() {
    let mut problem = layout("a.inline-size == 100px;");
    problem.constraints[0].rhs = Expr::Binary {
        op: BinaryOp::Mul,
        left: Box::new(Expr::Reference {
            binding: "a".into(),
            property: Property::InlineSize,
        }),
        right: Box::new(Expr::Reference {
            binding: "b".into(),
            property: Property::InlineSize,
        }),
    };
    assert!(solve(&problem, &snapshot()).is_err());
    problem.constraints[0].rhs = Expr::Literal {
        value: f64::INFINITY,
        unit: Unit::Px,
    };
    assert!(solve(&problem, &snapshot()).is_err());
    problem.constraints[0].rhs = Expr::Reference {
        binding: "missing".into(),
        property: Property::InlineSize,
    };
    assert!(solve(&problem, &snapshot()).is_err());
}

#[test]
fn flow_cannot_acquire_position_ownership_from_json() {
    let mut problem = layout("a.block-start == 20px;");
    problem.mode = Mode::Flow;
    assert!(solve(&problem, &snapshot()).is_err());
}

#[test]
fn session_rejects_failed_measurement_update_without_losing_last_result() {
    let mut session = Session::new(layout(
        "a.inline-size == root.inline-size; a.inline-size >= 500px;",
    ));
    let first = session.solve(&snapshot()).unwrap();
    let mut input = snapshot();
    input.root.inline_size = 400.0;
    assert!(session.solve(&input).is_err());
    assert_eq!(session.last_solution(), Some(&first));
    assert!(session.solve(&snapshot()).is_ok());
}

#[test]
fn failed_replacement_preserves_both_layout_and_last_solution() {
    let mut session = Session::new(layout("a.inline-size == 100px;"));
    let first = session.solve(&snapshot()).unwrap();
    assert!(
        session
            .replace(layout("a.inline-size == -1px;"), &snapshot())
            .is_err()
    );
    assert_eq!(session.last_solution(), Some(&first));
    near(
        session.solve(&snapshot()).unwrap().boxes["a"].inline_size,
        100.0,
    );
    session
        .replace(layout("a.inline-size == 200px;"), &snapshot())
        .unwrap();
    near(
        session.solve(&snapshot()).unwrap().boxes["a"].inline_size,
        200.0,
    );
}

#[test]
fn measurement_changes_preserve_linear_invariants() {
    let problem = layout(
        "a.inline-size + b.inline-size == root.inline-size; a.inline-size == b.inline-size * 2;",
    );
    for width in [0.0, 1.0, 3.0, 47.0, 300.0, 800.0, 1234.5, 10000.0] {
        let mut input = snapshot();
        input.root.inline_size = width;
        let result = solve(&problem, &input).unwrap();
        near(
            result.boxes["a"].inline_size + result.boxes["b"].inline_size,
            width,
        );
        near(
            result.boxes["a"].inline_size,
            result.boxes["b"].inline_size * 2.0,
        );
    }
}

#[test]
fn no_constraints_preserves_measurements_without_claiming_ownership() {
    let input = snapshot();
    let result = solve(&layout(""), &input).unwrap();
    assert_eq!(result.boxes, input.boxes);
    assert!(result.owned.is_empty());
}
