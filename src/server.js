/**
 * Bug report widget, the server's part: takes the report and files it in Jira, Linear, GitHub Issues or an address of yours.
 * It is a plain `(Request) => Response` function: a Next.js route handler, Remix or SvelteKit endpoint, Hono, Deno, Bun or a
 * Cloudflare Worker runs it as it is, and `./node` puts it behind Express or node:http.
 * https://github.com/founden-bot/self-hosted-bug-report-widget
 */

const PICTURES = [
  { type: "image/png", extension: "png", starts: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "image/jpeg", extension: "jpg", starts: [0xff, 0xd8, 0xff] },
  { type: "image/webp", extension: "webp", starts: [0x52, 0x49, 0x46, 0x46], then: { at: 8, bytes: [0x57, 0x45, 0x42, 0x50] } },
];

/** What a picture is, from its first bytes: the name and type a browser sends prove nothing. */
function pictureKind(bytes) {
  const has = (list, at = 0) => list.every((byte, index) => bytes[at + index] === byte);
  return PICTURES.find((kind) => has(kind.starts) && (!kind.then || has(kind.then.bytes, kind.then.at)));
}

const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** One line, without control characters, no longer than `length`. */
const line = (value, length) => String(value ?? "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, length);

async function read(request, maxBytes) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new Refused(413, "The report is too large.");
  if (!/^multipart\/form-data/i.test(request.headers.get("content-type") ?? "")) throw new Refused(415, "Send the report as multipart form data.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw new Refused(413, "The report is too large.");
    chunks.push(chunk);
  }
  let form;
  try { form = await new Response(new Blob(chunks), { headers: { "content-type": request.headers.get("content-type") } }).formData(); }
  catch { throw new Refused(400, "The report could not be read."); }

  const message = String(form.get("message") ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, 5000);
  if (!message) throw new Refused(400, "The report needs a message.");
  const email = line(form.get("email"), 254);
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Refused(400, "That is not an email address.");

  const context = {};
  try {
    const sent = JSON.parse(String(form.get("context") ?? "{}"));
    for (const [key, value] of Object.entries(sent && typeof sent === "object" ? sent : {}).slice(0, 30)) context[line(key, 60)] = line(typeof value === "object" ? JSON.stringify(value) : value, 500);
  } catch { throw new Refused(400, "The report's context is not JSON."); }

  let screenshot = null;
  const file = form.get("screenshot");
  if (file && typeof file !== "string") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = pictureKind(bytes);
    if (!kind) throw new Refused(415, "The screenshot must be a PNG, JPEG or WebP picture.");
    screenshot = { bytes, type: kind.type, name: `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${kind.extension}` };
  }
  return { id: crypto.randomUUID(), title: line(message, 90), message, email: email || undefined, context, screenshot };
}

/** Does the page that sent this belong to this site, or to one you named? A request without an Origin comes from no page. */
function fromHere(request, allowedOrigins) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  if (allowedOrigins) return allowedOrigins.includes(origin);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  try { return new URL(origin).host === host; } catch { return false; }
}

/**
 * The request handler. `to` holds one or more targets; the report counts as sent when at least one of them took it, and
 * `onError` hears of each that did not.
 */
