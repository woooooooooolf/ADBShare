import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGroup,
  editGroup,
  editSources,
  effectiveGroup,
  groupCommands,
  selectMember,
  selectNetwork,
} from '../../src/group-editor.ts';
import { hasNonLocalSources } from '../../src/source-warning.ts';
import { commandHost, groupMode, endpointAvailable } from '../../src/network.ts';

test('IPv6 source warnings normalize the complete CIDR interval', () => {
  for (const source of [
    '::1',
    'fc00::/7',
    'fd12:3456::1234/64',
    'fe80::1/10',
    '127.0.0.1',
    '192.168.1.0/24',
  ])
    assert.equal(hasNonLocalSources([source]), false, source);
  for (const source of ['2001:db8::1', '::/0', 'fc00::/6', 'fe80::/9', '::1/127', '10.0.0.1/7'])
    assert.equal(hasNonLocalSources([source]), true, source);
  for (const source of [
    '::/129',
    '1::2::3',
    '1:::2',
    '[::1]',
    'fe80::1%7',
    '::/-1',
    '::ffff:c000:201',
    '203.0.113.999',
  ])
    assert.equal(hasNonLocalSources([source]), false, source);
  assert.equal(hasNonLocalSources(['fd00::/64', '2001:db8::1']), true);
});

test('adb IPv6 hosts are bracketed and never reuse the server scope', () => {
  assert.equal(commandHost('192.168.1.10'), '192.168.1.10');
  assert.equal(commandHost('fd12:3456::10'), '"[fd12:3456::10]"');
  assert.equal(commandHost('fe80::10'), '"[fe80::10%INTERFACE]"');
  assert.equal(commandHost('fe80::10', 9), '"[fe80::10%9]"');
});

test('unavailable, missing or wrong-adapter addresses cannot start sharing', () => {
  const g = { address: '192.0.2.10', interfaceName: 'a' };
  const rows = [
    { id: 'a', address: g.address, available: true },
    { id: 'a', address: 'fd00::10', available: true },
  ];
  assert.equal(groupMode(g), 'ipv4');
  assert.equal(endpointAvailable(g, rows, 'ipv4'), true);
  assert.equal(endpointAvailable(g, rows, 'dual'), false);
  const dual = { ...g, ipv6Address: 'fd00::10' };
  assert.equal(groupMode(dual), 'dual');
  assert.equal(endpointAvailable(dual, rows, 'dual'), true);
  assert.equal(endpointAvailable(dual, [rows[0], { ...rows[1], id: 'b' }], 'dual'), false);
  assert.equal(endpointAvailable(dual, [rows[0], { ...rows[1], available: false }], 'dual'), false);
  assert.equal(endpointAvailable(dual, [rows[0]], 'dual'), false);
  assert.equal(endpointAvailable({ ...g, address: '' }, rows, 'ipv4'), false);
  const v6 = { address: 'fd00::10', interfaceName: 'a' };
  assert.equal(groupMode(v6), 'ipv6');
  assert.equal(endpointAvailable(v6, rows, 'ipv6'), true);
  assert.equal(endpointAvailable(v6, rows, 'ipv4'), false);
});

test('IPv6 dotted tails match the same two hexadecimal words and reject mapped addresses', () => {
  for (const [mixed, hex, warning] of [
    ['2001:db8::192.0.2.1', '2001:db8::c000:201', true],
    ['2001:db8:1:2:3:4:192.0.2.1/120', '2001:db8:1:2:3:4:c000:201/120', true],
    ['fd00::192.0.2.1/64', 'fd00::c000:201/64', false],
    ['fe80::192.0.2.1/9', 'fe80::c000:201/9', true],
    ['::0.0.0.1', '::1', false],
    ['::ffff:192.0.2.1', '::ffff:c000:201', false],
  ]) {
    assert.equal(hasNonLocalSources([mixed]), warning, mixed);
    assert.equal(hasNonLocalSources([hex]), warning, hex);
  }
  for (const invalid of [
    '2001:db8::192.0.2.256',
    '2001:db8::192.0.2.01',
    '2001:db8::192.0.2',
    '2001:db8::192.0.2.1:1',
    '2001:db8:1:2:3:4::192.0.2.1',
    '2001:db8:1:2:3:192.0.2.1',
  ])
    assert.equal(hasNonLocalSources([invalid]), false, invalid);
});

const interfaces = [
  { id: 'a', family: 'ipv4', address: '192.168.1.10', cidr: '192.168.1.0/24', available: true },
  { id: 'a', family: 'ipv4', address: '192.168.2.20', cidr: '192.168.2.0/24', available: true },
  { id: 'a', family: 'ipv6', address: 'fe80::10', cidr: 'fe80::/64', available: true },
  { id: 'a', family: 'ipv6', address: 'fd00::10', cidr: 'fd00::/64', available: true },
  { id: 'a', family: 'ipv6', address: 'fd01::20', cidr: 'fd01::/64', available: true },
  { id: 'b', family: 'ipv4', address: '10.0.0.2', cidr: '10.0.0.0/24', available: true },
];
const saved = {
  id: 'one',
  name: 'Test',
  port: 15038,
  address: '192.168.1.10',
  interfaceName: 'a',
  sources: ['192.168.1.45/32'],
  members: ['A', 'B'],
  disabledMembers: ['A'],
};
const config = { upstreamPort: 15037, groups: [saved] };

