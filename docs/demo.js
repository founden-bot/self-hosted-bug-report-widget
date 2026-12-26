import { addBugReportButton } from "./widget.js";

const result = document.getElementById("result");

/** Shows the issue your tracker would get. Text goes in as text. */
function showIssue({ message, screenshot, context }) {
  const heading = document.createElement("h3");
  heading.textContent = message.split("\n")[0].slice(0, 90);
  const text = document.createElement("p");
  text.textContent = message;
  const details = document.createElement("pre");
  details.textContent = Object.entries(context).map(([key, value]) => `${key}: ${value}`).join("\n");
  const note = document.createElement("p");
  note.className = "note";
  note.textContent = "This is the issue your tracker would get. In this demo nothing was sent.";
  const picture = document.createElement("img");
  if (screenshot) {
    picture.src = URL.createObjectURL(screenshot);
    picture.alt = "The screenshot as sent, with its drawings and covers";
  }
  result.replaceChildren(heading, text, ...(screenshot ? [picture] : []), details, note);
  result.hidden = false;
}

addBugReportButton({
  send: (report) => { showIssue(report); return { reference: "DEMO-1" }; },
  context: () => ({ version: "2.7.1" }),
});