export function createBugReportHandler({ to, allow, allowedOrigins, maxBytes = 12 * 1024 * 1024, showReference = true, onError = console.error, onReport } = {}) {
  const targets = [to].flat().filter(Boolean);
  if (!targets.length) throw new Error("createBugReportHandler needs a target: { to: jira({ … }) }");
  return async function handleBugReport(request) {
    const origin = request.headers.get("origin");
    const dressed = (response) => {
      if (origin && allowedOrigins?.includes(origin)) {
        response.headers.set("access-control-allow-origin", origin);
        response.headers.set("access-control-allow-credentials", "true");
        response.headers.set("vary", "Origin");
      }
      return response;
    };
    if (request.method === "OPTIONS" && allowedOrigins) {
      const response = dressed(new Response(null, { status: 204 }));
      response.headers.set("access-control-allow-methods", "POST");
      response.headers.set("access-control-allow-headers", request.headers.get("access-control-request-headers") ?? "content-type");
      return response;
    }
    if (request.method !== "POST") return dressed(answer(405, { ok: false, error: "Send a POST." }));
    try {
      if (!fromHere(request, allowedOrigins)) throw new Refused(403, "This page may not send reports here.");
      if (allow && !(await allow(request))) throw new Refused(429, "Too many reports. Try again later.");
      const report = await read(request, maxBytes);
      const results = await Promise.allSettled(targets.map((target) => target.send(report)));
      results.forEach((result, index) => { if (result.status === "rejected") onError(new Error(`${targets[index].name}: ${result.reason?.message ?? result.reason}`, { cause: result.reason }), report); });
      const filed = results.flatMap((result, index) => (result.status === "fulfilled" ? [{ target: targets[index].name, ...result.value }] : []));
      if (!filed.length) return dressed(answer(502, { ok: false, error: "The report could not be filed." }));
      await onReport?.(report, filed);
      const reference = showReference ? filed.find((entry) => entry.reference)?.reference : undefined;
      return dressed(answer(201, { ok: true, ...(reference ? { reference } : {}) }));
    } catch (error) {
      if (error instanceof Refused) return dressed(answer(error.status, { ok: false, error: error.message }));
      onError(error);
      return dressed(answer(500, { ok: false, error: "The report could not be filed." }));
    }
  };
}

/** Text of a stranger's as a code block: no @mention, link, picture or heading in it comes alive in your tracker. */
function fenced(text) {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

const contextText = (report) => [...(report.email ? [["email", report.email]] : []), ...Object.entries(report.context)].map(([key, value]) => `${key}: ${value}`).join("\n");

/** The report as Markdown, as GitHub and Linear take it. */
export function reportMarkdown(report, screenshotUrl) {
  return [fenced(report.message), screenshotUrl ? `![Screenshot](${screenshotUrl})` : null, contextText(report) ? fenced(contextText(report)) : null].filter(Boolean).join("\n\n");
}

async function call(fetcher, url, init, what) {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${what} answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response;
}

function need(name, options, keys) {
  for (const key of keys) if (!options[key]) throw new Error(`${name} needs ${key}`);
}

/** Jira Cloud (REST API v3): one issue, with the screenshot attached. */
export function jira(options) {
  need("jira", options, ["site", "email", "apiToken", "project"]);
  const { site, email, apiToken, project, issueType = "Bug", labels = [], fields = {}, fetch: fetcher = fetch } = options;
  const base = `https://${site.includes(".") ? site : `${site}.atlassian.net`}`;
  const headers = { authorization: `Basic ${btoa(`${email}:${apiToken}`)}`, accept: "application/json" };
  const block = (text) => ({ type: "codeBlock", content: [{ type: "text", text }] });
  return {
    name: "jira",
    async send(report) {
      const content = [block(report.message), ...(contextText(report) ? [block(contextText(report))] : [])];
      const created = await (await call(fetcher, `${base}/rest/api/3/issue`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ fields: { project: { key: project }, issuetype: { name: issueType }, summary: report.title, description: { type: "doc", version: 1, content }, ...(labels.length ? { labels } : {}), ...fields } }),
      }, "Jira")).json();
      if (report.screenshot) {
        const form = new FormData();
        form.append("file", new Blob([report.screenshot.bytes], { type: report.screenshot.type }), report.screenshot.name);
        await call(fetcher, `${base}/rest/api/3/issue/${encodeURIComponent(created.key)}/attachments`, { method: "POST", headers: { ...headers, "x-atlassian-token": "no-check" }, body: form }, `Jira, attaching the screenshot to ${created.key},`);
      }
      return { reference: created.key, url: `${base}/browse/${created.key}` };
    },
  };
}

