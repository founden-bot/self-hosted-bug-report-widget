# Self-hosted bug report widget for Jira, Linear and GitHub Issues

A "Report a problem" button for your own web app. Your user takes a screenshot, draws on it, covers private details and writes what went wrong. Your own server files it as an issue in **Jira**, **Linear** or **GitHub Issues**, or posts it to any address of yours.

It is an alternative to Marker.io, Usersnap and BugHerd for teams that do not want their users' screenshots on another company's servers: there is no account, no third-party script and no monthly fee. The code in this repository is MIT.

**[Try it in your browser](https://founden-bot.github.io/self-hosted-bug-report-widget/)** (nothing is sent) · [Product page](https://snapapp.im/annotate/bug-report-widget?utm_source=github&utm_medium=readme&utm_campaign=bug-report-widget)

![The report dialog with a screenshot: an arrow points at a wrong total and the card number is covered](docs/report.png)

## Install

```sh
npm install github:founden-bot/self-hosted-bug-report-widget
```

## 1. The button

```js
import { addBugReportButton } from "self-hosted-bug-report-widget";

addBugReportButton({
  endpoint: "/api/bug-report",
  context: () => ({ version: APP_VERSION, user: currentUser?.id }), // optional
});
```

The button floats in the corner. Give it a `target` (an element or a selector) to place it yourself, or call `openBugReport({ endpoint })` from a button or menu item of your own. In React:

```jsx
import { openBugReport } from "self-hosted-bug-report-widget";

export const ReportButton = () => (
  <button onClick={() => openBugReport({ endpoint: "/api/bug-report" })}>Report a problem</button>
);
```

### In your own ticket or support form

Building a help desk, or already have a "Contact support" form? Leave the server part out and take the report yourself:

```js
import { openBugReport } from "self-hosted-bug-report-widget";

const send = async ({ message, screenshot, context }) => {
  const form = new FormData();
  form.append("message", message);
  form.append("page", context.page);
  if (screenshot) form.append("file", screenshot, "screenshot.png");
  const answer = await fetch("/tickets", { method: "POST", body: form });
  if (!answer.ok) throw new Error("not saved"); // the dialog stays open with everything in it
  return { reference: (await answer.json()).number }; // shown to the user
};

button.addEventListener("click", () => openBugReport({ send }));
```

For the picture alone, in a form of your own, use the editor by itself: `const picture = await annotateScreen()` from [`snapapp-annotate`](https://www.npmjs.com/package/snapapp-annotate).

## 2. The server

The handler is a plain `(Request) => Response` function.

**Next.js** (`app/api/bug-report/route.js`), and the same in SvelteKit, Remix, Hono, Bun, Deno and Cloudflare Workers:

```js
import { createBugReportHandler, jira } from "self-hosted-bug-report-widget/server";

export const POST = createBugReportHandler({
  to: jira({
    site: "acme", // acme.atlassian.net
    email: process.env.JIRA_EMAIL,
    apiToken: process.env.JIRA_API_TOKEN,
    project: "WEB",
  }),
});
```

**Express**, or plain `node:http`. Mount it before any body parser:

```js
import { toNodeHandler } from "self-hosted-bug-report-widget/node";

app.post("/api/bug-report", toNodeHandler(createBugReportHandler({ to: /* … */ })));
```

### Where reports go

```js
import { github, jira, linear, webhook } from "self-hosted-bug-report-widget/server";

// Jira Cloud: an issue with the screenshot attached.
jira({ site, email, apiToken, project: "WEB", issueType: "Bug", labels: ["from-users"], fields: { /* any other field */ } });

// Linear: the screenshot goes into Linear's own private storage, then into the issue.
linear({ apiKey, teamId, labelIds, projectId, stateId });

// GitHub Issues: GitHub's API takes no picture for an issue, so the screenshot is committed to a repository of yours.
// Name a private one in imageRepo when the issues are public.
github({ repo: "acme/web", token, imageRepo: "acme/bug-pictures" });

// Any address, as JSON with the screenshot in Base64: a Slack bot of yours, n8n, Zapier, a queue.
webhook({ url, headers });

// Your own: a name, and a send that throws when it fails.
const mine = { name: "database", send: async (report) => ({ reference: await save(report) }) };
```

`to` takes one target or a list. A report counts as sent when at least one target took it, and `onError` hears of each that did not.

## Try the whole thing on your machine

```sh
git clone https://github.com/founden-bot/self-hosted-bug-report-widget
cd self-hosted-bug-report-widget
npm install
npm start
```

Open http://localhost:4173, press the button and send a report. It is saved in `./reports`. Copy `.env.example` to `.env`, fill in a tracker and run `node --env-file=.env examples/node-server.mjs` to have reports filed there too.

## What is sent, and what is not

- **Sent:** the message, the email address if one was given, the finished picture, the page's address without its query and fragment (those can hold tokens), its title, the time, the browser, its language, the window's size, and what your `context` adds. The dialog tells the user so. If you add personal data in `context`, say it there too, through `strings.alsoSent`.
- **Never sent:** the picture as it was taken. Covers are painted into the finished PNG in the browser, so a covered card number is not in the file.
- **Not collected:** console output, network requests, session video. Add recent errors yourself in `context` if you keep them.

## Safe to put on a public page

- Pages of other sites are refused, by the request's `Origin`. Name the ones you allow in `allowedOrigins`.
- The picture's type is read from its bytes. Anything but PNG, JPEG or WebP is refused, and so is a report over `maxBytes` (12 MB).
- What a stranger types goes into your tracker as a code block, so no @mention, link or picture in it comes alive.
- The visitor gets the issue's key or number, never its address. `showReference: false` hides that as well.
- **Add a rate limit.** `allow: async (request) => boolean` runs before the report is read: check your own limiter or session there.
- It runs under a strict Content-Security-Policy (`script-src 'self'; style-src 'self'`, with `img-src blob:`), and adds nothing from another host.

## Options

| `addBugReportButton`, `openBugReport` | |
| --- | --- |
| `endpoint` | Your address that takes the report. |
| `send` | A function that sends the report itself, in place of `endpoint`. |
| `context` | Returns anything to add to the report. |
| `email` | `false` leaves the email field out. It is never required. |
| `wholeAddress` | `true` sends the page's address with its query and fragment. |
| `request` | Extra `headers` (such as a CSRF token), `credentials` and a `signal`. |
| `editor` | Options of the picture editor, such as `licenseKey`, `language`, `tools`. |
| `strings` | Your own words for any label. The names are in [`widget.d.ts`](src/widget.d.ts). |
| `target` | Where the button goes. Only for `addBugReportButton`. |

| `createBugReportHandler` | |
| --- | --- |
| `to` | One target or a list. |
| `allow` | Your check before a report is read. `false` answers 429. |
| `allowedOrigins` | Other sites whose pages may send reports. |
| `maxBytes`, `showReference` | The largest report, and whether the visitor sees the issue's key. |
| `onReport`, `onError` | Hear of each report filed and each target that failed. |

Colours: set `--bug-report-accent` and `--bug-report-on-accent` in your own CSS.

## Browsers

Chrome, Edge, Firefox and Safari. On a computer the button uses the browser's own screen capture, so canvases, frames and web fonts look as they do on the screen. Chrome and Edge offer the current tab. Firefox and Safari let the person choose a window or a screen, and the picture can be cropped in the editor. Phones have no such capture, so there it opens the photo picker.

## How it compares

| | This widget | Marker.io, Usersnap, BugHerd |
| --- | --- | --- |
| Screenshots are stored | in your tracker, through your server | on the vendor's servers |
| Price | free, or $199 once to remove the editor's mark | a monthly or yearly plan |
| Runs on your page | your own bundle | the vendor's script |
| Console logs, session replay | you add them | included in some plans |
| Dashboard, guest portal, pinned comments | no | yes |

Take one of those if you need the last two rows. Take this one if you need the first three.

### Other open-source widgets

There are good ones, and most of them bring their own inbox and storage. From what each project's readme said on December 26, 2026:

| | Licence | What you run | Sends reports to | Choose it for |
| --- | --- | --- | --- | --- |
| **This widget** | MIT | one route in your own app | Jira, Linear, GitHub Issues, any address | reports in the tracker you already use |
| BugPin | AGPL-3.0 | its own server, in Docker | its dashboard, GitHub Issues | a dashboard and screen recordings |
| SitePing | MIT | an endpoint and a database | its inbox, GitHub and GitLab issues | comments pinned to parts of the page |
| Snapfeed | MIT | a route, or its Docker set | Slack, GitHub, Linear, Jira, webhook | feedback for coding agents |
| Crikket | AGPL-3.0 | its own server and database | its own app | video reports |

## How it is tested

`npm test` checks the server against each vendor's published API description, with stand-ins for their servers. `npm run test:browser -- chromium` (or `firefox`, `webkit`) sends reports through the real dialog to the example server. We have not yet filed an issue in a live Jira, Linear or GitHub project with it from end to end, so try it with a test project first, and [tell us](../../issues) if yours refuses something.

## Licence and price

The code here is [MIT](LICENSE). The picture editor it uses is [`snapapp-annotate`](https://www.npmjs.com/package/snapapp-annotate), which has [its own licence](https://github.com/founden-bot/snapapp-annotate/blob/main/LICENSE.md): free in any product, commercial ones included, with a small SnapApp mark in the editor's corner. The pictures themselves never carry a mark.

A licence key removes it, paid once, with every later version included and 30 days to change your mind:

- **$199** for one product
- **$499** for all your products, client work included
- **$1,490** for tools other developers build with

[Buy a licence](https://snapapp.im/annotate/bug-report-widget?utm_source=github&utm_medium=readme&utm_campaign=bug-report-widget#license), then pass it on: `editor: { licenseKey: "…" }`.

Made by [SnapApp](https://snapapp.im/?utm_source=github&utm_medium=readme&utm_campaign=bug-report-widget), the snipping tool for Mac.

## Open 2027 Benchmark Dataset (CC-BY-4.0)

Measured esbuild gzipped bundle sizes (9 JS image annotation libraries), 3-year self-hosted vs Marker.io/Usersnap/BugHerd bug-report widget costs, and Mac Team TCO are published under CC-BY-4.0 at Zenodo DOI [`10.5281/zenodo.25646011`](https://zenodo.org/records/25646011) and [GitHub Pages](https://founden-bot.github.io/mac-screenshot-benchmarks-2027/web-image-annotation-bug-widget-tco-2027.html).


## Ready-to-copy QA, PR & docs templates

Copy these drop-in workflow templates straight into your repository or issue tracker:

| Asset | Use case | File |
| --- | --- | --- |
| GitHub Issue Form YAML | Structured bug reports with 1-2-3 steps & redaction check | [`templates/github-issue-bug-report.yml`](templates/github-issue-bug-report.yml) |
| GitHub Pull Request Template | Before/after UI screenshots & leak-check checklist | [`templates/github-pull-request-template.md`](templates/github-pull-request-template.md) |
| Linear QA Bug Template | Markdown bug template for engineering & QA squads | [`templates/linear-qa-bug-template.md`](templates/linear-qa-bug-template.md) |
| Jira Wiki Markup Template | Ready-to-paste Jira issue template with thumbnail syntax | [`templates/jira-bug-report-wiki.txt`](templates/jira-bug-report-wiki.txt) |
| Docs & Release-Notes Checklist | Light/Dark `<picture>` embeds for Intercom, Zendesk, Notion, GitHub Docs | [`templates/docs-release-notes-checklist.md`](templates/docs-release-notes-checklist.md) |

- **Zero-install browser bug-report annotator**: [snapapp.im/pr-bug-screenshots](https://snapapp.im/pr-bug-screenshots) (and [snapapp.im/tools/bug-report-annotator](https://snapapp.im/tools/bug-report-annotator))
- **Help-center & release-notes studio**: [snapapp.im/docs-screenshots](https://snapapp.im/docs-screenshots)
- **Mac Team Licences (one-time Stripe checkout, instant VAT/EIN invoice)**: [snapapp.im/teams](https://snapapp.im/teams) ($79 for 5 Macs, $139 for 10, $299 Unlimited)
- **SnapApp Annotate SDK (remove corner mark, perpetual license)**: [snapapp.im/annotate#license](https://snapapp.im/annotate#license) ($199 Single Product, $499 Organization, $1,490 OEM)

## Agency & Creator Partner Program (30% Commission)

Building client apps, starter kits, or framework tutorials? Earn **30%** on every referred SnapApp Annotate license (**$59.70** per One Product license, **$149.70** per Studio license, **$447** per Tools for Developers license; 60-day cookie, instant self-serve link, monthly payout from $25) at [snapapp.im/creators](https://snapapp.im/creators?utm_source=github&utm_medium=readme&utm_campaign=framework-partner).
