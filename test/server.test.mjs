// The server's part, against stand-ins that check each request the way the vendors' own published API descriptions ask for it.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { toNodeHandler } from "../src/node.js";
import { createBugReportHandler, github, jira, linear, reportMarkdown, webhook } from "../src/server.js";

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

function form({ message = "The total is wrong", email, context = { page: "https://shop.example/orders/4812" }, picture = PNG, type = "image/png" } = {}) {
  const body = new FormData();
  if (message != null) body.append("message", message);
  if (email) body.append("email", email);
  body.append("context", typeof context === "string" ? context : JSON.stringify(context));
  if (picture) body.append("screenshot", new Blob([picture], { type }), "../../evil.png");
  return body;
}
/** As a browser sends it: bytes and a boundary, already on their way when the server reads them. */
const post = async (body, headers = {}) => {
  const sent = new Response(body);
  return new Request("https://shop.example/api/bug-report", { method: "POST", body: await sent.arrayBuffer(), headers: { "content-type": sent.headers.get("content-type"), ...headers } });
};
/** A target that keeps what it was given. */
const keep = () => { const got = []; return { got, name: "keep", send: async (report) => { got.push(report); return { reference: "K-1", url: "https://tracker.example/K-1" }; } }; };
const quiet = { onError: () => {} };

test("a report arrives whole, and the visitor learns its reference but not its address", async () => {
  const target = keep();
  const response = await createBugReportHandler({ to: target })(await post(form({ email: "jo@example.com" })));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true, reference: "K-1" });
  const [report] = target.got;
  assert.equal(report.message, "The total is wrong");
  assert.equal(report.email, "jo@example.com");
  assert.equal(report.context.page, "https://shop.example/orders/4812");
  assert.deepEqual([...report.screenshot.bytes], [...PNG]);
  assert.match(report.screenshot.name, /^screenshot-[\d-]+\.png$/, "the sender's file name is not used");
});

test("a report without a screenshot is fine", async () => {
  const target = keep();
  assert.equal((await createBugReportHandler({ to: target })(await post(form({ picture: null })))).status, 201);
  assert.equal(target.got[0].screenshot, null);
});

test("what is refused, and with which status", async () => {
  const target = keep(), handle = createBugReportHandler({ to: target, maxBytes: 4000, ...quiet });
  const status = async (request) => (await handle(request)).status;
  assert.equal(await status(new Request("https://shop.example/api/bug-report")), 405);
  assert.equal(await status(await post(form({ message: "   " }))), 400);
  assert.equal(await status(await post(form({ email: "not an address" }))), 400);
  assert.equal(await status(await post(form({ context: "{" }))), 400);
  assert.equal(await status(await post(form({ picture: new TextEncoder().encode("<svg onload=alert(1)>") }))), 415, "a script named image/png");
  assert.equal(await status(await post("{}", { "content-type": "application/json" })), 415);
  assert.equal(await status(await post(form({ picture: new Uint8Array(9000) }))), 413);
  assert.equal(await status(await post(form(), { origin: "https://elsewhere.example" })), 403);
  assert.equal(await status(await post(form(), { origin: "null" })), 403);
  assert.equal(target.got.length, 0);
  assert.equal((await createBugReportHandler({ to: target, allow: () => false })(await post(form()))).status, 429);
});

test("only the origins you name may send from another site", async () => {
  const handle = createBugReportHandler({ to: keep(), allowedOrigins: ["https://app.example"] });
  const response = await handle(await post(form(), { origin: "https://app.example" }));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://app.example");
  const other = await handle(await post(form(), { origin: "https://elsewhere.example" }));
  assert.equal(other.status, 403);
  assert.equal(other.headers.get("access-control-allow-origin"), null);
});

test("one tracker down: the report still counts, and you hear of it. All down: 502", async () => {
  const errors = [], down = { name: "down", send: async () => { throw new Error("no"); } };
  assert.equal((await createBugReportHandler({ to: [down, keep()], onError: (error) => errors.push(error.message) })(await post(form()))).status, 201);
  assert.deepEqual(errors, ["down: no"]);
  assert.equal((await createBugReportHandler({ to: down, ...quiet })(await post(form()))).status, 502);
});

test("a stranger's text stays text in the tracker", () => {
  const text = reportMarkdown({ message: "@everyone ``` ![x](https://evil.example/a.png)\n# big", context: { page: "`" } });
  assert.ok(text.startsWith("````text\n@everyone ``` !["), text);
  assert.ok(text.includes("\n````\n\n```text\npage: `\n```"), text);
});

test("Jira: an issue with a description in its document format, then the file with the header it asks for", async () => {
  const calls = [];
  const target = jira({ site: "acme", email: "bot@acme.example", apiToken: "secret", project: "WEB", labels: ["from-users"], fetch: async (url, init) => {
    calls.push([url, init]);
    return url.endsWith("/attachments") ? json([{ id: "1" }]) : json({ id: "10000", key: "WEB-24" }, 201);
  } });
  const seen = [];
  const response = await createBugReportHandler({ to: target, onReport: (_, filed) => seen.push(...filed) })(await post(form()));
  assert.deepEqual(await response.json(), { ok: true, reference: "WEB-24" });
  assert.equal(seen[0].url, "https://acme.atlassian.net/browse/WEB-24");
  const [create, attach] = calls;
  assert.equal(create[0], "https://acme.atlassian.net/rest/api/3/issue");
  assert.equal(create[1].headers.authorization, `Basic ${btoa("bot@acme.example:secret")}`);
  const { fields } = JSON.parse(create[1].body);
  assert.deepEqual([fields.project, fields.issuetype, fields.summary, fields.labels], [{ key: "WEB" }, { name: "Bug" }, "The total is wrong", ["from-users"]]);
  assert.deepEqual([fields.description.type, fields.description.version, fields.description.content[0].content[0].text], ["doc", 1, "The total is wrong"]);
  assert.equal(attach[0], "https://acme.atlassian.net/rest/api/3/issue/WEB-24/attachments");
  assert.equal(attach[1].headers["x-atlassian-token"], "no-check");
  assert.equal(attach[1].headers["content-type"], undefined, "the boundary is fetch's to write");
  assert.equal(attach[1].body.get("file").size, PNG.length);
});

