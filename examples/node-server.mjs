/**
 * The whole widget on your own machine, without an account anywhere: `npm start`, then open http://localhost:4173.
 * Reports are saved in ./reports. Set the variables of a tracker (see .env.example) and they are filed there as well:
 * `node --env-file=.env examples/node-server.mjs`.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { toNodeHandler } from "../src/node.js";
import { createBugReportHandler, github, jira, linear, webhook } from "../src/server.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;

/** A target of your own is a name and a `send`. This one writes files. */
const folder = {
  name: "folder",
  async send({ screenshot, ...report }) {
    const place = join(root, "reports", report.id);
    await mkdir(place, { recursive: true });
    await writeFile(join(place, "report.json"), JSON.stringify(report, null, 2));
    if (screenshot) await writeFile(join(place, screenshot.name), screenshot.bytes);
    return { reference: report.id.slice(0, 8) };
  },
};

const report = toNodeHandler(createBugReportHandler({
  to: [
    env.JIRA_SITE && jira({ site: env.JIRA_SITE, email: env.JIRA_EMAIL, apiToken: env.JIRA_API_TOKEN, project: env.JIRA_PROJECT }),
    env.LINEAR_API_KEY && linear({ apiKey: env.LINEAR_API_KEY, teamId: env.LINEAR_TEAM_ID }),
    env.GITHUB_TOKEN && github({ repo: env.GITHUB_REPO, token: env.GITHUB_TOKEN, imageRepo: env.GITHUB_IMAGE_REPO || undefined }),
    env.WEBHOOK_URL && webhook({ url: env.WEBHOOK_URL }),
    folder,
  ],
  onReport: (_, filed) => console.log("Report filed:", filed.map((entry) => `${entry.target} ${entry.url ?? entry.reference ?? ""}`).join(", ")),
}));

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };
/** A strict policy on purpose: no inline script, no inline style, nothing from another host. */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src blob:; connect-src 'self'; form-action 'none'; base-uri 'none'";

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/api/bug-report") return report(req, res);
  const files = { "/": "examples/page/index.html", "/page.js": "examples/page/page.js", "/page.css": "examples/page/page.css", "/widget.js": "src/widget.js" };
  const file = files[path] ?? (path.startsWith("/snapapp-annotate/") ? join("node_modules/snapapp-annotate/dist", normalize(path.slice("/snapapp-annotate/".length))) : null);
  if (!file || file.includes("..")) { res.writeHead(404); return res.end(); }
  try {
    let body = await readFile(join(root, file));
    // Without a bundler the browser needs the package's address, not its name. Vite, Next.js and webpack do this for you.
    if (path === "/widget.js") body = body.toString().replace('from "snapapp-annotate"', 'from "/snapapp-annotate/index.js"');
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "text/css; charset=utf-8", "content-security-policy": CSP });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
server.listen(Number(env.PORT ?? 4173), () => console.log(`Open http://localhost:${server.address().port}`));
