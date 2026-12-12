use crate::{
    history::Logs,
    model::{Group, Network},
    protocol::{self as adb, Result},
};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    net::{TcpListener, TcpStream},
    sync::{watch, Semaphore},
    task::{JoinHandle, JoinSet},
};
use tokio_util::sync::CancellationToken;

mod host;
mod relay;
mod session;

const CONNECTION_LIMIT: usize = 128;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: u64,
    pub peer: String,
    pub serial: Option<String>,
    pub since: u64,
}

pub type Sessions = Arc<Mutex<BTreeMap<u64, Session>>>;
type Access = Mutex<BTreeMap<String, CancellationToken>>;

pub struct Running {
    pub cancel: CancellationToken,
    pub task: JoinHandle<()>,
    pub sessions: Sessions,
    gateway: Arc<Gateway>,
}

impl Running {
    pub fn set_device_enabled(&self, serial: &str, enabled: bool) {
        let mut access = self.gateway.access.lock().unwrap();
        if enabled {
            if self
                .gateway
                .group
                .members
                .iter()
                .any(|member| member == serial)
            {
                access.entry(serial.into()).or_default();
            }
        } else if let Some(token) = access.remove(serial) {
            token.cancel();
        }
        drop(access);
        // Re-filter existing subscriptions even when the upstream list is unchanged.
        self.gateway.inventory.send_modify(|_| {});
    }

    pub async fn stop(self) {
        self.cancel.cancel();
        let _ = self.task.await;
    }
}

struct Gateway {
    group: Group,
    upstream: u16,
    logs: Logs,
    sessions: Sessions,
    access: Access,
    inventory: watch::Sender<Inventory>,
}

// A failed poll is not evidence that devices disappeared. Only trackers consume the
// last successful snapshot. New device selections still use a live query or serial.
#[derive(Default)]
struct Inventory {
    latest: Option<String>,
    error: Option<String>,
}

impl Inventory {
    fn observe(&mut self, result: Result<String>) -> bool {
        match result {
            Ok(list) => {
                if self.error.is_none() && self.latest.as_ref() == Some(&list) {
                    return false;
                }
                self.latest = Some(list);
                self.error = None;
            }
            Err(error) => {
                let message = error.to_string();
                if self.error.as_ref() == Some(&message) {
                    return false;
                }
                self.error = Some(message);
            }
        }
        true
    }
}

pub async fn start(group: Group, upstream: u16, logs: Logs) -> Result<Running> {
    let prepared = crate::network::prepare(&group)?;
    start_prepared(group, upstream, logs, prepared).await
}

pub async fn start_prepared(
    group: Group,
    upstream: u16,
    logs: Logs,
    prepared: crate::network::Prepared,
) -> Result<Running> {
    logs.lock().unwrap().register(&group);
    let ranges: Vec<_> = group
        .sources
        .iter()
        .map(|s| Network::parse(s))
        .collect::<std::result::Result<_, _>>()?;
    // Verify upstream before opening the public listener.
    adb::query(upstream, "host:version").await?;
    // An elevation prompt or upstream query can outlive an adapter change.
    crate::network::check_group(&group)?;
    let listeners = prepared.listen()?;
    let access = group
        .members
        .iter()
        .filter(|s| !group.disabled_members.contains(s))
        .map(|s| (s.clone(), CancellationToken::new()))
        .collect();
    let gateway = Arc::new(Gateway {
        group,
        upstream,
        logs,
        sessions: Sessions::default(),
        access: Mutex::new(access),
        inventory: watch::Sender::new(Inventory::default()),
    });
    let cancel = CancellationToken::new();
    let task = tokio::spawn(gateway.clone().run(listeners, ranges, cancel.clone()));
    Ok(Running {
        cancel,
        task,
        sessions: gateway.sessions.clone(),
        gateway,
    })
}

impl Gateway {
    fn enabled_members(&self) -> Vec<String> {
        self.access.lock().unwrap().keys().cloned().collect()
    }

    fn event(&self, serial: Option<&str>, kind: &str, message: impl Into<String>) {
        self.logs
            .lock()
            .unwrap()
            .event(Some(&self.group.id), serial, None, kind, message);
    }

    async fn poll_inventory(self: Arc<Self>) {
        loop {
            let result = adb::query(self.upstream, "host:devices-l").await;
            self.inventory
                .send_if_modified(|state| state.observe(result));
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }

    async fn run(
        self: Arc<Self>,
        listeners: Vec<TcpListener>,
        ranges: Vec<Network>,
        stop: CancellationToken,
    ) {
        let endpoints = listeners
            .iter()
            .filter_map(|listener| listener.local_addr().ok())
            .map(|address| address.to_string())
            .collect::<Vec<_>>()
            .join(", ");
        self.event(None, "group-enabled", endpoints);
        for serial in &self.group.members {
            if !self.group.disabled_members.contains(serial) {
                self.event(Some(serial), "sharing-enabled", "");
            }
        }

        let mut jobs = JoinSet::new();
        jobs.spawn(self.clone().poll_inventory());
        let limit = Arc::new(Semaphore::new(CONNECTION_LIMIT));
        loop {
            let accepted = tokio::select! {
                _ = stop.cancelled() => break,
                Some(_) = jobs.join_next() => continue,
                connection = accept(&listeners) => connection,
            };
            let (client, peer) = match accepted {
                Ok(connection) => connection,
                Err(error) => {
                    self.event(None, "error", error.to_string());
                    break;
                }
            };
            let allowed =
                peer.ip().is_loopback() || ranges.iter().any(|range| range.contains(peer.ip()));
            let (true, Ok(permit)) = (allowed, limit.clone().try_acquire_owned()) else {
                self.event(None, "denied", peer.to_string());
                continue;
            };
            let gateway = self.clone();
            jobs.spawn(async move {
                let _permit = permit;
                session::serve(&gateway, client, peer).await;
            });
        }

        // Both inventory polling and sessions belong to the group. Drain all
        // aborted jobs (including session guards) before reporting the stop.
        drop(listeners);
        jobs.abort_all();
        while jobs.join_next().await.is_some() {}
        self.event(None, "group-disabled", "");
        for serial in &self.group.members {
            self.event(Some(serial), "sharing-disabled", "");
        }
    }
}

async fn accept(listeners: &[TcpListener]) -> std::io::Result<(TcpStream, SocketAddr)> {
    if listeners.len() == 1 {
        return listeners[0].accept().await;
    }
    tokio::select! {
        connection = listeners[0].accept() => connection,
        connection = listeners[1].accept() => connection,
    }
}
