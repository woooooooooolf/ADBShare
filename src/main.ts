import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import {
  language,
  theme,
  preferences,
  t,
  translate,
  errorText,
  chineseInterfaceText,
  type Language,
} from './i18n';
import { icons } from './icons';
import { hasNonLocalSources } from './source-warning';
import {
  adapterId,
  displayAddress,
  endpointAddresses,
  endpointAvailable,
  isLinkLocal,
  isLoopback,
  type NetworkMode,
} from './network';
import {
  createGroup,
  editGroup,
  editSources,
  effectiveGroup,
  groupCommands,
  selectMember,
  selectNetwork,
  type GroupDraft,
  type NetworkSelection,
} from './group-editor';
import { createDeviceList, renderLocalDevices, type Discovery } from './ui/devices';
import type { Device, Snapshot } from './types';
import { $, dialog, esc } from './ui/dom';
import { appMarkup } from './ui/template';
import { confirmAction, initializeDialogs } from './ui/dialogs';
import { createAbout } from './ui/about';
import { createHelp } from './ui/help';
import { createActivity } from './ui/activity';
import './style.css';

let snapshot: Snapshot;
let snapshotRequest = 0;
let discovery: Discovery = { devices: [], connected: false, error: '' };
let draft: GroupDraft | null = null;
let busy = false;
let adbChecked = false;
let refreshing = false;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
const runtime = () => snapshot?.runtime.find((r) => r.id === draft?.group.id);
const isGroupEditLocked = () => Boolean(runtime());
preferences();

document.querySelector('#app')!.innerHTML = appMarkup;

const activity = createActivity({
  snapshot: () => snapshot,
  isBusy: () => busy,
  run: action,
  confirm: confirmAction,
  onDeviceChanged: refreshSnapshot,
});
const renderDeviceList = createDeviceList((serial, selected) => {
  if (!draft || busy || isGroupEditLocked()) return;
  draft = selectMember(draft, serial, selected);
  markDirty();
}, openSettings);
const about = createAbout(action);
const help = createHelp(() => !dialog('shutdown-dialog').open);
initializeDialogs();

