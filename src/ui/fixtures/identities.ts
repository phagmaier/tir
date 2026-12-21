import { vi } from "vitest";

export function drawIdentities(next: () => string): void {
  const draw = (bytes: Uint8Array) => {
    if (bytes.length !== 16) throw new Error(`Expected a draw of 16 bytes, not ${bytes.length}.`);
    const identity = next();
    for (let at = 0; at < bytes.length; at++) {
      bytes[at] = Number.parseInt(identity.slice(at * 2, at * 2 + 2), 16);
    }
    return bytes;
  };
  vi.spyOn(crypto, "getRandomValues").mockImplementation(draw as Crypto["getRandomValues"]);
}
