/**
 * @module dialog
 *
 * Lightweight in-app modal dialog used in place of the browser's native
 * `alert()` / `confirm()`. The native dialogs are unstyled, blocking, and
 * jarring against the rest of the UI; these match the look of the existing
 * bug-report and feature-request modals.
 */

/** One dialog action button; `value` is what the dialog resolves to. */
interface DialogButton<T> {
  readonly label: string;
  readonly value: T;
  readonly className?: string;
}

/** The pieces of a modal created by {@link openModal}. */
export interface ModalHandle {
  /** The `app-dialog-box` element to fill with the modal's content. */
  readonly box: HTMLElement;
  /** Remove the modal and its keyboard listener. */
  readonly close: () => void;
}

/**
 * Create the shared modal scaffolding: an `app-dialog` element holding an
 * `app-dialog-backdrop` and an `app-dialog-box` (plus `boxClass`, if given),
 * appended to the document body. Each entry of `keys` becomes a
 * capture-phase keydown handler for that key (default prevented,
 * propagation stopped). A backdrop click runs the `Escape` handler, or just
 * closes the modal when there is none.
 */
export function openModal(
  keys: Partial<Record<'Enter' | 'Escape', () => void>> = {},
  boxClass?: string,
): ModalHandle {
  const modal = document.createElement('div');
  modal.className = 'app-dialog';
  const backdrop = document.createElement('div');
  backdrop.className = 'app-dialog-backdrop';
  modal.appendChild(backdrop);
  const box = document.createElement('div');
  box.className = boxClass ? `app-dialog-box ${boxClass}` : 'app-dialog-box';
  modal.appendChild(box);

  const onKey = (e: KeyboardEvent) => {
    const handler = e.key === 'Enter' || e.key === 'Escape' ? keys[e.key] : undefined;
    if (!handler) return;
    e.preventDefault();
    e.stopPropagation();
    handler();
  };
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    modal.remove();
  };

  document.body.appendChild(modal);
  backdrop.addEventListener('click', keys.Escape ?? close);
  document.addEventListener('keydown', onKey, true);
  return { box, close };
}

/**
 * Build and show a modal dialog with a message and action buttons.
 * Resolves with the clicked button's value; Enter and Escape resolve with
 * `keys.enter` / `keys.escape` (backdrop click counts as Escape). The
 * button matching `keys.enter` receives initial focus.
 */
export function showDialog<T>(
  message: string,
  buttons: ReadonlyArray<DialogButton<T>>,
  keys: { enter: T; escape: T },
): Promise<T> {
  return new Promise<T>((resolve) => {
    const finish = (result: T) => {
      close();
      resolve(result);
    };
    const { box, close } = openModal({
      Enter: () => finish(keys.enter),
      Escape: () => finish(keys.escape),
    });

    const msg = document.createElement('p');
    msg.className = 'app-dialog-message';
    msg.textContent = message;
    box.appendChild(msg);

    const actions = document.createElement('div');
    actions.className = 'app-dialog-actions';
    let focusBtn: HTMLButtonElement | undefined;
    for (const button of buttons) {
      const btn = document.createElement('button');
      if (button.className) btn.className = button.className;
      btn.textContent = button.label;
      btn.addEventListener('click', () => finish(button.value));
      actions.appendChild(btn);
      if (button.value === keys.enter) focusBtn = btn;
    }
    box.appendChild(actions);

    focusBtn?.focus();
  });
}

/**
 * Show a modal alert with an OK button. Returns a promise that resolves
 * when the user dismisses the dialog (OK button, Enter, or Escape).
 */
export function showAlert(message: string): Promise<void> {
  return showDialog<void>(
    message,
    [{ label: 'OK', value: undefined }],
    { enter: undefined, escape: undefined },
  );
}

/** Optional button label overrides for {@link showConfirm}. */
export interface ConfirmOptions {
  readonly okLabel?: string;
  readonly cancelLabel?: string;
  /**
   * For actions that are hard or impossible to undo (e.g. conceding a
   * game): Cancel gets initial focus instead of OK, and Enter cancels
   * instead of confirming. Without this, a stray Enter keypress — the same
   * key players habitually use to advance through the game — silently
   * confirms the destructive action instead of dismissing the dialog. See
   * bug report 974d2bb0d9d0fa9a: a concede fired 98ms after the player's
   * last unrelated action, far too fast to be a deliberate click-through of
   * this dialog. Escape always cancels either way.
   */
  readonly destructive?: boolean;
}

/**
 * Show a modal confirmation dialog with OK and Cancel buttons. Resolves
 * to `true` if the user confirms, `false` if they cancel (Cancel button,
 * backdrop click, or Escape). Enter confirms, unless `options.destructive`
 * is set, in which case Enter cancels (see {@link ConfirmOptions.destructive}).
 */
export function showConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  const enterValue = !options.destructive;
  return showDialog(
    message,
    [
      { label: options.cancelLabel ?? 'Cancel', value: false, className: 'app-dialog-btn-cancel' },
      { label: options.okLabel ?? 'OK', value: true },
    ],
    { enter: enterValue, escape: false },
  );
}