function clearSettingsError() {
  $('settings-feedback').hidden = true;
  $('settings-feedback').textContent = '';
}
function clearNotice() {
  clearTimeout(noticeTimer);
  $('notice').hidden = true;
  $('notice').textContent = '';
  clearSettingsError();
}
function notify(text: string, error = false) {
  clearNotice();
  if (error && dialog('settings-dialog').open) {
    $('settings-feedback').textContent = text;
    $('settings-feedback').hidden = false;
    return;
  }
  const notice = $('notice');
  notice.hidden = false;
  notice.className = error ? 'error' : 'success';
  notice.textContent = text;
  activity.feedback(text);
  if (!error) noticeTimer = setTimeout(clearNotice, 3000);
}
async function action(fn: () => Promise<void>) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  renderState();
  try {
    await fn();
  } catch (e) {
    console.error(e);
    notify(errorText(e), true);
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    renderState();
  }
}
async function refreshSnapshot() {
  const request = ++snapshotRequest;
  const next = await invoke<Snapshot>('snapshot');
  if (request !== snapshotRequest) return;
  snapshot = next;
  $('firewall-controls').hidden = !snapshot.automaticFirewall;
  $('external-firewall-hint').hidden = snapshot.automaticFirewall;
  $('linux-adb-hint').hidden = snapshot.automaticFirewall;
  renderAddressOptions();
  renderSide();
  renderState();
  if (activity.isOpen()) await activity.refresh();
}
function markDirty() {
  if (!draft) return;
  draft.dirty = true;
  clearNotice();
  renderSide();
  renderState();
}
function renderSide() {
  if (!snapshot) return;
  const selected = draft?.group;
  const groups = snapshot.config.groups.map((g) => (g.id === selected?.id ? selected : g));
  if (selected && !groups.some((g) => g.id === selected.id)) groups.push(selected);
  $('groups').innerHTML = groups
    .map((g) => {
      const r = snapshot.runtime.find((r) => r.id === g.id);
      const label = g.name;
      return `<button class="group-item ${selected?.id === g.id ? 'selected' : ''}" data-group="${esc(g.id)}" title="${esc(label)}" aria-label="${esc(label)}"><span class="group-icon">▦</span><span><strong>${esc(g.name)}</strong><small>${t('deviceCount', { n: g.members.length })} · ${r ? t(r.status === 'running' ? 'running' : 'failed') : t('stopped')}</small></span><i class="dot ${r?.status === 'running' ? 'online' : ''}"></i></button>`;
    })
    .join('');
  $('groups')
    .querySelectorAll<HTMLButtonElement>('[data-group]')
    .forEach((b) => (b.onclick = () => void selectGroup(b.dataset.group!)));
  $('group-count').textContent = String(groups.length);
  $('group-entry').setAttribute('aria-label', `${t('groups')} ${groups.length}`);
  $('group-entry').classList.toggle('selected', !draft);
  $('config-path').textContent = `${t('configPath')}: ${snapshot.configPath}`;
  $('editor-header').hidden = !draft;
}
function renderAddressOptions() {
  if (!draft || !snapshot) return;
  const { group, mode } = draft;
  const id = adapterId(group, snapshot.interfaces);
  const adapters = new Map(snapshot.interfaces.map((i) => [i.id, i.name]));
  if (!adapters.has(id)) adapters.set(id, t('unavailableAddress'));
  $('adapter').innerHTML = [...adapters]
    .map(
      ([value, name]) =>
        `<option value="${esc(value)}">${esc(value === 'loopback' ? t('localOnly') : name)}</option>`,
    )
    .join('');
  $<HTMLSelectElement>('adapter').value = id;
  $<HTMLSelectElement>('network-mode').value = mode;
  const rows = snapshot.interfaces.filter((i) => i.id === id);
  const options = (family: 'ipv4' | 'ipv6', selected: string) => {
    const candidates = rows.filter((i) => i.family === family);
    const choices = candidates.map(
      (i) =>
        `<option value="${esc(i.address)}" ${i.available ? '' : 'disabled'}>${esc(i.address)}${i.reason ? ` · ${t(i.reason)}` : ''}</option>`,
    );
    if (!candidates.some((i) => i.address === selected))
      choices.unshift(
        `<option value="${esc(selected)}">${esc(selected || t('noUsableAddress'))}${selected ? ` · ${t('unavailableAddress')}` : ''}</option>`,
      );
    return choices.join('');
  };
  $('address-label').textContent = mode === 'ipv6' ? 'IPv6' : 'IPv4';
  $('address').innerHTML = options(mode === 'ipv6' ? 'ipv6' : 'ipv4', group.address);
  $<HTMLSelectElement>('address').value = group.address;
  $('ipv6-address-field').hidden = mode !== 'dual';
  $('ipv6-address').innerHTML = options('ipv6', group.ipv6Address || '');
  $<HTMLSelectElement>('ipv6-address').value = group.ipv6Address || '';
  const status = ['ipv4', 'ipv6']
    .map(
      (family) =>
        `${family === 'ipv4' ? 'IPv4' : 'IPv6'}: ${t(rows.some((i) => i.family === family && i.available) ? 'networkReady' : 'noUsableAddress')}`,
    )
    .join(' · ');
  $('network-status').textContent = snapshot.networkError
    ? errorText(snapshot.networkError)
    : status;
  $('network-status').classList.toggle(
    'source-warning',
    !endpointAvailable(group, snapshot.interfaces, mode),
  );
  $('link-local-hint').hidden = !endpointAddresses(group).some(isLinkLocal);
}
function changeNetwork(selection: NetworkSelection) {
  if (!draft) return;
  draft = selectNetwork(draft, snapshot.interfaces, selection);
  clearNotice();
  renderEditor();
}
function renderEditor() {
  $('welcome').hidden = !!draft;
  $('workspace').hidden = !draft;
  if (draft) {
    const { group } = draft;
    $<HTMLInputElement>('group-name').value = group.name;
    $<HTMLInputElement>('port').value = String(group.port);
    $<HTMLTextAreaElement>('sources').value = group.sources.join('\n');
    renderAddressOptions();
    renderDevices();
  }
  renderSide();
  renderState();
}
function renderDevices() {
  if (draft) renderDeviceList(discovery, draft.group.members, isGroupEditLocked() || busy);
}
function renderState() {
  if (activity.isOpen()) activity.render();
  $('source-warning').hidden = !draft || !hasNonLocalSources(draft.group.sources);
  if (!snapshot || !draft) return;
  const { group, mode, dirty } = draft;
  const r = runtime();
  const running = r?.status === 'running';
  const disabled = isGroupEditLocked();
  $('group-state').hidden = !r;
  $('group-state').textContent = r ? t(running ? 'running' : 'failed') : '';
  $('group-state').className = `badge ${running ? 'active' : ''}`;
  $('member-count').textContent = t('selectedCount', { n: group.members.length });
  for (const id of [
    'group-name',
    'port',
    'adapter',
    'network-mode',
    'address',
    'ipv6-address',
    'sources',
  ])
    $<HTMLInputElement>(id).disabled = disabled || busy;
  $('devices')
    .querySelectorAll<HTMLInputElement>('input')
    .forEach((e) => (e.disabled = disabled || busy));
  const networkAvailable =
    !snapshot.networkError && endpointAvailable(group, snapshot.interfaces, mode);
  $<HTMLButtonElement>('save').disabled = disabled || busy || !dirty || !networkAvailable;
  $<HTMLButtonElement>('toggle').disabled = busy || (!r && !networkAvailable);
  $('toggle').textContent = t(r ? 'stop' : dirty ? 'saveStart' : 'start');
  $('toggle').className = r ? 'stop-button' : 'primary';
  $<HTMLButtonElement>('delete-group').disabled = busy;
  $<HTMLButtonElement>('firewall-add').disabled =
    busy || (disabled && dirty) || !networkAvailable || isLoopback(group.address);
  $<HTMLButtonElement>('firewall-remove').disabled =
    busy || !snapshot.config.groups.some((g) => g.id === group.id);
  $('group-state').title = disabled ? t('editStopped') : '';
  const cmd = groupCommands(effectiveGroup(draft, snapshot.config));
  $('connection').innerHTML = `${endpointAddresses(group)
    .filter(Boolean)
    .map(
      (address) =>
        `<div class="endpoint"><span>${t(isLoopback(address) ? 'localOnly' : 'endpoint')}</span><strong>${esc(displayAddress(address))}<em>:${group.port}</em></strong><small>${t(running ? 'listening' : 'notListening')}</small></div>`,
    )
    .join(
      '',
    )}${dirty ? `<p class="draft-warning">${t('commandPreview')}</p>` : ''}${cmd.map((c, i) => `<div class="command"><span>${t(i % 2 === 0 ? 'listCommand' : 'shellCommand')}</span><code>${esc(c)}</code><button class="text-btn copy" data-command="${i}">${t('copy')}</button></div>`).join('')}`;
  $('connection')
    .querySelectorAll<HTMLButtonElement>('.copy')
    .forEach(
      (b) =>
        (b.onclick = () =>
          void action(async () => {
            await writeText(cmd[Number(b.dataset.command)]);
            notify(t('copied'));
          })),
    );
  const sessions = r?.sessions || [];
  $('session-count').textContent = String(sessions.length);
  $('sessions').innerHTML = sessions.length
    ? sessions
        .map(
          (s) =>
            `<div class="session"><i class="dot online"></i><div><code>${esc(s.peer)}</code><small>${esc(s.serial ?? t('negotiating'))} · ${new Date(s.since * 1000).toLocaleTimeString(language === 'zh' ? 'zh-CN' : 'en-US')}</small></div></div>`,
        )
        .join('')
    : `<div class="small-empty">${t(running ? 'noConnections' : 'startForConnections')}</div>`;
}
function applyLanguage() {
  translate();
  renderSide();
  renderState();
  renderDevices();
  renderAddressOptions();
  renderLocalDevices(discovery);
  about.render();
  help.render();
  activity.render();
  $('language-toggle').title = t('switchLanguage');
  $('language-toggle').setAttribute('aria-label', t('switchLanguage'));
  $('language-toggle').setAttribute('aria-pressed', String(language === 'en'));
  $('theme-toggle').innerHTML = theme === 'dark' ? icons.sun : icons.moon;
  $('theme-toggle').title = t(theme === 'dark' ? 'lightMode' : 'darkMode');
  $('theme-toggle').setAttribute('aria-label', t(theme === 'dark' ? 'lightMode' : 'darkMode'));
  $('theme-toggle').setAttribute('aria-pressed', String(theme === 'dark'));
  for (const [id, key] of [
    ['group-entry', 'groups'],
    ['new-bottom', 'newGroup'],
    ['settings', 'settings'],
    ['history-entry', 'logs'],
  ] as const) {
    $(id).title = t(key);
    if (id !== 'group-entry') $(id).setAttribute('aria-label', t(key));
  }
  $('groups').setAttribute('aria-label', t('groups'));
  $('about').title = t('about');
  $('about').setAttribute('aria-label', t('about'));
  $('help').title = `${t('help')} (F1)`;
  $('help').setAttribute('aria-label', `${t('help')} (F1)`);
  $('help-tabs').setAttribute('aria-label', t('help'));
  document.querySelectorAll<HTMLElement>('.close-button').forEach((b) => {
    b.title = t('close');
    b.setAttribute('aria-label', t('close'));
  });
}
async function mayDiscard() {
  return !draft?.dirty || (await confirmAction(t('discardTitle'), t('discardText')));
}
async function selectGroup(id: string) {
  if (busy || draft?.group.id === id || !(await mayDiscard())) return;
  const group = snapshot.config.groups.find((g) => g.id === id);
  if (!group) return;
  draft = editGroup(group);
  clearNotice();
  renderEditor();
}
async function newGroup() {
  if (busy || !snapshot || !(await mayDiscard())) return;
  const next = createGroup(snapshot.config, snapshot.interfaces, t('newName'), crypto.randomUUID());
  if (!next) {
    notify(t('noUsableAddress'), true);
    return;
  }
  draft = next;
  clearNotice();
  renderEditor();
  $('group-name').focus();
}
async function save() {
  if (!draft) return;
  const config = structuredClone(snapshot.config);
  const group = effectiveGroup(draft, config);
  const index = config.groups.findIndex((g) => g.id === group.id);
  if (index < 0) config.groups.push(group);
  else config.groups[index] = group;
  await invoke('save_config', { config });
  draft = editGroup(group);
  await refreshSnapshot();
  renderEditor();
}
function renderAdbWarning() {
  const visible = adbChecked && !discovery.connected;
  $('adb-warning').hidden = !visible;
  document.body.classList.toggle('has-adb-warning', visible);
}
async function refreshDevices() {
  if (refreshing || !snapshot) return;
  refreshing = true;
  const port = snapshot.config.upstreamPort;
  try {
    const list = await invoke<Device[]>('discover');
    if (snapshot.config.upstreamPort === port) {
      discovery = { devices: list, connected: true, error: '' };
    }
  } catch (e) {
    if (snapshot.config.upstreamPort === port) {
      discovery = { devices: [], connected: false, error: String(e) };
    }
  } finally {
    refreshing = false;
  }
  if (snapshot.config.upstreamPort !== port) {
    await refreshDevices();
    return;
  }
  adbChecked = true;
  renderDevices();
  renderLocalDevices(discovery);
  renderAdbWarning();
}
function openSettings() {
  if (!snapshot) return;
  dialog('local-devices-dialog').close();
  clearSettingsError();
  $<HTMLInputElement>('adb-path').value = snapshot.config.adbPath;
  $<HTMLInputElement>('upstream-port').value = String(snapshot.config.upstreamPort);
  dialog('settings-dialog').showModal();
}
$('new-bottom').onclick = () => void newGroup();
$('settings').onclick = openSettings;
$('adb-warning-settings').onclick = openSettings;
$('group-entry').onclick = () =>
  void action(async () => {
    if (!(await mayDiscard())) return;
    draft = null;
    renderEditor();
  });
