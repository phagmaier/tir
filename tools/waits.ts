export function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

export async function waitFor(
  description: string,
  holds: () => boolean | Promise<boolean>,
  ms: number,
  every = 50,
): Promise<void> {
  const deadline = Date.now() + ms;
  do {
    if (await holds()) return;
    await sleep(every);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}.`);
}
