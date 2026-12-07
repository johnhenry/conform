use gss_layout::{BinaryOp, Expr, Mode, Property, Relation, Strength, Unit, compile};

fn positioned(body: &str) -> String {
    format!("@layout .stage positioned {{ a: one(> .a); b: one(> .b); {body} }}")
}

#[test]
fn preserves_native_css_comments_strings_and_unicode() {
    let before =
        "/* @layout ignored {} */\n@media (width > 1px) { .x { content: \"🌱 { @layout }\"; } }\n";
    let after = "\n@supports (display: grid) { .z { display: grid; } }";
    let program = compile(&format!(
        "{before}{}{}",
        positioned("a.width == 240px;"),
        after
    ))
    .unwrap();
    assert_eq!(program.css, format!("{before}{after}"));
    assert_eq!(program.layouts.len(), 1);
    assert_eq!(program.layouts[0].mode, Mode::Positioned);
}

#[test]
fn compiles_the_documented_composition() {
    let source = r#"
@layout .composition positioned {
  photo: one(> .photo);
  caption: one(> .caption);
  photo.inline-size == min(24rem, root.inline-size - 2rem);
  photo.block-start == 2rem;
  center-inline(photo, root);
  below(caption, photo, gap: 1rem);
  center-inline(caption, photo);
  match-inline-size(caption, photo);
}
"#;
    let layout = &compile(source).unwrap().layouts[0];
    assert_eq!(layout.constraints.len(), 6);
    assert_eq!(layout.bindings["photo"].selector, "> .photo");
    assert_eq!(layout.constraints[0].strength, Strength::Required);
    assert_eq!(layout.constraints[0].span.line, 5);
    let Expr::Function { name, args } = &layout.constraints[0].rhs else {
        panic!("Expected min expression")
    };
    assert_eq!(name, "min");
    assert_eq!(args.len(), 2);
    assert!(matches!(
        layout.constraints[3].lhs,
        Expr::Reference {
            property: Property::BlockStart,
            ..
        }
    ));
    assert!(matches!(
        layout.constraints[3].rhs,
        Expr::Binary {
            op: BinaryOp::Add,
            ..
        }
    ));
}

#[test]
fn handles_precedence_unary_signs_and_strengths() {
    let program = compile(&positioned(
        "a.width == b.width * 0.8 + 2rem !strong; a.top >= -10px !medium; a.left <= +0 !weak;",
    ))
    .unwrap();
    let constraints = &program.layouts[0].constraints;
    assert_eq!(constraints[0].strength, Strength::Strong);
    assert!(matches!(
        constraints[0].rhs,
        Expr::Binary {
            op: BinaryOp::Add,
            ..
        }
    ));
    assert_eq!(constraints[1].relation, Relation::Ge);
    assert_eq!(constraints[1].strength, Strength::Medium);
    assert_eq!(constraints[2].relation, Relation::Le);
    assert_eq!(constraints[2].strength, Strength::Weak);
}

#[test]
fn preserves_selector_contents_and_supports_forward_references() {
    let source = r#"@layout [data-kind="positioned"] {
        a.width == 200px;
        a: one(> [data-label="a;b)"]:not(.missing));
    }"#;
    let layout = &compile(source).unwrap().layouts[0];
    assert_eq!(layout.mode, Mode::Flow);
    assert_eq!(layout.selector, "[data-kind=\"positioned\"]");
    assert_eq!(
        layout.bindings["a"].selector,
        "> [data-label=\"a;b)\"]:not(.missing)"
    );
}

#[test]
fn lowering_helpers_preserves_priorities_and_provenance() {
    let source = positioned(
        "contain(a, root, padding: 2px) !strong; above(a,b,gap: 3px); beside(b,a,gap: 4px); center-block(a,b); match-block-size(a,b);",
    );
    let layout = &compile(&source).unwrap().layouts[0];
    assert_eq!(layout.constraints.len(), 8);
    assert!(
        layout.constraints[..4]
            .iter()
            .all(|constraint| constraint.strength == Strength::Strong)
    );
    assert!(
        layout.constraints[..4]
            .iter()
            .all(|constraint| constraint.span == layout.constraints[0].span)
    );
    assert_eq!(layout.constraints[0].relation, Relation::Ge);
    assert_eq!(layout.constraints[2].relation, Relation::Le);
    let mut ids = layout
        .constraints
        .iter()
        .map(|constraint| &constraint.id)
        .collect::<Vec<_>>();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), layout.constraints.len());
}

#[test]
fn flow_regions_only_allow_sizes() {
    compile("@layout .card { a: one(.a); a.width == root.width / 2; }").unwrap();
    let error = compile("@layout .card { a: one(.a); a.left == 0px; }").unwrap_err();
    assert_eq!(error.code, "position_in_flow");
}