test('new groups avoid the upstream port and follow network defaults until saved or edited', () => {
  const draft = createGroup(config, interfaces, 'New', 'two');
  assert.equal(draft.group.port, 15039);
  assert.deepEqual(draft.group.sources, ['192.168.1.0/24']);
  const changeAdapter = (d) => selectNetwork(d, interfaces, { adapter: 'b' });
  assert.deepEqual(changeAdapter(draft).group.sources, ['10.0.0.0/24']);
  assert.deepEqual(selectNetwork(draft, interfaces, { mode: 'ipv6' }).group.sources, ['fd00::/64']);
  const typed = editSources(draft, '192.168.1.0/24');
  assert.deepEqual(changeAdapter(typed).group.sources, ['192.168.1.0/24']);
  const reloaded = editGroup(effectiveGroup(draft, config));
  assert.deepEqual(changeAdapter(reloaded).group.sources, ['192.168.1.0/24']);
  assert.deepEqual(changeAdapter(editSources(draft, '')).group.sources, []);
  assert.equal(createGroup(config, [], 'New', 'two'), null);
});

test('network changes preserve saved and typed ranges, including the inactive family', () => {
  const draft = editGroup(saved);
  const dual = selectNetwork(draft, interfaces, { mode: 'dual' });
  assert.deepEqual(dual.group.sources, ['192.168.1.45/32', 'fd00::/64']);
  assert.equal(dual.group.ipv6Address, 'fd00::10');
  assert.deepEqual(selectNetwork(dual, interfaces, { mode: 'ipv4' }).group.sources, saved.sources);
  const ipv6 = selectNetwork(draft, interfaces, { mode: 'ipv6' });
  const reloaded = editGroup(effectiveGroup(ipv6, config));
  assert.deepEqual(
    selectNetwork(reloaded, interfaces, { mode: 'dual' }).group.sources,
    dual.group.sources,
  );

  const explicit = ['192.168.1.45/32', 'fd00::2/128', '203.0.113.10'];
  const typed = editSources(dual, explicit.join(',\n'));
  const changed = selectNetwork(typed, interfaces, { field: 'ipv6Address', address: 'fd01::20' });
  assert.equal(changed.group.ipv6Address, 'fd01::20');
  assert.deepEqual(changed.group.sources, explicit);
  const moved = selectNetwork(changed, interfaces, { field: 'address', address: '192.168.2.20' });
  assert.equal(moved.group.address, '192.168.2.20');
  assert.deepEqual(moved.group.sources, explicit);
  const single = selectNetwork(moved, interfaces, { mode: 'ipv4' });
  assert.deepEqual(single.group.sources, explicit);
  assert.deepEqual(selectNetwork(single, interfaces, { adapter: 'b' }).group.sources, explicit);
  assert.deepEqual(draft.group.sources, saved.sources);
});

test('missing endpoints preserve the selected mode, explicit sources and disabled startup', () => {
  const draft = editGroup(saved);
  const partial = selectNetwork(draft, interfaces.slice(0, 2), { mode: 'dual' });
  assert.equal(partial.mode, 'dual');
  assert.equal(endpointAvailable(partial.group, interfaces, partial.mode), false);
  assert.deepEqual(partial.group.sources, saved.sources);
  const complete = selectNetwork(partial, interfaces, {
    field: 'ipv6Address',
    address: 'fd01::20',
  });
  assert.deepEqual(complete.group.sources, ['192.168.1.45/32', 'fd01::/64']);
  assert.equal(endpointAvailable(complete.group, interfaces, complete.mode), true);
  const cleared = editSources(complete, '192.168.1.45/32');
  const changed = selectNetwork(cleared, interfaces, { field: 'ipv6Address', address: 'fd00::10' });
  assert.deepEqual(changed.group.sources, saved.sources);
});

test('membership drafts respect the latest device toggles within the selected group', () => {
  const draft = editGroup(saved);
  const removed = selectMember(draft, 'A', false);
  const rechecked = selectMember(removed, 'A', true);
  assert.deepEqual(effectiveGroup(rechecked, config).disabledMembers, ['A']);
  assert.deepEqual(effectiveGroup(removed, config).disabledMembers, []);
  assert.deepEqual(effectiveGroup(draft, config), saved);
  const bothDisabled = { ...saved, disabledMembers: ['A', 'B'] };
  const concurrent = {
    ...config,
    groups: [{ ...saved, id: 'other', disabledMembers: [] }, bothDisabled],
  };
  assert.deepEqual(effectiveGroup(removed, concurrent).disabledMembers, ['B']);
  assert.deepEqual(effectiveGroup(rechecked, concurrent).disabledMembers, ['A', 'B']);
  const enabled = { ...config, groups: [{ ...saved, disabledMembers: undefined }] };
  assert.deepEqual(effectiveGroup(rechecked, enabled).disabledMembers, []);
  const committed = effectiveGroup(removed, config);
  const later = selectMember(editGroup(committed), 'A', true);
  assert.deepEqual(effectiveGroup(later, { ...config, groups: [committed] }).disabledMembers, []);
});

test('command previews choose the first enabled member or a placeholder on both endpoints', () => {
  const dual = selectNetwork(editGroup(saved), interfaces, { mode: 'dual' });
  const commands = groupCommands(effectiveGroup(dual, config));
  assert.deepEqual(commands, [
    'adb -H 192.168.1.10 -P 15038 devices -l',
    'adb -H 192.168.1.10 -P 15038 -s "B" shell',
    'adb -H "[fd00::10]" -P 15038 devices -l',
    'adb -H "[fd00::10]" -P 15038 -s "B" shell',
  ]);
  const none = groupCommands({ ...dual.group, disabledMembers: ['A', 'B'] });
  assert.equal(none.length, 4);
  for (const index of [1, 3]) assert.match(none[index], /-s SERIAL shell$/);
  assert.match(groupCommands({ ...saved, disabledMembers: [] })[1], /-s "A" shell$/);
});