test("Linear: the file first, with every header it gives, then the issue", async () => {
  const calls = [];
  const target = linear({ apiKey: "lin_api_x", teamId: "team", fetch: async (url, init) => {
    calls.push([url, init]);
    if (init.method === "PUT") return new Response("");
    const { query, variables } = JSON.parse(init.body);
    if (query.includes("fileUpload")) return json({ data: { fileUpload: { success: true, uploadFile: { uploadUrl: "https://uploads.example/put", assetUrl: "https://uploads.linear.app/a.png", headers: [{ key: "x-goog-content-length-range", value: `${variables.size},${variables.size}` }] } } } });
    return json({ data: { issueCreate: { success: true, issue: { identifier: "WEB-7", url: "https://linear.app/acme/issue/WEB-7" } } } });
  } });
  assert.deepEqual(await (await createBugReportHandler({ to: target })(await post(form()))).json(), { ok: true, reference: "WEB-7" });
  const [ask, put, create] = calls;
  assert.equal(ask[1].headers.authorization, "lin_api_x", "a personal key goes without Bearer");
  assert.deepEqual([JSON.parse(ask[1].body).variables.contentType, JSON.parse(ask[1].body).variables.size], ["image/png", PNG.length]);
  assert.equal(put[0], "https://uploads.example/put");
  assert.equal(put[1].headers.get("content-type"), "image/png");
  assert.equal(put[1].headers.get("x-goog-content-length-range"), `${PNG.length},${PNG.length}`);
  assert.ok(JSON.parse(create[1].body).variables.input.description.includes("![Screenshot](https://uploads.linear.app/a.png)"));
});

test("Linear's errors come with a 200, and count as errors", async () => {
  const target = linear({ apiKey: "x", teamId: "t", fetch: async () => json({ errors: [{ message: "Entity not found: Team" }] }) });
  const errors = [];
  assert.equal((await createBugReportHandler({ to: target, onError: (error) => errors.push(error.message) })(await post(form()))).status, 502);
  assert.match(errors[0], /Entity not found: Team/);
});

test("GitHub: the picture in a repository, then the issue that shows it", async () => {
  const calls = [];
  const target = github({ repo: "acme/web", imageRepo: "acme/bug-pictures", token: "t", fetch: async (url, init) => { calls.push([url, init]); return init.method === "PUT" ? json({}, 201) : json({ number: 12, html_url: "https://github.com/acme/web/issues/12" }, 201); } });
  assert.deepEqual(await (await createBugReportHandler({ to: target })(await post(form()))).json(), { ok: true, reference: "#12" });
  assert.match(calls[0][0], /^https:\/\/api\.github\.com\/repos\/acme\/bug-pictures\/contents\/bug-reports\/[\da-f-]+\/screenshot-[\d-]+\.png$/);
  assert.equal(JSON.parse(calls[0][1].body).content, btoa(String.fromCharCode(...PNG)));
  const issue = JSON.parse(calls[1][1].body);
  assert.deepEqual([calls[1][0], issue.title, issue.labels], ["https://api.github.com/repos/acme/web/issues", "The total is wrong", ["bug"]]);
  assert.match(issue.body, /!\[Screenshot\]\(https:\/\/github\.com\/acme\/bug-pictures\/blob\/main\/bug-reports\/.+\.png\?raw=true\)/);
});

test("a webhook gets JSON with the picture in Base64", async () => {
  let got;
  const target = webhook({ url: "https://hooks.example/x", headers: { authorization: "Bearer y" }, fetch: async (_, init) => { got = init; return new Response(""); } });
  assert.deepEqual(await (await createBugReportHandler({ to: target })(await post(form()))).json(), { ok: true });
  const body = JSON.parse(got.body);
  assert.deepEqual([got.headers.authorization, body.message, body.screenshot.type, atob(body.screenshot.base64).length], ["Bearer y", "The total is wrong", "image/png", PNG.length]);
});

test("behind node:http, over a real connection", async () => {
  const target = keep();
  const server = createServer(toNodeHandler(createBugReportHandler({ to: target, maxBytes: 2_000_000 }))).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = `http://localhost:${server.address().port}`;
  try {
    const large = new Uint8Array(1_500_000); large.set(PNG);
    const response = await fetch(address, { method: "POST", body: form({ picture: large }), headers: { origin: address } });
    assert.deepEqual([response.status, await response.json()], [201, { ok: true, reference: "K-1" }]);
    assert.equal(target.got[0].screenshot.bytes.length, large.length);
    assert.equal((await fetch(address, { method: "POST", body: form(), headers: { origin: "https://elsewhere.example" } })).status, 403);
  } finally { server.close(); server.closeAllConnections(); }
});
