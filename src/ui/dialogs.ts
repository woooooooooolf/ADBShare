import { $, dialog } from './dom';

export function confirmAction(title: string, text: string): Promise<boolean> {
  const modal = dialog('confirm-dialog');
  if (modal.open) return Promise.resolve(false);
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  // Esc, backdrop dismissal and shutdown all close without a form result.
  modal.returnValue = '';
  modal.showModal();
  return new Promise((resolve) => {
    modal.addEventListener('close', () => resolve(modal.returnValue === 'confirm'), { once: true });
  });
}

export function initializeDialogs() {
  for (const [modal, button] of [
    ['settings-dialog', 'settings'],
    ['local-devices-dialog', 'device-entry'],
    ['about-dialog', 'about'],
    ['help-dialog', 'help'],
    ['history-dialog', 'history-entry'],
  ]) {
    dialog(modal).addEventListener('close', () => $(button).setAttribute('aria-expanded', 'false'));
    dialog(modal).addEventListener('toggle', () =>
      $(button).setAttribute('aria-expanded', String(dialog(modal).open)),
    );
  }
  document.querySelectorAll<HTMLDialogElement>('dialog').forEach((modal) => {
    let pressedOutside = false;
    const outside = (e: MouseEvent) => {
      const r = modal.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    modal.addEventListener('pointerdown', (e) => {
      pressedOutside = e.button === 0 && e.target === modal && outside(e);
    });
    modal.addEventListener('pointercancel', () => {
      pressedOutside = false;
    });
    modal.addEventListener('close', () => {
      pressedOutside = false;
    });
    modal.addEventListener('click', (e) => {
      const dismiss = pressedOutside && e.target === modal && outside(e);
      pressedOutside = false;
      if (
        dismiss &&
        modal.open &&
        modal.dispatchEvent(new Event('cancel', { cancelable: true })) &&
        modal.open
      )
        modal.close();
    });
  });
}
