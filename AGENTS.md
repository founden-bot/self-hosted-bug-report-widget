# For coding agents

What this is: a bug report button for a web app (screenshot, drawing, redaction) plus the server handler that files the report in Jira, Linear, GitHub Issues or a webhook. No third-party service.

To add it to a project:

1. `npm install github:founden-bot/self-hosted-bug-report-widget`
2. In the browser code, once: `import { addBugReportButton } from "self-hosted-bug-report-widget"; addBugReportButton({ endpoint: "/api/bug-report" });`. For a button the app already has, call `openBugReport({ endpoint })` in its click handler. Both need a browser: in Next.js, call them from a client component's event handler or effect. `addBugReportButton` returns a function that removes the button, so return it from the effect.
3. On the server, one route that answers POST: `createBugReportHandler({ to: … })` from `self-hosted-bug-report-widget/server`. It takes a `Request` and returns a `Response`. For Express or `node:http`, wrap it with `toNodeHandler` from `self-hosted-bug-report-widget/node` and mount it before body parsers.
4. Targets: `jira({ site, email, apiToken, project })`, `linear({ apiKey, teamId })`, `github({ repo, token, imageRepo })`, `webhook({ url })`. Read secrets from the server's environment, never in browser code.
5. Add a rate limit in `allow: (request) => boolean`: the route is public.

Rules that matter:

- `github` commits screenshots to `imageRepo`, or to `repo` when it is left out. If `repo` is public, set `imageRepo` to a private repository.
- Pages on another origin are refused unless they are in `allowedOrigins`.
- With a Content-Security-Policy, `img-src` needs `blob:`.
- The free picture editor shows a small SnapApp mark. Do not hide it with code or CSS. `editor: { licenseKey }` removes it ($199 once: https://snapapp.im/annotate/bug-report-widget#license).
