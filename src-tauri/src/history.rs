use crate::{model::Group, protocol::Device};
use serde::Serialize;
use std::{
    collections::{BTreeMap, VecDeque},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

pub const PER_SCOPE_LIMIT: usize = 512;
pub const TOTAL_LIMIT: usize = 8192;
pub const PAYLOAD_LIMIT: usize = 512;
pub type Logs = Arc<Mutex<History>>;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: u64,
    pub time: u64,
    pub group_id: Option<String>,
    pub serial: Option<String>,
    pub session: Option<u64>,
    pub kind: String,
    pub message: String,
    pub bytes: usize,
    pub hex: String,
    pub text: String,
}

type Scope = (Option<String>, Option<String>);

#[derive(Default)]
struct ScopeIndex {
    ids: VecDeque<u64>,
    dropped: u64,
}

impl ScopeIndex {
    fn evict_oldest(&mut self) -> u64 {
        self.dropped += 1;
        self.ids.pop_front().expect("non-empty history scope")
    }
}

struct Filter<'a> {
    group: Option<&'a str>,
    serial: Option<&'a str>,
}

impl Filter<'_> {
    fn matches(&self, group: &Option<String>, serial: &Option<String>) -> bool {
        self.group.is_none_or(|v| group.as_deref() == Some(v))
            && self.serial.is_none_or(|v| serial.as_deref() == Some(v))
    }
}

#[derive(Default)]
pub struct History {
    // Keep one chronological copy. Each scope indexes only its retained IDs,
    // so eviction never scans unrelated records, even with many active groups.
    records: BTreeMap<u64, Record>,
    next: u64,
    scopes: BTreeMap<Scope, ScopeIndex>,
    states: BTreeMap<String, String>,
    members: BTreeMap<String, Vec<String>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub records: Vec<Record>,
    pub dropped: u64,
    pub states: BTreeMap<String, String>,
    pub per_scope_limit: usize,
    pub payload_limit: usize,
}
impl Record {
    fn payload(group: &str, serial: &str, session: u64, direction: &str, data: &[u8]) -> Self {
        const HEX: &[u8; 16] = b"0123456789ABCDEF";
        let sample = &data[..data.len().min(PAYLOAD_LIMIT)];
        let mut hex = String::with_capacity(sample.len() * 3);
        for &byte in sample {
            if !hex.is_empty() {
                hex.push(' ');
            }
            hex.push(HEX[(byte >> 4) as usize] as char);
            hex.push(HEX[(byte & 0x0f) as usize] as char);
        }
        let text = String::from_utf8_lossy(sample)
            .chars()
            .map(|c| {
                if c.is_control() && c != '\n' && c != '\t' {
                    '·'
                } else {
                    c
                }
            })
            .collect();
        Self {
            id: 0,
            time: 0,
            group_id: Some(group.into()),
            serial: Some(serial.into()),
            session: Some(session),
            kind: direction.into(),
            message: String::new(),
            bytes: data.len(),
            hex,
            text,
        }
    }
}

// Format previews before taking the shared lock. Membership is checked at
// insertion so a late capture cannot recreate history for a removed device.
pub fn capture_payload(
    logs: &Logs,
    group: &str,
    serial: &str,
    session: u64,
    direction: &str,
    data: &[u8],
) {
    let record = Record::payload(group, serial, session, direction, data);
    logs.lock().unwrap().push(record);
}

impl History {
    fn retain_scopes(&mut self, keep: impl Fn(&Option<String>, &Option<String>) -> bool) {
        self.scopes.retain(|(group, serial), scope| {
            if keep(group, serial) {
                return true;
            }
            for id in &scope.ids {
                self.records.remove(id);
            }
            false
        });
    }

