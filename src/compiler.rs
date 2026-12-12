//! Parse scoped layout rules while preserving the surrounding native CSS.
use crate::model::*;
use std::collections::{BTreeMap, BTreeSet};

const MAX_SOURCE: usize = 1_048_576;
const MAX_CONSTRAINTS: usize = 2048;
const MAX_BINDINGS: usize = 128;
const MAX_LAYOUTS: usize = 128;
const MAX_DEPTH: usize = 64;

/// Compile native CSS and scoped constraint rules into a serializable program.
///
/// ```
/// let program = gss_layout::compile("@layout .card { box: one(.box); box.width == 200px; }").unwrap();
/// assert_eq!(program.layouts.len(), 1);
/// ```
pub fn compile(source: &str) -> Result<Program, Diagnostic> {
    if source.len() > MAX_SOURCE {
        return Err(error(
            source,
            0,
            "source_limit",
            "Stylesheets are limited to 1 MiB.",
        ));
    }
    let bytes = source.as_bytes();
    let mut cursor = 0;
    let mut depth = 0usize;
    let mut statement_start = true;
    let mut delimiters = Vec::new();
    let mut copied = 0;
    let mut css = String::new();
    let mut layouts = Vec::new();
    while cursor < bytes.len() {
        if let Some(end) = skip_quoted_or_comment(source, cursor)? {
            if !source[cursor..].starts_with("/*") {
                statement_start = false;
            }
            cursor = end;
            continue;
        }
        if statement_start && delimiters.is_empty() && keyword_at(source, cursor, "@layout") {
            if depth != 0 {
                return Err(error(
                    source,
                    cursor,
                    "nested_layout",
                    "@layout must be top-level; nested layout rules are not supported.",
                ));
            }
            if layouts.len() >= MAX_LAYOUTS {
                return Err(error(
                    source,
                    cursor,
                    "layout_limit",
                    "A stylesheet may contain at most 128 layout regions.",
                ));
            }
            let open = find_layout_open(source, cursor + 7)?;
            let close = find_layout_close(source, open)?;
            let prelude = source[cursor + 7..open].trim();
            let (prelude, min_width) = if let Some((prefix, condition)) =
                prelude.rsplit_once(" when(")
            {
                let value = condition.strip_prefix("min-width:").and_then(|v| v.strip_suffix(')'))
                    .and_then(|v| v.trim().strip_suffix("px")).and_then(|v| v.trim().parse::<f64>().ok())
                    .filter(|v| v.is_finite() && *v >= 0.0 && *v <= 1e12)
                    .ok_or_else(|| error(source, cursor, "activation_condition", "Use when(min-width: 720px); the threshold must be a nonnegative finite pixel value."))?;
                (prefix.trim(), Some(value))
            } else {
                (prelude, None)
            };
            let (prelude, explicit) = if let Some(prefix) = prelude.strip_suffix(" explicit") {
                (prefix.trim(), true)
            } else {
                (prelude, false)
            };
            let (selector, mode) = if let Some(prefix) = prelude.strip_suffix("positioned") {
                if prefix.ends_with(char::is_whitespace) && !prefix.trim().is_empty() {
                    (prefix.trim(), Mode::Positioned)
                } else {
                    (prelude, Mode::Flow)
                }
            } else {
                (prelude, Mode::Flow)
            };
            if selector.is_empty() {
                return Err(error(
                    source,
                    cursor,
                    "missing_selector",
                    "@layout requires a root selector.",
                ));
            }
            let mut layout = Layout {
                selector: selector.into(),
                mode,
                bindings: BTreeMap::new(),
                constraints: Vec::new(),
                blocks: Vec::new(),
                access: explicit.then(Vec::new),
                min_width,
                span: span(source, cursor),
            };
            for (start, end) in statements(source, open + 1, close)? {
                parse_statement(source, start, end, &mut layout)?;
            }
            validate_layout(&layout)?;
            css.push_str(&source[copied..cursor]);
            layouts.push(layout);
            cursor = close + 1;
            copied = cursor;
            statement_start = true;
            continue;
        }
        match bytes[cursor] {
            b'(' => delimiters.push(b')'),
            b'[' => delimiters.push(b']'),
            b')' | b']' => {
                if delimiters.last() == Some(&bytes[cursor]) {
                    delimiters.pop();
                }
            }
            b'{' if delimiters.is_empty() => depth += 1,
            b'}' if delimiters.is_empty() => {
                if depth == 0 {
                    return Err(error(
                        source,
                        cursor,
                        "unexpected_brace",
                        "Unexpected closing brace in stylesheet.",
                    ));
                }
                depth -= 1;
            }
            _ => {}
        }
        if !bytes[cursor].is_ascii_whitespace() {
            statement_start = delimiters.is_empty() && matches!(bytes[cursor], b'{' | b'}' | b';');
        }
        if bytes[cursor] == b'\\' && cursor + 1 < source.len() {
            cursor = next_char(source, cursor + 1);
        } else {
            cursor = next_char(source, cursor);
        }
    }
    if depth != 0 {
        return Err(error(
            source,
            source.len(),
            "unclosed_block",
            "Unclosed CSS block.",
        ));
    }
    css.push_str(&source[copied..]);
    Ok(Program {
        version: if layouts
            .iter()
            .any(|l| l.bindings.values().any(|b| b.value_type.is_some()))
        {
            4
        } else if layouts
            .iter()
            .any(|l| is_dynamic(l) || l.constraints.iter().any(|c| c.weight != 1.0))
        {
            3
        } else if layouts
            .iter()
            .any(|l| l.access.is_some() || l.min_width.is_some())
        {
            2
        } else {
            PROGRAM_VERSION
        },
        css,
        layouts,
    })
}

fn span(source: &str, offset: usize) -> Span {
    let before = &source[..offset];
    Span {
        offset,
        line: before.bytes().filter(|b| *b == b'\n').count() + 1,
        column: before.rsplit('\n').next().unwrap_or("").chars().count() + 1,
    }
}

fn error(source: &str, offset: usize, code: &str, message: impl Into<String>) -> Diagnostic {
    Diagnostic::new(code, message, &span(source, offset))
}

fn next_char(source: &str, offset: usize) -> usize {
    offset + source[offset..].chars().next().map_or(0, char::len_utf8)
}

fn keyword_at(source: &str, offset: usize, keyword: &str) -> bool {
    source[offset..].starts_with(keyword)
        && source
            .as_bytes()
            .get(offset + keyword.len())
            .is_none_or(|b| !ident_char(*b))
}

fn ident_start(byte: u8) -> bool {
    byte.is_ascii_alphabetic() || byte == b'_'
}
fn ident_char(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-'
}

fn skip_quoted_or_comment(source: &str, start: usize) -> Result<Option<usize>, Diagnostic> {
    let bytes = source.as_bytes();
    if source[start..].starts_with("/*") {
        return source[start + 2..]
            .find("*/")
            .map(|end| Some(start + 2 + end + 2))
            .ok_or_else(|| error(source, start, "unclosed_comment", "Unclosed CSS comment."));
    }
    let quote = bytes[start];
    if quote != b'\'' && quote != b'"' {
        return Ok(None);
    }
    let mut cursor = start + 1;
    while cursor < bytes.len() {
        if bytes[cursor] == quote {
            return Ok(Some(cursor + 1));
        }
        if bytes[cursor] == b'\\' {
            cursor += 1;
            if cursor < bytes.len() {
                cursor = next_char(source, cursor);
            }
        } else {
            cursor = next_char(source, cursor);
        }
    }
    Err(error(
        source,
        start,
        "unclosed_string",
        "Unclosed quoted string.",
    ))
}