$('close-settings').onclick = () => dialog('settings-dialog').close();
$('device-entry').onclick = () => {
  renderLocalDevices(discovery);
  dialog('local-devices-dialog').showModal();
};
$('close-devices').onclick = () => dialog('local-devices-dialog').close();
async function selectLanguage(next: Language) {
  const button = $<HTMLButtonElement>('language-toggle');
  button.disabled = true;
  let warning: 'chineseFontMissing' | 'chineseFontCheckFailed' | undefined;
  try {
    if (next === 'zh') {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        const supported = await Promise.race([
          invoke<boolean>('chinese_font_support', { text: chineseInterfaceText() }),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(Error('Font check timed out')), 5000);
          }),
        ]);
        if (!supported) warning = 'chineseFontMissing';
      } catch (error) {
        console.warn('Chinese font check failed', error);
        warning = 'chineseFontCheckFailed';
      } finally {
        clearTimeout(timeout);
      }
    }
    preferences({ language: warning ? 'en' : next });
    clearNotice();
    applyLanguage();
    if (warning) notify(t(warning), true);
  } finally {
    button.disabled = false;
  }
}
$('language-toggle').onclick = () =>
  void action(() => selectLanguage(language === 'zh' ? 'en' : 'zh'));
$('theme-toggle').onclick = () => {
  preferences({ theme: theme === 'light' ? 'dark' : 'light' });
  applyLanguage();
};
$('local-refresh').onclick = () =>
  void action(async () => {
    await refreshDevices();
    await refreshSnapshot();
    if (!discovery.connected) notify(errorText(discovery.error), true);
  });
