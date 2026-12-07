//! Linear layout solving with lexicographically ordered preference tiers.
//!
//! Every tier is optimized separately and its optimum becomes a constraint in
//! subsequent passes. Residuals are divided by the largest absolute variable
//! coefficient, so algebraically scaled spellings have the same preference
//! cost. Diagnostics report residuals in the original expression's units.

use crate::model::*;
use microlp::{ComparisonOp, OptimizationDirection, Problem, Variable};
use std::collections::{BTreeMap, BTreeSet};

/// Absolute tolerance used when checking normalized constraint residuals.
pub const FEASIBILITY_TOLERANCE: f64 = 1e-7;
const MAX_BINDINGS: usize = 128;
const MAX_CONSTRAINTS: usize = 2048;
const MAX_DEPTH: usize = 64;
const MAX_EXPRESSION_NODES: usize = 65536;
const MAX_MAGNITUDE: f64 = 1e12;

type Key = (String, Property);

/// A layout and its last successful result. Failed updates leave both intact.
#[derive(Debug, Clone)]
pub struct Session {
    layout: Layout,
    last_solution: Option<Solution>,
}

impl Session {
    pub fn new(layout: Layout) -> Self {
        Self {
            layout,
            last_solution: None,
        }
    }

    pub fn solve(&mut self, snapshot: &Snapshot) -> Result<Solution, Diagnostic> {
        let result = solve(&self.layout, snapshot)?;
        self.last_solution = Some(result.clone());
        Ok(result)
    }

    pub fn replace(&mut self, layout: Layout, snapshot: &Snapshot) -> Result<Solution, Diagnostic> {
        let result = solve(&layout, snapshot)?;
        self.layout = layout;
        self.last_solution = Some(result.clone());
        Ok(result)
    }

    pub fn last_solution(&self) -> Option<&Solution> {
        self.last_solution.as_ref()
    }
}

#[derive(Debug, Clone, Default)]
struct Affine {
    constant: f64,
    terms: BTreeMap<usize, f64>,
}

impl Affine {
    fn constant(value: f64) -> Self {
        Self {
            constant: value,
            terms: BTreeMap::new(),
        }
    }

    fn variable(index: usize) -> Self {
        Self {
            constant: 0.0,
            terms: [(index, 1.0)].into(),
        }
    }

    fn scaled(mut self, scale: f64) -> Self {
        self.constant *= scale;
        for coefficient in self.terms.values_mut() {
            *coefficient *= scale;
        }
        self.terms.retain(|_, coefficient| *coefficient != 0.0);
        self
    }

    fn plus(mut self, other: Self) -> Self {
        self.constant += other.constant;
        for (index, coefficient) in other.terms {
            *self.terms.entry(index).or_default() += coefficient;
        }
        self.terms.retain(|_, coefficient| *coefficient != 0.0);
        self
    }

    fn value(&self, values: &[f64]) -> f64 {
        self.constant
            + self
                .terms
                .iter()
                .map(|(index, coefficient)| values[*index] * coefficient)
                .sum::<f64>()
    }

    fn scale(&self) -> f64 {
        self.terms
            .values()
            .map(|coefficient| coefficient.abs())
            .fold(0.0, f64::max)
    }

    fn normalized(&self) -> (Self, f64) {
        let scale = self.scale();
        let scale = if scale == 0.0 { 1.0 } else { scale };
        (self.clone().scaled(1.0 / scale), scale)
    }

