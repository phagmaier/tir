import { readdirSync, readFileSync, readlinkSync } from "node:fs";

const LOOPBACK = "0100007F";
const LISTENING = "0A";

function everyProcess(): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .map(Number);
}

function environmentUnlessGoneOrForeign(pid: number): string[] {
  try {
    return readFileSync(`/proc/${pid}/environ`, "utf8").split("\0");
  } catch {
    return [];
  }
}

export function processesWith(entry: string): number[] {
  return everyProcess().filter((pid) => environmentUnlessGoneOrForeign(pid).includes(entry));
}

export function trialProcesses(trial: string): number[] {
  return processesWith(`TIR_CONFIG_DIR=${trial}`);
}

export function dumpingCore(pid: number): boolean {
  try {
    return /^CoreDumping:\s*1$/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return false;
  }
}

function loopbackListenerInodes(port: number): string[] {
  const [, ...sockets] = readFileSync("/proc/self/net/tcp", "utf8").trim().split("\n");
  return sockets.flatMap((socket) => {
    const [, local = "", , state, , , , , , inode = ""] = socket.trim().split(/\s+/);
    const [address, hexPort = ""] = local.split(":");
    const listens =
      address === LOOPBACK && Number.parseInt(hexPort, 16) === port && state === LISTENING;
    return listens ? [inode] : [];
  });
}

function descriptorsUnlessGoneOrForeign(pid: number): string[] {
  try {
    return readdirSync(`/proc/${pid}/fd`).map((descriptor) => `/proc/${pid}/fd/${descriptor}`);
  } catch {
    return [];
  }
}

function targetUnlessClosed(descriptor: string): string | undefined {
  try {
    return readlinkSync(descriptor);
  } catch {
    return undefined;
  }
}

export function loopbackListener(port: number): number | undefined {
  const [inode, ...others] = loopbackListenerInodes(port);
  if (inode === undefined || others.length > 0) return undefined;
  const socket = `socket:[${inode}]`;
  return everyProcess().find((pid) =>
    descriptorsUnlessGoneOrForeign(pid).some(
      (descriptor) => targetUnlessClosed(descriptor) === socket,
    ),
  );
}
