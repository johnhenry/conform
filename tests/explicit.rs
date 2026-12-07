use gss_layout::{Property, Rect, Snapshot, compile, solve};
use std::collections::BTreeMap;

fn snapshot() -> Snapshot {
    Snapshot {
        inputs: BTreeMap::new(),
        root: Rect {
            inline_size: 900.0,
            block_size: 400.0,
            ..Rect::default()
        },
        boxes: BTreeMap::from([
            (
                "photo".into(),
                Rect {
                    inline_size: 300.0,
                    block_size: 100.0,
                    ..Rect::default()
                },
            ),
            (
                "caption".into(),
                Rect {
                    inline_size: 80.0,
                    block_size: 40.0,
                    ..Rect::default()
                },
            ),
        ]),
        rem: 16.0,
        em: 16.0,
        viewport_inline_size: 1200.0,
        viewport_block_size: 800.0,
    }
}

#[test]
fn explicit_inputs_remain_measured_and_only_outputs_are_owned() {
    let program = compile("@layout .card explicit { photo: one(.photo); caption: one(.caption); input photo.width; output caption.width; caption.width == photo.width; }").unwrap();
    assert_eq!(program.version, 2);
    let solution = solve(&program.layouts[0], &snapshot()).unwrap();
    assert_eq!(solution.boxes["photo"].inline_size, 300.0);
    assert!((solution.boxes["caption"].inline_size - 300.0).abs() < 1e-5);
    assert_eq!(solution.owned.len(), 1);
    assert_eq!(solution.owned["caption"], vec![Property::InlineSize]);
}

#[test]
fn measured_inputs_work_in_functions_and_labels_survive() {
    let program = compile("@layout .card when(min-width: 720px) { photo: one(.photo); caption: one(.caption); input photo.width; output caption.width as --caption-width; caption.width <= 200px; prefer-caption: caption.width == min(photo.width, 400px) !strong; }").unwrap();
    let layout = &program.layouts[0];
    assert_eq!(layout.min_width, Some(720.0));
    assert_eq!(
        layout.access.as_ref().unwrap()[1].css_variable.as_deref(),
        Some("--caption-width")
    );
    let result = solve(layout, &snapshot()).unwrap();
    assert_eq!(result.violations[0].constraint_id, "prefer-caption");
    assert!((result.violations[0].error - 100.0).abs() < 1e-5);
}

#[test]
fn undeclared_duplicate_and_invalid_access_is_rejected() {
    for (rules, code) in [
        (
            "output caption.width; caption.width == photo.width;",
            "undeclared_access",
        ),
        ("input photo.width; output photo.width;", "duplicate_access"),
        ("output root.width;", "access_binding"),
        (
            "output caption.width as --x; output photo.width as --x;",
            "css_variable",
        ),
        ("input photo.width as --x;", "access_syntax"),
        ("output caption.right;", "derived_output"),
        ("caption.width == photo.width;", "undeclared_access"),
        (
            "output caption.width; a: caption.width == 20px; a: caption.width == 30px;",
            "constraint_id",
        ),
    ] {
        let error = compile(&format!(
            "@layout .card explicit {{ photo: one(.photo); caption: one(.caption); {rules} }}"
        ))
        .unwrap_err();
        assert_eq!(error.code, code, "{rules}");
    }
}

#[test]
fn declarations_enable_strict_mode_even_without_explicit_keyword() {
    let error = compile("@layout .card { photo: one(.photo); caption: one(.caption); output caption.width; caption.width == photo.width; }").unwrap_err();
    assert_eq!(error.code, "undeclared_access");
    assert_eq!(
        compile("@layout .card { photo: one(.photo); photo.width == 200px; }")
            .unwrap()
            .version,
        1
    );
}

#[test]
fn deserialized_access_is_validated_by_solver() {
    let mut program =
        compile("@layout .card { photo: one(.photo); input photo.width; photo.width >= 0px; }")
            .unwrap();
    let entry = &mut program.layouts[0].access.as_mut().unwrap()[0];
    entry.css_variable = Some("color".into());
    assert_eq!(
        solve(&program.layouts[0], &snapshot()).unwrap_err().code,
        "css_variable"
    );
}

#[test]
fn labels_cannot_recurse_and_conditions_are_bounded() {
    let error = compile("@layout .card { a: b: root.width == 0px; }").unwrap_err();
    assert_eq!(error.code, "constraint_label");
    for condition in ["-1px", "NaNpx", "10rem", "1e20px"] {
        assert_eq!(
            compile(&format!("@layout .card when(min-width: {condition}) {{ }}"))
                .unwrap_err()
                .code,
            "activation_condition"
        );
    }
}

fn collection_snapshot(count: usize) -> Snapshot {
    let mut snapshot = snapshot();
    snapshot.boxes.clear();
    for index in 0..count {
        snapshot.boxes.insert(
            format!("@items/{index}"),
            Rect {
                inline_size: 100.0,
                block_size: 20.0,
                ..Rect::default()
            },
        );
    }
    snapshot
}

