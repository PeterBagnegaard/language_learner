#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function processes() {
  return execFileSync('ps', ['-axo', 'pid=,ppid=,command='], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .map((line) => {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
      return match
        ? { pid: Number(match[1]), parent: Number(match[2]), command: match[3] }
        : null;
    })
    .filter(Boolean);
}
function inProject(pid) {
  try {
    const output = execFileSync(
      'lsof',
      ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return output
      .split('\n')
      .some((line) => line === `n${root}` || line.startsWith(`n${root}/`));
  } catch {
    return false;
  }
}
function developmentCommand(command) {
  return (
    /(?:^|\/|\s)(?:pnpm)(?:\s+run)?\s+dev(?::(?:platform|worker|all))?(?:\s|$)/.test(
      command,
    ) ||
    /(?:turbo(?:-darwin-arm64)?(?:\/bin\/turbo)?|turbo)\s+run\s+dev(?:\s|$)/.test(
      command,
    ) ||
    /tsx\/dist\/cli\.mjs\s+watch\s+src\/main\.ts/.test(command) ||
    /next\/dist\/bin\/next\s+dev/.test(command) ||
    /^next-server\s/.test(command)
  );
}
function ownedProcesses() {
  const all = processes();
  const selected = new Set(
    all
      .filter((p) => developmentCommand(p.command) && inProject(p.pid))
      .map((p) => p.pid),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of all)
      if (selected.has(p.parent) && !selected.has(p.pid)) {
        selected.add(p.pid);
        changed = true;
      }
  }
  return all.filter((p) => selected.has(p.pid));
}
const mode = process.argv[2];
if (!['check', 'stop'].includes(mode))
  throw new Error('Usage: node scripts/local-processes.mjs check|stop');
const targets = ownedProcesses();
if (mode === 'check') {
  if (targets.length) {
    console.error(
      'Development processes from this project are already running:',
    );
    for (const p of targets) console.error(`  PID ${p.pid}: ${p.command}`);
    console.error(
      '\nUse ./scripts/start-local.sh --restart to replace them, or ./scripts/stop-local.sh to stop them.',
    );
    process.exitCode = 1;
  }
} else if (targets.length) {
  console.log(
    `Stopping ${targets.length} project development processes (PostgreSQL and MinIO stay running)...`,
  );
  // Compare commands again before each signal, so a recycled PID is not targeted.
  const remaining = () => {
    const now = processes();
    return targets.filter((p) =>
      now.some((n) => n.pid === p.pid && n.command === p.command),
    );
  };
  const signal = (items, name) => {
    for (const p of items) {
      try {
        process.kill(p.pid, name);
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  };
  signal(remaining(), 'SIGTERM');
  const deadline = Date.now() + 10_000;
  while (remaining().length && Date.now() < deadline) await delay(250);
  const stuck = remaining();
  if (stuck.length) {
    console.log(`Force-stopping ${stuck.length} unresponsive processes...`);
    signal(stuck, 'SIGKILL');
  }
  for (let i = 0; i < 20 && remaining().length; i++) await delay(100);
  if (remaining().length || ownedProcesses().length)
    throw new Error(
      'Some project processes are still running; retry the stop command.',
    );
} else console.log('No project development processes are running.');
