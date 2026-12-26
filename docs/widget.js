/**
 * Bug report widget, the browser's part: a dialog with a text field and a screenshot the visitor can draw on and redact,
 * sent to an address of your own.
 * https://github.com/founden-bot/self-hosted-bug-report-widget
 */
import { annotate, canCaptureScreen, captureScreen, pickImage } from "snapapp-annotate";

const WORDS = {
  button: "Report a problem",
  title: "Report a problem",
  message: "What went wrong?",
  hint: "What did you do, and what happened instead?",
  email: "Your email, if you want an answer",
  addScreenshot: "Add a screenshot",
  addPicture: "Add a picture",
  editScreenshot: "Edit",
  removeScreenshot: "Remove",
  screenshot: "Screenshot to send",
  privacy: "Cover anything private with Redact. Only the finished picture is sent.",
  alsoSent: "Also sent: the page's address and title, the time, your browser, its language and the window's size.",
  send: "Send",
  sending: "Sending…",
  cancel: "Cancel",
  close: "Close",
  sent: "Thank you. Your report was sent.",
  reference: "Reference:",
  failed: "The report could not be sent. Try again.",
  pictureFailed: "The picture could not be opened.",
};

const CSS = `
:host { all: initial }
:host([hidden]) { display: none }
* { box-sizing: border-box }
dialog, button { font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif }
.launch { min-height: 44px; padding: 0 18px; border: 0; border-radius: 22px; background: var(--bug-report-accent, #0075de); color: var(--bug-report-on-accent, #fff); cursor: pointer }
.launch.floating { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; box-shadow: 0 6px 24px rgb(0 0 0 / .22) }
dialog { width: min(460px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow: auto; padding: 22px; border: 1px solid rgb(0 0 0 / .1); border-radius: 18px; background: #fff; color: #16181d; box-shadow: 0 24px 80px rgb(0 0 0 / .3) }
dialog::backdrop { background: rgb(15 18 25 / .45) }
h2 { margin: 0 0 14px; font-size: 19px; line-height: 1.3; font-weight: 600 }
label { display: block; margin: 0 0 6px }
textarea, input { width: 100%; margin: 0 0 14px; padding: 10px 12px; border: 1px solid #8a8f98; border-radius: 10px; background: #fff; color: inherit; font: inherit; font-size: 16px }
textarea { min-height: 104px; resize: vertical }
figure { margin: 0 0 10px }
img { display: block; width: 100%; max-height: 220px; object-fit: contain; border: 1px solid #d9dce2; border-radius: 10px; background: #f3f4f6 }
.row { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px }
.row button { min-height: 44px; padding: 0 16px; border: 1px solid #8a8f98; border-radius: 22px; background: #fff; color: inherit; cursor: pointer }
.row .send { border-color: transparent; background: var(--bug-report-accent, #0075de); color: var(--bug-report-on-accent, #fff) }
.row button:disabled { opacity: .55; cursor: default }
.end { justify-content: flex-end; margin: 16px 0 0 }
:focus-visible { outline: 3px solid var(--bug-report-accent, #0075de); outline-offset: 2px }
p { margin: 0 0 8px; color: #565c67; font-size: 13px }
[role=alert] { color: #b3261e; font-size: 14px }
[role=alert]:empty { display: none }
@media (prefers-color-scheme: dark) {
  dialog { background: #1c1f26; color: #f0f1f3; border-color: rgb(255 255 255 / .14) }
  textarea, input, .row button { background: #262a33; border-color: #7b828e }
  img { background: #262a33; border-color: #3a3f4a }
  p { color: #b4bac5 }
  [role=alert] { color: #ffb4ab }
}`;

/** An element with its attributes and children. Text goes in as text, never as HTML. */
function make(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "class") element.className = value;
    else if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false && value != null) element.setAttribute(name, value);
  }
  element.append(...children.filter((child) => child != null));
  return element;
}

/** A shadow root that keeps the page's styles out. Its own go in as a style sheet object, which a strict CSP allows. */
function shadowHost() {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];
  return { host, root };
}

/** The page's address without its query and fragment, which can hold tokens, unless you ask for them. */
function pageAddress(whole) {
  return whole ? location.href : location.origin + location.pathname;
}

/** Sends a finished report to `endpoint` as multipart form data. Answers what your server answered. */
export async function sendReport(endpoint, report, { headers, credentials = "same-origin", signal } = {}) {
  const form = new FormData();
  form.append("message", report.message);
  if (report.email) form.append("email", report.email);
  form.append("context", JSON.stringify(report.context));
  if (report.screenshot) form.append("screenshot", report.screenshot, "screenshot.png");
  const response = await fetch(endpoint, { method: "POST", body: form, headers, credentials, signal });
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return response.json().catch(() => ({}));
}

/**
 * Opens the report dialog. Call it from a click. Answers with what your server answered, or null when the visitor closes it.
 */