#[test]
fn validates_dimensions_and_external_functions() {
    let cases = [
        ("a.width == 2;", "dimension_mismatch"),
        ("a.width == 10px + 2;", "dimension_mismatch"),
        ("a.width == a.height * b.height;", "nonlinear"),
        ("a.width == 10px / b.width;", "nonlinear"),
        ("a.width == 10px * 2px;", "dimension_mismatch"),
        ("a.width == min(2px, b.width);", "nonlinear_function"),
        ("a.width == min(2px, 3);", "dimension_mismatch"),
        ("a.width == calc(10px, 2px);", "function_arity"),
        ("a.width == clamp(10px, 2px);", "function_arity"),
        ("a.width == min();", "function_arity"),
        ("a.width == 2px / (3 - 3);", "division_by_zero"),
        ("a.width == 20%;", "unsupported_unit"),
    ];
    for (rule, expected) in cases {
        assert_eq!(
            compile(&positioned(rule)).unwrap_err().code,
            expected,
            "{rule}"
        );
    }
    compile(&positioned("a.width == calc(0 + root.width / 2); a.top == max(0, 2rem); a.left == clamp(0px, root.width, 100px);")).unwrap();
}

#[test]
fn rejects_unknown_symbols_and_ambiguous_aliases() {
    let cases = [
        ("@layout .x { root: one(.r); }", "reserved_binding"),
        (
            "@layout .x { a: one(.a); a: one(.b); }",
            "duplicate_binding",
        ),
        ("@layout .x { a: each(.a); }", "unsupported_collection"),
        ("@layout .x { a: one(); }", "missing_selector"),
        ("@layout .x { a.width == 2px; }", "unknown_binding"),
        (
            "@layout .x { a: one(.a); a.wdith == 2px; }",
            "unknown_property",
        ),
        (
            "@layout .x { a: one(.a); a.width == 2px !urgent; }",
            "unknown_strength",
        ),
        (
            "@layout .x { a: one(.a); fake(a, root); }",
            "unknown_helper",
        ),
        (
            "@layout .x { a: one(.a); a.width == sin(2px); }",
            "unknown_function",
        ),
    ];
    for (source, expected) in cases {
        assert_eq!(compile(source).unwrap_err().code, expected, "{source}");
    }
}

#[test]
fn rejects_malformed_blocks_instead_of_dropping_rules() {
    let cases = [
        ("@media all { @layout .x { a: one(.a); } }", "nested_layout"),
        ("@layout .x { .a { width: 2px; } }", "nested_layout"),
        (
            "@layout .x { a: one(.a); a.width == 2px }",
            "missing_semicolon",
        ),
        ("@layout .x { a: one(.a); a.width == (2px; }", "syntax"),
        ("@layout .x { a: one(.a); a.width == 2px;", "unclosed_block"),
        ("@layout .x;", "missing_block"),
        ("@layout { }", "missing_selector"),
        ("/*", "unclosed_comment"),
        (".x { content: 'bad; }", "unclosed_string"),
        ("}", "unexpected_brace"),
    ];
    for (source, expected) in cases {
        assert_eq!(compile(source).unwrap_err().code, expected, "{source}");
    }
}

#[test]
fn unicode_errors_report_character_columns_and_do_not_panic() {
    let source = "/* 🦀 */\n@layout .x { a: one(.a); a.width == café; }";
    let diagnostic = compile(source).unwrap_err();
    assert_eq!(diagnostic.code, "unexpected_character");
    assert_eq!(diagnostic.span.line, 2);
    assert_eq!(diagnostic.span.column, 40);
    assert_eq!(diagnostic.span.offset, source.find('é').unwrap());
    for invalid in ["é", "🌱", "\0", "α", "a🦀"] {
        assert!(compile(&positioned(&format!("a.width == {invalid};"))).is_err());
    }
}

#[test]
fn limits_nested_expressions_and_nonfinite_numbers() {
    let nested = format!("a.width == {}2px{};", "(".repeat(70), ")".repeat(70));
    assert_eq!(
        compile(&positioned(&nested)).unwrap_err().code,
        "depth_limit"
    );
    assert_eq!(
        compile(&positioned("a.width == 1e999px;"))
            .unwrap_err()
            .code,
        "invalid_number"
    );
    assert_eq!(
        compile(&" ".repeat(1_048_577)).unwrap_err().code,
        "source_limit"
    );
}

#[test]
fn parses_exponents_and_decimal_scalars() {
    let layout = &compile(&positioned(
        "a.width == 1e2px; b.width == a.width * .5; a.height == 1em;",
    ))
    .unwrap()
    .layouts[0];
    assert_eq!(
        layout.constraints[0].rhs,
        Expr::Literal {
            value: 100.0,
            unit: Unit::Px
        }
    );
    assert_eq!(
        layout.constraints[2].rhs,
        Expr::Literal {
            value: 1.0,
            unit: Unit::Em
        }
    );
}

#[test]
fn supports_multiple_independent_regions() {
    let program = compile("@layout .a { box: one(.box); box.width == 100px; }\n@layout .b { box: one(.box); box.width == 200px; }").unwrap();
    assert_eq!(program.layouts.len(), 2);
    assert_ne!(
        program.layouts[0].constraints[0].id,
        program.layouts[1].constraints[0].id
    );
}

#[test]
fn layout_tokens_inside_native_values_are_preserved() {
    let source = r#".x { --name: @layout; background: url(data:text/plain,@layout); }
.x\{name { content: '}' }"#;
    assert_eq!(compile(source).unwrap().css, source);
}