$('group-name').oninput = () => {
  if (draft) {
    draft.group.name = $<HTMLInputElement>('group-name').value;
    markDirty();
  }
};
$('port').oninput = () => {
  if (draft) {
    draft.group.port = Number($<HTMLInputElement>('port').value);
    markDirty();
  }
};
$('sources').oninput = () => {
  if (!draft) return;
  draft = editSources(draft, $<HTMLTextAreaElement>('sources').value);
  markDirty();
};
$('adapter').onchange = () => changeNetwork({ adapter: $<HTMLSelectElement>('adapter').value });
$('network-mode').onchange = () =>
  changeNetwork({ mode: $<HTMLSelectElement>('network-mode').value as NetworkMode });
for (const field of ['address', 'ipv6-address'])
  $(field).onchange = () =>
    changeNetwork({
      field: field === 'address' ? 'address' : 'ipv6Address',
      address: $<HTMLSelectElement>(field).value,
    });
$('save').onclick = () =>
  void action(async () => {
    await save();
    notify(t('groupSaved'));
  });
$('toggle').onclick = () =>
  void action(async () => {
    if (!draft) return;
    if (runtime()) {
      await invoke('stop_group', { id: draft.group.id });
      notify(t('sharingStopped'));
    } else {
      if (draft.dirty) await save();
      await invoke('start_group', { id: draft.group.id });
      notify(t('sharingStarted'));
    }
    await refreshSnapshot();
    renderEditor();
  });
