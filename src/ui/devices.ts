import type { Device } from '../types';
import { errorText, stateLabel, t } from '../i18n';
import { icons } from '../icons';
import { $, esc } from './dom';

export type Discovery = {
  devices: Device[];
  connected: boolean;
  error: string;
};

function emptyDevices({ connected, error }: Discovery, settings = false) {
  const message = connected ? t('connectDevice') : errorText(error || t('noUpstream'));
  const button = settings
    ? `<button id="empty-settings" class="text-btn">${t('openSettings')}</button>`
    : '';
  return `<div class="empty"><strong>${t(connected ? 'noDevices' : 'adbOffline')}</strong><p>${esc(message)}</p>${button}</div>`;
}

export function renderLocalDevices(status: Discovery) {
  const { devices, connected } = status;

  $('adb-status').textContent = t('localDevices');
  $('device-count').textContent = String(devices.length);
  $('device-entry').setAttribute('aria-label', `${t('localDevices')} ${devices.length}`);
  $('device-entry').title = connected ? t('localDevices') : t('adbOffline');
  $('device-entry').classList.toggle('adb-offline', !connected);
  $('local-count').textContent = String(devices.length);
  $('local-device-list').innerHTML = devices.length
    ? `<table><thead><tr><th>${t('model')}</th><th>${t('serial')}</th><th>${t('state')}</th><th>${t('transport')}</th></tr></thead><tbody>${devices.map((d) => `<tr><td>${esc(d.model || '—')}</td><td><code>${esc(d.serial)}</code></td><td><span class="device-state ${d.state === 'device' ? 'ready' : ''}">${esc(stateLabel(d.state))}</span></td><td>${t(d.kind === 'usb' ? 'usb' : 'localTransport')}</td></tr>`).join('')}</tbody></table>`
    : emptyDevices(status);
}

function createRow(serial: string, onSelect: (serial: string, selected: boolean) => void) {
  const label = document.createElement('label');
  label.className = 'device-row';
  label.innerHTML = `<input type="checkbox"><span class="device-icon">${icons.devices}</span><span class="device-name"><strong></strong><code></code></span><span class="device-state"></span>`;
  const checkbox = label.querySelector('input')!;
  checkbox.dataset.serial = serial;
  checkbox.onchange = () => onSelect(serial, checkbox.checked);
  label.querySelector('code')!.textContent = serial;
  const model = label.querySelector('strong')!;
  const state = label.querySelector('.device-state')!;
  return { label, checkbox, model, state };
}

export function createDeviceList(
  onSelect: (serial: string, selected: boolean) => void,
  openSettings: () => void,
) {
  const container = $('devices');
  let rows = new Map<string, ReturnType<typeof createRow>>();
  let empty = '';
  return function render(status: Discovery, members: readonly string[], locked: boolean) {
    const selected = new Set(members);
    const missing = new Set(members);
    for (const device of status.devices) missing.delete(device.serial);
    const devices = [
      ...status.devices,
      ...Array.from(missing, (serial) => ({ serial, state: 'absent', model: '' })),
    ];
    if (!devices.length) {
      rows.clear();
      const message = emptyDevices(status, true);
      if (message !== empty) {
        empty = message;
        container.innerHTML = message;
        $('empty-settings').onclick = openSettings;
      }
      return;
    }
    empty = '';
    // Retain checkbox nodes across polls, including model and state changes.
    const focused = document.activeElement;
    const previous = rows;
    rows = new Map();
    devices.forEach((device, index) => {
      const { serial } = device;
      const row = previous.get(serial) ?? createRow(serial, onSelect);
      previous.delete(serial);
      rows.set(serial, row);
      row.checkbox.checked = selected.has(serial);
      row.checkbox.disabled = locked;
      const model = device.model || (device.state === 'absent' ? t('assigned') : serial);
      if (row.model.textContent !== model) row.model.textContent = model;
      const state = stateLabel(device.state);
      if (row.state.textContent !== state) row.state.textContent = state;
      row.state.classList.toggle('ready', device.state === 'device');
      const current = container.children.item(index);
      if (current !== row.label) container.insertBefore(row.label, current);
    });
    while (container.children.length > devices.length) container.lastElementChild!.remove();
    if (
      focused instanceof HTMLInputElement &&
      container.contains(focused) &&
      document.activeElement !== focused
    )
      focused.focus({ preventScroll: true });
  };
}
