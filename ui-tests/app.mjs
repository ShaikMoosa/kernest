// Starts the real desktop app with a throwaway profile and drives it over the
// Chrome DevTools Protocol, which WebView2 speaks.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const EXE = process.env.KERNEST_EXE ?? fileURLToPath(new URL("../target/debug/kernest.exe", import.meta.url));

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

async function connect(port, child) {
  const until = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error("Kernest closed at start. Is another UI test still running?");
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

export async function launch() {
  if (!existsSync(EXE)) throw new Error(`${EXE} is missing. Run "npm run test:ui:build" first.`);
  const root = mkdtempSync(join(tmpdir(), "kernest-ui-"));
  for (const dir of ["appdata", "profile", "export"]) mkdirSync(join(root, dir));
  const port = await freePort();
  const child = spawn(EXE, [], {
    stdio: "ignore",
    env: {
      ...process.env,
      APPDATA: join(root, "appdata"),
      WEBVIEW2_USER_DATA_FOLDER: join(root, "profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });

  const browser = await connect(port, child);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent("page"));
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForLoadState();

  return {
    page,
    errors,
    exportDir: join(root, "export"),
    /** Asks the Rust side directly: what the font holds, whatever the screen shows. */
    invoke: (command, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args ?? {}]),
    async close() {
      await browser.close().catch(() => {});
      // The whole tree: WebView2's helper processes hold the profile open.
      if (child.exitCode === null) {
        const gone = new Promise((r) => child.once("exit", r));
        execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        await gone;
      }
      try {
        rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
      } catch {
        // A leftover temp folder is not a test failure.
      }
    },
  };
}