    pub fn configure(&mut self, groups: &[Group]) {
        let members: BTreeMap<_, _> = groups
            .iter()
            .map(|g| (g.id.clone(), g.members.clone()))
            .collect();
        self.retain_scopes(|group, serial| {
            group.as_ref().is_none_or(|g| {
                members
                    .get(g)
                    .is_some_and(|list| serial.as_ref().is_none_or(|s| list.contains(s)))
            })
        });
        self.states
            .retain(|s, _| members.values().any(|list| list.contains(s)));
        self.members = members;
    }
    pub fn register(&mut self, group: &Group) {
        self.members.insert(group.id.clone(), group.members.clone());
    }
    pub fn event(
        &mut self,
        group: Option<&str>,
        serial: Option<&str>,
        session: Option<u64>,
        kind: &str,
        message: impl Into<String>,
    ) {
        self.push(Record {
            id: 0,
            time: 0,
            group_id: group.map(str::to_owned),
            serial: serial.map(str::to_owned),
            session,
            kind: kind.into(),
            message: message.into(),
            bytes: 0,
            hex: String::new(),
            text: String::new(),
        });
    }
    pub fn payload(
        &mut self,
        group: &str,
        serial: &str,
        session: u64,
        direction: &str,
        data: &[u8],
    ) {
        self.push(Record::payload(group, serial, session, direction, data));
    }

    fn push(&mut self, mut record: Record) {
        if let Some(g) = &record.group_id {
            if !self
                .members
                .get(g)
                .is_some_and(|list| record.serial.as_ref().is_none_or(|s| list.contains(s)))
            {
                return;
            }
        }
        self.next += 1;
        record.id = self.next;
        record.time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        // Event text is bounded as well as binary captures.
        if record.message.len() > 1024 {
            record.message = record.message.chars().take(1024).collect();
        }

        let key = (record.group_id.clone(), record.serial.clone());
        let scope = self.scopes.entry(key).or_default();
        if scope.ids.len() == PER_SCOPE_LIMIT {
            self.records.remove(&scope.evict_oldest());
        }
        scope.ids.push_back(record.id);
        self.records.insert(record.id, record);

        // Evict locally first: a full scope may have already made room.
        if self.records.len() > TOTAL_LIMIT {
            let (id, oldest) = self.records.pop_first().expect("non-empty history");
            let owner = self
                .scopes
                .get_mut(&(oldest.group_id, oldest.serial))
                .expect("all retained records have a scope");
            let removed = owner.evict_oldest();
            debug_assert_eq!(id, removed);
        }
    }

    pub fn observe(&mut self, devices: &[Device]) {
        let current: BTreeMap<_, _> = devices
            .iter()
            .map(|d| (d.serial.clone(), d.state.clone()))
            .collect();
        for (id, members) in self.members.clone() {
            for serial in members {
                let state = current.get(&serial).map_or("absent", String::as_str);
                if self.states.get(&serial).map(String::as_str) != Some(state) {
                    self.event(Some(&id), Some(&serial), None, "device-state", state);
                }
            }
        }
        self.states = self
            .members
            .values()
            .flatten()
            .map(|s| {
                (
                    s.clone(),
                    current.get(s).cloned().unwrap_or_else(|| "absent".into()),
                )
            })
            .collect();
    }
    pub fn view(&self, group: Option<&str>, serial: Option<&str>) -> View {
        let filter = Filter { group, serial };
        View {
            records: self
                .records
                .values()
                .filter(|r| filter.matches(&r.group_id, &r.serial))
                .cloned()
                .collect(),
            dropped: self
                .scopes
                .iter()
                .filter(|((g, s), _)| filter.matches(g, s))
                .map(|(_, scope)| scope.dropped)
                .sum(),
            states: self.states.clone(),
            per_scope_limit: PER_SCOPE_LIMIT,
            payload_limit: PAYLOAD_LIMIT,
        }
    }
    pub fn reset(&mut self, group: Option<&str>, serial: Option<&str>) {
        let filter = Filter { group, serial };
        self.retain_scopes(|g, s| !filter.matches(g, s));
    }
}
pub fn log(logs: &Logs, message: impl Into<String>) {
    logs.lock()
        .unwrap()
        .event(None, None, None, "system", message);
}

