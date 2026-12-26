// Compiled, never run: the published types against the ways the README uses them.
import { addBugReportButton, openBugReport } from "self-hosted-bug-report-widget";
import { toNodeHandler } from "self-hosted-bug-report-widget/node";
import { createBugReportHandler, github, jira, linear, webhook, type BugReportTarget } from "self-hosted-bug-report-widget/server";

const away: () => void = addBugReportButton({ endpoint: "/api/bug-report", target: "#help", editor: { licenseKey: "x", language: "de" }, strings: { button: "Hilfe" }, context: async () => ({ version: "1" }) });
away();
openBugReport({ send: async (report) => { await fetch("/x", { method: "POST", body: report.screenshot }); } }).then((answer) => answer?.reference);
const mine: BugReportTarget = { name: "mine", send: async (report) => ({ reference: report.id }) };
const handler = createBugReportHandler({ to: [mine, jira({ site: "a", email: "b", apiToken: "c", project: "D" }), linear({ apiKey: "a", teamId: "b" }), github({ repo: "a/b", token: "c" }), webhook({ url: "https://a.example" })], allow: (request) => request.headers.has("cookie") });
export const POST: (request: Request) => Promise<Response> = handler;
toNodeHandler(handler);
