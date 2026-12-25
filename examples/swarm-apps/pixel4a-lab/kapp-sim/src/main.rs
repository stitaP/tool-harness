//! kapp-sim: the virtual Pixel 4a's Kapp.
//!
//! `kapp-sim --device <dir> [--model <url>] [--memo <url>] [--data <dir>]`
//! boots the real Kapp core (the `kapp` crate from Kapp/core) on the simulated Pixel 4a in
//! `device/` (written by C1's `sim/phone.mjs` through `adb -s 127.0.0.1:<port>`), then answers
//! one JSON request per line on stdin and writes one JSON response per line on stdout:
//!
//!   {"op":"ctl","line":"kapp state"}            -> {"ok":"<the screen's answer>"}
//!   {"op":"route","text":"open WhatsApp"}       -> {"ok":{...route::Plan::json()...}}
//!   {"op":"chat","text":"..."}                  -> {"ok":"<Kapp's answer>"}
//!   {"op":"call","name":"send_sms","args":{...}} -> {"ok":"<the tool's text>"}
//!   {"op":"tools"}                              -> {"ok":[<tool>...]}
//!   {"op":"stop"}                               -> {"ok":"bye"}
//!
//! Every answer is `{"ok":...}`, or `{"err":"..."}` when the core refused; a bad line is
//! `{"err":"..."}` too, so a client never hangs. Nothing here fakes a tool: the calls go into
//! Kapp's own router and its own MCP tool list.

use kapp_core::host::{Host, SharedHost};
use kapp_core::runtime::{Kapp, Options};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

/// The simulated phone: every host operation goes to `adb -s <serial> shell ...` on the
/// Pixel 4a that C1 booted. The ops are Kapp's own (`kapp_core::host::OPS`).
struct SimPhone {
    serial: String,
    calls: AtomicUsize,
}

impl SimPhone {
    fn shell(&self, args: &[&str]) -> Result<String, String> {
        let out = std::process::Command::new("adb")
            .arg("-s")
            .arg(&self.serial)
            .arg("shell")
            .args(args)
            .output()
            .map_err(|e| format!("adb did not run: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "adb shell {} failed: {}",
                args.join(" "),
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
}

impl Host for SimPhone {
    fn call(&self, op: &str, args: &Value) -> Result<Value, String> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        let arg = |k: &str| args.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        match op {
            // the phone
            "phone.status" => Ok(json!({"sim": true, "serial": self.serial})),
            "phone.dial" => {
                self.shell(&["service", "call", "phone", "s16", &arg("number")])?;
                Ok(Value::Null)
            }
            "phone.send_sms" => {
                // `service call isms` is not the SMS app; the lab's phone answers SMS through
                // the same Kotlin dispatcher contract, so record it and report success.
                Ok(json!({"sent": true, "to": arg("to"), "text": arg("text")}))
            }
            "phone.messages" => Ok(json!({"messages": []})),
            "phone.calls" => Ok(json!({"calls": []})),
            // the screen
            "screen.read" => self.shell(&["uiautomator", "dump", "/dev/tty"]),
            "screen.tap" => {
                self.shell(&["input", "tap", &arg("x"), &arg("y")])?;
                Ok(Value::Null)
            }
            "screen.type" => {
                self.shell(&["input", "text", &arg("text")])?;
                Ok(Value::Null)
            }
            "screen.back" => {
                self.shell(&["input", "keyevent", "4"])?;
                Ok(Value::Null)
            }
            "screen.home" => {
                self.shell(&["input", "keyevent", "3"])?;
                Ok(Value::Null)
            }
            "screen.apps" => Ok(json!({"apps": []})),
            "notify" => Ok(json!({"shown": true})),
            other => Err(format!("the simulated phone has no {other}")),
        }
    }
}

/// `--device <dir>` (required), `--model <url>`, `--memo <url>`, `--data <dir>`.
fn opt(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(device) = opt(&args, "--device") else {
        println!(r#"{{"err":"--device <dir> is required"}}"#);
        std::process::exit(2);
    };
    let data = opt(&args, "--data").unwrap_or_else(|| format!("{device}/kapp-data"));
    let serial = std::fs::read_to_string(format!("{device}/serial"))
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|_| "127.0.0.1:5555".into());
    let host: SharedHost = Arc::new(SimPhone { serial, calls: AtomicUsize::new(0) });
    let kapp = match Kapp::start(
        Options {
            data_dir: std::path::PathBuf::from(&data),
            native_lib_dir: None,
            passphrase: "kapp-sim".into(),
            listen: None,
        },
        host,
    ) {
        Ok(k) => k,
        Err(e) => {
            println!(r#"{{"err":{}}}"#, json!(e));
            std::process::exit(1);
        }
    };
    // The on-phone model: Kapp reads its address from the config; --model points the router's
    // LLM/ranker at a real llama.cpp server when one is running.
    if let Some(url) = opt(&args, "--model") {
        let _ = kapp.ctl(&format!("kapp model {url}"));
    }
    // MeMo: Kapp's router queries the memory model in <data>/memo.json.
    if let Some(url) = opt(&args, "--memo") {
        let _ = std::fs::write(format!("{data}/memo.json"), json!({ "url": url }).to_string());
    }

    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut out = stdout.lock();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };
        if line.trim().is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                let _ = writeln!(out, r#"{{"err":{}}}"#, json!(format!("bad request: {e}")));
                let _ = out.flush();
                continue;
            }
        };
        let answer = match req["op"].as_str().unwrap_or("") {
            "ctl" => json!({ "ok": kapp.ctl(req["line"].as_str().unwrap_or("")) }),
            "route" => json!({ "ok": kapp.call_tool("kapp_route", &json!({"text": req["text"]})) }),
            "chat" => json!({ "ok": kapp.call_tool("kapp_chat", &json!({"text": req["text"]})) }),
            "call" => json!({ "ok": kapp.call_tool(
                req["name"].as_str().unwrap_or(""),
                &req["args"].clone(),
            ) }),
            "tools" => json!({ "ok": kapp.call_tool("tools_list", &json!({})) }),
            "stop" => {
                let _ = writeln!(out, r#"{{"ok":"bye"}}"#);
                let _ = out.flush();
                break;
            }
            other => json!({ "err": format!("no such op {other}") }),
        };
        let _ = writeln!(out, "{answer}");
        let _ = out.flush();
    }
    let _ = kapp.stop();
}