$('delete-group').onclick = async () => {
  if (
    !draft ||
    !(await confirmAction(
      t('deleteTitle'),
      t(snapshot.automaticFirewall ? 'deleteText' : 'deleteTextManual'),
    ))
  )
    return;
  void action(async () => {
    clearNotice();
    try {
      if (snapshot.config.groups.some((g) => g.id === draft!.group.id))
        await invoke('delete_group', { id: draft!.group.id });
    } catch (e) {
      await refreshSnapshot();
      renderEditor();
      throw e;
    }
    draft = null;
    await refreshSnapshot();
    if (snapshot.config.groups[0]) draft = editGroup(snapshot.config.groups[0]);
    renderEditor();
  });
};
for (const remove of [false, true])
  $(remove ? 'firewall-remove' : 'firewall-add').onclick = () =>
    void action(async () => {
      if (!draft) return;
      if (!remove && draft.dirty) await save();
      try {
        await invoke('firewall', { id: draft.group.id, remove });
        notify(t(remove ? 'ruleRemoved' : 'ruleAdded'));
      } finally {
        await refreshSnapshot();
        renderEditor();
      }
    });
$('settings-form').oninput = clearSettingsError;
async function saveSettings() {
  clearSettingsError();
  const config = structuredClone(snapshot.config);
  config.adbPath = $<HTMLInputElement>('adb-path').value.trim();
  config.upstreamPort = Number($<HTMLInputElement>('upstream-port').value);
  await invoke('save_config', { config });
  await refreshSnapshot();
}
$('settings-form').onsubmit = (e) => {
  e.preventDefault();
  void action(async () => {
    await saveSettings();
    dialog('settings-dialog').close();
    await refreshDevices();
    notify(t('settingsSaved'));
  });
};
$('start-adb').onclick = () =>
  void action(async () => {
    await saveSettings();
    await invoke('start_adb');
    await refreshDevices();
    dialog('settings-dialog').close();
    notify(t('adbStarted'));
  });
