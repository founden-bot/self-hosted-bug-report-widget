import { addBugReportButton } from "/widget.js";

addBugReportButton({
  endpoint: "/api/bug-report",
  // Anything that helps you find the bug: the version you run, the signed-in user's id.
  context: () => ({ version: "2.7.1" }),
});
