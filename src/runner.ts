import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { run } from "./exec.js";
import { loadCommands, getProject } from "./config.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUDIT_DIR = resolve(__dirname, "..", "audit");
const LOG_DIR = resolve(AUDIT_DIR, "logs");

function ensureDirs() {
  mkdirSync(LOG_DIR, { recursive: true });
}

export interface RunOutcome {
  commandId: string;
  argv: string[];
  cwd: string;
  code: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  logFile: string;
  passed: boolean;
}

/**
 * Level 2 (sandbox_run). Runs an ALLOWLISTED command by id in a given
 * directory (normally a Rosey worktree). The command text comes entirely from
 * commands.yaml — the caller can only pick an id, never supply shell text.
 * Every run is fully logged to audit/logs for the record.
 */
export async function runApprovedCommand(
  commandId: string,
  cwd: string,
  meta: { project?: string; taskId?: string } = {}
): Promise<RunOutcome> {
  ensureDirs();
  const { commands, limits } = loadCommands();
  const def = commands[commandId];
  if (!def) {
    throw new Error(
      `Command "${commandId}" is not allowlisted. Allowed: ${Object.keys(commands).join(", ")}`
    );
  }

  // If a project is named, enforce that this command is permitted for it.
  if (meta.project) {
    const project = getProject(meta.project);
    if (!project.commands.includes(commandId)) {
      throw new Error(
        `Command "${commandId}" is not enabled for project "${meta.project}". Enabled: ${project.commands.join(", ")}`
      );
    }
  }

  const result = await run(def.argv, {
    cwd,
    timeoutMs: limits.timeout_ms,
    maxOutputBytes: limits.max_output_bytes,
  });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logFile = resolve(LOG_DIR, `${stamp}-${commandId}.log`);
  writeFileSync(
    logFile,
    [
      `command: ${commandId}`,
      `argv: ${def.argv.join(" ")}`,
      `cwd: ${cwd}`,
      `project: ${meta.project ?? "-"}`,
      `task: ${meta.taskId ?? "-"}`,
      `exit: ${result.code}  timedOut: ${result.timedOut}  duration: ${result.durationMs}ms`,
      `--- stdout ---`,
      result.stdout,
      `--- stderr ---`,
      result.stderr,
    ].join("\n")
  );

  // Append a one-line audit trail entry.
  appendFileSync(
    resolve(AUDIT_DIR, "audit.log"),
    `${new Date().toISOString()}\t${meta.project ?? "-"}\t${commandId}\texit=${result.code}\t${logFile}\n`
  );

  return {
    commandId,
    argv: def.argv,
    cwd,
    code: result.code,
    timedOut: result.timedOut,
    durationMs: result.durationMs,
    stdout: result.stdout,
    stderr: result.stderr,
    logFile,
    passed: result.code === 0 && !result.timedOut,
  };
}
