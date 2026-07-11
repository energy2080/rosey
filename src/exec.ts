import { spawn } from "node:child_process";

export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  argv: string[];
  cwd: string;
  durationMs: number;
}

export interface ExecOptions {
  cwd: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  /** Extra env to merge. By default a MINIMAL env is used — no secrets leak in. */
  env?: Record<string, string>;
}

/**
 * Spawn a process WITHOUT a shell. argv[0] is the executable, the rest are
 * literal arguments — never interpreted by a shell, so there is no globbing,
 * piping, or argument-injection surface.
 *
 * The child gets a deliberately minimal environment: no AWS creds, no SSH
 * agent, no arbitrary secrets from Rosey's own process.
 */
export function run(argv: string[], opts: ExecOptions): Promise<ExecResult> {
  const [cmd, ...args] = argv;
  const timeoutMs = opts.timeoutMs ?? 300_000;
  const maxOutputBytes = opts.maxOutputBytes ?? 2_000_000;

  // Whitelisted, safe base env. PATH is required to find executables.
  const safeEnv: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin",
    HOME: process.env.HOME ?? "",
    LANG: process.env.LANG ?? "en_US.UTF-8",
    ...opts.env,
  };

  const startedAt = Date.now();

  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: safeEnv,
      shell: false,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const clip = (buf: string, chunk: Buffer) =>
      buf.length >= maxOutputBytes ? buf : (buf + chunk.toString()).slice(0, maxOutputBytes);

    child.stdout.on("data", (c) => (stdout = clip(stdout, c)));
    child.stderr.on("data", (c) => (stderr = clip(stderr, c)));

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        code: null,
        stdout,
        stderr: stderr + `\n[spawn error] ${err.message}`,
        timedOut,
        argv,
        cwd: opts.cwd,
        durationMs: Date.now() - startedAt,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout,
        stderr,
        timedOut,
        argv,
        cwd: opts.cwd,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}
