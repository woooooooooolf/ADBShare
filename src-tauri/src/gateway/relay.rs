//! Observe bytes in place. The upstream status is part of the relayed stream.
use super::session::{Client, Reply, SessionContext};
use crate::{history, protocol::Result};
use std::{
    io,
    pin::Pin,
    task::{Context, Poll},
};
use tokio::{
    io::{copy_bidirectional, AsyncRead, AsyncWrite, ReadBuf},
    net::TcpStream,
};

enum Source<'a> {
    Client,
    Upstream(&'a mut Reply),
}

struct Observed<'a> {
    stream: &'a mut TcpStream,
    session: &'a SessionContext<'a>,
    serial: &'a str,
    source: Source<'a>,
}

impl AsyncRead for Observed<'_> {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        let before = buf.filled().len();
        let capacity = buf.remaining();
        let result = Pin::new(&mut *this.stream).poll_read(cx, buf);
        if let Poll::Ready(Ok(())) = &result {
            let bytes = &buf.filled()[before..];
            let direction = match &mut this.source {
                Source::Client => "send",
                Source::Upstream(reply) => {
                    // After *any* upstream reply byte, even a partial status,
                    // appending a synthetic FAIL would corrupt the client stream.
                    if !bytes.is_empty() {
                        **reply = Reply::Stream;
                    } else if capacity > 0 && **reply == Reply::Status {
                        return Poll::Ready(Err(io::Error::new(
                            io::ErrorKind::UnexpectedEof,
                            "upstream closed before replying",
                        )));
                    }
                    "receive"
                }
            };
            if !bytes.is_empty() {
                history::capture_payload(
                    &this.session.gateway.logs,
                    &this.session.gateway.group.id,
                    this.serial,
                    this.session.id,
                    direction,
                    bytes,
                );
            }
        }
        result
    }
}

impl AsyncWrite for Observed<'_> {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        data: &[u8],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut *self.stream).poll_write(cx, data)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut *self.stream).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut *self.stream).poll_shutdown(cx)
    }
}

pub(super) async fn copy(
    client: &mut Client,
    server: &mut TcpStream,
    session: &SessionContext<'_>,
    serial: &str,
) -> Result<()> {
    let mut downstream = Observed {
        stream: &mut client.stream,
        session,
        serial,
        source: Source::Client,
    };
    let mut upstream = Observed {
        stream: server,
        session,
        serial,
        source: Source::Upstream(&mut client.reply),
    };
    copy_bidirectional(&mut downstream, &mut upstream).await?;
    Ok(())
}
