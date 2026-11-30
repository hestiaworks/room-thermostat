#!/usr/bin/env node
/**
 * Render the Room Thermostat page against a stand-in Home Assistant
 * (fixture.js) and take its picture, at desktop and phone width.
 *
 *   NODE_PATH=<dir with playwright> node tools/preview/preview.mjs --route "#rooms" --out /tmp/rooms
 *   ... --route "#rooms/bedroom/settings" --js "el._set({ pk: 'temp' })" --out /tmp/pick
 *   ... --route "#house/history" --hover 0.6 --out /tmp/lanes
 *
 * Routes: #rooms · #rooms/<id>/now · #rooms/<id>/settings · #rooms/new ·
 * #house/history · #house/season. --unlinked drops the boiler and
 * underfloor heating links; --js "el._pickHouseMode('away')" shows Away. Writes <out>-desktop.png and <out>-phone.png
 * (iPhone width, WebKit) and prints each page's scrollWidth: anything above
 * the viewport is something sticking out past the screen edge.
 *
 * It proves the page renders and how it looks, not that the websocket calls
 * are right — the stand-in answers them from a fixture, and that fixture is
 * only as true as the last person to update it.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { webkit, devices } = require("playwright");
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../custom_components/room_thermostat/frontend");
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const route = opt("route", "#rooms");
const out = opt("out", "/tmp/room-thermostat");
const js = opt("js", "");
const hover = opt("hover", "");
const light = args.includes("--light");
// --unlinked: the boiler and underfloor heating not linked, to see the "Link" blocks.
const unlinked = args.includes("--unlinked");
const only = opt("only", "");
// Fonts as data URIs: a page loaded with setContent may not read file:// URLs.
const page = readFileSync(resolve(ROOT, "room-thermostat-page.js"), "utf8").replace(
  /url\('\/room_thermostat\/frontend\/fonts\/([^']+)'\)/g,
  (_m, f) => `url('data:font/woff2;base64,${readFileSync(resolve(ROOT, "fonts", f)).toString("base64")}')`);
const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;background:${light ? "#EFF1EE" : "#0E1012"}">
<script>window.__errors = []; addEventListener("error", (e) => __errors.push(e.message)); addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason)));</script>
${unlinked ? "<script>window.PREVIEW_UNLINKED = true;</script>" : ""}<script>${readFileSync(resolve(HERE, "fixture.js"), "utf8")}</script>
<script>history.replaceState(null, "", ${JSON.stringify(route)});</script>
<script>${page}</script>
<room-thermostat-page${light ? ' class="light"' : ""}></room-thermostat-page>
<script>const el = document.querySelector("room-thermostat-page"); el.hass = window.PREVIEW_HASS;
setTimeout(() => { try { ${js} } catch (e) { __errors.push(String(e)); } el._render(); }, 700);</script>`;
const browser = await webkit.launch();
const shapes = [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", devices["iPhone 13"]]].filter(([n]) => !only || n === only);
for (const [name, ctx] of shapes) {
  const context = await browser.newContext(ctx);
  const p = await context.newPage();
  await p.route("http://rt.test/**", (r) => r.fulfill({ contentType: "text/html", body: html }));
  await p.goto(`http://rt.test/room-thermostat${route}`, { waitUntil: "load" });
  await p.waitForTimeout(1300);
  if (hover) {
    await p.evaluate((f) => {
      const svg = document.querySelector("room-thermostat-page").shadowRoot.querySelector("svg[data-lane]");
      svg.scrollIntoView({ block: "center" });
      const b = svg.getBoundingClientRect();
      svg.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, composed: true, clientX: b.left + b.width * f, clientY: b.top + b.height / 2 }));
    }, Number(hover));
    await p.waitForTimeout(200);
  }
  const sw = await p.evaluate(() => document.documentElement.scrollWidth);
  const errors = await p.evaluate(() => window.__errors);
  await p.screenshot({ path: `${out}-${name}.png`, fullPage: !hover });
  console.log(name, "scrollWidth", sw, errors.length ? "ERRORS " + errors.join(" | ") : "");
  await context.close();
}
await browser.close();
