import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import yaml from "js-yaml";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = resolve(__dirname, "..", "config");

export interface Project {
  id: string;
  path: string;
  type: string;
  default_branch: string;
  commands: string[];
  staging_url?: string;
}

export interface CommandDef {
  argv: string[];
  description: string;
}

export interface Limits {
  timeout_ms: number;
  max_output_bytes: number;
}

export interface Permissions {
  levels: Record<string, string>;
  max_autonomous_level: number;
  require_confirmation_phrase: number[];
}

function load<T>(file: string): T {
  return yaml.load(readFileSync(resolve(CONFIG_DIR, file), "utf8")) as T;
}

export function loadProjects(): Record<string, Project> {
  const raw = load<{ projects: Record<string, Omit<Project, "id">> }>("projects.yaml");
  const out: Record<string, Project> = {};
  for (const [id, p] of Object.entries(raw.projects ?? {})) {
    out[id] = { id, ...p };
  }
  return out;
}

export function loadCommands(): { commands: Record<string, CommandDef>; limits: Limits } {
  return load("commands.yaml");
}

export function loadPermissions(): Permissions {
  return load("permissions.yaml");
}

/** Resolve a project by id or throw. Rosey may only touch registered projects. */
export function getProject(id: string): Project {
  const projects = loadProjects();
  const p = projects[id];
  if (!p) {
    throw new Error(
      `Unknown project "${id}". Rosey may only access registered projects: ${Object.keys(projects).join(", ") || "(none)"}`
    );
  }
  return p;
}
