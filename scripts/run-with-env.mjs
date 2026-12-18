import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const sepIndex = args.indexOf("--");

if (sepIndex === -1 || sepIndex === args.length - 1) {
  console.error(
    "Usage: node scripts/run-with-env.mjs KEY=VAL [...] -- <command> [args...]",
  );
  process.exit(1);
}

const envOverrides = {};
for (const pair of args.slice(0, sepIndex)) {
  const eqIndex = pair.indexOf("=");
  if (eqIndex === -1) {
    console.error(`Invalid env assignment: ${pair}`);
    process.exit(1);
  }
  const key = pair.slice(0, eqIndex);
  const val = pair.slice(eqIndex + 1);
  envOverrides[key] = val;
}

const [command, ...commandArgs] = args.slice(sepIndex + 1);
const result = spawnSync(command, commandArgs, {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: {
    ...process.env,
    ...envOverrides,
  },
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
