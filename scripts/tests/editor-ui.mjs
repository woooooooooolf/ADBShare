import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import net from 'node:net';
import { pack, Reader } from './fixture.mjs';
import { runCommand } from './support.mjs';

const idle = (page) => expect(page.locator('body')).not.toHaveClass(/busy/);

export async function checkDeviceEditing(page, lab, file, port) {
  const pixel = page.locator('[data-serial="SIM-PIXEL"]');
  const group = async () => JSON.parse(await readFile(file, 'utf8')).groups[0];
  const toggleDevice = async (serial) => {
    await page.locator('#history-entry').click();
    await page.locator('[data-history-group]').click();
    await page.locator(`[data-device-toggle="${serial}"]`).click();
    await idle(page);
    await page.locator('#close-history').click();
  };
  const save = async () => {
    await page.locator('#save').click();
    await idle(page);
    await expect(page.locator('#save')).toBeDisabled();
  };

  // Wait for a real inventory poll without taking focus away from the keyboard user.
  const tablet = lab.state.inventory.find((d) => d.serial === 'SIM-TABLET');
  const originalName = tablet.model;
  await pixel.focus();
  tablet.model = 'Renamed_tablet';
  await expect(page.locator('#devices')).toContainText(tablet.model, { timeout: 12000 });
  await expect(pixel).toBeFocused();
  tablet.model = originalName;

  await toggleDevice('SIM-PIXEL');
  await expect(page.locator('#connection code').last()).not.toContainText('SIM-PIXEL');
  await pixel.uncheck();
  await pixel.check();
  await save();
  assert.deepEqual((await group()).disabledMembers, ['SIM-PIXEL']);
  await page.locator('#toggle').click();
  await expect(page.locator('#group-state')).toContainText('共享中');
  const client = net.connect({ host: '127.0.0.1', port });
  try {
    const reader = new Reader(client);
    await once(client, 'connect');
    client.write(pack('host:devices-l'));
    assert.equal((await reader.bytes(4)).toString(), 'OKAY');
    const devices = await reader.frame();
    assert.match(devices, /emulator-5554/);
    assert.doesNotMatch(devices, /SIM-PIXEL/);
  } finally {
    client.destroy();
  }
  await page.locator('#toggle').click();
  await expect(pixel).toBeEnabled();

  // Activity edits the saved group immediately while the editor still has a draft.
  await pixel.uncheck();
  await toggleDevice('SIM-TABLET');
  await save();
  const saved = await group();
  assert(!saved.members.includes('SIM-PIXEL'));
  assert.deepEqual(saved.disabledMembers, ['SIM-TABLET']);
  await toggleDevice('SIM-TABLET');
  await pixel.check();
  await save();
  assert.deepEqual((await group()).disabledMembers ?? [], []);
  console.log(
    'PASS device focus, command preview, saved disabled membership and concurrent draft edits',
  );
}

export async function checkSettingsError(page, otherPort) {
  await page.locator('#settings').click();
  await page.locator('#upstream-port').fill(String(otherPort));
  await page.locator('#settings-form button[type="submit"]').click();
  const error = page.locator('#settings-dialog #settings-feedback');
  await expect(error).toBeVisible();
  await expect(error).toContainText('请先停止全部共享');
  await expect(page.locator('#upstream-port')).toHaveValue(String(otherPort));
  await page.locator('#close-settings').click();
  await page.locator('#settings').click();
  await expect(error).toBeHidden();
  await page.locator('#close-settings').click();
  console.log('PASS settings conflict shows inside the dialog and clears on reopen');
}

export function closeTestWindow(pid) {
  return runCommand('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `(Get-Process -Id ${pid}).CloseMainWindow() | Out-Null`,
  ]);
}

export async function checkInterruptedConfirmation(page, ledger, pid) {
  const name = page.locator('#group-name');
  const saved = await name.inputValue();
  await name.fill('保留本次草稿');
  await page.locator('#group-entry').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(name).toBeEnabled();
  await expect(name).toHaveValue('保留本次草稿');
  await page.locator('#group-entry').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await writeFile(ledger, 'broken');
  await closeTestWindow(pid);
  await expect(page.locator('#shutdown-back')).toBeVisible();
  await page.locator('#shutdown-back').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await idle(page);
  await expect(name).toBeEnabled();
  await expect(name).toHaveValue('保留本次草稿');
  await writeFile(ledger, '[]');
  await name.fill(saved);
  await page.locator('#save').click();
  await idle(page);
  await expect(page.locator('#save')).toBeDisabled();
  console.log('PASS interrupted discard prompt resolves after cleanup failure and keeps the draft');
}
