use std::io::Write;
use std::process::{Command, Stdio};

#[test]
fn worker_isolates_malicious_pdf_and_lists_formats() {
    let bin = env!("CARGO_BIN_EXE_libre-office-worker");

    // 1. list_formats via stdin/stdout JSON RPC
    let mut child = Command::new(bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(br#"{"op":"list_formats"}"#).unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(v["ok"], true);
    assert!(v["data"].as_array().unwrap().len() >= 14);

    // 2. run_security_self_test
    let mut child2 = Command::new(bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child2.stdin.take().unwrap().write_all(br#"{"op":"run_security_self_test"}"#).unwrap();
    let out2 = child2.wait_with_output().unwrap();
    assert!(out2.status.success());
    let v2: serde_json::Value = serde_json::from_slice(&out2.stdout).unwrap();
    assert_eq!(v2["ok"], true);
    let reports = v2["data"].as_array().unwrap();
    assert_eq!(reports[0]["quarantined"], true);
    assert_eq!(reports[1]["quarantined"], true);
    assert_eq!(reports[3]["quarantined"], false);
}
