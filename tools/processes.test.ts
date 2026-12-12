import { spawn } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, connect, createServer } from "node:net";
import { afterEach, expect, test } from "vitest";
import { loopbackListener, processesWith, trialProcesses } from "./processes.ts";

const TRIAL = `/nowhere/tir-trial-${process.pid}`;
const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

async function waitingProcess(env: Record<string, string>): Promise<number> {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { env });
  stops.push(() => child.kill());
  await once(child, "spawn");
  if (child.pid === undefined) throw new Error("The waiting process has no ID.");
  return child.pid;
}

test("finds the processes started with an environment entry, whole", async () => {
  const started = await waitingProcess({ TIR_TEST_ENTRY: TRIAL });
  await waitingProcess({ TIR_TEST_ENTRY: `${TRIAL}-other` });
  expect(processesWith(`TIR_TEST_ENTRY=${TRIAL}`)).toEqual([started]);
});

test("a trial's processes are those started with its folder as the settings folder", async () => {
  const started = await waitingProcess({ TIR_CONFIG_DIR: TRIAL });
  await waitingProcess({ XDG_DATA_HOME: TRIAL });
  expect(trialProcesses(TRIAL)).toEqual([started]);
});

async function listenOn(host: string) {
  const server = createServer();
  stops.push(() => server.close());
  server.listen(0, host);
  await once(server, "listening");
  return { server, port: (server.address() as AddressInfo).port };
}

test("finds the process listening on a loopback port", async () => {
  const { port } = await listenOn("127.0.0.1");
  expect(loopbackListener(port)).toBe(process.pid);
});

test("a listener on every address is not a loopback listener", async () => {
  const { port } = await listenOn("0.0.0.0");
  expect(loopbackListener(port)).toBeUndefined();
});

test("a connection left open once its server stops listening is not a listener", async () => {
  const { server, port } = await listenOn("127.0.0.1");
  const accepted = once(server, "connection");
  const client = connect(port, "127.0.0.1");
  stops.push(() => client.destroy());
  await accepted;
  expect(loopbackListener(port)).toBe(process.pid);
  server.close();
  expect(loopbackListener(port)).toBeUndefined();
});
