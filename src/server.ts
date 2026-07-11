import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { loadProjects, loadPermissions } from "./config.js";
import { handle, approve } from "./orchestrator.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4300);

const app = Fastify({ logger: true });

// Serve the dashboard from /public.
await app.register(fastifyStatic, {
  root: resolve(__dirname, "..", "public"),
  prefix: "/",
});

// Registry + permissions for the dashboard to render context.
app.get("/api/status", async () => {
  const projects = loadProjects();
  const perms = loadPermissions();
  return {
    online: true,
    projects: Object.values(projects).map((p) => ({
      id: p.id,
      type: p.type,
      default_branch: p.default_branch,
      commands: p.commands,
    })),
    maxAutonomousLevel: perms.max_autonomous_level,
    levels: perms.levels,
  };
});

// Main command entrypoint — the dashboard posts typed text here.
app.post<{ Body: { text: string } }>("/api/command", async (req, reply) => {
  const text = (req.body?.text ?? "").trim();
  if (!text) return reply.code(400).send({ error: "empty command" });
  try {
    return await handle(text);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

// Approve a gated action (e.g. running tests, which needs a worktree).
app.post<{ Body: { text: string } }>("/api/approve", async (req, reply) => {
  const text = (req.body?.text ?? "").trim();
  try {
    return await approve(text);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app
  .listen({ port: PORT, host: "127.0.0.1" })
  .then(() => app.log.info(`Rosey command center on http://127.0.0.1:${PORT}`))
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