/** Linear (GraphQL): the screenshot goes into Linear's own private storage, then into the issue. */
export function linear(options) {
  need("linear", options, ["apiKey", "teamId"]);
  const { apiKey, teamId, labelIds, projectId, stateId, fetch: fetcher = fetch } = options;
  const ask = async (query, variables) => {
    const body = await (await call(fetcher, "https://api.linear.app/graphql", { method: "POST", headers: { authorization: apiKey, "content-type": "application/json" }, body: JSON.stringify({ query, variables }) }, "Linear")).json();
    // GraphQL says its errors with a 200.
    if (body.errors?.length) throw new Error(`Linear: ${body.errors.map((error) => error.message).join("; ").slice(0, 300)}`);
    return body.data;
  };
  return {
    name: "linear",
    async send(report) {
      let picture;
      if (report.screenshot) {
        const { bytes, type, name } = report.screenshot;
        const { fileUpload } = await ask("mutation Upload($contentType: String!, $filename: String!, $size: Int!) { fileUpload(contentType: $contentType, filename: $filename, size: $size) { success uploadFile { uploadUrl assetUrl headers { key value } } } }", { contentType: type, filename: name, size: bytes.length });
        if (!fileUpload?.uploadFile) throw new Error("Linear gave no place for the screenshot");
        const headers = new Headers({ "content-type": type, "cache-control": "public, max-age=31536000" });
        for (const { key, value } of fileUpload.uploadFile.headers) headers.set(key, value);
        await call(fetcher, fileUpload.uploadFile.uploadUrl, { method: "PUT", headers, body: bytes }, "Linear's file storage");
        picture = fileUpload.uploadFile.assetUrl;
      }
      const { issueCreate } = await ask("mutation Create($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }", { input: { teamId, title: report.title, description: reportMarkdown(report, picture), ...(labelIds ? { labelIds } : {}), ...(projectId ? { projectId } : {}), ...(stateId ? { stateId } : {}) } });
      if (!issueCreate?.success) throw new Error("Linear did not create the issue");
      return { reference: issueCreate.issue.identifier, url: issueCreate.issue.url };
    },
  };
}

/** Bytes as Base64, in steps: one call with a whole picture's bytes is more arguments than an engine takes. */
function base64(bytes) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * GitHub Issues. GitHub's API takes no picture for an issue, so the screenshot is committed to a repository of yours
 * (`imageRepo`, the issue's own when left out) and shown from there. Keep that one private: a public one shows every
 * screenshot to everybody.
 */
export function github(options) {
  need("github", options, ["repo", "token"]);
  const { repo, token, imageRepo = repo, imageBranch = "main", imageFolder = "bug-reports", labels = ["bug"], fetch: fetcher = fetch } = options;
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "content-type": "application/json", "user-agent": "self-hosted-bug-report-widget" };
  return {
    name: "github",
    async send(report) {
      let picture;
      if (report.screenshot) {
        const path = `${imageFolder}/${report.id}/${report.screenshot.name}`;
        await call(fetcher, `https://api.github.com/repos/${imageRepo}/contents/${path}`, { method: "PUT", headers, body: JSON.stringify({ message: `Bug report screenshot ${report.id}`, branch: imageBranch, content: base64(report.screenshot.bytes) }) }, "GitHub, storing the screenshot,");
        picture = `https://github.com/${imageRepo}/blob/${imageBranch}/${path}?raw=true`;
      }
      const issue = await (await call(fetcher, `https://api.github.com/repos/${repo}/issues`, { method: "POST", headers, body: JSON.stringify({ title: report.title, body: reportMarkdown(report, picture), labels }) }, "GitHub")).json();
      return { reference: `#${issue.number}`, url: issue.html_url };
    },
  };
}

/** Any address of yours, as JSON with the screenshot in Base64: Slack through your own bot, n8n, Zapier, a queue. */
export function webhook(options) {
  need("webhook", options, ["url"]);
  const { url, headers = {}, fetch: fetcher = fetch } = options;
  return {
    name: "webhook",
    async send(report) {
      const { screenshot, ...rest } = report;
      await call(fetcher, url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ ...rest, screenshot: screenshot ? { type: screenshot.type, name: screenshot.name, base64: base64(screenshot.bytes) } : null }) }, "The webhook");
      return {};
    },
  };
}
