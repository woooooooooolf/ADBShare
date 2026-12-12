use super::{
    host::{self, Command, Selector},
    relay, Gateway, Session,
};
use crate::protocol::{self as adb, Result};
use std::{
    net::SocketAddr,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
};
use tokio_util::sync::CancellationToken;

// FAIL is legal only when a status is due. A transport handshake and a
// wait-for request each have a second status, but a running stream has none.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Reply {
    Status,
    Stream,
}

pub(super) struct Client {
    pub stream: TcpStream,
    pub reply: Reply,
}

impl Client {
    pub async fn okay(&mut self) -> Result<()> {
        self.reply = Reply::Stream;
        self.stream.write_all(b"OKAY").await?;
        Ok(())
    }
}

pub(super) struct SessionContext<'a> {
    pub gateway: &'a Gateway,
    pub id: u64,
}

pub(super) async fn serve(gateway: &Gateway, stream: TcpStream, peer: SocketAddr) {
    let session = SessionContext::open(gateway, peer);
    let mut client = Client {
        stream,
        reply: Reply::Status,
    };
    if let Err(error) = session.handle(&mut client).await {
        if client.reply == Reply::Status {
            let _ = adb::fail(&mut client.stream, &error.to_string()).await;
        }
        let serial = gateway
            .sessions
            .lock()
            .unwrap()
            .get(&session.id)
            .and_then(|session| session.serial.clone());
        session.event(serial.as_deref(), "error", format!("{peer}: {error}"));
    }
}

impl Drop for SessionContext<'_> {
    fn drop(&mut self) {
        let removed = self.gateway.sessions.lock().unwrap().remove(&self.id);
        if let Some(session) = removed {
            self.event(session.serial.as_deref(), "disconnect", session.peer);
        }
    }
}

impl<'a> SessionContext<'a> {
    fn open(gateway: &'a Gateway, peer: SocketAddr) -> Self {
        static COUNTER: AtomicU64 = AtomicU64::new(1);
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let peer = peer.to_string();
        gateway.sessions.lock().unwrap().insert(
            id,
            Session {
                id,
                peer: peer.clone(),
                serial: None,
                since: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs(),
            },
        );
        let session = Self { gateway, id };
        session.event(None, "connect", peer);
        session
    }

    fn event(&self, serial: Option<&str>, kind: &str, message: impl Into<String>) {
        self.gateway.logs.lock().unwrap().event(
            Some(&self.gateway.group.id),
            serial,
            Some(self.id),
            kind,
            message,
        );
    }

    async fn select_device(
        &self,
        selector: Selector<'_>,
        request: &str,
    ) -> Result<(String, CancellationToken)> {
        let gateway = self.gateway;
        let serial = host::resolve_current(gateway.upstream, selector, &gateway.access).await?;
        let token = gateway
            .access
            .lock()
            .unwrap()
            .get(&serial)
            .ok_or("device is disabled or not assigned to this group")?
            .clone();
        gateway
            .sessions
            .lock()
            .unwrap()
            .get_mut(&self.id)
            .unwrap()
            .serial = Some(serial.clone());
        // Log the request only after resolving its scope, so removing a member
        // also purges requests containing that serial or transport id.
        self.event(Some(&serial), "request", request);
        Ok((serial, token))
    }

    async fn handle(&self, client: &mut Client) -> Result<()> {
        client.stream.set_nodelay(true)?;
        let request = adb::read_frame(&mut client.stream).await?;
        let gateway = self.gateway;
        match request.as_str() {
            "host:devices" | "host:devices-l" => {
                self.event(None, "request", &request);
                let payload = adb::query(gateway.upstream, &request).await?;
                let filtered = adb::filter(&payload, &gateway.enabled_members());
                client.okay().await?;
                adb::frame(&mut client.stream, &filtered).await
            }
            "host:track-devices" | "host:track-devices-l" => {
                self.event(None, "request", &request);
                host::track_text(client, gateway, request.ends_with("-l")).await
            }
            "host:track-devices-proto-text" | "host:track-devices-proto-binary" => {
                self.event(None, "request", &request);
                host::track_proto(client, gateway, request.ends_with("-text")).await
            }
            "host:version" | "host:host-features" | "host:server-status" | "host:mdns:check" => {
                self.event(None, "request", &request);
                let mut server = adb::connect(gateway.upstream).await?;
                adb::frame(&mut server, &request).await?;
                adb::read_status(&mut server).await?;
                let result = adb::read_frame_bytes(&mut server).await?;
                client.okay().await?;
                adb::frame_bytes(&mut client.stream, &result).await
            }
            _ => self.device_request(client, &request).await,
        }
    }

    async fn device_request(&self, client: &mut Client, request: &str) -> Result<()> {
        let gateway = self.gateway;
        let (selector, command) = host::parse_device_request(request, &gateway.group)?;

        if let Command::Wait(spec) = command {
            if matches!(selector, Selector::Kind(_)) {
                self.event(None, "request", request);
                return host::wait(client, gateway, selector, spec).await;
            }
            let (_, token) = self.select_device(selector, request).await?;
            return tokio::select! {
                biased;
                _ = token.cancelled() => Ok(()),
                result = host::wait(client, gateway, selector, spec) => result,
            };
        }

        let (serial, token) = self.select_device(selector, request).await?;
        let connect = async {
            let mut server = adb::connect(gateway.upstream).await?;
            match command {
                Command::Transport { modern } => {
                    self.start_service(client, &mut server, &serial, modern)
                        .await?
                }
                Command::Metadata(command) => {
                    adb::frame(&mut server, &format!("host-serial:{serial}:{command}")).await?;
                }
                Command::Wait(_) => unreachable!(),
            }
            relay::copy(client, &mut server, self, &serial).await
        };
        tokio::select! {
            biased;
            _ = token.cancelled() => Ok(()),
            result = connect => result,
        }
    }

    async fn start_service(
        &self,
        client: &mut Client,
        server: &mut TcpStream,
        serial: &str,
        modern: bool,
    ) -> Result<()> {
        let prefix = if modern {
            "host:tport:serial:"
        } else {
            "host:transport:"
        };
        adb::frame(server, &format!("{prefix}{serial}")).await?;
        adb::read_status(server).await?;
        let mut transport_id = [0; 8];
        if modern {
            tokio::time::timeout(Duration::from_secs(8), server.read_exact(&mut transport_id))
                .await??;
        }
        client.okay().await?;
        if modern {
            client.stream.write_all(&transport_id).await?;
        }

        client.reply = Reply::Status;
        let service = adb::read_frame(&mut client.stream).await?;
        host::check_service(&service, &self.gateway.group)?;
        self.event(Some(serial), "service", &service);
        adb::frame(server, &service).await
    }
}