    fn validate(&self, span: &Span) -> Result<(), Diagnostic> {
        if !valid_number(self.constant) || self.terms.values().any(|value| !valid_number(*value)) {
            return Err(Diagnostic::new(
                "numeric-range",
                "Expression exceeds the finite numeric range supported by the solver",
                span,
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Dimension {
    Scalar,
    Length,
}

#[derive(Debug, Clone)]
struct Value {
    expression: Affine,
    dimension: Dimension,
}

impl Value {
    fn is_zero(&self) -> bool {
        self.expression.constant == 0.0 && self.expression.terms.is_empty()
    }
}

struct Context<'a> {
    layout: &'a Layout,
    snapshot: &'a Snapshot,
    variables: &'a BTreeMap<Key, usize>,
}

impl Context<'_> {
    fn primitive(&self, binding: &str, property: Property) -> Affine {
        if let Some(index) = self.variables.get(&(binding.to_owned(), property)) {
            Affine::variable(*index)
        } else {
            let rect = if binding == "root" {
                &self.snapshot.root
            } else {
                &self.snapshot.boxes[binding]
            };
            Affine::constant(rect.get(property))
        }
    }

    fn reference(&self, binding: &str, property: Property) -> Affine {
        match property {
            Property::InlineEnd => self
                .primitive(binding, Property::InlineStart)
                .plus(self.primitive(binding, Property::InlineSize)),
            Property::BlockEnd => self
                .primitive(binding, Property::BlockStart)
                .plus(self.primitive(binding, Property::BlockSize)),
            Property::CenterInline => self
                .primitive(binding, Property::InlineStart)
                .plus(self.primitive(binding, Property::InlineSize).scaled(0.5)),
            Property::CenterBlock => self
                .primitive(binding, Property::BlockStart)
                .plus(self.primitive(binding, Property::BlockSize).scaled(0.5)),
            property => self.primitive(binding, property),
        }
    }

    fn expression(&self, expr: &Expr, span: &Span, depth: usize) -> Result<Value, Diagnostic> {
        if depth > MAX_DEPTH {
            return Err(Diagnostic::new(
                "expression-depth",
                "Expression nesting exceeds 64 levels",
                span,
            ));
        }
        let value = match expr {
            Expr::Variable { .. } | Expr::Aggregate { .. } => {
                return Err(Diagnostic::new(
                    "aggregate",
                    "Unexpanded collection expression.",
                    span,
                ));
            }
            Expr::Literal { value, unit } => {
                if !valid_number(*value) {
                    return Err(Diagnostic::new(
                        "invalid-number",
                        "Numeric literals must be finite and at most 1e12 in magnitude",
                        span,
                    ));
                }
                let multiplier = match unit {
                    Unit::Number | Unit::Px => 1.0,
                    Unit::Rem => self.snapshot.rem,
                    Unit::Em => self.snapshot.em,
                    Unit::Vw => self.snapshot.viewport_inline_size / 100.0,
                    Unit::Vh => self.snapshot.viewport_block_size / 100.0,
                };
                Value {
                    expression: Affine::constant(value * multiplier),
                    dimension: if *unit == Unit::Number {
                        Dimension::Scalar
                    } else {
                        Dimension::Length
                    },
                }
            }
            Expr::Reference { binding, property } => Value {
                expression: self.reference(binding, *property),
                dimension: if self
                    .layout
                    .bindings
                    .get(binding)
                    .is_some_and(|b| b.value_type == Some(ValueType::Number))
                {
                    Dimension::Scalar
                } else {
                    Dimension::Length
                },
            },
            Expr::Binary { op, left, right } => {
                let left = self.expression(left, span, depth + 1)?;
                let right = self.expression(right, span, depth + 1)?;
                match op {
                    BinaryOp::Add | BinaryOp::Sub => {
                        let dimension = compatible_dimension(&left, &right, span)?;
                        let sign = if *op == BinaryOp::Add { 1.0 } else { -1.0 };
                        Value {
                            expression: left.expression.plus(right.expression.scaled(sign)),
                            dimension,
                        }
                    }
                    BinaryOp::Mul => {
                        if left.dimension == Dimension::Length
                            && right.dimension == Dimension::Length
                        {
                            return Err(Diagnostic::new(
                                "nonlinear-expression",
                                "Multiplication requires a dimensionless constant on one side",
                                span,
                            ));
                        }
                        if !left.expression.terms.is_empty() && !right.expression.terms.is_empty() {
                            return Err(Diagnostic::new(
                                "nonlinear-expression",
                                "Two solved expressions cannot be multiplied",
                                span,
                            ));
                        }
                        let dimension = if left.dimension == Dimension::Length
                            || right.dimension == Dimension::Length
                        {
                            Dimension::Length
                        } else {
                            Dimension::Scalar
                        };
                        let expression = if left.expression.terms.is_empty() {
                            right.expression.scaled(left.expression.constant)
                        } else {
                            left.expression.scaled(right.expression.constant)
                        };
                        Value {
                            expression,
                            dimension,
                        }
                    }
                    BinaryOp::Div => {
                        if right.dimension != Dimension::Scalar
                            || !right.expression.terms.is_empty()
                        {
                            return Err(Diagnostic::new(
                                "nonlinear-expression",
                                "Division requires a dimensionless constant divisor",
                                span,
                            ));
                        }
                        if right.expression.constant == 0.0 {
                            return Err(Diagnostic::new(
                                "division-by-zero",
                                "Cannot divide by zero",
                                span,
                            ));
                        }
                        Value {
                            expression: left.expression.scaled(1.0 / right.expression.constant),
                            dimension: left.dimension,
                        }
                    }
                }
            }
            Expr::Function { name, args } => {
                let count_ok = match name.as_str() {
                    "calc" => args.len() == 1,
                    "min" | "max" => !args.is_empty() && args.len() <= 64,
                    "clamp" => args.len() == 3,
                    _ => {
                        return Err(Diagnostic::new(
                            "unknown-function",
                            format!("Unknown expression function '{name}'"),
                            span,
                        ));
                    }
                };
                if !count_ok {
                    return Err(Diagnostic::new(
                        "function-arguments",
                        format!("Invalid argument count for '{name}'"),
                        span,
                    ));
                }
                let values = args
                    .iter()
                    .map(|arg| self.expression(arg, span, depth + 1))
                    .collect::<Result<Vec<_>, _>>()?;
                if name == "calc" {
                    values.into_iter().next().expect("validated calc arity")
                } else {
                    if values
                        .iter()
                        .any(|value| !value.expression.terms.is_empty())
                    {
                        return Err(Diagnostic::new(
                            "nonlinear-function",
                            format!("'{name}' can use measured inputs, but not solved variables"),
                            span,
                        ));
                    }
                    let mut dimension = values[0].dimension;
                    for value in &values[1..] {
                        dimension = compatible_dimension(
                            &Value {
                                expression: values[0].expression.clone(),
                                dimension,
                            },
                            value,
                            span,
                        )?;
                    }
                    let numeric: Vec<_> = values
                        .iter()
                        .map(|value| value.expression.constant)
                        .collect();
                    let number = match name.as_str() {
                        "min" => numeric.into_iter().fold(f64::INFINITY, f64::min),
                        "max" => numeric.into_iter().fold(f64::NEG_INFINITY, f64::max),
                        "clamp" => numeric[0].max(numeric[1].min(numeric[2])),
                        _ => unreachable!(),
                    };
                    Value {
                        expression: Affine::constant(number),
                        dimension,
                    }
                }
            }
        };
        value.expression.validate(span)?;
        Ok(value)
    }
}

fn compatible_dimension(left: &Value, right: &Value, span: &Span) -> Result<Dimension, Diagnostic> {
    if left.dimension == right.dimension {
        Ok(left.dimension)
    } else if left.is_zero() {
        Ok(right.dimension)
    } else if right.is_zero() {
        Ok(left.dimension)
    } else {
        Err(Diagnostic::new(
            "dimension-mismatch",
            "Cannot combine a length with a dimensionless number; add a unit such as px",
            span,
        ))
    }
}

fn valid_number(value: f64) -> bool {
    value.is_finite() && value.abs() <= MAX_MAGNITUDE
}

fn validate_rect(rect: &Rect, name: &str, span: &Span) -> Result<(), Diagnostic> {
    if [
        rect.inline_start,
        rect.block_start,
        rect.inline_size,
        rect.block_size,
    ]
    .into_iter()
    .any(|number| !valid_number(number))
    {
        return Err(Diagnostic::new(
            "invalid-measurement",
            format!("Measurements for '{name}' must be finite and at most 1e12 in magnitude"),
            span,
        ));
    }
    if rect.inline_size < 0.0 || rect.block_size < 0.0 {
        return Err(Diagnostic::new(
            "invalid-measurement",
            format!("Measured sizes for '{name}' cannot be negative"),
            span,
        ));
    }
    Ok(())
}

fn collect_ownership(
    expr: &Expr,
    layout: &Layout,
    span: &Span,
    owned: &mut BTreeSet<Key>,
    depth: usize,
    nodes: &mut usize,
) -> Result<(), Diagnostic> {
    *nodes += 1;
    if depth > MAX_DEPTH || *nodes > MAX_EXPRESSION_NODES {
        return Err(Diagnostic::new(
            "expression-limit",
            "Layout exceeds the expression nesting or node limit",
            span,
        ));
    }
    match expr {
        Expr::Reference { binding, property } if binding != "root" => {
            if !layout.bindings.contains_key(binding) {
                return Err(Diagnostic::new(
                    "unknown-binding",
                    format!("Unknown binding '{binding}'"),
                    span,
                ));
            }
            if layout.mode == Mode::Flow
                && layout.bindings[binding].value_type != Some(ValueType::Rect)
                && !matches!(property, Property::InlineSize | Property::BlockSize)
            {
                return Err(Diagnostic::new(
                    "flow-position",
                    "Positional relationships require an explicitly positioned layout",
                    span,
                ));
            }
            if layout.access.is_none() {
                owned.insert((binding.clone(), property.owned()));
            }
        }
        Expr::Binary { left, right, .. } => {
            collect_ownership(left, layout, span, owned, depth + 1, nodes)?;
            collect_ownership(right, layout, span, owned, depth + 1, nodes)?;
        }
        Expr::Function { args, .. } => {
            for arg in args {
                collect_ownership(arg, layout, span, owned, depth + 1, nodes)?;
            }
        }
        _ => {}
    }
    Ok(())
}

#[derive(Clone)]
struct Rule {
    expression: Affine,
    relation: Relation,
    constraint_index: usize,
}

struct Preference {
    expression: Affine,
    relation: Relation,
    tier: usize,
    weight: f64,
}

fn relation(relation: Relation) -> ComparisonOp {
    match relation {
        Relation::Eq => ComparisonOp::Eq,
        Relation::Le => ComparisonOp::Le,
        Relation::Ge => ComparisonOp::Ge,
    }
}

fn error_amount(relation: Relation, residual: f64) -> f64 {
    match relation {
        Relation::Eq => residual.abs(),
        Relation::Le => residual.max(0.0),
        Relation::Ge => (-residual).max(0.0),
    }
}

fn add_geometry_variables(problem: &mut Problem, keys: &[Key], layout: &Layout) -> Vec<Variable> {
    keys.iter()
        .map(|(binding, property)| {
            let signed = matches!(
                layout.bindings[binding].value_type,
                Some(ValueType::Number | ValueType::SignedLength)
            );
            let lower = if !signed && matches!(property, Property::InlineSize | Property::BlockSize)
            {
                0.0
            } else {
                f64::NEG_INFINITY
            };
            problem.add_var(0.0, (lower, f64::INFINITY))
        })
        .collect()
}

fn add_rule(problem: &mut Problem, variables: &[Variable], rule: &Rule) {
    problem.add_constraint(
        rule.expression
            .terms
            .iter()
            .map(|(index, coefficient)| (variables[*index], *coefficient)),
        relation(rule.relation),
        -rule.expression.constant,
    );
}

fn stage(
    layout: &Layout,
    keys: &[Key],
    required: &[Rule],
    preferences: &[Preference],
    tier: usize,
    frozen: &[(usize, f64)],
) -> Result<(Vec<f64>, f64), microlp::Error> {
    let mut problem = Problem::new(OptimizationDirection::Minimize);
    let variables = add_geometry_variables(&mut problem, keys, layout);
    for rule in required {
        add_rule(&mut problem, &variables, rule);
    }
    let errors: Vec<_> = preferences
        .iter()
        .map(|preference| {
            problem.add_var(
                if preference.tier == tier {
                    preference.weight
                } else {
                    0.0
                },
                (0.0, f64::INFINITY),
            )
        })
        .collect();
    for (preference, error) in preferences.iter().zip(&errors) {
        let signs: &[f64] = match preference.relation {
            Relation::Eq => &[1.0, -1.0],
            Relation::Le => &[1.0],
            Relation::Ge => &[-1.0],
        };
        for sign in signs {
            let mut terms: Vec<_> = preference
                .expression
                .terms
                .iter()
                .map(|(index, coefficient)| (variables[*index], coefficient * sign))
                .collect();
            terms.push((*error, -1.0));
            problem.add_constraint(
                terms,
                ComparisonOp::Le,
                -preference.expression.constant * sign,
            );
        }
    }
    for (frozen_tier, optimum) in frozen {
        let terms: Vec<_> = preferences
            .iter()
            .zip(&errors)
            .filter(|(preference, _)| preference.tier == *frozen_tier)
            .map(|(preference, error)| (*error, preference.weight))
            .collect();
        problem.add_constraint(terms, ComparisonOp::Le, *optimum);
    }
    let outcome = problem.solve()?;
    // No interruption limits are configured; a continuous LP must be optimal.
    let solution = match outcome {
        microlp::SolveOutcome::Solution(solution) => solution,
        microlp::SolveOutcome::Interrupted(_) => {
            return Err(microlp::Error::InternalError(
                "Unexpected interrupted layout solve".into(),
            ));
        }
    };
    Ok((
        variables
            .iter()
            .map(|variable| solution.var_value(*variable))
            .collect(),
        solution.objective().max(0.0),
    ))
}

fn required_prefix_feasible(
    layout: &Layout,
    keys: &[Key],
    required: &[Rule],
    count: usize,
) -> Result<bool, microlp::Error> {
    let mut problem = Problem::new(OptimizationDirection::Minimize);
    let variables = add_geometry_variables(&mut problem, keys, layout);
    for rule in &required[..count] {
        add_rule(&mut problem, &variables, rule);
    }
    match problem.solve() {
        Ok(_) => Ok(true),
        Err(microlp::Error::Infeasible) => Ok(false),
        Err(error) => Err(error),
    }
}

fn failure(error: microlp::Error, layout: &Layout, keys: &[Key], required: &[Rule]) -> Diagnostic {
    if matches!(error, microlp::Error::Infeasible)
        && !required.is_empty()
        && matches!(
            required_prefix_feasible(layout, keys, required, required.len()),
            Ok(false)
        )
    {
        let (mut low, mut high) = (1, required.len());
        while low < high {
            let middle = low + (high - low) / 2;
            match required_prefix_feasible(layout, keys, required, middle) {
                Ok(true) => low = middle + 1,
                Ok(false) => high = middle,
                Err(_) => break,
            }
        }
        let constraint = &layout.constraints[required[high - 1].constraint_index];
        let mut diagnostic = Diagnostic::new(
            "unsatisfiable",
            format!(
                "Required constraint '{}' conflicts with the related required prefix or nonnegative size bounds; no result was committed",
                constraint.id
            ),
            &constraint.span,
        );
        diagnostic.related = required[..high]
            .iter()
            .map(|rule| layout.constraints[rule.constraint_index].id.clone())
            .collect();
        diagnostic
    } else {
        Diagnostic::new(
            "solver-failure",
            format!("The numeric solver could not produce a validated layout: {error}"),
            &layout.span,
        )
    }
}

/// Solve one layout from a measured snapshot.
///
/// Inputs are immutable. User preference tiers precede measured-value stays;
/// every unsuccessful solve returns an error rather than a partial result.
pub fn solve(layout: &Layout, snapshot: &Snapshot) -> Result<Solution, Diagnostic> {
    crate::compiler::validate_layout(layout)?;
    if crate::compiler::is_dynamic(layout) {
        let (expanded, measurements) = crate::compiler::expand(layout, Some(snapshot))?;
        return solve(&expanded, &measurements.unwrap());
    }
    if layout.bindings.len() > MAX_BINDINGS || layout.constraints.len() > MAX_CONSTRAINTS {
        return Err(Diagnostic::new(
            "layout-limit",
            "A layout supports at most 128 bindings and 2048 constraints",
            &layout.span,
        ));
    }
    if layout.bindings.contains_key("root") {
        return Err(Diagnostic::new(
            "reserved-binding",
            "'root' is a reserved measured input",
            &layout.span,
        ));
    }
    validate_rect(&snapshot.root, "root", &layout.span)?;
    for (name, binding) in &layout.bindings {
        let rect = snapshot.boxes.get(name).ok_or_else(|| {
            Diagnostic::new(
                "missing-measurement",
                format!("No measured rectangle for '{name}'"),
                &binding.span,
            )
        })?;
        if binding.value_type.is_some_and(|t| t != ValueType::Rect) {
            if !valid_number(rect.inline_size) {
                return Err(Diagnostic::new(
                    "invalid-measurement",
                    "Numeric values must be finite and bounded.",
                    &binding.span,
                ));
            }
        } else {
            validate_rect(rect, name, &binding.span)?;
        }
    }
    if !valid_number(snapshot.rem)
        || !valid_number(snapshot.em)
        || snapshot.rem <= 0.0
        || snapshot.em <= 0.0
    {
        return Err(Diagnostic::new(
            "invalid-measurement",
            "Font measurements must be finite and positive",
            &layout.span,
        ));
    }
    if [snapshot.viewport_inline_size, snapshot.viewport_block_size]
        .into_iter()
        .any(|number| !valid_number(number) || number < 0.0)
    {
        return Err(Diagnostic::new(
            "invalid-measurement",
            "Viewport measurements must be finite and nonnegative",
            &layout.span,
        ));
    }
    let mut ids = BTreeSet::new();
    let mut owned = BTreeSet::new();
    let mut nodes = 0;
    for constraint in &layout.constraints {
        if constraint.id.is_empty() || !ids.insert(&constraint.id) {
            return Err(Diagnostic::new(
                "constraint-id",
                "Constraint identifiers must be nonempty and unique",
                &constraint.span,
            ));
        }
        collect_ownership(
            &constraint.lhs,
            layout,
            &constraint.span,
            &mut owned,
            0,
            &mut nodes,
        )?;
        collect_ownership(
            &constraint.rhs,
            layout,
            &constraint.span,
            &mut owned,
            0,
            &mut nodes,
        )?;
    }
    if let Some(access) = &layout.access {
        owned.extend(
            access
                .iter()
                .filter(|entry| entry.output)
                .map(|entry| (entry.binding.clone(), entry.property)),
        );
    }
    let keys: Vec<_> = owned.into_iter().collect();
    let variables: BTreeMap<_, _> = keys
        .iter()
        .cloned()
        .enumerate()
        .map(|(index, key)| (key, index))
        .collect();
    let context = Context {
        layout,
        snapshot,
        variables: &variables,
    };
    let mut required = Vec::new();
    let mut preferences = Vec::new();
    let mut originals = Vec::new();
    for (index, constraint) in layout.constraints.iter().enumerate() {
        let left = context.expression(&constraint.lhs, &constraint.span, 0)?;
        let right = context.expression(&constraint.rhs, &constraint.span, 0)?;
        compatible_dimension(&left, &right, &constraint.span)?;
        let original = left.expression.plus(right.expression.scaled(-1.0));
        original.validate(&constraint.span)?;
        let (normalized, scale) = original.normalized();
        normalized.validate(&constraint.span)?;
        if constraint.strength == Strength::Required {
            if normalized.terms.is_empty()
                && error_amount(constraint.relation, normalized.constant) > FEASIBILITY_TOLERANCE
            {
                return Err(Diagnostic::new(
                    "unsatisfiable",
                    format!(
                        "Required constraint '{}' contradicts measured inputs by {}",
                        constraint.id,
                        error_amount(constraint.relation, original.constant)
                    ),
                    &constraint.span,
                ));
            }
            required.push(Rule {
                expression: normalized,
                relation: constraint.relation,
                constraint_index: index,
            });
        } else {
            let tier = match constraint.strength {
                Strength::Strong => 0,
                Strength::Medium => 1,
                Strength::Weak => 2,
                Strength::Required => unreachable!(),
            };
            preferences.push(Preference {
                expression: normalized,
                relation: constraint.relation,
                tier,
                weight: constraint.weight,
            });
        }
        originals.push((original, scale));
    }
    for (index, (binding, property)) in keys.iter().enumerate() {
        preferences.push(Preference {
            expression: Affine::variable(index)
                .plus(Affine::constant(-snapshot.boxes[binding].get(*property))),
            relation: Relation::Eq,
            tier: 3,
            weight: 1.0,
        });
    }
    let mut values = Vec::new();
    if !keys.is_empty() {
        let mut frozen = Vec::new();
        for tier in 0..4 {
            if !preferences.iter().any(|preference| preference.tier == tier) {
                continue;
            }
            let (result, optimum) = stage(layout, &keys, &required, &preferences, tier, &frozen)
                .map_err(|error| failure(error, layout, &keys, &required))?;
            if result.iter().any(|number| !valid_number(*number)) || !valid_number(optimum) {
                return Err(Diagnostic::new(
                    "numeric-range",
                    "Solved values exceed the supported finite numeric range",
                    &layout.span,
                ));
            }
            values = result;
            frozen.push((tier, optimum));
        }
    }
    let mut violations = Vec::new();
    for (constraint, (original, scale)) in layout.constraints.iter().zip(&originals) {
        let error = error_amount(constraint.relation, original.value(&values));
        if error / scale > FEASIBILITY_TOLERANCE * 2.0 {
            if constraint.strength == Strength::Required {
                return Err(Diagnostic::new(
                    "numeric-residual",
                    format!(
                        "Required constraint '{}' retains an unacceptable numeric residual ({error})",
                        constraint.id
                    ),
                    &constraint.span,
                ));
            }
            violations.push(Violation {
                constraint_id: constraint.id.clone(),
                strength: constraint.strength,
                error,
                span: constraint.span.clone(),
            });
        }
    }
    let mut boxes: BTreeMap<_, _> = layout
        .bindings
        .keys()
        .map(|name| (name.clone(), snapshot.boxes[name].clone()))
        .collect();
    let mut output_ownership = BTreeMap::<String, Vec<Property>>::new();
    for ((binding, property), value) in keys.into_iter().zip(values) {
        let rect = boxes.get_mut(&binding).expect("validated binding");
        match property {
            Property::InlineStart => rect.inline_start = value,
            Property::BlockStart => rect.block_start = value,
            Property::InlineSize => {
                rect.inline_size = if matches!(
                    layout.bindings[&binding].value_type,
                    Some(ValueType::Number | ValueType::SignedLength)
                ) {
                    value
                } else {
                    value.max(0.0)
                }
            }
            Property::BlockSize => rect.block_size = value.max(0.0),
            _ => unreachable!("owned properties are primitive"),
        }
        output_ownership.entry(binding).or_default().push(property);
    }
    let numeric_values = layout
        .bindings
        .iter()
        .filter_map(|(name, binding)| {
            let value_type = binding.value_type.unwrap_or(ValueType::Length);
            (binding.selector.is_empty()
                && value_type != ValueType::Rect
                && output_ownership.contains_key(name))
            .then(|| {
                (
                    name.clone(),
                    NumericValue {
                        value: boxes[name].inline_size,
                        value_type,
                    },
                )
            })
        })
        .collect();
    Ok(Solution {
        values: numeric_values,
        outputs: layout
            .access
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|a| a.output)
            .collect(),
        constraints: layout.constraints.clone(),
        boxes,
        owned: output_ownership,
        violations,
    })
}
