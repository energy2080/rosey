import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { run } from "./exec.js";
import { getProject, type Project } from "./config.js";

const WORKTREE_ROOT = resolve(process.env.HOME ?? ".", "rosey-worktrees");

async function git(args: string[], cwd: string) {
  const r = await run(["git", ...args], { cwd, timeoutMs: 60_000 });
  if (r.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  }
  return r.stdout.trim();
}

export interface RepoInspection {
  project: string;
  path: string;
  currentBranch: string;
  defaultBranch: string;
  recentCommits: string[];
  changedFiles: string[];
  isDirty: boolean;
}

/** Level 1 (read). Summarize a registered repo without modifying anything. */
export async function inspectRepository(projectId: string): Promise<RepoInspection> {
  const project = getProject(projectId);
  if (!existsSync(resolve(project.path, ".git"))) {
    throw new Error(`Project "${projectId}" at ${project.path} is not a git repository`);
  }

  // `branch --show-current` works even on an unborn branch (no commits yet).
  const currentBranch =
    (await git(["branch", "--show-current"], project.path)) || project.default_branch;
  // A repo with no commits has no HEAD; treat that as an empty history.
  const hasCommits = (await run(["git", "rev-parse", "--verify", "HEAD"], { cwd: project.path, timeoutMs: 15_000 })).code === 0;
  const log = hasCommits
    ? await git(["log", "-10", "--pretty=format:%h %s (%an, %ar)"], project.path)
    : "";
  const status = await git(["status", "--porcelain"], project.path);
  const changedFiles = status
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.replace(/^\S+\s+/, ""));

  return {
    project: projectId,
    path: project.path,
    currentBranch,
    defaultBranch: project.default_branch,
    recentCommits: log ? log.split("\n") : [],
    changedFiles,
    isDirty: changedFiles.length > 0,
  };
}

export interface Worktree {
  id: string;
  branch: string;
  path: string;
  project: string;
  baseBranch: string;
}

/**
 * Level 3 (modify_branch). Create an ISOLATED worktree on a fresh branch,
 * never touching the project's working directory. This is the safe surface
 * every code-modifying / test-running task should operate in.
 */
export async function createWorktree(
  projectId: string,
  taskId: string,
  baseBranch?: string
): Promise<Worktree> {
  const project = getProject(projectId);
  const base = baseBranch ?? project.default_branch;
  const branch = `rosey/${taskId}`;
  const path = resolve(WORKTREE_ROOT, `${projectId}-${taskId}`);

  await git(["fetch", "origin"], project.path).catch(() => {
    /* offline / no remote is fine for local-only repos */
  });

  // The base branch must resolve to a real commit before we can branch off it.
  const baseOk =
    (await run(["git", "rev-parse", "--verify", base], { cwd: project.path, timeoutMs: 15_000 }))
      .code === 0;
  if (!baseOk) {
    throw new Error(
      `Base branch "${base}" has no commits in ${projectId} yet, so there is nothing to branch a worktree from. Make an initial commit first.`
    );
  }

  await git(["worktree", "add", path, "-b", branch, base], project.path);

  return { id: taskId, branch, path, project: projectId, baseBranch: base };
}

/** Remove a worktree created by Rosey. */
export async function removeWorktree(project: Project, path: string): Promise<void> {
  await git(["worktree", "remove", "--force", path], project.path);
}