export function openBugReport(options = {}) {
  if (!options.endpoint && !options.send) throw new Error("openBugReport needs an endpoint, or a send function");
  const words = { ...WORDS, ...options.strings };
  const { host, root } = shadowHost();
  const canShoot = canCaptureScreen();
  /** The picture as taken. It stays in this tab: only what the editor wrote out is sent. */
  let original = null, state = null, screenshot = null, preview = null, busy = false;

  return new Promise((resolve) => {
    const alert = make("div", { role: "alert" });
    const message = make("textarea", { id: "message", required: true, maxlength: 5000, placeholder: words.hint });
    const email = options.email === false ? null : make("input", { id: "email", type: "email", autocomplete: "email", maxlength: 254 });
    const image = make("img", { alt: words.screenshot });
    const figure = make("figure", { hidden: true }, image);
    const add = make("button", { type: "button", onclick: () => shoot() }, canShoot ? words.addScreenshot : words.addPicture);
    const edit = make("button", { type: "button", hidden: true, onclick: () => draw() }, words.editScreenshot);
    const remove = make("button", { type: "button", hidden: true, onclick: () => { original = state = null; show(null); add.focus(); } }, words.removeScreenshot);
    const send = make("button", { type: "submit", class: "send" }, words.send);
    const cancel = make("button", { type: "button", onclick: () => finish(null) }, words.cancel);
    const form = make("form", { onsubmit: submit },
      make("h2", { id: "title" }, words.title),
      make("label", { for: "message" }, words.message), message,
      figure,
      make("div", { class: "row" }, add, edit, remove),
      make("p", {}, words.privacy),
      email && make("label", { for: "email" }, words.email), email,
      make("p", {}, words.alsoSent),
      alert,
      make("div", { class: "row end" }, cancel, send));
    const dialog = make("dialog", { "aria-labelledby": "title", oncancel: (event) => { event.preventDefault(); if (!busy && !message.value.trim() && !screenshot) finish(null); } }, form);

    function show(blob) {
      if (preview) URL.revokeObjectURL(preview);
      screenshot = blob;
      preview = blob ? URL.createObjectURL(blob) : null;
      if (preview) image.src = preview; else image.removeAttribute("src");
      figure.hidden = edit.hidden = remove.hidden = !blob;
      add.hidden = Boolean(blob);
    }

    function finish(answer) {
      if (busy) return;
      show(null);
      if (dialog.open) dialog.close();
      host.remove();
      resolve(answer);
    }

    /** The dialog steps aside while the picture is taken, so it is not in it. */
    async function shoot() {
      alert.textContent = "";
      try {
        if (canShoot) dialog.close();
        const taken = canShoot ? await captureScreen() : await pickImage();
        if (taken) { original = taken; state = null; await draw(); }
      } catch (error) {
        alert.textContent = words.pictureFailed;
        options.onError?.(error);
      } finally {
        if (!dialog.open) dialog.showModal();
        (screenshot ? edit : add).focus();
      }
    }

    async function draw() {
      const result = await annotate(original, { tool: "arrow", tools: ["arrow", "box", "text", "step", "redact", "crop"], redactStyle: "solid", output: { maxWidth: 2560, maxHeight: 2560 }, ...options.editor, state });
      if (result) { state = result.state; show(result.blob); }
    }

    async function submit(event) {
      event.preventDefault();
      if (busy) return;
      busy = true;
      alert.textContent = "";
      send.disabled = cancel.disabled = add.disabled = edit.disabled = remove.disabled = true;
      send.textContent = words.sending;
      try {
        const report = {
          message: message.value.trim(),
          email: email?.value.trim() || undefined,
          screenshot,
          context: {
            page: pageAddress(options.wholeAddress),
            title: document.title,
            window: `${innerWidth}x${innerHeight} at ${devicePixelRatio}x`,
            browser: navigator.userAgent,
            language: navigator.language,
            time: new Date().toISOString(),
            ...(await options.context?.()),
          },
        };
        const answer = await (options.send ? options.send(report) : sendReport(options.endpoint, report, options.request));
        busy = false;
        thank(answer ?? {});
      } catch (error) {
        busy = false;
        send.disabled = cancel.disabled = add.disabled = edit.disabled = remove.disabled = false;
        send.textContent = words.send;
        alert.textContent = words.failed;
        options.onError?.(error);
      }
    }

    function thank(answer) {
      const close = make("button", { type: "button", class: "send", onclick: () => finish(answer) }, words.close);
      form.replaceChildren(
        make("h2", { id: "title", role: "status" }, words.sent),
        answer.reference ? make("p", {}, `${words.reference} ${answer.reference}`) : null,
        make("div", { class: "row end" }, close));
      close.focus();
    }

    root.append(dialog);
    document.body.append(host);
    dialog.showModal();
    message.focus();
  });
}

/** Puts the button on the page: in `target`, or floating in the corner. Answers with a function that takes it away again. */
export function addBugReportButton(options = {}) {
  const { host, root } = shadowHost();
  const target = typeof options.target === "string" ? document.querySelector(options.target) : options.target;
  const button = make("button", {
    type: "button",
    class: target ? "launch" : "launch floating",
    onclick: async () => {
      // Out of sight while the dialog is open, so it is not in the picture either.
      host.hidden = true;
      try { await openBugReport(options); } finally { host.hidden = false; button.focus(); }
    },
  }, options.strings?.button ?? WORDS.button);
  root.append(button);
  (target ?? document.body).append(host);
  return () => host.remove();
}