#[test]
fn collections_expand_and_empty_aggregates_are_defined() {
    let program = compile("@layout .row explicit { items: all(> .item); each(item in items) { output item.width; item.width >= 40px; preferred: item.width == 200px !strong; } sum(items.width) + max(0, count(items) - 1) * 12px <= root.width; }").unwrap();
    assert_eq!(program.version, 3);
    for count in [0, 1, 4, 8] {
        let result = solve(&program.layouts[0], &collection_snapshot(count)).unwrap();
        assert_eq!(result.boxes.len(), count);
        assert_eq!(result.owned.len(), count);
        let total: f64 = result.boxes.values().map(|b| b.inline_size).sum();
        assert!(total + count.saturating_sub(1) as f64 * 12.0 <= 900.001);
        assert!(result.boxes.values().all(|b| b.inline_size >= 39.999));
    }
}

#[test]
fn adjacent_and_zip_are_explicit_and_strict() {
    let adjacent = compile("@layout .row explicit { items: all(.item); each(item in items) { output item.width; } adjacent(a, b in items) { b.width == a.width + 10px; } sum(items.width) == 330px; }").unwrap();
    let result = solve(&adjacent.layouts[0], &collection_snapshot(3)).unwrap();
    assert!((result.boxes["@items/0"].inline_size - 100.0).abs() < 1e-5);
    assert!((result.boxes["@items/2"].inline_size - 120.0).abs() < 1e-5);
    let zipped = compile("@layout .row explicit { items: all(.item); labels: all(.label); each(item in items) { output item.width; } each(label in labels) { input label.width; } zip(item, label in items, labels) { item.width == label.width + 20px; } }").unwrap();
    assert_eq!(
        solve(&zipped.layouts[0], &collection_snapshot(2))
            .unwrap_err()
            .code,
        "zip_cardinality"
    );
    let mut inputs = collection_snapshot(2);
    for i in 0..2 {
        inputs.boxes.insert(
            format!("@labels/{i}"),
            Rect {
                inline_size: 50.0 + i as f64 * 10.0,
                ..Rect::default()
            },
        );
    }
    let result = solve(&zipped.layouts[0], &inputs).unwrap();
    assert!((result.boxes["@items/1"].inline_size - 80.0).abs() < 1e-5);
}

#[test]
fn internal_lengths_weights_and_measured_extrema() {
    let program = compile("@layout .row explicit { items: all(.item); var widest: length; output widest as --widest; each(item in items) { input item.width; } widest == max(items.width); }").unwrap();
    let mut inputs = collection_snapshot(2);
    inputs.boxes.get_mut("@items/1").unwrap().inline_size = 180.0;
    let result = solve(&program.layouts[0], &inputs).unwrap();
    assert!((result.boxes["widest"].inline_size - 180.0).abs() < 1e-5);
    assert_eq!(result.owned.len(), 1);
    assert_eq!(
        solve(&program.layouts[0], &collection_snapshot(0))
            .unwrap_err()
            .code,
        "empty_aggregate"
    );
    let weighted =
        compile("@layout .row { var gap: length; gap == 10px !strong(2); gap == 20px !strong; }")
            .unwrap();
    assert!(
        (solve(&weighted.layouts[0], &collection_snapshot(0))
            .unwrap()
            .boxes["gap"]
            .inline_size
            - 10.0)
            .abs()
            < 1e-5
    );
}

#[test]
fn optional_bindings_and_groups_release_constraints() {
    let mut program = compile("@layout .row explicit { badge: optional(.badge); when present(badge) { output badge.width; badge.width == 80px; } }").unwrap();
    assert!(
        solve(&program.layouts[0], &collection_snapshot(0))
            .unwrap()
            .owned
            .is_empty()
    );
    let mut inputs = collection_snapshot(0);
    inputs.boxes.insert("badge".into(), Rect::default());
    assert!(
        (solve(&program.layouts[0], &inputs).unwrap().boxes["badge"].inline_size - 80.0).abs()
            < 1e-5
    );
    program = compile("@layout .row explicit { badge: one(.badge); group wide { output badge.width; prefer: badge.width == 120px; } }").unwrap();
    let result = solve(&program.layouts[0], &inputs).unwrap();
    assert_eq!(result.constraints[0].id, "wide/prefer");
    program.layouts[0].blocks[0].enabled = false;
    assert!(
        solve(&program.layouts[0], &inputs)
            .unwrap()
            .owned
            .is_empty()
    );
}

#[test]
fn templates_are_validated_even_when_no_items_exist() {
    for source in [
        "@layout .row explicit { items: all(.item); each(item in items) { output item.width; item.width == item.height; } }",
        "@layout .row { items: all(.item); items.width == 40px; }",
        "@layout .row { badge: optional(.badge); badge.width == 40px; }",
        "@layout .row { items: all(.item); each(items in items) { items.width == 40px; } }",
        "@layout .row { items: all(.item); each(item in items) { item.width == max(items.width); } }",
    ] {
        assert!(compile(source).is_err(), "{source}");
    }
}

#[test]
fn collection_limits_and_conflict_context_are_reported() {
    let program =
        compile("@layout .row { items: all(.item); each(item in items) { item.width == 40px; } }")
            .unwrap();
    assert_eq!(
        solve(&program.layouts[0], &collection_snapshot(129))
            .unwrap_err()
            .code,
        "collection_measurement"
    );
    let program =
        compile("@layout .row { var gap: length; low: gap >= 100px; high: gap <= 50px; }").unwrap();
    let error = solve(&program.layouts[0], &collection_snapshot(0)).unwrap_err();
    assert_eq!(error.related, vec!["low", "high"]);
}
