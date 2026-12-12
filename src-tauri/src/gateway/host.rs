use super::{
    session::{Client, Reply},
    Access, Gateway,
};
use crate::{
    model::Group,
    protocol::{self as adb, Result},
};
use std::time::Duration;
use tokio::io::AsyncReadExt;

#[derive(Clone, Copy)]
pub(super) enum Selector<'a> {
    Serial(&'a str),
    Id(&'a str),
    Kind(Option<&'static str>),
}

pub(super) enum Command<'a> {
    Transport { modern: bool },
    Metadata(&'a str),
    Wait(WaitSpec<'a>),
}

// Network serials may contain colons. Resolve the longest assigned prefix
// before looking for the command, rather than splitting on the first colon.
fn named<'a>(request: &'a str, group: &'a Group) -> Option<(&'a str, &'a str)> {
    let suffix = request.strip_prefix("host-serial:")?;
    group
        .members
        .iter()
        .filter_map(|serial| {
            let command = suffix.strip_prefix(serial.as_str())?.strip_prefix(':')?;
            Some((serial.as_str(), command))
        })
        .max_by_key(|(serial, _)| serial.len())
}

fn port_mapping_error(request: &str) -> Option<&'static str> {
    const MESSAGE: &str =
        "ADBShare does not support port mapping (adb forward/reverse: create, list, or remove)";
    if request.starts_with("reverse:") {
        return Some(MESSAGE);
    }
    let command = ["host:", "host-usb:", "host-local:"]
        .iter()
        .find_map(|prefix| request.strip_prefix(prefix))
        .unwrap_or(request);
    (matches!(command, "list-forward" | "killforward-all")
        || command.starts_with("forward:")
        || command.starts_with("killforward:"))
    .then_some(MESSAGE)
}

pub(super) fn check_service(service: &str, group: &Group) -> Result<()> {
    if service.starts_with("host") || service.starts_with("reverse:") {
        let command = named(service, group).map_or(service, |(_, command)| command);
        return Err(port_mapping_error(command)
            .unwrap_or("service denied by ADBShare (host)")
            .into());
    }
    Ok(())
}

fn host_command(command: &str) -> Result<Command<'_>> {
    if matches!(
        command,
        "get-state" | "get-serialno" | "get-devpath" | "features" | "reconnect"
    ) {
        return Ok(Command::Metadata(command));
    }
    if let Some(spec) = wait_spec(command) {
        return Ok(Command::Wait(spec));
    }
    Err(port_mapping_error(command)
        .unwrap_or("host command denied by ADBShare")
        .into())
}

pub(super) fn parse_device_request<'a>(
    request: &'a str,
    group: &'a Group,
) -> Result<(Selector<'a>, Command<'a>)> {
    if let Some((serial, command)) = named(request, group) {
        return Ok((Selector::Serial(serial), host_command(command)?));
    }
    if let Some(suffix) = request
        .strip_prefix("host-transport-id:")
        .or_else(|| request.strip_prefix("host:transport-id:"))
    {
        if let Some((id, command)) = suffix.split_once(':') {
            return Ok((Selector::Id(id), host_command(command)?));
        }
        return Ok((Selector::Id(suffix), Command::Transport { modern: false }));
    }
    let transport = Command::Transport {
        modern: request.starts_with("host:tport:"),
    };
    if let Some(serial) = request
        .strip_prefix("host:transport:")
        .or_else(|| request.strip_prefix("host:tport:serial:"))
    {
        return Ok((Selector::Serial(serial), transport));
    }
    match request {
        "host:transport-any" | "host:tport:any" => return Ok((Selector::Kind(None), transport)),
        "host:transport-usb" | "host:tport:usb" => {
            return Ok((Selector::Kind(Some("usb")), transport))
        }
        "host:transport-local" | "host:tport:local" => {
            return Ok((Selector::Kind(Some("local")), transport))
        }
        _ => {}
    }
    for (prefix, kind) in [
        ("host:", None),
        ("host-usb:", Some("usb")),
        ("host-local:", Some("local")),
    ] {
        if let Some(command) = request.strip_prefix(prefix) {
            return Ok((Selector::Kind(kind), host_command(command)?));
        }
    }
    Err(port_mapping_error(request)
        .unwrap_or("host request denied or unsupported by ADBShare")
        .into())
}

fn matching_device(
    list: &str,
    selector: Selector<'_>,
    access: &Access,
    kind: Option<&str>,
) -> Result<Option<adb::Device>> {
    let devices = adb::devices(list);
    let enabled = access.lock().unwrap();
    if enabled.is_empty() {
        return Err("no enabled devices assigned to this group".into());
    }
    let mut candidates = devices.into_iter().filter(|device| {
        enabled.contains_key(&device.serial)
            && kind.is_none_or(|kind| device.kind == kind)
            && match selector {
                Selector::Serial(serial) => device.serial == serial,
                Selector::Id(id) => device.transport_id == id,
                Selector::Kind(kind) => kind.is_none_or(|kind| device.kind == kind),
            }
    });
    let first = candidates.next();
    if candidates.next().is_some() {
        return Err("more than one matching assigned device; specify -s SERIAL".into());
    }
    Ok(first)
}

