export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function settled(): Promise<void> {
  for (let tick = 0; tick < 10; tick++) await flush();
}

export const painted = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
