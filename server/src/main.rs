//! Starts the backend from command line options. See [`humanoit_server`].

use std::{sync::Arc, time::Duration};

use anyhow::Context;
use humanoit_server::{config::Config, http, state::AppState};
use tokio::net::TcpListener;

const SHUTDOWN_LIMIT: Duration = Duration::from_secs(5);

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let config = Config::from_args(std::env::args().skip(1))?;
    let state = Arc::new(AppState::open(&config)?);
    // Loopback only. The pages in web/ are the only client.
    let listener =
        TcpListener::bind(("127.0.0.1", config.port)).await.with_context(|| format!("port {}", config.port))?;
    println!("Backend ready on port {}", listener.local_addr()?.port());
    axum::serve(listener, http::router(state)).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

async fn shutdown() {
    stop_signal().await;
    // Keep-alive connections would otherwise hold the process open.
    tokio::spawn(async {
        tokio::time::sleep(SHUTDOWN_LIMIT).await;
        std::process::exit(0);
    });
}

async fn stop_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = terminate.recv() => {} }
            return;
        }
    }
    // Without a signal handler the operating system still stops the process.
    let _ = tokio::signal::ctrl_c().await;
}
