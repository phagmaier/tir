const readNoSelectionBackAsHappyDomSetsItStepByStep = (event: Event) =>
  event.stopImmediatePropagation();

export function readNoSelectionBack(): () => void {
  document.addEventListener("selectionchange", readNoSelectionBackAsHappyDomSetsItStepByStep, true);
  return () =>
    document.removeEventListener(
      "selectionchange",
      readNoSelectionBackAsHappyDomSetsItStepByStep,
      true,
    );
}
