export interface ReceivedBugReport {
  id: string;
  /** The message's first 90 characters, on one line. */
  title: string;
  message: string;
  email?: string;
  context: Record<string, string>;
  screenshot: { bytes: Uint8Array; type: "image/png" | "image/jpeg" | "image/webp"; name: string } | null;
}

/** A place a report goes. Write your own: a name, and a `send` that throws when it fails. */
export interface BugReportTarget {
  name: string;
  send(report: ReceivedBugReport): Promise<{ reference?: string; url?: string }>;
}

export interface BugReportHandlerOptions {
  to: BugReportTarget | BugReportTarget[];
  /** Your own check before a report is read, such as a rate limit or a session. False answers 429. */
  allow?: (request: Request) => boolean | Promise<boolean>;
  /** Pages on other origins that may send reports. Without it only pages on the same host may. */
  allowedOrigins?: string[];
  /** The largest report taken, in bytes. Default: 12 MB. */
  maxBytes?: number;
  /** Tell the visitor the issue's key or number. Default: true. Its address is never sent to them. */
  showReference?: boolean;
  onError?: (error: Error, report?: ReceivedBugReport) => void;
  onReport?: (report: ReceivedBugReport, filed: { target: string; reference?: string; url?: string }[]) => void | Promise<void>;
}

export function createBugReportHandler(options: BugReportHandlerOptions): (request: Request) => Promise<Response>;

type Fetcher = { fetch?: typeof fetch };
export function jira(options: { /** "acme" for acme.atlassian.net, or the whole host. */ site: string; email: string; apiToken: string; /** The project's key. */ project: string; /** Default: "Bug". */ issueType?: string; labels?: string[]; /** Any other field of your project. */ fields?: Record<string, unknown> } & Fetcher): BugReportTarget;
export function linear(options: { apiKey: string; teamId: string; labelIds?: string[]; projectId?: string; stateId?: string } & Fetcher): BugReportTarget;
export function github(options: { /** "owner/name" */ repo: string; token: string; /** Where screenshots are kept. Default: `repo`. Keep it private. */ imageRepo?: string; imageBranch?: string; imageFolder?: string; labels?: string[] } & Fetcher): BugReportTarget;
export function webhook(options: { url: string; headers?: Record<string, string> } & Fetcher): BugReportTarget;
export function reportMarkdown(report: ReceivedBugReport, screenshotUrl?: string): string;
