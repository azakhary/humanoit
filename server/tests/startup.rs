//! The real program. Covers `tests/platform/start-editor.test.mjs`.
#![allow(clippy::unwrap_used, reason = "a test should stop at the first surprise")]

mod common;

use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::Path,
    process::{Child, Command, Stdio},
};

fn command(root: &Path, port: u16) -> Command {
    let config = common::config(root);
    let mut command = Command::new(env!("CARGO_BIN_EXE_humanoit-server"));
    command.arg(format!("--port={port}")).stdout(Stdio::piped()).stderr(Stdio::piped());
    for (name, path) in [
        ("site", config.site),
        ("data", config.data),
        ("library", config.library),
        ("projects", config.projects),
        ("database", config.database),
    ] {
        command.arg(format!("--{name}={}", path.display()));
    }
    command
}

struct Running(Child, u16);

impl Running {
    fn start(root: &Path) -> Self {
        let mut child = command(root, 0).spawn().unwrap();
        let mut line = String::new();
        BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
        let port = line.trim().rsplit(' ').next().unwrap().parse().unwrap();
        Self(child, port)
    }
}
impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn it_reports_its_port_and_answers_there() {
    let root = tempfile::tempdir().unwrap();
    let server = Running::start(root.path());
    let mut stream = TcpStream::connect(("127.0.0.1", server.1)).unwrap();
    stream.write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").unwrap();
    let mut reply = String::new();
    stream.read_to_string(&mut reply).unwrap();
    assert!(reply.starts_with("HTTP/1.1 200") && reply.ends_with("home"), "{reply}");
}

#[test]
fn a_port_in_use_stops_it_with_a_message() {
    let root = tempfile::tempdir().unwrap();
    let taken = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = taken.local_addr().unwrap().port();
    let output = command(root.path(), port).output().unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains(&format!("port {port}")));
}

#[test]
fn a_missing_option_stops_it_with_a_message() {
    let output = Command::new(env!("CARGO_BIN_EXE_humanoit-server")).output().unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("--port"));
}

#[cfg(unix)]
#[test]
fn a_stop_signal_ends_it_cleanly() {
    let root = tempfile::tempdir().unwrap();
    let mut server = Running::start(root.path());
    Command::new("kill").arg(server.0.id().to_string()).status().unwrap();
    assert!(server.0.wait().unwrap().success());
}
