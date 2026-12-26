import type { AnnotatorOptions } from "snapapp-annotate";

export interface BugReport {
  message: string;
  email?: string;
  /** The finished PNG, with redactions painted in. Null when the visitor added none. */
  screenshot: Blob | null;
  context: Record<string, unknown>;
}

/** What your server answers. `reference` is shown to the visitor when there is one. */
export interface BugReportAnswer { ok?: boolean; reference?: string; [key: string]: unknown }

export interface BugReportOptions {
  /** Your own address that takes the report: see `self-hosted-bug-report-widget/server`. */
  endpoint?: string;
  /** Sends the report yourself, in place of `endpoint`. */
  send?: (report: BugReport) => Promise<BugReportAnswer | void> | BugReportAnswer | void;
  /** Added to every report, such as the app's version or the signed-in user's id. */
  context?: () => Record<string, unknown> | Promise<Record<string, unknown>>;
  /** Send the page's address with its query and fragment. Default: false, since those can hold tokens. */
  wholeAddress?: boolean;
  /** Ask for an email address. Default: true (it is never required). */
  email?: boolean;
  /** Extra headers (such as a CSRF token), credentials and a signal for the request. */
  request?: { headers?: HeadersInit; credentials?: RequestCredentials; signal?: AbortSignal };
  /** Options of the picture editor, such as `licenseKey` or `language`: https://snapapp.im/annotate/docs */
  editor?: Omit<AnnotatorOptions, "state" | "onSave" | "onCancel">;
  /** Your own words for any label. */
  strings?: Partial<Record<
    | "button" | "title" | "message" | "hint" | "email" | "addScreenshot" | "addPicture" | "editScreenshot" | "removeScreenshot"
    | "screenshot" | "privacy" | "alsoSent" | "send" | "sending" | "cancel" | "close" | "sent" | "reference" | "failed" | "pictureFailed", string>>;
  onError?: (error: unknown) => void;
}

/** Opens the report dialog. Call it from a click. Null when the visitor closes it. */
export function openBugReport(options: BugReportOptions): Promise<BugReportAnswer | null>;

/** Puts the button in `target` (an element or a selector), or floating in the corner. Answers with a function that takes it away. */
export function addBugReportButton(options: BugReportOptions & { target?: Element | string }): () => void;

/** Sends a report to an address of yours as multipart form data. */
export function sendReport(endpoint: string, report: BugReport, request?: BugReportOptions["request"]): Promise<BugReportAnswer>;
