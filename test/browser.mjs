// The widget in a real browser, sending to the example server: `node test/browser.mjs chromium` (or firefox, webkit).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as engines from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const name = process.argv[2] ?? "chromium";
const port = { chromium: 4181, firefox: 4182, webkit: 4183 }[name];
const server = spawn(process.execPath, ["examples/node-server.mjs"], { cwd: root, env: { PATH: process.env.PATH, PORT: String(port) }, stdio: ["ignore", "pipe", "inherit"] });
process.on("exit", () => server.kill());
for (const signal of ["SIGINT", "SIGTERM", "SIGALRM"]) process.on(signal, () => process.exit(1));
setTimeout(() => { console.log(`${name}: took more than 45 seconds, stopped`); process.exit(1); }, 45_000).unref();
await new Promise((resolve) => server.stdout.once("data", resolve));

const PICTURE = await readFile(join(root, "test/picture.png"));
const browser = await engines[name].launch();
let failed = 0;
/** `expected` is a console line the test causes itself. */
const check = async (what, run, expected) => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.setDefaultTimeout(8000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
  try {
    await page.goto(`http://localhost:${port}/?token=secret#x`);
    await run(page);
    assert.deepEqual(problems.filter((line) => !expected?.test(line)), []);
    console.log(`${name}: ok   ${what}`);
  } catch (error) { failed++; console.log(`${name}: FAIL ${what}\n${error.stack}\n${problems.join("\n")}`); }
  await page.close();
};

/** Reads a saved report by the reference the visitor was shown. */
async function saved(page) {
  const reference = (await page.getByText(/^Reference: /).textContent()).replace("Reference: ", "");
  const folder = (await readdir(join(root, "reports"))).find((entry) => entry.startsWith(reference));
  const files = await readdir(join(root, "reports", folder));
  const report = JSON.parse(await readFile(join(root, "reports", folder, "report.json")));
  const picture = files.find((file) => file.startsWith("screenshot"));
  const bytes = picture && await readFile(join(root, "reports", folder, picture));
  await rm(join(root, "reports", folder), { recursive: true });
  return { report, bytes };
}

await check("a report in words only, under a strict Content-Security-Policy", async (page) => {
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("What went wrong?").fill("The total is wrong");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Thank you. Your report was sent.").waitFor();
  const { report, bytes } = await saved(page);
  assert.equal(report.message, "The total is wrong");
  assert.equal(report.context.version, "2.7.1");
  assert.equal(report.context.page, `http://localhost:${port}/`, "the address goes without its query and fragment");
  assert.equal(bytes, undefined);
  await page.getByRole("button", { name: "Close" }).click();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll("div")].some((element) => element.shadowRoot?.activeElement?.className.includes("launch"))), true, "the keyboard is back on the button");
});

await check("a screenshot: drawn on, covered, edited again and sent as one PNG", async (page) => {
  // A headless browser has no screen to choose, so the picture comes from the picture picker, as it does on a phone.
  await page.evaluate(() => { Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true }); });
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("What went wrong?").fill("See the picture");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add a picture" }).click();
  await (await chooser).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PICTURE });
  const editor = page.getByRole("dialog", { name: "SnapApp Annotate" });
  await editor.waitFor();
  const canvas = editor.locator("canvas").first();
  const drag = async (from, to) => {
    const box = await canvas.boundingBox();
    const at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
    await page.mouse.move(...at(from)); await page.mouse.down(); await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2])); await page.mouse.move(...at(to)); await page.mouse.up();
  };
  await drag([0.3, 0.3], [0.6, 0.6]);
  await editor.getByRole("button", { name: "Done" }).click();
  await page.getByRole("img", { name: "Screenshot to send" }).waitFor();
  const first = await page.getByRole("img", { name: "Screenshot to send" }).evaluate((image) => image.src);
  await page.getByRole("button", { name: "Edit" }).click();
  await editor.waitFor();
  await editor.getByRole("button", { name: /^Redact/ }).first().click();
  await drag([0.35, 0.35], [0.7, 0.7]);
  await editor.getByRole("button", { name: "Done" }).click();
  await page.waitForFunction((old) => { const host = [...document.querySelectorAll("div")].map((element) => element.shadowRoot?.querySelector("img")).find(Boolean); return host?.src && host.src !== old; }, first);
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Thank you. Your report was sent.").waitFor();
  const { bytes } = await saved(page);
  assert.deepEqual([...bytes.subarray(1, 4)], [...Buffer.from("PNG")]);
  assert.notDeepEqual(bytes, PICTURE);
});

await check("what was typed survives a server that fails", async (page) => {
  await page.route("**/api/bug-report", (route) => route.fulfill({ status: 502, body: "{}" }));
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("What went wrong?").fill("Still here");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("The report could not be sent. Try again.").waitFor();
  assert.equal(await page.getByLabel("What went wrong?").inputValue(), "Still here");
  await page.unroute("**/api/bug-report");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Thank you. Your report was sent.").waitFor();
  await saved(page);
}, /502 \(Bad Gateway\)/);

await check("the dialog and the button step aside while the screen is taken, and come back when the visitor says no", async (page) => {
  await page.evaluate(() => {
    const open = () => [...document.querySelectorAll("div")].some((element) => element.shadowRoot?.querySelector("dialog[open], .launch") && !element.hidden);
    const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 400 });
    const pen = canvas.getContext("2d");
    window.tick = setInterval(() => { pen.fillStyle = `hsl(${Date.now() % 360} 60% 50%)`; pen.fillRect(0, 0, 640, 400); }, 30);
    window.asked = [];
    const getDisplayMedia = async () => {
      window.asked.push(open());
      if (window.asked.length === 1) throw new DOMException("no", "NotAllowedError");
      return canvas.captureStream(30);
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getDisplayMedia }, configurable: true });
  });
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("What went wrong?").fill("On the screen");
  await page.getByRole("button", { name: "Add a screenshot" }).click();
  await page.waitForFunction(() => window.asked.length === 1);
  await page.getByRole("button", { name: "Add a screenshot" }).click();
  const editor = page.getByRole("dialog", { name: "SnapApp Annotate" });
  await editor.waitFor();
  await editor.getByRole("button", { name: "Done" }).click();
  await page.getByRole("img", { name: "Screenshot to send" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.asked), [false, false]);
  assert.equal(await page.getByLabel("What went wrong?").inputValue(), "On the screen");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Thank you. Your report was sent.").waitFor();
  assert.ok((await saved(page)).bytes.length > 100);
});

await browser.close();
console.log(`${name}: ${failed ? `${failed} failed` : "all passed"}`);
process.exit(failed ? 1 : 0);