#[cfg(test)]
mod tests {
    use super::*;
    fn group(id: &str, members: &[&str]) -> Group {
        Group {
            id: id.into(),
            name: id.into(),
            address: "127.0.0.1".parse().unwrap(),
            ipv6_address: None,
            interface_name: None,
            port: 15037,
            sources: vec![],
            members: members.iter().map(|s| s.to_string()).collect(),
            disabled_members: vec![],
        }
    }
    #[test]
    fn bounded_binary_capture_reset_and_membership_cleanup_are_scoped() {
        let mut h = History::default();
        let a = group("a", &["A", "B"]);
        let b = group("b", &["A"]);
        h.configure(&[a.clone(), b.clone()]);
        for _ in 0..600 {
            h.payload("a", "A", 1, "receive", &vec![255; 1000]);
        }
        let v = h.view(Some("a"), Some("A"));
        assert_eq!(v.records.len(), 512);
        assert_eq!(v.dropped, 88);
        assert_eq!(v.records[0].bytes, 1000);
        assert_eq!(v.records[0].hex.split_whitespace().count(), 512);
        h.event(Some("b"), Some("A"), None, "enabled", "");
        h.reset(Some("a"), Some("A"));
        assert!(h.view(Some("a"), None).records.is_empty());
        assert_eq!(h.view(Some("b"), None).records.len(), 1);
        h.event(Some("a"), Some("B"), None, "enabled", "");
        h.configure(&[group("a", &["B"]), b]);
        h.payload("a", "A", 1, "receive", b"late");
        assert!(h.view(Some("a"), Some("A")).records.is_empty());
        assert_eq!(h.view(None, None).records.len(), 2);
    }

    #[test]
    fn capture_preserves_hex_text_and_ignores_removed_members() {
        let logs = Logs::default();
        logs.lock().unwrap().configure(&[group("a", &["A"])]);
        let bytes = b"\x00\n\t\r_\xff\xe4\xb8\xad";
        capture_payload(&logs, "a", "A", 7, "send", bytes);
        let records = logs.lock().unwrap().view(None, None).records;
        assert_eq!(records[0].bytes, bytes.len());
        assert_eq!(records[0].hex, "00 0A 09 0D 5F FF E4 B8 AD");
        assert_eq!(records[0].text, "·\n\t·_\u{fffd}中");
        logs.lock().unwrap().configure(&[]);
        capture_payload(&logs, "a", "A", 7, "receive", bytes);
        assert!(logs.lock().unwrap().view(None, None).records.is_empty());
    }

    #[test]
    fn interleaved_scopes_evict_in_order_and_clear_their_own_counts() {
        let mut h = History::default();
        let groups: Vec<_> = (0..TOTAL_LIMIT / PER_SCOPE_LIMIT)
            .map(|i| group(&i.to_string(), &["A"]))
            .collect();
        h.configure(&groups);
        for _ in 0..PER_SCOPE_LIMIT {
            for g in &groups {
                h.event(Some(&g.id), Some("A"), None, "request", "");
            }
        }

        // Every scope is full. A local eviction must remove #2, not #1.
        h.event(Some("1"), Some("A"), None, "request", "");
        let all = h.view(None, None);
        assert_eq!(all.records.len(), TOTAL_LIMIT);
        assert_eq!(all.dropped, 1);
        assert_eq!((all.records[0].id, all.records[1].id), (1, 3));

        // A new scope evicts #1 globally. Scope 0 can then refill and evict #3.
        h.event(None, None, None, "system", "");
        h.event(Some("0"), Some("A"), None, "request", "");
        let all = h.view(None, None);
        assert_eq!(all.records.len(), TOTAL_LIMIT);
        assert_eq!(all.dropped, 3);
        assert!(all
            .records
            .iter()
            .map(|r| r.id)
            .eq(4..=TOTAL_LIMIT as u64 + 3));
        for id in ["0", "1", "2"] {
            assert_eq!(h.view(Some(id), Some("A")).dropped, 1);
        }

        h.reset(Some("1"), Some("A"));
        assert_eq!(h.view(None, None).dropped, 2);
        assert!(h.view(Some("1"), None).records.is_empty());
        h.configure(&groups[1..]);
        assert_eq!(h.view(None, None).dropped, 1);
        assert!(h.view(Some("0"), None).records.is_empty());
        h.reset(Some("2"), None);
        assert_eq!(h.view(None, None).dropped, 0);
        assert_eq!(h.view(None, None).records.last().unwrap().kind, "system");
        h.reset(None, None);
        assert!(h.view(None, None).records.is_empty());
        h.event(Some("1"), Some("A"), None, "request", "");
        assert_eq!(
            h.view(Some("1"), None).records[0].id,
            TOTAL_LIMIT as u64 + 4
        );
    }

    #[test]
    fn state_changes_are_logged_once_for_every_group_sharing_a_device() {
        let mut h = History::default();
        h.configure(&[group("a", &["A"]), group("b", &["A"])]);
        h.observe(&[]);
        h.observe(&[]);
        assert_eq!(h.view(None, None).records.len(), 2);
    }
}