new ResizeObserver(() =>
  document.documentElement.style.setProperty(
    '--adb-warning-height',
    `${$('adb-warning').getBoundingClientRect().height}px`,
  ),
).observe($('adb-warning'));
dialog('shutdown-dialog').oncancel = (e) => e.preventDefault();
$('shutdown-back').onclick = () => dialog('shutdown-dialog').close();
$('shutdown-retry').onclick = () =>
  void invoke('request_exit').catch((e) => notify(errorText(e), true));
async function boot() {
  try {
    await selectLanguage(language);
  } catch (error) {
    applyLanguage();
    notify(errorText(error), true);
  } finally {
    $('app').hidden = false;
  }
  try {
    await listen<{ error: string | null }>('shutdown-state', async ({ payload }) => {
      for (const id of [
        'settings-dialog',
        'confirm-dialog',
        'local-devices-dialog',
        'about-dialog',
        'help-dialog',
        'history-dialog',
      ])
        dialog(id).close();
      $('shutdown-title').textContent = t(payload.error ? 'exitFailed' : 'exiting');
      $('shutdown-text').textContent = payload.error
        ? `${t('exitError')} ${errorText(payload.error)}`
        : t(snapshot?.automaticFirewall ? 'exitPending' : 'exitPendingManual');
      $('shutdown-actions').hidden = !payload.error;
      if (!dialog('shutdown-dialog').open) dialog('shutdown-dialog').showModal();
      if (payload.error) {
        await refreshSnapshot();
        renderEditor();
      }
    });
    await refreshSnapshot();
    if (snapshot.configError)
      notify(
        `${t('configFailed')}: ${errorText(snapshot.configError)} (${snapshot.configPath})`,
        true,
      );
    if (snapshot.config.groups[0]) draft = editGroup(snapshot.config.groups[0]);
    renderEditor();
    await refreshDevices();
  } catch (e) {
    notify(`${t('initializingFailed')}: ${errorText(e)}`, true);
  }
  setInterval(() => {
    if (!busy) void refreshSnapshot().catch((e) => notify(errorText(e), true));
  }, 2000);
  setInterval(() => {
    if (!busy) void refreshDevices();
  }, 4000);
}
void boot();
