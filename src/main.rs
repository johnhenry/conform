use gss_layout::{Snapshot, compile, solve};
use std::{
    env, fs,
    io::{self, Write},
    process::ExitCode,
};

const HELP: &str = "gss — Rust constraint layout\n\nUsage:\n  gss compile <stylesheet.gss> [-o <program.json>]\n  gss check <stylesheet.gss>\n  gss solve <stylesheet.gss> <snapshot.json> [--layout <index>]\n\nAll machine-readable results and diagnostics are JSON. See docs/language.md.\n";

fn run(args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    if args.is_empty() || matches!(args[0].as_str(), "--help" | "-h" | "help") {
        print!("{HELP}");
        return Ok(());
    }
    if args[0] == "--version" {
        println!("gss {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    let command = args[0].as_str();
    let path = args
        .get(1)
        .ok_or("expected a stylesheet path; run gss --help")?;
    let source = fs::read_to_string(path)?;
    let program = compile(&source).map_err(|error| {
        serde_json::to_string(&serde_json::json!({
            "file": path, "code": error.code, "message": error.message, "span": error.span,
        }))
        .unwrap_or_else(|_| error.to_string())
    })?;
    match command {
        "compile" => {
            let json = serde_json::to_string_pretty(&program)?;
            match &args[2..] {
                [] => println!("{json}"),
                [flag, output] if flag == "-o" || flag == "--output" => {
                    fs::write(output, format!("{json}\n"))?
                }
                _ => return Err("expected gss compile <file> [-o <output>]".into()),
            }
        }
        "check" => {
            if args.len() != 2 {
                return Err("expected gss check <file>".into());
            }
            println!(
                "{}",
                serde_json::json!({"ok": true, "file": path, "layouts": program.layouts.len()})
            );
        }
        "solve" => {
            let snapshot_path = args
                .get(2)
                .ok_or("expected a measurement snapshot JSON file")?;
            let index = match &args[3..] {
                [] => 0,
                [flag, index] if flag == "--layout" => index.parse::<usize>()?,
                _ => return Err("expected gss solve <file> <snapshot> [--layout <index>]".into()),
            };
            let layout = program
                .layouts
                .get(index)
                .ok_or("layout index is out of range")?;
            let snapshot: Snapshot = serde_json::from_str(&fs::read_to_string(snapshot_path)?)?;
            let result = solve(layout, &snapshot).map_err(|error| {
                serde_json::to_string(&error).unwrap_or_else(|_| error.to_string())
            })?;
            println!("{}", serde_json::to_string_pretty(&result)?);
        }
        _ => return Err(format!("unknown command {command}; run gss --help").into()),
    }
    Ok(())
}

fn main() -> ExitCode {
    let args = env::args().skip(1).collect::<Vec<_>>();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            let message = error.to_string();
            let json = serde_json::from_str::<serde_json::Value>(&message)
                .unwrap_or_else(|_| serde_json::json!({"code":"E_CLI", "message": message}));
            let _ = writeln!(io::stderr(), "{json}");
            ExitCode::FAILURE
        }
    }
}
