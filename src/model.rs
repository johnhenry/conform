use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const PROGRAM_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Program {
    pub version: u32,
    pub css: String,
    pub layouts: Vec<Layout>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Layout {
    pub selector: String,
    pub mode: Mode,
    pub bindings: BTreeMap<String, Binding>,
    pub constraints: Vec<Constraint>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub blocks: Vec<Block>,
    /// None preserves legacy inferred ownership; Some requires explicit access.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access: Option<Vec<Access>>,
    /// Browser activation threshold in root content-box CSS pixels.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_width: Option<f64>,
    pub span: Span,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Access {
    pub binding: String,
    pub property: Property,
    pub output: bool,
    /// Map a size output to a root CSS custom property instead of an inline size.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub css_variable: Option<String>,
    pub span: Span,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Flow,
    Positioned,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Binding {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value_type: Option<ValueType>,
    #[serde(default)]
    pub kind: BindingKind,
    pub selector: String,
    pub span: Span,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BindingKind {
    #[default]
    One,
    All,
    Optional,
    Variable,
    Input,
    Virtual,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ValueType {
    Length,
    SignedLength,
    Number,
    Rect,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Block {
    pub kind: String,
    pub aliases: Vec<String>,
    pub collections: Vec<String>,
    pub name: String,
    pub enabled: bool,
    pub constraints: Vec<Constraint>,
    pub access: Vec<Access>,
    pub span: Span,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Span {
    pub offset: usize,
    pub line: usize,
    pub column: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Diagnostic {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub related: Vec<String>,
    pub code: String,
    pub message: String,
    pub span: Span,
}

impl Diagnostic {
    pub fn new(code: &str, message: impl Into<String>, span: &Span) -> Self {
        Self {
            related: Vec::new(),
            code: code.into(),
            message: message.into(),
            span: span.clone(),
        }
    }
}

impl std::fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{}:{} [{}] {}",
            self.span.line, self.span.column, self.code, self.message
        )
    }
}

impl std::error::Error for Diagnostic {}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Constraint {
    pub id: String,
    pub lhs: Expr,
    pub relation: Relation,
    pub rhs: Expr,
    pub strength: Strength,
    #[serde(default = "default_weight")]
    pub weight: f64,
    pub span: Span,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Relation {
    Eq,
    Le,
    Ge,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum Strength {
    Required,
    Strong,
    Medium,
    Weak,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Expr {
    Variable {
        name: String,
    },
    Aggregate {
        name: String,
        collection: String,
        property: Option<Property>,
    },
    Literal {
        value: f64,
        unit: Unit,
    },
    Reference {
        binding: String,
        property: Property,
    },
    Binary {
        op: BinaryOp,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    Function {
        name: String,
        args: Vec<Expr>,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    Number,
    Px,
    Rem,
    Em,
    Vw,
    Vh,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BinaryOp {
    Add,
    Sub,
    Mul,
    Div,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "kebab-case")]
pub enum Property {
    InlineStart,
    BlockStart,
    InlineSize,
    BlockSize,
    InlineEnd,
    BlockEnd,
    CenterInline,
    CenterBlock,
}

impl Property {
    pub fn owned(self) -> Self {
        match self {
            Self::InlineEnd | Self::CenterInline => Self::InlineStart,
            Self::BlockEnd | Self::CenterBlock => Self::BlockStart,
            other => other,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Rect {
    pub inline_start: f64,
    pub block_start: f64,
    pub inline_size: f64,
    pub block_size: f64,
}

impl Rect {
    pub fn get(&self, property: Property) -> f64 {
        match property {
            Property::InlineStart => self.inline_start,
            Property::BlockStart => self.block_start,
            Property::InlineSize => self.inline_size,
            Property::BlockSize => self.block_size,
            Property::InlineEnd => self.inline_start + self.inline_size,
            Property::BlockEnd => self.block_start + self.block_size,
            Property::CenterInline => self.inline_start + self.inline_size / 2.0,
            Property::CenterBlock => self.block_start + self.block_size / 2.0,
        }
    }
}

fn default_font_size() -> f64 {
    16.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Snapshot {
    #[serde(default)]
    pub inputs: BTreeMap<String, f64>,
    pub root: Rect,
    pub boxes: BTreeMap<String, Rect>,
    #[serde(default = "default_font_size")]
    pub rem: f64,
    #[serde(default = "default_font_size")]
    pub em: f64,
    #[serde(default)]
    pub viewport_inline_size: f64,
    #[serde(default)]
    pub viewport_block_size: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Violation {
    pub constraint_id: String,
    pub strength: Strength,
    pub error: f64,
    pub span: Span,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Solution {
    pub values: BTreeMap<String, NumericValue>,
    pub outputs: Vec<Access>,
    pub constraints: Vec<Constraint>,
    pub boxes: BTreeMap<String, Rect>,
    pub owned: BTreeMap<String, Vec<Property>>,
    pub violations: Vec<Violation>,
}

fn default_weight() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NumericValue {
    pub value: f64,
    pub value_type: ValueType,
}
