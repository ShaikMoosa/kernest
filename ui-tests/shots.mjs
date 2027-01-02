// Draws each artboard and photographs the same screen in the real app, then puts
// the two side by side in shots/compare.html.
//   npm run shots                  every screen in screens.mjs
//   npm run shots -- FontTech      only the ones named
// The artboards are read from design/*.dc.html, saved from the design canvas.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { staticHtml } from "../scripts/design-static.mjs";
import { launch } from "./app.mjs";
import { SCREENS, openSample } from "./screens.mjs";

const SIZE = { width: 1440, height: 900 };
const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

const names = process.argv.slice(2);
const unknown = names.filter((n) => !SCREENS.some((s) => s.artboard === n));
if (unknown.length) throw new Error(`No such screen in ui-tests/screens.mjs: ${unknown.join(", ")}`);
const wanted = SCREENS.filter((s) => !names.length || names.includes(s.artboard));
for (const dir of ["shots/design", "shots/app"]) mkdirSync(path(dir), { recursive: true });

async function shootDesign() {
  const logo = `data:image/svg+xml;base64,${readFileSync(path("src/assets/kernest-logo.svg")).toString("base64")}`;
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    // The canvas's files are someone else's input: no scripts, no network.
    const context = await browser.newContext({ viewport: SIZE, javaScriptEnabled: false, colorScheme: "light" });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    const css = ["tokens", "ui", "app"].map((f) => { try { return readFileSync(path(`src/styles/${f}.css`), "utf8"); } catch { return ""; } }).join("\n");
    for (const { artboard, size } of wanted) {
      await page.setViewportSize(size ?? SIZE);
      await page.setContent(staticHtml(readFileSync(path(`design/${artboard}.dc.html`), "utf8"), logo, css));
      await page.screenshot({ path: path(`shots/design/${artboard}.png`) });
    }
  } finally {
    await browser.close();
  }
}

/** Screens from one marked `fresh` on get an app of their own, on a sample as it opens. */
const groups = SCREENS.reduce((all, screen) => {
  if (screen.fresh || !all.length) all.push([]);
  all.at(-1).push(screen);
  return all;
}, []);

async function shootApp(screens) {
  const app = await launch();
  try {
    const { page } = app;
    await page.setViewportSize(SIZE);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    // A welcome screen is photographed before the sample is opened.
    if (!screens[0].welcome) await openSample(page);
    // Every screen before a wanted one still opens, so each starts from the same state.
    const last = screens.findLastIndex((s) => wanted.includes(s));
    for (const screen of screens.slice(0, last + 1)) {
      const size = screen.size ?? SIZE;
      await page.setViewportSize(size);
      await screen.open(page, app);
      if (!wanted.includes(screen)) continue;
      // Off the controls, so no tooltip or hover colour is in the picture.
      await page.mouse.move(size.width - 1, size.height - 1);
      await page.waitForTimeout(1000);
      const png = await page.screenshot({ path: path(`shots/app/${screen.artboard}.png`), scale: "css" });
      const got = `${png.readUInt32BE(16)} × ${png.readUInt32BE(20)}`;
      if (got !== `${size.width} × ${size.height}`) throw new Error(`${screen.artboard} was photographed at ${got}.`);
      console.log(`${screen.artboard}: done`);
    }
    if (app.errors.length) throw new Error(`The app reported errors: ${app.errors.join("; ")}`);
  } finally {
    await app.close();
  }
}

const pair = ({ artboard }) => `<section>
<h2>${artboard}</h2>
<div class="two"><figure><figcaption>Design</figcaption><img src="design/${artboard}.png" alt="Design of ${artboard}"></figure>
<figure><figcaption>App</figcaption><img src="app/${artboard}.png" alt="App: ${artboard}"></figure></div>
<label>Lay the app over the design <input type="range" min="0" max="100" value="50"></label>
<div class="over"><img src="design/${artboard}.png" alt=""><img class="top" src="app/${artboard}.png" alt=""></div>
</section>`;

await shootDesign();
for (const screens of groups) if (screens.some((s) => wanted.includes(s))) await shootApp(screens);
writeFileSync(path("shots/compare.html"), `<!doctype html><meta charset="utf-8"><title>Design against app</title>
<style>body{font:14px system-ui;margin:24px}img{display:block;width:100%;border:1px solid #cbd5e1}
.two{display:flex;gap:12px}figure{flex:1;margin:0}label{display:block;margin:16px 0 8px}
.over{position:relative;max-width:1442px}.over .top{position:absolute;inset:0 auto auto 0;opacity:.5}</style>
${wanted.map(pair).join("\n")}
<script>for(const r of document.querySelectorAll("input"))r.oninput=()=>r.closest("section").querySelector(".top").style.opacity=r.value/100;</script>
`);
console.log(`Open ${path("shots/compare.html")}`);
