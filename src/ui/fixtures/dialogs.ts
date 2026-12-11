const FOCUSABLE =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, [href], [tabindex]";

export function focusDialogsAsWebKitDoes(): void {
  const { showModal, close } = HTMLDialogElement.prototype;
  const focusedBefore = new WeakMap<HTMLDialogElement, Element | null>();
  HTMLDialogElement.prototype.showModal = function showModalTakingFocus(this: HTMLDialogElement) {
    focusedBefore.set(this, document.activeElement);
    showModal.call(this);
    this.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  };
  HTMLDialogElement.prototype.close = function closeGivingFocusBack(
    this: HTMLDialogElement,
    returnValue?: string,
  ) {
    const before = focusedBefore.get(this);
    focusedBefore.delete(this);
    if (this.open && before instanceof HTMLElement && before.isConnected) before.focus();
    close.call(this, returnValue);
  };
}