pub(super) async fn resolve_current(
    upstream: u16,
    selector: Selector<'_>,
    access: &Access,
) -> Result<String> {
    // All paths check the current device token at the point of selection.
    if let Selector::Serial(serial) = selector {
        return Ok(serial.into());
    }
    let list = adb::query(upstream, "host:devices-l").await?;
    let device =
        matching_device(&list, selector, access, None)?.ok_or("no matching assigned device")?;
    Ok(device.serial)
}

pub(super) struct WaitSpec<'a> {
    kind: Option<&'static str>,
    states: Vec<&'a str>,
}

fn wait_spec(command: &str) -> Option<WaitSpec<'_>> {
    let suffix = command.strip_prefix("wait-for-")?;
    let (kind, states) = suffix.split_once('-')?;
    let kind = match kind {
        "any" => None,
        "usb" => Some("usb"),
        "local" => Some("local"),
        _ => return None,
    };
    let states: Vec<_> = states.split('-').collect();
    if !states.iter().all(|state| {
        matches!(
            *state,
            "device" | "recovery" | "rescue" | "sideload" | "bootloader" | "any" | "disconnect"
        )
    }) {
        return None;
    }
    Some(WaitSpec { kind, states })
}

pub(super) async fn wait(
    client: &mut Client,
    gateway: &Gateway,
    selector: Selector<'_>,
    spec: WaitSpec<'_>,
) -> Result<()> {
    let mut inventory = gateway.inventory.subscribe();
    client.okay().await?;
    client.reply = Reply::Status;
    let selector = match selector {
        Selector::Kind(_) => Selector::Kind(spec.kind),
        other => other,
    };
    loop {
        // Do not treat an upstream query failure as a physical disconnect.
        let list = adb::query(gateway.upstream, "host:devices-l").await?;
        let candidate = matching_device(&list, selector, &gateway.access, spec.kind)?;
        let ready = spec.states.iter().any(|state| match *state {
            "disconnect" => candidate.is_none(),
            "any" => candidate.is_some(),
            state => candidate
                .as_ref()
                .is_some_and(|device| device.state == state),
        });
        if ready {
            return client.okay().await;
        }
        let mut eof = [0; 1];
        tokio::select! {
            result = inventory.changed() => { result?; }
            _ = tokio::time::sleep(Duration::from_millis(250)) => {}
            _ = client.stream.read(&mut eof) => return Ok(()),
        }
    }
}

pub(super) async fn track_text(client: &mut Client, gateway: &Gateway, long: bool) -> Result<()> {
    let mut inventory = gateway.inventory.subscribe();
    let mut eof = [0; 1];
    // The first bounded poll must finish before accepting a new subscription.
    // Once accepted, transient errors leave the last list intact.
    let error = tokio::select! {
        initial = inventory.wait_for(|state| state.latest.is_some() || state.error.is_some()) => initial?.error.clone(),
        _ = client.stream.read(&mut eof) => return Ok(()),
    };
    if let Some(error) = error {
        return Err(error.into());
    }
    client.okay().await?;
    let mut previous = None;
    loop {
        let mut list = {
            let state = inventory.borrow_and_update();
            let latest = state.latest.as_deref().ok_or("no upstream inventory")?;
            adb::filter(latest, &gateway.enabled_members())
        };
        if !long {
            list = adb::devices(&list)
                .iter()
                .map(|d| format!("{}\t{}\n", d.serial, d.state))
                .collect();
        }
        if previous.as_ref() != Some(&list) {
            adb::frame(&mut client.stream, &list).await?;
            previous = Some(list);
        }
        tokio::select! {
            result = inventory.changed() => { result?; }
            _ = client.stream.read(&mut eof) => return Ok(()),
        }
    }
}

pub(super) async fn track_proto(client: &mut Client, gateway: &Gateway, text: bool) -> Result<()> {
    let mut inventory = gateway.inventory.subscribe();
    let mut server = adb::connect(gateway.upstream).await?;
    adb::frame(&mut server, "host:track-devices-proto-binary").await?;
    adb::read_status(&mut server).await?;
    client.okay().await?;
    let mut previous = None;
    let mut latest = None;
    loop {
        // Never restart a partially read upstream frame on a membership change.
        let next = adb::read_stream_frame(&mut server);
        tokio::pin!(next);
        loop {
            let mut eof = [0; 1];
            let received = tokio::select! {
                result = &mut next => { latest = Some(result?); true }
                result = inventory.changed() => { result?; false }
                _ = client.stream.read(&mut eof) => return Ok(()),
            };
            if let Some(payload) = &latest {
                let filtered = adb::tracker::filter(payload, &gateway.enabled_members(), text)?;
                if previous.as_ref() != Some(&filtered) {
                    adb::frame_bytes(&mut client.stream, &filtered).await?;
                    previous = Some(filtered);
                }
            }
            if received {
                break;
            }
        }
    }
}
