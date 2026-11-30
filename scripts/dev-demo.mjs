import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const extraArgs = process.argv.includes("--reset") ? ["--reset"] : [];

const seedResult = spawnSync(
  process.execPath,
  ["scripts/seed-demo.mjs", ...extraArgs],
  {
    stdio: "inherit",
    env: process.env,
  },
);

if (seedResult.status !== 0) {
  process.exit(seedResult.status ?? 1);
}

console.log("");
console.log("============================================================");
console.log("  LedgerSplit Demo Mode");
console.log("  Demo User : Jordan Doe (demo@ledgersplit.test)");
console.log("  One-Click : http://localhost:3000/api/dev/demo-login");
console.log("  Reset Data: npm run seed:demo -- --reset");
console.log("============================================================");
console.log("");

const devChild = spawn(process.execPath, [path.resolve(process.cwd(), "node_modules/next/dist/bin/next"), "dev"], {
  stdio: "inherit",
  env: {
    ...process.env,
    LEDGERSPLIT_DEMO_MODE: "true",
  },
});

function forwardSignal(signal) {
  if (!devChild.killed) {
    devChild.kill(signal);
  }
}

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

devChild.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
