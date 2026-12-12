import type { Config, Group, Interface } from './types';
import {
  adapterId,
  commandHost,
  endpointAddresses,
  groupMode,
  isLinkLocal,
  type NetworkMode,
} from './network.ts';

type Family = Interface['family'];
const families: Family[] = ['ipv4', 'ipv6'];
const familyOf = (source: string): Family => (source.includes(':') ? 'ipv6' : 'ipv4');

export type GroupDraft = {
  group: Omit<Group, 'disabledMembers'>;
  // The selected mode must survive a missing second address.
  mode: NetworkMode;
  dirty: boolean;
  automaticSources: readonly Family[];
};

// Only suggestions which have never been saved or edited may follow the adapter.
// An explicitly emptied active family must stay empty until the user fixes it.
function automaticSources(mode: NetworkMode, sources: string[]) {
  return families.filter(
    (family) => mode !== 'dual' && family !== mode && !sources.some((s) => familyOf(s) === family),
  );
}

export function editGroup(saved: Group): GroupDraft {
  const { disabledMembers, ...group } = structuredClone(saved);
  const mode = groupMode(group);
  return { group, mode, dirty: false, automaticSources: automaticSources(mode, group.sources) };
}

export function createGroup(
  config: Config,
  interfaces: readonly Interface[],
  name: string,
  id: string,
): GroupDraft | null {
  const usable = interfaces.filter((i) => i.available);
  const iface =
    usable.find(
      (i) => i.family === 'ipv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
    ) ??
    usable.find((i) => i.id !== 'loopback') ??
    usable[0];
  if (!iface) return null;
  const occupied = new Set(config.groups.map((g) => g.port));
  occupied.add(config.upstreamPort);
  let port = 15037;
  while (occupied.has(port)) port++;
  return {
    group: {
      id,
      name,
      address: iface.address,
      interfaceName: iface.id,
      port,
      sources: [iface.cidr],
      members: [],
    },
    mode: iface.family,
    dirty: true,
    automaticSources: families,
  };
}

export function editSources(draft: GroupDraft, value: string): GroupDraft {
  const sources = value.split(/[,;\s]+/).filter(Boolean);
  return {
    ...draft,
    group: { ...draft.group, sources },
    dirty: true,
    automaticSources: automaticSources(draft.mode, sources),
  };
}

export type NetworkSelection =
  | { adapter: string }
  | { mode: NetworkMode }
  | { field: 'address' | 'ipv6Address'; address: string };

export function selectNetwork(
  draft: GroupDraft,
  interfaces: readonly Interface[],
  selection: NetworkSelection,
): GroupDraft {
  const mode = 'mode' in selection ? selection.mode : draft.mode;
  const id = 'adapter' in selection ? selection.adapter : adapterId(draft.group, interfaces);
  const rows = interfaces.filter((i) => i.id === id && i.available);
  const group = { ...draft.group, interfaceName: id };
  if ('field' in selection) {
    // Leave the other endpoint alone, even if it has just become unavailable.
    group[selection.field] = selection.address;
  } else {
    const previous = endpointAddresses(group);
    const choose = (family: Family) =>
      rows.find((i) => i.family === family && previous.includes(i.address)) ??
      rows.find((i) => i.family === family && !isLinkLocal(i.address)) ??
      rows.find((i) => i.family === family);
    group.address = choose(mode === 'ipv6' ? 'ipv6' : 'ipv4')?.address ?? '';
    group.ipv6Address = mode === 'dual' ? choose('ipv6')?.address : undefined;
  }
  group.sources = group.sources.filter((s) => !draft.automaticSources.includes(familyOf(s)));
  for (const address of endpointAddresses(group)) {
    const row = rows.find((i) => i.address === address);
    if (row && draft.automaticSources.includes(row.family)) group.sources.push(row.cidr);
  }
  return { ...draft, group, mode, dirty: true };
}

export function selectMember(draft: GroupDraft, serial: string, selected: boolean): GroupDraft {
  const { group } = draft;
  const members = selected
    ? [...new Set([...group.members, serial])]
    : group.members.filter((s) => s !== serial);
  return { ...draft, group: { ...group, members }, dirty: true };
}

// Activation is saved immediately in the activity dialog. Membership is only a draft.
// Join them from the latest snapshot both when previewing and when saving.
export function effectiveGroup(draft: GroupDraft, config: Config): Group {
  const { group } = draft;
  const saved = config.groups.find((g) => g.id === group.id);
  const disabledMembers = saved?.disabledMembers?.filter((s) => group.members.includes(s)) ?? [];
  return { ...group, disabledMembers };
}

export function groupCommands(group: Group) {
  const serial = group.members.find((s) => !group.disabledMembers?.includes(s));
  const arg = serial ? `"${serial.replace(/["`$\\]/g, '')}"` : 'SERIAL';
  return endpointAddresses(group)
    .filter(Boolean)
    .flatMap((address) => {
      const base = `adb -H ${commandHost(address)} -P ${group.port}`;
      return [`${base} devices -l`, `${base} -s ${arg} shell`];
    });
}
