import { rmSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEFAULT_SERVICE = "@cmumaps/personal";

function runCapture(cmd: string[], cwd?: string): string {
  const result = Bun.spawnSync(cmd, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });

  if (result.exitCode !== 0) {
    const stderr = result.stderr.toString().trim();
    throw new Error(`Command failed (${cmd.join(" ")}): ${stderr || `exit ${result.exitCode}`}`);
  }

  return result.stdout.toString().trim();
}

function runInherited(cmd: string[], cwd?: string): void {
  const result = Bun.spawnSync(cmd, {
    cwd,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });

  if (result.exitCode !== 0) {
    throw new Error(`Command failed (${cmd.join(" ")}): exit ${result.exitCode}`);
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
}

async function main(): Promise<void> {
  const projectId = requireEnv("RAILWAY_25LIVE_PROJECT");
  const environmentId = requireEnv("RAILWAY_25LIVE_ENVIRONMENT");
  const service = process.env["RAILWAY_25LIVE_SERVICE"] || DEFAULT_SERVICE;

  const repoRoot = runCapture(["git", "rev-parse", "--show-toplevel"]);
  const sha = runCapture(["git", "rev-parse", "HEAD"], repoRoot);
  const subject = runCapture(["git", "log", "-1", "--pretty=%s", "HEAD"], repoRoot);

  console.log(`Deploying ${service} at HEAD ${sha}: ${subject}`);

  const dirtyStatus = runCapture(["git", "status", "--porcelain"], repoRoot);
  if (dirtyStatus.length > 0) {
    console.warn(
      "Warning: working tree has uncommitted changes. Only committed HEAD will be uploaded.",
    );
  }

  const worktreeDir = await mkdtemp(join(tmpdir(), "cmumaps-personal-deploy-"));
  let removed = false;
  const removeWorktree = () => {
    if (removed) return;
    removed = true;
    Bun.spawnSync(["git", "worktree", "remove", "--force", worktreeDir], {
      cwd: repoRoot,
      stdout: "pipe",
      stderr: "pipe",
    });
    Bun.spawnSync(["git", "worktree", "prune"], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
    rmSync(worktreeDir, { recursive: true, force: true });
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      removeWorktree();
      process.exit(1);
    });
  }
  const railwayFlags = [
    "--project",
    projectId,
    "--environment",
    environmentId,
    "--service",
    service,
  ];

  try {
    runInherited(["git", "worktree", "add", "--detach", worktreeDir, sha], repoRoot);

    const dockerignore = await readFile(
      join(worktreeDir, "apps/dataflow/src/scrapers/personal/Dockerfile.dockerignore"),
      "utf8",
    );
    await writeFile(
      join(worktreeDir, ".railwayignore"),
      `${dockerignore.trimEnd()}\n!apps/dataflow/src/scrapers/personal/Dockerfile\n!apps/dataflow/src/scrapers/personal/Dockerfile.dockerignore\n`,
    );

    runInherited(["railway", "up", "--ci", ...railwayFlags], worktreeDir);
    runInherited(["railway", "cron", "run", "--yes", ...railwayFlags], worktreeDir);

    console.log("");
    console.log(`${service} cron run triggered.`);
    console.log("Watch Railway logs for 'Detected Duo' and approve the push if prompted:");
    console.log(`  railway logs ${railwayFlags.join(" ")}`);
  } finally {
    removeWorktree();
  }
}

await main();
