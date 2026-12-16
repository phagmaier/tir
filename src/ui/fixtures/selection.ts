const readNoSelectionBackAsHappyDomSetsItStepByStep = (event: Event) =>
  event.stopImmediatePropagation();

export function focusableOnlyWithATabIndexAsInWebKit(element: HTMLElement): void {
  const focus = element.focus.bind(element);
  element.focus = (options) => {
    if (element.hasAttribute("tabindex")) focus(options);
  };
}

export function readNoSelectionBack(): () => void {
  document.addEventListener("selectionchange", readNoSelectionBackAsHappyDomSetsItStepByStep, true);
  return () =>
    document.removeEventListener(
      "selectionchange",
      readNoSelectionBackAsHappyDomSetsItStepByStep,
      true,
    );
}
