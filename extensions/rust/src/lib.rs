//! Optional geometry algorithms. No DOM access and no changes to GSS priority semantics.
use clarabel::{algebra::CscMatrix, solver::*};
use serde::Deserialize;
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

const LIMIT: f64 = 1e6;
fn finite(x: f64) -> bool {
    x.is_finite() && x.abs() <= LIMIT
}
fn invalid(message: &str) -> Value {
    json!({"status":"invalid-model","message":message})
}

/// Solve an explicit geometry model; unsupported or malformed models never panic.
#[wasm_bindgen]
pub fn solve_geometry(source: &str) -> String {
    match serde_json::from_str::<Model>(source) {
        Ok(model) => solve(model).to_string(),
        Err(error) => invalid(&error.to_string()).to_string(),
    }
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Model {
    Packing {
        width: f64,
        height: f64,
        gap: f64,
        items: Vec<Item>,
        budget: usize,
    },
    Quadratic {
        targets: Vec<Row>,
        constraints: Vec<Constraint>,
        variables: usize,
    },
    Nonlinear {
        points: Vec<Point>,
        distances: Vec<Distance>,
        angles: Vec<Angle>,
        iterations: usize,
        tolerance: f64,
    },
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Item {
    pub id: String,
    pub width: f64,
    pub height: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Row {
    pub coefficients: Vec<f64>,
    pub target: f64,
    pub weight: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Constraint {
    pub coefficients: Vec<f64>,
    pub bound: f64,
    pub equality: bool,
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: f64,
    pub y: f64,
    pub fixed: bool,
    pub min: [f64; 2],
    pub max: [f64; 2],
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Distance {
    pub a: usize,
    pub b: usize,
    pub length: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Angle {
    pub a: usize,
    pub vertex: usize,
    pub b: usize,
    pub radians: f64,
}
#[derive(Clone)]
struct Placement {
    item: Item,
    x: f64,
    y: f64,
}

pub fn solve(model: Model) -> Value {
    match model {
        Model::Packing {
            width,
            height,
            gap,
            mut items,
            budget,
        } => {
            if !finite(width)
                || !finite(height)
                || width <= 0.
                || height <= 0.
                || !finite(gap)
                || gap < 0.
                || items.is_empty()
                || items.len() > 20
                || budget == 0
                || budget > 1_000_000
            {
                return invalid(
                    "Packing requires positive bounds, 1–20 rectangles and a budget of 1–1000000 nodes",
                );
            }
            let mut ids = std::collections::HashSet::new();
            if items.iter().any(|i| {
                i.id.is_empty()
                    || !ids.insert(i.id.clone())
                    || !finite(i.width)
                    || !finite(i.height)
                    || i.width <= 0.
                    || i.height <= 0.
            }) {
                return invalid("Rectangles require unique IDs and positive finite sizes");
            }
            if items.iter().any(|i| i.width > width || i.height > height)
                || items.iter().map(|i| i.width * i.height).sum::<f64>() > width * height
            {
                return json!({"status":"infeasible","message":"An item or total item area exceeds the container; rotation is disabled"});
            }
            items.sort_by(|a, b| (b.width * b.height).total_cmp(&(a.width * a.height)));
            let mut placed = Vec::new();
            let mut remaining = budget;
            if pack(&items, 0, width, height, gap, &mut remaining, &mut placed) {
                json!({"status":"feasible","placements":placed.iter().map(|p|json!({"id":p.item.id,"x":p.x,"y":p.y,"width":p.item.width,"height":p.item.height})).collect::<Vec<_>>(),"nodes":budget-remaining})
            } else {
                json!({"status":"unknown","message":"No arrangement found within the candidate search; this is not an infeasibility proof","nodes":budget-remaining})
            }
        }
        Model::Quadratic {
            targets,
            constraints,
            variables: n,
        } => quadratic(n, targets, constraints),
        Model::Nonlinear {
            points,
            distances,
            angles,
            iterations,
            tolerance,
        } => nonlinear(points, distances, angles, iterations, tolerance),
    }
}
fn pack(
    items: &[Item],
    index: usize,
    width: f64,
    height: f64,
    gap: f64,
    budget: &mut usize,
    placed: &mut Vec<Placement>,
) -> bool {
    if index == items.len() {
        return true;
    }
    if *budget == 0 {
        return false;
    }
    let item = &items[index];
    let mut xs = vec![0.];
    let mut ys = vec![0.];
    for p in placed.iter() {
        xs.push(p.x + p.item.width + gap);
        ys.push(p.y + p.item.height + gap);
    }
    xs.sort_by(f64::total_cmp);
    xs.dedup();
    ys.sort_by(f64::total_cmp);
    ys.dedup();
    for y in ys {
        for &x in &xs {
            if *budget == 0 {
                return false;
            }
            *budget -= 1;
            if x + item.width > width
                || y + item.height > height
                || placed.iter().any(|p| {
                    !(x + item.width + gap <= p.x
                        || p.x + p.item.width + gap <= x
                        || y + item.height + gap <= p.y
                        || p.y + p.item.height + gap <= y)
                })
            {
                continue;
            }
            placed.push(Placement {
                item: item.clone(),
                x,
                y,
            });
            if pack(items, index + 1, width, height, gap, budget, placed) {
                return true;
            }
            placed.pop();
        }
    }
    false
}
fn matrix(rows: &[Vec<f64>], n: usize) -> CscMatrix<f64> {
    let mut colptr = vec![0];
    let mut rowval = Vec::new();
    let mut nzval = Vec::new();
    for j in 0..n {
        for (i, row) in rows.iter().enumerate() {
            if row[j] != 0. {
                rowval.push(i);
                nzval.push(row[j]);
            }
        }
        colptr.push(nzval.len());
    }
    CscMatrix::new(rows.len(), n, colptr, rowval, nzval)
}
fn quadratic(n: usize, targets: Vec<Row>, constraints: Vec<Constraint>) -> Value {
    if n == 0
        || n > 64
        || targets.is_empty()
        || targets.len() > 256
        || constraints.len() > 256
        || targets.iter().any(|r| {
            r.coefficients.len() != n
                || r.coefficients.iter().any(|x| !finite(*x))
                || !finite(r.target)
                || !finite(r.weight)
                || r.weight <= 0.
        })
        || constraints.iter().any(|r| {
            r.coefficients.len() != n
                || r.coefficients.iter().any(|x| !finite(*x))
                || !finite(r.bound)
        })
    {
        return invalid("Invalid bounded-size weighted least-squares model");
    }
    // A sum of squared affine residuals guarantees a positive-semidefinite Hessian.
    let mut p = vec![vec![0.; n]; n];
    let mut q = vec![0.; n];
    for r in &targets {
        for i in 0..n {
            q[i] -= 2. * r.weight * r.target * r.coefficients[i];
            for (j, value) in p[i].iter_mut().enumerate() {
                *value += 2. * r.weight * r.coefficients[i] * r.coefficients[j];
            }
        }
    }
    let a = matrix(
        &constraints
            .iter()
            .map(|c| c.coefficients.clone())
            .collect::<Vec<_>>(),
        n,
    );
    let b = constraints.iter().map(|c| c.bound).collect::<Vec<_>>();
    let cones = constraints
        .iter()
        .map(|c| {
            if c.equality {
                ZeroConeT(1)
            } else {
                NonnegativeConeT(1)
            }
        })
        .collect::<Vec<_>>();
    let settings = DefaultSettings {
        verbose: false,
        max_iter: 200,
        ..Default::default()
    };
    let Ok(mut solver) = DefaultSolver::new(&matrix(&p, n), &q, &a, &b, &cones, settings) else {
        return invalid("Could not initialize quadratic solver");
    };
    solver.solve();
    let s = &solver.solution;
    let violation = constraints
        .iter()
        .map(|c| {
            let r = c
                .coefficients
                .iter()
                .zip(&s.x)
                .map(|(a, x)| a * x)
                .sum::<f64>()
                - c.bound;
            if c.equality { r.abs() } else { r.max(0.) }
        })
        .fold(0., f64::max);
    let valid = s.x.iter().all(|v| v.is_finite()) && violation <= 1e-5;
    let status = match s.status {
        SolverStatus::Solved if valid => "optimal",
        SolverStatus::AlmostSolved if valid => "feasible",
        SolverStatus::PrimalInfeasible => "infeasible",
        _ => "unknown",
    };
    let objective = targets
        .iter()
        .map(|r| {
            r.weight
                * (r.coefficients
                    .iter()
                    .zip(&s.x)
                    .map(|(a, x)| a * x)
                    .sum::<f64>()
                    - r.target)
                    .powi(2)
        })
        .sum::<f64>();
    json!({"status":status,"values":s.x,"objective":objective,"maxViolation":violation,"message":format!("Clarabel: {:?}",s.status)})
}
fn residuals(points: &[Point], distances: &[Distance], angles: &[Angle]) -> Vec<f64> {
    let mut out = distances
        .iter()
        .map(|d| ((points[d.a].x - points[d.b].x).hypot(points[d.a].y - points[d.b].y)) - d.length)
        .collect::<Vec<_>>();
    for a in angles {
        let p = &points[a.a];
        let v = &points[a.vertex];
        let q = &points[a.b];
        let t = (q.y - v.y).atan2(q.x - v.x) - (p.y - v.y).atan2(p.x - v.x) - a.radians;
        out.push(t.sin().atan2(t.cos()));
    }
    out
}
fn nonlinear(
    mut points: Vec<Point>,
    distances: Vec<Distance>,
    angles: Vec<Angle>,
    iterations: usize,
    tolerance: f64,
) -> Value {
    let n = points.len();
    if n == 0
        || n > 32
        || distances.len() + angles.len() == 0
        || distances.len() + angles.len() > 128
        || iterations == 0
        || iterations > 10000
        || !finite(tolerance)
        || tolerance <= 0.
        || tolerance > 0.1
        || points.iter().any(|p| {
            ![p.x, p.y, p.min[0], p.min[1], p.max[0], p.max[1]]
                .iter()
                .all(|v| finite(*v))
                || p.min[0] > p.x
                || p.x > p.max[0]
                || p.min[1] > p.y
                || p.y > p.max[1]
        })
        || distances
            .iter()
            .any(|d| d.a >= n || d.b >= n || d.a == d.b || !finite(d.length) || d.length <= 0.)
        || angles.iter().any(|a| {
            a.a >= n
                || a.b >= n
                || a.vertex >= n
                || a.a == a.b
                || a.a == a.vertex
                || a.b == a.vertex
                || !finite(a.radians)
        })
    {
        return invalid("Invalid bounded distance/angle model");
    }
    let cost = |p: &[Point]| {
        residuals(p, &distances, &angles)
            .iter()
            .map(|r| r * r)
            .sum::<f64>()
    };
    let mut used = 0;
    for step in 0..iterations {
        used = step + 1;
        let previous = cost(&points);
        if residuals(&points, &distances, &angles)
            .iter()
            .all(|r| r.abs() <= tolerance)
        {
            break;
        }
        let mut gradient = vec![[0.; 2]; n];
        for i in 0..n {
            if points[i].fixed {
                continue;
            }
            for (axis, derivative) in gradient[i].iter_mut().enumerate() {
                let mut plus = points.clone();
                let mut minus = points.clone();
                let h = 1e-5;
                if axis == 0 {
                    plus[i].x += h;
                    minus[i].x -= h;
                } else {
                    plus[i].y += h;
                    minus[i].y -= h;
                }
                *derivative = (cost(&plus) - cost(&minus)) / (2. * h);
            }
        }
        let mut rate = 0.25;
        let mut improved = false;
        for _ in 0..24 {
            let mut candidate = points.clone();
            for i in 0..n {
                candidate[i].x =
                    (points[i].x - rate * gradient[i][0]).clamp(points[i].min[0], points[i].max[0]);
                candidate[i].y =
                    (points[i].y - rate * gradient[i][1]).clamp(points[i].min[1], points[i].max[1]);
            }
            if cost(&candidate) < previous {
                points = candidate;
                improved = true;
                break;
            }
            rate *= 0.5;
        }
        if !improved {
            break;
        }
    }
    let residual = residuals(&points, &distances, &angles)
        .iter()
        .map(|r| r.abs())
        .fold(0., f64::max);
    let undefined = angles.iter().any(|a| {
        let v = &points[a.vertex];
        [a.a, a.b]
            .iter()
            .any(|i| (points[*i].x - v.x).hypot(points[*i].y - v.y) < 1e-8)
    });
    json!({"status":if residual<=tolerance&&!undefined{"feasible"}else{"unknown"},"points":points.iter().map(|p|json!({"x":p.x,"y":p.y})).collect::<Vec<_>>(),"maxResidual":residual,"iterations":used,"message":"Local bounded residual fitting; no global optimum or infeasibility guarantee. Angles use radians, distances use model units."})
}
#[cfg(test)]
mod tests {
    use super::*;
    fn run(value: Value) -> Value {
        serde_json::from_str(&solve_geometry(&value.to_string())).unwrap()
    }
    #[test]
    fn packing_bounds_and_budget() {
        let m = json!({"kind":"packing","width":100,"height":100,"gap":2,"budget":1000,"items":[{"id":"a","width":40,"height":40},{"id":"b","width":40,"height":40}]});
        assert_eq!(run(m.clone())["status"], "feasible");
        let mut small = m.clone();
        small["width"] = json!(20);
        assert_eq!(run(small)["status"], "infeasible");
        let mut limited = m;
        limited["budget"] = json!(1);
        assert_eq!(run(limited)["status"], "unknown");
    }
    #[test]
    fn quadratic_analytic_and_infeasible() {
        let mut m = json!({"kind":"quadratic","variables":1,"targets":[{"coefficients":[1],"target":10,"weight":1}],"constraints":[{"coefficients":[1],"bound":3,"equality":false}]});
        let r = run(m.clone());
        assert_eq!(r["status"], "optimal");
        assert!((r["values"][0].as_f64().unwrap() - 3.).abs() < 1e-5);
        m["constraints"]
            .as_array_mut()
            .unwrap()
            .push(json!({"coefficients":[-1],"bound":-4,"equality":false}));
        assert_eq!(run(m)["status"], "infeasible");
    }
    #[test]
    fn local_distance_and_impossible() {
        let mut m = json!({"kind":"nonlinear","points":[{"x":0,"y":0,"fixed":true,"min":[0,0],"max":[0,0]},{"x":3,"y":1,"fixed":false,"min":[0,0],"max":[10,10]}],"distances":[{"a":0,"b":1,"length":5}],"angles":[],"iterations":200,"tolerance":0.0001});
        assert_eq!(run(m.clone())["status"], "feasible");
        m["distances"][0]["length"] = json!(100);
        assert_eq!(run(m)["status"], "unknown");
    }
    #[test]
    fn malformed_is_invalid() {
        assert_eq!(run(json!({"kind":"quadratic"}))["status"], "invalid-model");
    }
    #[test]
    fn signed_angle_and_fixed_points() {
        let m = json!({"kind":"nonlinear","points":[{"x":0,"y":0,"fixed":true,"min":[0,0],"max":[0,0]},{"x":3,"y":1,"fixed":false,"min":[-10,-10],"max":[10,10]},{"x":1,"y":3,"fixed":false,"min":[-10,-10],"max":[10,10]}],"distances":[{"a":0,"b":1,"length":4},{"a":0,"b":2,"length":3}],"angles":[{"a":1,"vertex":0,"b":2,"radians":std::f64::consts::FRAC_PI_2}],"iterations":10000,"tolerance":0.001});
        let r = run(m);
        assert_eq!(r["status"], "feasible");
        assert_eq!(r["points"][0], json!({"x":0.0,"y":0.0}));
        let p = &r["points"];
        let x = p[1]["x"].as_f64().unwrap();
        let y = p[1]["y"].as_f64().unwrap();
        let u = p[2]["x"].as_f64().unwrap();
        let v = p[2]["y"].as_f64().unwrap();
        assert!((x.hypot(y) - 4.).abs() < 0.001);
        assert!((u.hypot(v) - 3.).abs() < 0.001);
        assert!((x * u + y * v).abs() < 0.02);
        assert!(x * v - y * u > 0.);
    }
    #[test]
    fn weighted_quadratic_budget() {
        let r = run(
            json!({"kind":"quadratic","variables":2,"targets":[{"coefficients":[1,0],"target":180,"weight":1},{"coefficients":[0,1],"target":120,"weight":2}],"constraints":[{"coefficients":[1,1],"bound":240,"equality":true}]}),
        );
        assert_eq!(r["status"], "optimal");
        assert!((r["values"][0].as_f64().unwrap() - 140.).abs() < 1e-5);
        assert!((r["values"][1].as_f64().unwrap() - 100.).abs() < 1e-5);
    }
    #[test]
    fn zero_angle_ray_is_not_feasible() {
        let r = run(
            json!({"kind":"nonlinear","points":[{"x":0,"y":0,"fixed":true,"min":[0,0],"max":[0,0]},{"x":0,"y":0,"fixed":true,"min":[0,0],"max":[0,0]},{"x":1,"y":0,"fixed":true,"min":[1,0],"max":[1,0]}],"distances":[],"angles":[{"a":1,"vertex":0,"b":2,"radians":0}],"iterations":10,"tolerance":0.001}),
        );
        assert_eq!(r["status"], "unknown");
    }
    #[test]
    fn seeded_quadratics_match_independent_closed_form() {
        for seed in 1..=100 {
            let target = (seed as f64 - 50.) * 0.7;
            let lo = -10.;
            let hi = 12.;
            let r = run(
                json!({"kind":"quadratic","variables":1,"targets":[{"coefficients":[1],"target":target,"weight":(seed%7+1)}],"constraints":[{"coefficients":[1],"bound":hi,"equality":false},{"coefficients":[-1],"bound":-lo,"equality":false}]}),
            );
            assert_eq!(r["status"], "optimal");
            assert!((r["values"][0].as_f64().unwrap() - target.clamp(lo, hi)).abs() < 0.001);
        }
    }
    #[test]
    fn seeded_packing_candidates_are_geometrically_valid() {
        let mut random = 12345_u64;
        for _ in 0..80 {
            let mut next = || {
                random = random.wrapping_mul(6364136223846793005).wrapping_add(1);
                10. + ((random >> 32) % 30) as f64
            };
            let items = (0..6)
                .map(|i| json!({"id":format!("r{i}"),"width":next(),"height":next()}))
                .collect::<Vec<_>>();
            let r = run(
                json!({"kind":"packing","width":120,"height":100,"gap":3,"budget":2000,"items":items}),
            );
            if r["status"] == "feasible" {
                let ps = r["placements"].as_array().unwrap();
                assert_eq!(ps.len(), items.len());
                let v = |p: &Value, k: &str| p[k].as_f64().unwrap();
                for (i, a) in ps.iter().enumerate() {
                    assert!(
                        v(a, "x") >= 0.
                            && v(a, "y") >= 0.
                            && v(a, "x") + v(a, "width") <= 120.
                            && v(a, "y") + v(a, "height") <= 100.
                    );
                    let original = items.iter().find(|p| p["id"] == a["id"]).unwrap();
                    assert_eq!(a["width"], original["width"]);
                    assert_eq!(a["height"], original["height"]);
                    for b in &ps[i + 1..] {
                        assert!(
                            v(a, "x") + v(a, "width") + 3. <= v(b, "x")
                                || v(b, "x") + v(b, "width") + 3. <= v(a, "x")
                                || v(a, "y") + v(a, "height") + 3. <= v(b, "y")
                                || v(b, "y") + v(b, "height") + 3. <= v(a, "y")
                        );
                    }
                }
            } else {
                assert_eq!(r["status"], "unknown");
            }
        }
    }
    #[test]
    fn local_distance_seeds_respect_bounds_and_tolerance() {
        for seed in 1..=40 {
            let r = run(
                json!({"kind":"nonlinear","points":[{"x":0,"y":0,"fixed":true,"min":[0,0],"max":[0,0]},{"x":seed as f64/10.,"y":1,"fixed":false,"min":[-10,-10],"max":[10,10]}],"distances":[{"a":0,"b":1,"length":5}],"angles":[],"iterations":300,"tolerance":0.0001}),
            );
            assert_eq!(r["status"], "feasible");
            let p = &r["points"][1];
            let x = p["x"].as_f64().unwrap();
            let y = p["y"].as_f64().unwrap();
            assert!((x.hypot(y) - 5.).abs() <= 0.0001);
            assert!(x.abs() <= 10. && y.abs() <= 10.);
        }
    }
}
