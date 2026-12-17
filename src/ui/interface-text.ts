import type { InterfaceText } from "../core/settings.ts";

interface InterfaceTextSize {
  readonly twoRowsUpTo: number;
  readonly statusLabelHiddenUpTo: number;
  readonly tightSecondRowUpTo: number;
  readonly suggestionsShortBelow: number;
}

const SIZES: Readonly<Record<InterfaceText, InterfaceTextSize>> = {
  standard: {
    twoRowsUpTo: 586,
    statusLabelHiddenUpTo: 520,
    tightSecondRowUpTo: 0,
    suggestionsShortBelow: 130,
  },
  large: {
    twoRowsUpTo: 629,
    statusLabelHiddenUpTo: 540,
    tightSecondRowUpTo: 399,
    suggestionsShortBelow: 137,
  },
  larger: {
    twoRowsUpTo: 660,
    statusLabelHiddenUpTo: 559,
    tightSecondRowUpTo: 419,
    suggestionsShortBelow: 144,
  },
};

export const INTERFACE_TEXTS: readonly InterfaceText[] = ["standard", "large", "larger"];

export function showInterfaceText(size: InterfaceText): void {
  const { dataset } = document.documentElement;
  if (size === "standard") delete dataset.interfaceText;
  else dataset.interfaceText = size;
}

export function shownInterfaceText(): InterfaceTextSize {
  const size = document.documentElement.dataset.interfaceText;
  return size === "large" || size === "larger" ? SIZES[size] : SIZES.standard;
}