fn skip_trivia(source: &str, mut cursor: usize, end: usize) -> Result<usize, Diagnostic> {
    loop {
        while cursor < end && source.as_bytes()[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if cursor < end && source[cursor..].starts_with("/*") {
            cursor = skip_quoted_or_comment(source, cursor)?.unwrap();
            if cursor > end {
                return Err(error(
                    source,
                    cursor.min(source.len()),
                    "syntax",
                    "Comment crosses a statement boundary.",
                ));
            }
        } else {
            return Ok(cursor);
        }
    }
}

fn find_layout_open(source: &str, mut cursor: usize) -> Result<usize, Diagnostic> {
    let mut nesting = Vec::new();
    while cursor < source.len() {
        if let Some(end) = skip_quoted_or_comment(source, cursor)? {
            cursor = end;
            continue;
        }
        match source.as_bytes()[cursor] {
            b'(' => nesting.push(b')'),
            b'[' => nesting.push(b']'),
            b')' | b']' => {
                if nesting.pop() != Some(source.as_bytes()[cursor]) {
                    return Err(error(
                        source,
                        cursor,
                        "selector_syntax",
                        "Unbalanced root selector.",
                    ));
                }
            }
            b'{' if nesting.is_empty() => return Ok(cursor),
            b';' | b'}' if nesting.is_empty() => break,
            _ => {}
        }
        cursor = next_char(source, cursor);
    }
    Err(error(
        source,
        cursor,
        "missing_block",
        "Expected a layout block after the root selector.",
    ))
}

fn find_layout_close(source: &str, open: usize) -> Result<usize, Diagnostic> {
    let mut cursor = open + 1;
    let mut braces = 1;
    while cursor < source.len() {
        if let Some(end) = skip_quoted_or_comment(source, cursor)? {
            cursor = end;
            continue;
        }
        match source.as_bytes()[cursor] {
            b'}' => {
                braces -= 1;
                if braces == 0 {
                    return Ok(cursor);
                }
            }
            b'{' => {
                braces += 1;
                if braces > MAX_DEPTH {
                    return Err(error(
                        source,
                        cursor,
                        "depth_limit",
                        "Too many nested blocks.",
                    ));
                }
            }
            _ => {}
        }
        cursor = next_char(source, cursor);
    }
    Err(error(
        source,
        open,
        "unclosed_block",
        "Unclosed @layout block.",
    ))
}

fn statements(source: &str, start: usize, end: usize) -> Result<Vec<(usize, usize)>, Diagnostic> {
    let mut result = Vec::new();
    let mut cursor = start;
    let mut statement_start = start;
    let mut nesting = Vec::new();
    while cursor < end {
        if let Some(next) = skip_quoted_or_comment(source, cursor)? {
            cursor = next;
            continue;
        }
        match source.as_bytes()[cursor] {
            b'{' => nesting.push(b'}'),
            b'}' => {
                if nesting.pop() != Some(b'}') {
                    return Err(error(source, cursor, "syntax", "Unbalanced block."));
                }
                if nesting.is_empty() {
                    let first = skip_trivia(source, statement_start, cursor)?;
                    result.push((first, cursor + 1));
                    statement_start = cursor + 1;
                }
            }
            b'(' => nesting.push(b')'),
            b'[' => nesting.push(b']'),
            b')' | b']' => {
                if nesting.pop() != Some(source.as_bytes()[cursor]) {
                    return Err(error(
                        source,
                        cursor,
                        "syntax",
                        "Unbalanced parentheses or brackets.",
                    ));
                }
            }
            b';' if nesting.is_empty() => {
                let first = skip_trivia(source, statement_start, cursor)?;
                if first < cursor {
                    result.push((first, cursor));
                }
                statement_start = cursor + 1;
            }
            _ => {}
        }
        if nesting.len() > MAX_DEPTH {
            return Err(error(
                source,
                cursor,
                "depth_limit",
                "Expression nesting exceeds 64 levels.",
            ));
        }
        cursor = next_char(source, cursor);
    }
    if !nesting.is_empty() {
        return Err(error(
            source,
            end,
            "syntax",
            "Unclosed parentheses or brackets.",
        ));
    }
    if skip_trivia(source, statement_start, end)? != end {
        return Err(error(
            source,
            statement_start,
            "missing_semicolon",
            "Every layout statement must end with a semicolon.",
        ));
    }
    Ok(result)
}

fn read_ident(source: &str, start: usize, end: usize) -> Option<(String, usize)> {
    if start >= end || !ident_start(source.as_bytes()[start]) {
        return None;
    }
    let mut cursor = start + 1;
    while cursor < end && ident_char(source.as_bytes()[cursor]) {
        cursor += 1;
    }
    Some((source[start..cursor].to_string(), cursor))
}

fn parse_statement(
    source: &str,
    start: usize,
    end: usize,
    layout: &mut Layout,
) -> Result<(), Diagnostic> {
    if source[start..end].trim_end().ends_with('}') {
        return parse_block(source, start, end, layout);
    }
    for (keyword, binding_kind) in [
        ("var", BindingKind::Variable),
        ("input", BindingKind::Input),
        ("virtual", BindingKind::Virtual),
    ] {
        if !keyword_at(source, start, keyword)
            || !source
                .as_bytes()
                .get(start + keyword.len())
                .is_some_and(u8::is_ascii_whitespace)
        {
            continue;
        }
        let declaration = source[start + keyword.len()..end].trim();
        let Some((name, kind)) = declaration.split_once(':') else {
            if binding_kind == BindingKind::Input {
                continue;
            }
            return Err(error(
                source,
                start,
                "variable",
                "Use var gap: length, input pointerX: length, or virtual area: rect.",
            ));
        };
        let name = name.trim();
        let value_type = match kind.trim() {
            "length" => ValueType::Length,
            "signed-length" => ValueType::SignedLength,
            "number" => ValueType::Number,
            "rect" if binding_kind == BindingKind::Virtual => ValueType::Rect,
            _ => {
                return Err(error(
                    source,
                    start,
                    "variable_type",
                    "Expected length, signed-length, number, or virtual rect.",
                ));
            }
        };
        if (binding_kind == BindingKind::Virtual) != (value_type == ValueType::Rect)
            || read_ident(name, 0, name.len()).is_none_or(|(_, end)| end != name.len())
            || name == "root"
            || layout.bindings.contains_key(name)
        {
            return Err(error(
                source,
                start,
                "variable",
                "Declare a unique, correctly typed local name.",
            ));
        }
        layout.bindings.insert(
            name.into(),
            Binding {
                selector: String::new(),
                kind: binding_kind,
                value_type: if binding_kind == BindingKind::Variable
                    && value_type == ValueType::Length
                {
                    None
                } else {
                    Some(value_type)
                },
                span: span(source, start),
            },
        );
        if binding_kind == BindingKind::Input {
            layout.access.get_or_insert_with(Vec::new);
        }
        return Ok(());
    }
    for (keyword, output) in [("input", false), ("output", true)] {
        if keyword_at(source, start, keyword)
            && source
                .as_bytes()
                .get(start + keyword.len())
                .is_some_and(u8::is_ascii_whitespace)
        {
            let tokens = tokenize(source, start + keyword.len(), end)?;
            let mut parser = Parser {
                source,
                tokens: &tokens,
                cursor: 0,
                end,
            };
            let expression = parser.expression(0)?;
            let (binding, property) = match expression {
                Expr::Reference { binding, property } => (binding, property),
                Expr::Variable { name }
                    if layout.bindings.get(&name).is_some_and(|b| {
                        matches!(b.kind, BindingKind::Variable | BindingKind::Input)
                    }) =>
                {
                    (name, Property::InlineSize)
                }
                _ => {
                    return Err(error(
                        source,
                        start,
                        "access_syntax",
                        "Declare one property or a previously declared length variable.",
                    ));
                }
            };
            let css_variable = if parser.cursor < tokens.len() {
                if !output
                    || !matches!(&tokens[parser.cursor].kind, TokenKind::Ident(word) if word == "as")
                {
                    return Err(error(
                        source,
                        start,
                        "access_syntax",
                        "Only outputs may use 'as --custom-property'.",
                    ));
                }
                let name = source[tokens[parser.cursor].offset + 2..end].trim();
                if !valid_css_variable(name) {
                    return Err(error(
                        source,
                        start,
                        "css_variable",
                        "Expected an ASCII custom property such as --sidebar-width.",
                    ));
                }
                Some(name.to_owned())
            } else {
                None
            };
            layout.access.get_or_insert_with(Vec::new).push(Access {
                binding,
                property,
                output,
                css_variable,
                span: span(source, start),
            });
            return Ok(());
        }
    }
    if let Some((name, after_name)) = read_ident(source, start, end) {
        let after_name = skip_trivia(source, after_name, end)?;
        if source.as_bytes().get(after_name) == Some(&b':') {
            let rhs_start = skip_trivia(source, after_name + 1, end)?;
            if !["one", "all", "optional"]
                .iter()
                .any(|word| keyword_at(source, rhs_start, word))
                && (source[rhs_start..end].contains("==")
                    || source[rhs_start..end].contains("<=")
                    || source[rhs_start..end].contains(">="))
            {
                if tokenize(source, rhs_start, end)?
                    .iter()
                    .any(|token| token.kind == TokenKind::Colon)
                {
                    return Err(error(
                        source,
                        start,
                        "constraint_label",
                        "Constraint labels cannot be nested.",
                    ));
                }
                let before = layout.constraints.len();
                parse_statement(source, rhs_start, end, layout)?;
                if layout.constraints.len() != before + 1 {
                    return Err(error(
                        source,
                        start,
                        "constraint_label",
                        "Labels require one comparison constraint.",
                    ));
                }
                layout.constraints[before].id = name;
                layout.constraints[before].span = span(source, start);
                return Ok(());
            }
            if name == "root" {
                return Err(error(
                    source,
                    start,
                    "reserved_binding",
                    "The name 'root' is reserved for the layout region.",
                ));
            }
            if layout.bindings.contains_key(&name) {
                return Err(error(
                    source,
                    start,
                    "duplicate_binding",
                    format!("Binding '{name}' is already declared."),
                ));
            }
            if layout.bindings.len() >= MAX_BINDINGS {
                return Err(error(
                    source,
                    start,
                    "binding_limit",
                    "A layout may contain at most 128 bindings.",
                ));
            }
            let cursor = skip_trivia(source, after_name + 1, end)?;
            let Some((function, cursor)) = read_ident(source, cursor, end) else {
                return Err(error(
                    source,
                    cursor,
                    "binding_syntax",
                    "Expected one(selector).",
                ));
            };
            if !matches!(function.as_str(), "one" | "all" | "optional") {
                return Err(error(
                    source,
                    cursor,
                    "unsupported_collection",
                    "Bindings require one(selector), all(selector), or optional(selector).",
                ));
            }
            let cursor = skip_trivia(source, cursor, end)?;
            if source.as_bytes().get(cursor) != Some(&b'(') {
                return Err(error(
                    source,
                    cursor,
                    "binding_syntax",
                    "Expected '(' after one.",
                ));
            }
            let selector_start = cursor + 1;
            let mut cursor = selector_start;
            let mut depth = 1usize;
            while cursor < end {
                if let Some(next) = skip_quoted_or_comment(source, cursor)? {
                    cursor = next;
                    continue;
                }
                match source.as_bytes()[cursor] {
                    b'(' => depth += 1,
                    b')' => {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                    _ => {}
                }
                cursor = next_char(source, cursor);
            }
            if cursor == end || skip_trivia(source, cursor + 1, end)? != end {
                return Err(error(
                    source,
                    cursor,
                    "binding_syntax",
                    "Expected exactly one(selector).",
                ));
            }
            let selector = source[selector_start..cursor].trim();
            if selector.is_empty() {
                return Err(error(
                    source,
                    selector_start,
                    "missing_selector",
                    "one() requires a selector.",
                ));
            }
            layout.bindings.insert(
                name,
                Binding {
                    value_type: None,
                    kind: match function.as_str() {
                        "all" => BindingKind::All,
                        "optional" => BindingKind::Optional,
                        _ => BindingKind::One,
                    },
                    selector: selector.to_string(),
                    span: span(source, start),
                },
            );
            return Ok(());
        }
    }
    let mut tokens = tokenize(source, start, end)?;
    let weight = if tokens.len() >= 5
        && tokens[tokens.len() - 5].kind == TokenKind::Bang
        && tokens[tokens.len() - 3].kind == TokenKind::Open
        && tokens.last().unwrap().kind == TokenKind::Close
    {
        let value = match tokens[tokens.len() - 2].kind {
            TokenKind::Number(value, Unit::Number) if value > 0.0 && value <= 1e6 => value,
            _ => {
                return Err(error(
                    source,
                    start,
                    "weight",
                    "Weights must be positive scalars no greater than 1000000.",
                ));
            }
        };
        tokens.truncate(tokens.len() - 3);
        value
    } else {
        1.0
    };
    let constraint_start = layout.constraints.len();
    let strength = if tokens.len() >= 2 && tokens[tokens.len() - 2].kind == TokenKind::Bang {
        let token = tokens.pop().unwrap();
        tokens.pop();
        match token.kind {
            TokenKind::Ident(name) => match name.as_str() {
                "required" | "require" => Strength::Required,
                "strong" => Strength::Strong,
                "medium" => Strength::Medium,
                "weak" => Strength::Weak,
                _ => {
                    return Err(error(
                        source,
                        token.offset,
                        "unknown_strength",
                        format!(
                            "Unknown strength '{name}'. Use required, strong, medium, or weak."
                        ),
                    ));
                }
            },
            _ => {
                return Err(error(
                    source,
                    token.offset,
                    "unknown_strength",
                    "Expected a strength name after '!'.",
                ));
            }
        }
    } else {
        Strength::Required
    };
    let statement_span = span(source, start);
    if tokens.get(1).is_some_and(|t| t.kind == TokenKind::Open)
        && matches!(tokens.first().map(|t| &t.kind), Some(TokenKind::Ident(name)) if !matches!(name.as_str(), "min"|"max"|"clamp"|"calc"|"sum"|"count"))
    {
        parse_helper(source, &tokens, strength, &statement_span, layout)?;
    } else {
        let mut parser = Parser {
            source,
            tokens: &tokens,
            cursor: 0,
            end,
        };
        let lhs = parser.expression(0)?;
        let relation = match parser.take().map(|t| &t.kind) {
            Some(TokenKind::Eq) => Relation::Eq,
            Some(TokenKind::Le) => Relation::Le,
            Some(TokenKind::Ge) => Relation::Ge,
            _ => {
                return Err(
                    parser.diagnostic("relation", "Expected ==, <=, or >= between expressions.")
                );
            }
        };
        let rhs = parser.expression(0)?;
        if parser.cursor != tokens.len() {
            return Err(parser.diagnostic("syntax", "Unexpected token after constraint."));
        }
        add_constraint(layout, lhs, relation, rhs, strength, &statement_span)?;
    }
    for constraint in &mut layout.constraints[constraint_start..] {
        constraint.weight = weight;
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq)]
enum TokenKind {
    Ident(String),
    Number(f64, Unit),
    Dot,
    Open,
    Close,
    Comma,
    Colon,
    Eq,
    Le,
    Ge,
    Plus,
    Minus,
    Star,
    Slash,
    Bang,
}
#[derive(Debug, Clone)]
struct Token {
    kind: TokenKind,
    offset: usize,
}

fn tokenize(source: &str, start: usize, end: usize) -> Result<Vec<Token>, Diagnostic> {
    let bytes = source.as_bytes();
    let mut result = Vec::new();
    let mut cursor = start;
    while cursor < end {
        cursor = skip_trivia(source, cursor, end)?;
        if cursor == end {
            break;
        }
        let offset = cursor;
        let kind = if bytes[cursor].is_ascii_digit()
            || (bytes[cursor] == b'.' && bytes.get(cursor + 1).is_some_and(u8::is_ascii_digit))
        {
            cursor += 1;
            while cursor < end && (bytes[cursor].is_ascii_digit() || bytes[cursor] == b'.') {
                cursor += 1;
            }
            if cursor < end && matches!(bytes[cursor], b'e' | b'E') {
                let after_e = cursor + 1;
                let after_sign = if after_e < end && matches!(bytes[after_e], b'+' | b'-') {
                    after_e + 1
                } else {
                    after_e
                };
                if after_sign < end && bytes[after_sign].is_ascii_digit() {
                    cursor = after_sign + 1;
                    while cursor < end && bytes[cursor].is_ascii_digit() {
                        cursor += 1;
                    }
                }
            }
            let value: f64 = source[offset..cursor]
                .parse()
                .map_err(|_| error(source, offset, "invalid_number", "Invalid numeric literal."))?;
            if !value.is_finite() {
                return Err(error(
                    source,
                    offset,
                    "invalid_number",
                    "Numeric literals must be finite.",
                ));
            }
            let unit_start = cursor;
            while cursor < end && (bytes[cursor].is_ascii_alphabetic() || bytes[cursor] == b'%') {
                cursor += 1;
            }
            let unit = match &source[unit_start..cursor] {
                "" => Unit::Number,
                "px" => Unit::Px,
                "rem" => Unit::Rem,
                "em" => Unit::Em,
                "vw" => Unit::Vw,
                "vh" => Unit::Vh,
                other => {
                    return Err(error(
                        source,
                        unit_start,
                        "unsupported_unit",
                        format!(
                            "Unsupported unit '{other}'. Use px, rem, em, vw, or vh; root dimensions can express percentages."
                        ),
                    ));
                }
            };
            TokenKind::Number(value, unit)
        } else if let Some((name, next)) = read_ident(source, cursor, end) {
            cursor = next;
            TokenKind::Ident(name)
        } else {
            cursor += 1;
            match bytes[offset] {
                b'.' => TokenKind::Dot,
                b'(' => TokenKind::Open,
                b')' => TokenKind::Close,
                b',' => TokenKind::Comma,
                b':' => TokenKind::Colon,
                b'+' => TokenKind::Plus,
                b'-' => TokenKind::Minus,
                b'*' => TokenKind::Star,
                b'/' => TokenKind::Slash,
                b'!' => TokenKind::Bang,
                b'=' | b'<' | b'>' if cursor < end && bytes[cursor] == b'=' => {
                    cursor += 1;
                    match bytes[offset] {
                        b'=' => TokenKind::Eq,
                        b'<' => TokenKind::Le,
                        _ => TokenKind::Ge,
                    }
                }
                _ => {
                    return Err(error(
                        source,
                        offset,
                        "unexpected_character",
                        format!(
                            "Unexpected character '{}'.",
                            source[offset..].chars().next().unwrap()
                        ),
                    ));
                }
            }
        };
        result.push(Token { kind, offset });
        if result.len() > 16_384 {
            return Err(error(
                source,
                offset,
                "token_limit",
                "A statement may contain at most 16384 tokens.",
            ));
        }
    }
    Ok(result)
}

struct Parser<'a> {
    source: &'a str,
    tokens: &'a [Token],
    cursor: usize,
    end: usize,
}
impl<'a> Parser<'a> {
    fn take(&mut self) -> Option<&'a Token> {
        let token = self.tokens.get(self.cursor);
        if token.is_some() {
            self.cursor += 1;
        }
        token
    }
    fn peek(&self) -> Option<&TokenKind> {
        self.tokens.get(self.cursor).map(|t| &t.kind)
    }
    fn diagnostic(&self, code: &str, message: impl Into<String>) -> Diagnostic {
        error(
            self.source,
            self.tokens.get(self.cursor).map_or(self.end, |t| t.offset),
            code,
            message,
        )
    }
    fn expect(&mut self, kind: TokenKind, message: &str) -> Result<(), Diagnostic> {
        if self.peek() != Some(&kind) {
            return Err(self.diagnostic("syntax", message));
        }
        self.cursor += 1;
        Ok(())
    }
    fn expression(&mut self, depth: usize) -> Result<Expr, Diagnostic> {
        self.binary(0, depth)
    }
    fn binary(&mut self, min_precedence: u8, depth: usize) -> Result<Expr, Diagnostic> {
        if depth > MAX_DEPTH {
            return Err(self.diagnostic("depth_limit", "Expression nesting exceeds 64 levels."));
        }
        let mut left = self.primary(depth + 1)?;
        let mut operations = 0;
        loop {
            let (op, precedence) = match self.peek() {
                Some(TokenKind::Plus) => (BinaryOp::Add, 1),
                Some(TokenKind::Minus) => (BinaryOp::Sub, 1),
                Some(TokenKind::Star) => (BinaryOp::Mul, 2),
                Some(TokenKind::Slash) => (BinaryOp::Div, 2),
                _ => break,
            };
            if precedence < min_precedence {
                break;
            }
            operations += 1;
            if operations > MAX_DEPTH {
                return Err(self.diagnostic(
                    "depth_limit",
                    "An arithmetic chain may contain at most 64 operations.",
                ));
            }
            self.cursor += 1;
            let right = self.binary(precedence + 1, depth + 1)?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }
    fn primary(&mut self, depth: usize) -> Result<Expr, Diagnostic> {
        if depth > MAX_DEPTH {
            return Err(self.diagnostic("depth_limit", "Expression nesting exceeds 64 levels."));
        }
        let Some(token) = self.take() else {
            return Err(self.diagnostic("expression", "Expected an expression."));
        };
        match &token.kind {
            TokenKind::Number(value, unit) => Ok(Expr::Literal {
                value: *value,
                unit: *unit,
            }),
            TokenKind::Plus => self.primary(depth + 1),
            TokenKind::Minus => Ok(binary(
                BinaryOp::Mul,
                number(-1.0),
                self.primary(depth + 1)?,
            )),
            TokenKind::Open => {
                let expr = self.expression(depth + 1)?;
                self.expect(TokenKind::Close, "Expected ')'.")?;
                Ok(expr)
            }
            TokenKind::Ident(name) if self.peek() == Some(&TokenKind::Open) => {
                self.cursor += 1;
                if matches!(name.as_str(), "sum" | "count") {
                    let Some(Token {
                        kind: TokenKind::Ident(collection),
                        ..
                    }) = self.take()
                    else {
                        return Err(self.diagnostic("aggregate", "Expected a collection name."));
                    };
                    let property = if name == "sum" {
                        self.expect(TokenKind::Dot, "sum requires collection.property.")?;
                        let Some(Token {
                            kind: TokenKind::Ident(p),
                            ..
                        }) = self.take()
                        else {
                            return Err(self.diagnostic("aggregate", "Expected a property."));
                        };
                        Some(
                            property(p)
                                .ok_or_else(|| self.diagnostic("aggregate", "Unknown property."))?,
                        )
                    } else {
                        None
                    };
                    self.expect(TokenKind::Close, "Expected ')'.")?;
                    return Ok(Expr::Aggregate {
                        name: name.clone(),
                        collection: collection.clone(),
                        property,
                    });
                }
                if !matches!(name.as_str(), "min" | "max" | "clamp" | "calc") {
                    return Err(error(
                        self.source,
                        token.offset,
                        "unknown_function",
                        format!("Unknown expression function '{name}'."),
                    ));
                }
                let mut args = Vec::new();
                if self.peek() != Some(&TokenKind::Close) {
                    loop {
                        args.push(self.expression(depth + 1)?);
                        if self.peek() != Some(&TokenKind::Comma) {
                            break;
                        }
                        self.cursor += 1;
                    }
                }
                self.expect(TokenKind::Close, "Expected ')' after function arguments.")?;
                Ok(Expr::Function {
                    name: name.clone(),
                    args,
                })
            }
            TokenKind::Ident(binding) => {
                if self.peek() != Some(&TokenKind::Dot) {
                    return Ok(Expr::Variable {
                        name: binding.clone(),
                    });
                }
                self.expect(
                    TokenKind::Dot,
                    "Expected a property reference such as photo.inline-size.",
                )?;
                let Some(property_token) = self.take() else {
                    return Err(self.diagnostic("property", "Expected a property name."));
                };
                let TokenKind::Ident(name) = &property_token.kind else {
                    return Err(error(
                        self.source,
                        property_token.offset,
                        "property",
                        "Expected a property name.",
                    ));
                };
                let property = property(name).ok_or_else(|| {
                    error(
                        self.source,
                        property_token.offset,
                        "unknown_property",
                        format!("Unknown geometry property '{name}'."),
                    )
                })?;
                Ok(reference(binding, property))
            }
            _ => Err(error(
                self.source,
                token.offset,
                "expression",
                "Expected a number, property reference, or parenthesized expression.",
            )),
        }
    }
}

fn property(name: &str) -> Option<Property> {
    Some(match name {
        "inline-start" | "left" | "x" => Property::InlineStart,
        "block-start" | "top" | "y" => Property::BlockStart,
        "inline-size" | "width" => Property::InlineSize,
        "block-size" | "height" => Property::BlockSize,
        "inline-end" | "right" => Property::InlineEnd,
        "block-end" | "bottom" => Property::BlockEnd,
        "center-inline" | "center-x" => Property::CenterInline,
        "center-block" | "center-y" => Property::CenterBlock,
        _ => return None,
    })
}
fn reference(binding: &str, property: Property) -> Expr {
    Expr::Reference {
        binding: binding.into(),
        property,
    }
}
fn number(value: f64) -> Expr {
    Expr::Literal {
        value,
        unit: Unit::Number,
    }
}
fn binary(op: BinaryOp, left: Expr, right: Expr) -> Expr {
    Expr::Binary {
        op,
        left: Box::new(left),
        right: Box::new(right),
    }
}

fn add_constraint(
    layout: &mut Layout,
    lhs: Expr,
    relation: Relation,
    rhs: Expr,
    strength: Strength,
    span: &Span,
) -> Result<(), Diagnostic> {
    if layout.constraints.len() >= MAX_CONSTRAINTS {
        return Err(Diagnostic::new(
            "constraint_limit",
            "A layout may contain at most 2048 constraints.",
            span,
        ));
    }
    layout.constraints.push(Constraint {
        id: format!("{}:{}", layout.span.offset, layout.constraints.len()),
        lhs,
        relation,
        rhs,
        strength,
        weight: 1.0,
        span: span.clone(),
    });
    Ok(())
}

fn parse_helper(
    source: &str,
    tokens: &[Token],
    strength: Strength,
    span: &Span,
    layout: &mut Layout,
) -> Result<(), Diagnostic> {
    let TokenKind::Ident(name) = &tokens[0].kind else {
        unreachable!()
    };
    let mut parser = Parser {
        source,
        tokens,
        cursor: 2,
        end: source.len(),
    };
    let mut nodes = Vec::new();
    for index in 0..2 {
        let Some(token) = parser.take() else {
            return Err(parser.diagnostic("helper_arguments", "Expected two binding names."));
        };
        let TokenKind::Ident(binding) = &token.kind else {
            return Err(error(
                source,
                token.offset,
                "helper_arguments",
                "Expected a binding name.",
            ));
        };
        nodes.push(binding.as_str());
        if index == 0 {
            parser.expect(TokenKind::Comma, "Expected ',' between binding names.")?;
        }
    }
    let mut option = None;
    if parser.peek() == Some(&TokenKind::Comma) {
        parser.cursor += 1;
        let Some(token) = parser.take() else {
            return Err(parser.diagnostic("helper_arguments", "Expected a named option."));
        };
        let TokenKind::Ident(option_name) = &token.kind else {
            return Err(error(
                source,
                token.offset,
                "helper_arguments",
                "Expected a named option.",
            ));
        };
        parser.expect(TokenKind::Colon, "Expected ':' after option name.")?;
        option = Some((option_name.as_str(), parser.expression(0)?));
    }
    parser.expect(TokenKind::Close, "Expected ')' after helper arguments.")?;
    if parser.cursor != tokens.len() {
        return Err(parser.diagnostic("syntax", "Unexpected token after helper."));
    }
    let (a, b) = (nodes[0], nodes[1]);
    let pair = match name.as_str() {
        "center-inline" => Some((Property::CenterInline, Property::CenterInline)),
        "center-block" => Some((Property::CenterBlock, Property::CenterBlock)),
        "match-inline-size" => Some((Property::InlineSize, Property::InlineSize)),
        "match-block-size" => Some((Property::BlockSize, Property::BlockSize)),
        _ => None,
    };
    if let Some((left, right)) = pair {
        if option.is_some() {
            return Err(Diagnostic::new(
                "helper_arguments",
                format!("{name} does not accept options."),
                span,
            ));
        }
        return add_constraint(
            layout,
            reference(a, left),
            Relation::Eq,
            reference(b, right),
            strength,
            span,
        );
    }
    match name.as_str() {
        "below" | "above" | "beside" => {
            let gap = match option {
                None => number(0.0),
                Some(("gap", gap)) => gap,
                Some((other, _)) => {
                    return Err(Diagnostic::new(
                        "helper_arguments",
                        format!("Unknown option '{other}'; expected gap."),
                        span,
                    ));
                }
            };
            let (left, right, op) = match name.as_str() {
                "below" => (Property::BlockStart, Property::BlockEnd, BinaryOp::Add),
                "above" => (Property::BlockEnd, Property::BlockStart, BinaryOp::Sub),
                _ => (Property::InlineStart, Property::InlineEnd, BinaryOp::Add),
            };
            add_constraint(
                layout,
                reference(a, left),
                Relation::Eq,
                binary(op, reference(b, right), gap),
                strength,
                span,
            )
        }
        "contain" => {
            let padding = match option {
                None => number(0.0),
                Some(("padding", padding)) => padding,
                Some((other, _)) => {
                    return Err(Diagnostic::new(
                        "helper_arguments",
                        format!("Unknown option '{other}'; expected padding."),
                        span,
                    ));
                }
            };
            for (property, relation, op) in [
                (Property::InlineStart, Relation::Ge, BinaryOp::Add),
                (Property::BlockStart, Relation::Ge, BinaryOp::Add),
                (Property::InlineEnd, Relation::Le, BinaryOp::Sub),
                (Property::BlockEnd, Relation::Le, BinaryOp::Sub),
            ] {
                add_constraint(
                    layout,
                    reference(a, property),
                    relation,
                    binary(op, reference(b, property), padding.clone()),
                    strength,
                    span,
                )?;
            }
            Ok(())
        }
        _ => Err(Diagnostic::new(
            "unknown_helper",
            format!("Unknown helper '{name}'."),
            span,
        )),
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Dimension {
    Scalar,
    Length,
    Zero,
}
struct ExprInfo {
    dimension: Dimension,
    variable: bool,
    constant: Option<f64>,
}

/// Validate a layout received from a compiler or deserialized program.
pub fn validate_layout(layout: &Layout) -> Result<(), Diagnostic> {
    for binding in layout.bindings.values() {
        // Expanded internal bindings retain their type with an empty selector.
        let valid = match binding.kind {
            BindingKind::One => binding.value_type.is_none() || binding.selector.is_empty(),
            BindingKind::All | BindingKind::Optional => binding.value_type.is_none(),
            BindingKind::Variable => {
                binding.selector.is_empty() && binding.value_type != Some(ValueType::Rect)
            }
            BindingKind::Input => {
                binding.selector.is_empty()
                    && matches!(
                        binding.value_type,
                        Some(ValueType::Length | ValueType::SignedLength | ValueType::Number)
                    )
            }
            BindingKind::Virtual => {
                binding.selector.is_empty() && binding.value_type == Some(ValueType::Rect)
            }
        };
        if !valid {
            return Err(Diagnostic::new(
                "binding_type",
                "Binding kind, selector, and value type are incompatible.",
                &binding.span,
            ));
        }
    }
    if is_dynamic(layout) {
        let (expanded, _) = expand(layout, None)?;
        return validate_layout(&expanded);
    }
    if layout.bindings.contains_key("root") {
        return Err(Diagnostic::new(
            "reserved_binding",
            "The name 'root' is reserved.",
            &layout.span,
        ));
    }
    if layout.constraints.len() > MAX_CONSTRAINTS || layout.bindings.len() > MAX_BINDINGS {
        return Err(Diagnostic::new(
            "layout_limit",
            "Layout exceeds binding or constraint limits.",
            &layout.span,
        ));
    }
    if layout
        .min_width
        .is_some_and(|v| !v.is_finite() || !(0.0..=1e12).contains(&v))
    {
        return Err(Diagnostic::new(
            "activation_condition",
            "Invalid minimum width.",
            &layout.span,
        ));
    }
    if let Some(access) = &layout.access {
        if access.len() > MAX_BINDINGS * 8 {
            return Err(Diagnostic::new(
                "access_limit",
                "Too many access declarations.",
                &layout.span,
            ));
        }
        for entry in access {
            if layout
                .bindings
                .get(&entry.binding)
                .is_some_and(|b| b.value_type.is_some_and(|t| t != ValueType::Rect))
                && entry.property != Property::InlineSize
            {
                return Err(Diagnostic::new(
                    "numeric_property",
                    "Numeric values do not have rectangle properties.",
                    &entry.span,
                ));
            }
        }
        let mut declared = BTreeSet::new();
        let mut variables = BTreeSet::new();
        for entry in access {
            if entry.binding == "root" || !layout.bindings.contains_key(&entry.binding) {
                return Err(Diagnostic::new(
                    "access_binding",
                    "Access declarations require a local binding; root is already a read-only input.",
                    &entry.span,
                ));
            }
            if !declared.insert((&entry.binding, entry.property)) {
                return Err(Diagnostic::new(
                    "duplicate_access",
                    "A property may be declared exactly once, as either input or output.",
                    &entry.span,
                ));
            }
            if entry.output && entry.property != entry.property.owned() {
                return Err(Diagnostic::new(
                    "derived_output",
                    "Declare primitive position/size outputs, not derived edges or centers.",
                    &entry.span,
                ));
            }
            if layout.mode == Mode::Flow
                && layout.bindings[&entry.binding].value_type != Some(ValueType::Rect)
                && !matches!(entry.property, Property::InlineSize | Property::BlockSize)
            {
                return Err(Diagnostic::new(
                    "position_in_flow",
                    "Position access requires positioned mode.",
                    &entry.span,
                ));
            }
            if let Some(name) = &entry.css_variable
                && (!entry.output
                    || (!matches!(entry.property, Property::InlineSize | Property::BlockSize)
                        && layout.bindings[&entry.binding].value_type != Some(ValueType::Rect))
                    || !valid_css_variable(name)
                    || !variables.insert(name))
            {
                return Err(Diagnostic::new(
                    "css_variable",
                    "Custom properties must be unique size output targets.",
                    &entry.span,
                ));
            }
        }
        for input in access.iter().filter(|a| !a.output) {
            if access.iter().any(|a| {
                a.output
                    && a.binding == input.binding
                    && components(input.property).contains(&a.property)
            }) {
                return Err(Diagnostic::new(
                    "access_overlap",
                    "A measured input cannot depend on an output on the same box.",
                    &input.span,
                ));
            }
        }
    }
    let mut ids = BTreeSet::new();
    for constraint in &layout.constraints {
        if constraint.id.is_empty() || !ids.insert(&constraint.id) {
            return Err(Diagnostic::new(
                "constraint_id",
                "Constraint names must be nonempty and unique.",
                &constraint.span,
            ));
        }
        if !constraint.weight.is_finite() || constraint.weight <= 0.0 || constraint.weight > 1e6 {
            return Err(Diagnostic::new(
                "weight",
                "Invalid preference weight.",
                &constraint.span,
            ));
        }
        let lhs = validate_expr(&constraint.lhs, layout, &constraint.span, 0)?;
        let rhs = validate_expr(&constraint.rhs, layout, &constraint.span, 0)?;
        unify(lhs.dimension, rhs.dimension).ok_or_else(|| {
            Diagnostic::new(
                "dimension_mismatch",
                "Both sides of a constraint must have compatible units.",
                &constraint.span,
            )
        })?;
    }
    Ok(())
}

fn valid_css_variable(name: &str) -> bool {
    name.strip_prefix("--")
        .is_some_and(|suffix| !suffix.is_empty() && suffix.bytes().all(ident_char))
}

fn components(property: Property) -> Vec<Property> {
    match property {
        Property::InlineEnd | Property::CenterInline => {
            vec![Property::InlineStart, Property::InlineSize]
        }
        Property::BlockEnd | Property::CenterBlock => {
            vec![Property::BlockStart, Property::BlockSize]
        }
        other => vec![other],
    }
}

fn unify(a: Dimension, b: Dimension) -> Option<Dimension> {
    if a == Dimension::Zero {
        Some(b)
    } else if b == Dimension::Zero || a == b {
        Some(a)
    } else {
        None
    }
}

fn validate_expr(
    expr: &Expr,
    layout: &Layout,
    span: &Span,
    depth: usize,
) -> Result<ExprInfo, Diagnostic> {
    if depth > MAX_DEPTH {
        return Err(Diagnostic::new(
            "depth_limit",
            "Expression nesting exceeds 64 levels.",
            span,
        ));
    }
    let diagnostic = |code, message| Diagnostic::new(code, message, span);
    match expr {
        Expr::Variable { .. } => Err(diagnostic(
            "variable",
            "Bare names require a declared length variable.",
        )),
        Expr::Aggregate { .. } => Err(diagnostic(
            "aggregate",
            "Aggregates require an all() collection.",
        )),
        Expr::Literal { value, unit } => {
            if !value.is_finite() {
                return Err(diagnostic(
                    "invalid_number",
                    "Numeric literals must be finite.",
                ));
            }
            Ok(ExprInfo {
                dimension: if *unit == Unit::Number {
                    if *value == 0.0 {
                        Dimension::Zero
                    } else {
                        Dimension::Scalar
                    }
                } else {
                    Dimension::Length
                },
                variable: false,
                constant: if matches!(unit, Unit::Number | Unit::Px) {
                    Some(*value)
                } else {
                    None
                },
            })
        }
        Expr::Reference { binding, property } => {
            if binding != "root" && !layout.bindings.contains_key(binding) {
                return Err(Diagnostic::new(
                    "unknown_binding",
                    format!(
                        "Unknown binding '{binding}'. Declare it with {binding}: one(selector)."
                    ),
                    span,
                ));
            }
            if layout.mode == Mode::Flow
                && !layout
                    .bindings
                    .get(binding)
                    .is_some_and(|b| b.value_type == Some(ValueType::Rect))
                && binding != "root"
                && !matches!(property, Property::InlineSize | Property::BlockSize)
            {
                return Err(diagnostic(
                    "position_in_flow",
                    "Position constraints require '@layout ... positioned'; flow mode controls sizes only.",
                ));
            }
            if layout
                .bindings
                .get(binding)
                .is_some_and(|b| b.value_type.is_some_and(|t| t != ValueType::Rect))
                && *property != Property::InlineSize
            {
                return Err(diagnostic(
                    "numeric_property",
                    "Numeric values do not have rectangle properties.",
                ));
            }
            let variable = if binding == "root" {
                false
            } else if let Some(access) = &layout.access {
                let declared = access
                    .iter()
                    .any(|a| a.binding == *binding && a.property == *property);
                let derived = property.owned() != *property
                    && components(*property).iter().all(|p| {
                        access
                            .iter()
                            .any(|a| a.binding == *binding && a.property == *p)
                    });
                if !(declared || derived) {
                    return Err(diagnostic(
                        "undeclared_access",
                        &format!(
                            "Declare input or output for {binding}.{property:?}; bindings alone do not grant write access."
                        ),
                    ));
                }
                access.iter().any(|a| {
                    a.output && a.binding == *binding && components(*property).contains(&a.property)
                })
            } else {
                true
            };
            Ok(ExprInfo {
                dimension: if layout
                    .bindings
                    .get(binding)
                    .is_some_and(|b| b.value_type == Some(ValueType::Number))
                {
                    Dimension::Scalar
                } else {
                    Dimension::Length
                },
                variable,
                constant: None,
            })
        }
        Expr::Binary { op, left, right } => {
            let left = validate_expr(left, layout, span, depth + 1)?;
            let right = validate_expr(right, layout, span, depth + 1)?;
            let dimension = match op {
                BinaryOp::Add | BinaryOp::Sub => unify(left.dimension, right.dimension).ok_or_else(|| diagnostic("dimension_mismatch", "Cannot add or subtract a scalar and a length; add an explicit length unit."))?,
                BinaryOp::Mul => {
                    if left.variable && right.variable { return Err(diagnostic("nonlinear", "Multiplying two solved expressions is nonlinear.")); }
                    match (left.dimension, right.dimension) {
                        (Dimension::Length, Dimension::Length) => return Err(diagnostic("dimension_mismatch", "Multiplying two lengths is not a layout length.")),
                        (Dimension::Length, _) | (_, Dimension::Length) => Dimension::Length,
                        (Dimension::Zero, _) | (_, Dimension::Zero) => Dimension::Zero,
                        _ => Dimension::Scalar,
                    }
                }
                BinaryOp::Div => {
                    if right.variable { return Err(diagnostic("nonlinear", "Division by a solved expression is nonlinear.")); }
                    if right.constant == Some(0.0) { return Err(diagnostic("division_by_zero", "Cannot divide by zero.")); }
                    match (left.dimension, right.dimension) {
                        (Dimension::Length, Dimension::Length) if !left.variable => Dimension::Scalar,
                        (_, Dimension::Length) => return Err(diagnostic("dimension_mismatch", "A solved length must be divided by a scalar.")),
                        (dimension, _) => dimension,
                    }
                }
            };
            let constant = left.constant.zip(right.constant).map(|(a, b)| match op {
                BinaryOp::Add => a + b,
                BinaryOp::Sub => a - b,
                BinaryOp::Mul => a * b,
                BinaryOp::Div => a / b,
            });
            if constant.is_some_and(|value| !value.is_finite()) {
                return Err(diagnostic(
                    "invalid_number",
                    "Constant arithmetic must produce a finite number.",
                ));
            }
            Ok(ExprInfo {
                dimension,
                variable: left.variable || right.variable,
                constant,
            })
        }
        Expr::Function { name, args } => {
            if !matches!(name.as_str(), "min" | "max" | "clamp" | "calc") {
                return Err(diagnostic(
                    "unknown_function",
                    "Unsupported expression function.",
                ));
            }
            if (name == "calc" && args.len() != 1)
                || (name == "clamp" && args.len() != 3)
                || (matches!(name.as_str(), "min" | "max") && args.is_empty())
            {
                return Err(diagnostic(
                    "function_arity",
                    "calc requires one argument, clamp three, and min/max at least one.",
                ));
            }
            let infos: Vec<_> = args
                .iter()
                .map(|arg| validate_expr(arg, layout, span, depth + 1))
                .collect::<Result<_, _>>()?;
            if name != "calc" && infos.iter().any(|info| info.variable) {
                return Err(diagnostic(
                    "nonlinear_function",
                    "min/max/clamp may depend on root measurements and constants, not solved boxes.",
                ));
            }
            let mut dimension = Dimension::Zero;
            for info in &infos {
                dimension = unify(dimension, info.dimension).ok_or_else(|| {
                    diagnostic(
                        "dimension_mismatch",
                        "Function arguments must have compatible units.",
                    )
                })?;
            }
            let constants: Option<Vec<f64>> = infos.iter().map(|info| info.constant).collect();
            let constant = constants.map(|values| match name.as_str() {
                "min" => values.into_iter().fold(f64::INFINITY, f64::min),
                "max" => values.into_iter().fold(f64::NEG_INFINITY, f64::max),
                "clamp" => values[0].max(values[1].min(values[2])),
                _ => values[0],
            });
            Ok(ExprInfo {
                dimension,
                variable: infos.iter().any(|info| info.variable),
                constant,
            })
        }
    }
}

fn parse_block(
    source: &str,
    start: usize,
    end: usize,
    layout: &mut Layout,
) -> Result<(), Diagnostic> {
    let open = source[start..end].find('{').map(|n| start + n).unwrap();
    let header = source[start..open].trim();
    let (kind, aliases, collections, name) = if let Some(name) = header.strip_prefix("group ") {
        let name = name.trim();
        if read_ident(name, 0, name.len()).is_none_or(|(_, end)| end != name.len()) {
            return Err(error(
                source,
                start,
                "group",
                "Expected a group identifier.",
            ));
        }
        ("group", vec![], vec![], name.to_string())
    } else if let Some(name) = header
        .strip_prefix("when present(")
        .and_then(|s| s.strip_suffix(')'))
    {
        (
            "present",
            vec![],
            vec![name.trim().to_string()],
            String::new(),
        )
    } else {
        let Some((kind, arguments)) = header.split_once('(') else {
            return Err(error(
                source,
                start,
                "nested_layout",
                "Expected each, adjacent, zip, group, or when present block.",
            ));
        };
        if !matches!(kind.trim(), "each" | "adjacent" | "zip") {
            return Err(error(
                source,
                start,
                "nested_layout",
                "Unsupported nested block.",
            ));
        }
        let Some((aliases, collections)) = arguments
            .strip_suffix(')')
            .and_then(|s| s.split_once(" in "))
        else {
            return Err(error(
                source,
                start,
                "iteration",
                "Use each(item in items), adjacent(a, b in items), or zip(a, b in items, others).",
            ));
        };
        let split = |s: &str| {
            s.split(',')
                .map(|s| s.trim().to_owned())
                .collect::<Vec<_>>()
        };
        (
            kind.trim(),
            split(aliases),
            split(collections),
            String::new(),
        )
    };
    let mut body = layout.clone();
    body.constraints.clear();
    body.blocks.clear();
    body.access = None;
    for (a, b) in statements(source, open + 1, end - 1)? {
        parse_statement(source, a, b, &mut body)?;
    }
    if !body.blocks.is_empty() || body.bindings != layout.bindings {
        return Err(error(
            source,
            start,
            "block_scope",
            "Blocks contain declarations and constraints only; bindings, variables, and nested blocks belong at layout scope.",
        ));
    }
    if layout.blocks.len() >= 128 {
        return Err(error(
            source,
            start,
            "block_limit",
            "At most 128 blocks are allowed.",
        ));
    }
    if body.access.is_some() {
        layout.access.get_or_insert_with(Vec::new);
    }
    layout.blocks.push(Block {
        kind: kind.into(),
        aliases,
        collections,
        name,
        enabled: true,
        constraints: body.constraints,
        access: body.access.unwrap_or_default(),
        span: span(source, start),
    });
    Ok(())
}

pub(crate) fn is_dynamic(layout: &Layout) -> bool {
    !layout.blocks.is_empty() || layout.bindings.values().any(|b| b.kind != BindingKind::One)
}

/// Expand collection templates against a measured snapshot. Validation uses two
/// synthetic members so empty collections cannot hide invalid template bodies.
pub fn expand(
    layout: &Layout,
    snapshot: Option<&Snapshot>,
) -> Result<(Layout, Option<Snapshot>), Diagnostic> {
    if layout.bindings.len() > MAX_BINDINGS
        || layout.blocks.len() > 128
        || layout.constraints.len() > MAX_CONSTRAINTS
    {
        return Err(Diagnostic::new(
            "expansion_limit",
            "Layout template exceeds its limits.",
            &layout.span,
        ));
    }
    let mut result = layout.clone();
    result.blocks.clear();
    result.bindings.clear();
    result.constraints.clear();
    result.access = layout.access.as_ref().map(|_| Vec::new());
    let mut measurements = snapshot.cloned();
    let mut members: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (name, binding) in &layout.bindings {
        if name == "root" {
            return Err(Diagnostic::new(
                "reserved_binding",
                "root is reserved.",
                &binding.span,
            ));
        }
        let names = match binding.kind {
            BindingKind::All => {
                let count = if let Some(snapshot) = snapshot {
                    let prefix = format!("@{name}/");
                    let count = snapshot
                        .boxes
                        .keys()
                        .filter(|key| key.starts_with(&prefix))
                        .count();
                    if count > MAX_BINDINGS
                        || (0..count).any(|i| !snapshot.boxes.contains_key(&format!("@{name}/{i}")))
                    {
                        return Err(Diagnostic::new(
                            "collection_measurement",
                            "Collection measurements must be contiguous DOM-order keys @name/0, @name/1, ... (at most 128).",
                            &binding.span,
                        ));
                    }
                    count
                } else {
                    2
                };
                (0..count).map(|i| format!("@{name}/{i}")).collect()
            }
            BindingKind::Optional if snapshot.is_some_and(|s| !s.boxes.contains_key(name)) => {
                vec![]
            }
            _ => vec![name.clone()],
        };
        for expanded in &names {
            let mut binding = binding.clone();
            binding.kind = BindingKind::One;
            result.bindings.insert(expanded.clone(), binding);
        }
        if let Some(s) = &mut measurements {
            if binding.kind == BindingKind::Input {
                let value = s.inputs.get(name).copied().ok_or_else(|| {
                    Diagnostic::new(
                        "missing-input",
                        format!("No value supplied for input '{name}'"),
                        &binding.span,
                    )
                })?;
                if !value.is_finite() || value.abs() > 1e12 {
                    return Err(Diagnostic::new(
                        "invalid-input",
                        "Inputs must be finite and at most 1e12 in magnitude.",
                        &binding.span,
                    ));
                }
                s.boxes.insert(
                    name.clone(),
                    Rect {
                        inline_size: value,
                        ..Rect::default()
                    },
                );
            } else if matches!(binding.kind, BindingKind::Variable | BindingKind::Virtual) {
                s.boxes.entry(name.clone()).or_default();
            }
        }
        members.insert(name.clone(), names);
    }
    if result.bindings.len() > MAX_BINDINGS {
        return Err(Diagnostic::new(
            "expansion_limit",
            "At most 128 expanded bindings are allowed.",
            &layout.span,
        ));
    }
    let empty = BTreeMap::new();
    append_expansion(
        layout,
        &mut result,
        &layout.constraints,
        layout.access.as_deref().unwrap_or_default(),
        &members,
        &empty,
        "",
        &layout.span,
    )?;
    let mut groups = BTreeSet::new();
    for (index, block) in layout.blocks.iter().enumerate() {
        let fail = |message| Diagnostic::new("collection_block", message, &block.span);
        let mut mappings = Vec::new();
        match block.kind.as_str() {
            "group" => {
                if block.name.is_empty() || !groups.insert(&block.name) {
                    return Err(fail("Group names must be nonempty and unique."));
                }
                if snapshot.is_none() || block.enabled {
                    mappings.push(BTreeMap::new());
                }
            }
            "present" => {
                if block.collections.len() != 1 || !block.aliases.is_empty() {
                    return Err(fail("when present requires one optional binding."));
                }
                let name = &block.collections[0];
                if layout
                    .bindings
                    .get(name)
                    .is_none_or(|b| b.kind != BindingKind::Optional)
                {
                    return Err(fail("when present requires an optional() binding."));
                }
                if !members[name].is_empty() {
                    mappings.push(BTreeMap::from([(name.clone(), name.clone())]));
                }
            }
            "each" | "adjacent" | "zip" => {
                let expected = if block.kind == "each" { 1 } else { 2 };
                if block.aliases.len() != expected
                    || block.collections.len() != if block.kind == "zip" { 2 } else { 1 }
                {
                    return Err(fail("Incorrect number of aliases or collections."));
                }
                let mut aliases = BTreeSet::new();
                for alias in &block.aliases {
                    if alias == "root"
                        || layout.bindings.contains_key(alias)
                        || !aliases.insert(alias)
                        || read_ident(alias, 0, alias.len()).is_none_or(|(_, n)| n != alias.len())
                    {
                        return Err(fail(
                            "Iteration aliases must be distinct identifiers and cannot shadow bindings.",
                        ));
                    }
                }
                for name in &block.collections {
                    if layout
                        .bindings
                        .get(name)
                        .is_none_or(|b| b.kind != BindingKind::All)
                    {
                        return Err(fail("Iteration requires all() bindings."));
                    }
                }
                let first = &members[&block.collections[0]];
                let second = if block.kind == "zip" {
                    &members[&block.collections[1]]
                } else {
                    first
                };
                if block.kind == "zip" && first.len() != second.len() {
                    return Err(Diagnostic::new(
                        "zip_cardinality",
                        format!(
                            "zip requires equal counts, found {} and {}.",
                            first.len(),
                            second.len()
                        ),
                        &block.span,
                    ));
                }
                let count = if block.kind == "adjacent" {
                    first.len().saturating_sub(1)
                } else {
                    first.len()
                };
                for i in 0..count {
                    let mut map = BTreeMap::from([(block.aliases[0].clone(), first[i].clone())]);
                    if expected == 2 {
                        map.insert(
                            block.aliases[1].clone(),
                            second[i + usize::from(block.kind == "adjacent")].clone(),
                        );
                    }
                    mappings.push(map);
                }
            }
            _ => return Err(fail("Unknown collection block.")),
        }
        for (instance, mapping) in mappings.iter().enumerate() {
            let prefix = if block.kind == "group" {
                format!("{}/", block.name)
            } else {
                format!("{}:{index}[{instance}]/", block.kind)
            };
            append_expansion(
                layout,
                &mut result,
                &block.constraints,
                &block.access,
                &members,
                mapping,
                &prefix,
                &block.span,
            )?;
        }
    }
    for (name, binding) in &layout.bindings {
        if matches!(
            binding.kind,
            BindingKind::Variable | BindingKind::Input | BindingKind::Virtual
        ) {
            let access = result.access.get_or_insert_with(Vec::new);
            let properties = if binding.kind == BindingKind::Virtual {
                vec![
                    Property::InlineStart,
                    Property::BlockStart,
                    Property::InlineSize,
                    Property::BlockSize,
                ]
            } else {
                vec![Property::InlineSize]
            };
            for entry in access.iter().filter(|a| a.binding == *name) {
                if entry.output != (binding.kind != BindingKind::Input)
                    || !properties.contains(&entry.property)
                {
                    return Err(Diagnostic::new(
                        "variable_access",
                        "Inputs are read-only; numeric variables and virtual geometry are solver-owned.",
                        &entry.span,
                    ));
                }
            }
            for property in properties {
                if !access
                    .iter()
                    .any(|a| a.binding == *name && a.property == property)
                {
                    access.push(Access {
                        binding: name.clone(),
                        property,
                        output: binding.kind != BindingKind::Input,
                        css_variable: None,
                        span: binding.span.clone(),
                    });
                }
            }
        }
    }
    Ok((result, measurements))
}

#[allow(clippy::too_many_arguments)]
fn append_expansion(
    template: &Layout,
    result: &mut Layout,
    constraints: &[Constraint],
    access: &[Access],
    members: &BTreeMap<String, Vec<String>>,
    mapping: &BTreeMap<String, String>,
    prefix: &str,
    span: &Span,
) -> Result<(), Diagnostic> {
    if result.constraints.len() + constraints.len() > MAX_CONSTRAINTS {
        return Err(Diagnostic::new(
            "expansion_limit",
            "At most 2048 expanded constraints are allowed.",
            span,
        ));
    }
    for constraint in constraints {
        let mut constraint = constraint.clone();
        constraint.id = format!("{prefix}{}", constraint.id);
        constraint.lhs = expand_expr(
            &constraint.lhs,
            template,
            members,
            mapping,
            &constraint.span,
            0,
        )?;
        constraint.rhs = expand_expr(
            &constraint.rhs,
            template,
            members,
            mapping,
            &constraint.span,
            0,
        )?;
        result.constraints.push(constraint);
    }
    for entry in access {
        let mut entry = entry.clone();
        if let Some(name) = mapping.get(&entry.binding) {
            entry.binding = name.clone();
        } else if template
            .bindings
            .get(&entry.binding)
            .is_some_and(|b| matches!(b.kind, BindingKind::All | BindingKind::Optional))
        {
            return Err(Diagnostic::new(
                "collection_access",
                "Declare collection access inside each(), and optional access inside when present().",
                &entry.span,
            ));
        }
        result.access.get_or_insert_with(Vec::new).push(entry);
    }
    Ok(())
}

fn sum_tree(mut values: Vec<Expr>) -> Expr {
    if values.is_empty() {
        return Expr::Literal {
            value: 0.0,
            unit: Unit::Px,
        };
    }
    while values.len() > 1 {
        values = values
            .chunks(2)
            .map(|pair| {
                if pair.len() == 2 {
                    binary(BinaryOp::Add, pair[0].clone(), pair[1].clone())
                } else {
                    pair[0].clone()
                }
            })
            .collect();
    }
    values.pop().unwrap()
}

fn expand_expr(
    expr: &Expr,
    template: &Layout,
    members: &BTreeMap<String, Vec<String>>,
    mapping: &BTreeMap<String, String>,
    span: &Span,
    depth: usize,
) -> Result<Expr, Diagnostic> {
    if depth > MAX_DEPTH {
        return Err(Diagnostic::new(
            "depth_limit",
            "Expression nesting exceeds 64 levels.",
            span,
        ));
    }
    let aggregate = |name: &str,
                     collection: &str,
                     property: Option<Property>|
     -> Result<Expr, Diagnostic> {
        if template
            .bindings
            .get(collection)
            .is_none_or(|b| b.kind != BindingKind::All)
        {
            return Err(Diagnostic::new(
                "aggregate",
                "Aggregates require an all() binding.",
                span,
            ));
        }
        let values = &members[collection];
        if name == "count" {
            return Ok(number(values.len() as f64));
        }
        let property = property
            .ok_or_else(|| Diagnostic::new("aggregate", "Expected a collection property.", span))?;
        let args: Vec<_> = values
            .iter()
            .map(|name| reference(name, property))
            .collect();
        match name {
            "sum" => Ok(sum_tree(args)),
            "min" | "max" if !args.is_empty() => Ok(Expr::Function {
                name: name.into(),
                args,
            }),
            "min" | "max" => Err(Diagnostic::new(
                "empty_aggregate",
                "min/max of an empty collection has no value; use sum/count or keep a nonempty collection.",
                span,
            )),
            _ => Err(Diagnostic::new("aggregate", "Unknown aggregate.", span)),
        }
    };
    Ok(match expr {
        Expr::Variable { name } => {
            if template
                .bindings
                .get(name)
                .is_none_or(|b| !matches!(b.kind, BindingKind::Variable | BindingKind::Input))
            {
                return Err(Diagnostic::new(
                    "variable",
                    "Bare names require a declared length variable.",
                    span,
                ));
            }
            reference(name, Property::InlineSize)
        }
        Expr::Aggregate {
            name,
            collection,
            property,
        } => return aggregate(name, collection, *property),
        Expr::Reference { binding, property } => {
            if let Some(name) = mapping.get(binding) {
                reference(name, *property)
            } else if template
                .bindings
                .get(binding)
                .is_some_and(|b| matches!(b.kind, BindingKind::All | BindingKind::Optional))
            {
                return Err(Diagnostic::new(
                    "collection_reference",
                    "Collections require aggregates or iteration; optional references require when present().",
                    span,
                ));
            } else {
                expr.clone()
            }
        }
        Expr::Binary { op, left, right } => binary(
            *op,
            expand_expr(left, template, members, mapping, span, depth + 1)?,
            expand_expr(right, template, members, mapping, span, depth + 1)?,
        ),
        Expr::Function { name, args } => {
            if matches!(name.as_str(), "min" | "max")
                && args.len() == 1
                && let Expr::Reference { binding, property } = &args[0]
                && template
                    .bindings
                    .get(binding)
                    .is_some_and(|b| b.kind == BindingKind::All)
            {
                return aggregate(name, binding, Some(*property));
            }
            Expr::Function {
                name: name.clone(),
                args: args
                    .iter()
                    .map(|arg| expand_expr(arg, template, members, mapping, span, depth + 1))
                    .collect::<Result<_, _>>()?,
            }
        }
        _ => expr.clone(),
    })
}
