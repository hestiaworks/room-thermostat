// Render tools/brand/*.svg and the logo into custom_components/room_thermostat/brand.
// Run with a Playwright install: node tools/brand/render.mjs
import { webkit } from 'playwright';
import fs from 'fs'; import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'custom_components/room_thermostat/brand');
const FONTS = process.env.FONTS;
const icon = (bg) => fs.readFileSync(path.join(ROOT, 'tools/brand/icon.svg'), 'utf8').replace('fill="#0E1012"/>', 'fill="' + bg + '"/>').replaceAll('#0E1012', bg);
const face = (w) => "@font-face{font-family:Barlow;font-weight:" + w + ";src:url(data:font/woff2;base64," + fs.readFileSync(FONTS + "/barlow-" + w + ".woff2").toString("base64") + ") format('woff2')}";
const logo = (bg, ink) => '<div style="width:440px;height:128px;display:flex;align-items:center;gap:20px;padding-left:40px;box-sizing:border-box;background:' + bg + ';border-top-left-radius:28px">'
  + '<svg viewBox="0 0 256 256" width="72" height="72"><g fill="none" stroke="#F36D21" stroke-width="18" stroke-linecap="round"><path d="M82.7 186.3 A64 64 0 1 1 173.3 186.3"/><path d="M128 141 L158 111"/></g><circle cx="128" cy="141" r="14" fill="#F36D21"/></svg>'
  + '<div style="font-family:Barlow;line-height:1.05"><div style="font-weight:700;font-size:36px;color:' + ink + '">Room</div><div style="font-weight:500;font-size:34px;color:#F36D21">thermostat</div></div></div>';
const b = await webkit.launch();
for (const [suffix, scale] of [['', 1], ['@2x', 2]]) {
  const ctx = await b.newContext({ deviceScaleFactor: scale, viewport: { width: 440, height: 256 } });
  const pg = await ctx.newPage();
  for (const [pre, bg, ink] of [['', '#0E1012', '#F2F5F7'], ['dark_', '#171B1F', '#F2F5F7']]) {
    await pg.setContent('<style>' + face(500) + face(700) + 'body{margin:0;background:transparent}</style><div id=i style="width:256px;height:256px">' + icon(bg) + '</div>');
    await pg.locator('#i').screenshot({ path: path.join(OUT, pre + 'icon' + suffix + '.png'), omitBackground: true });
    await pg.setContent('<style>' + face(500) + face(700) + 'body{margin:0;background:transparent}</style><div id=l>' + logo(bg, ink) + '</div>');
    await pg.evaluate(() => document.fonts.ready);
    await pg.locator('#l > div').screenshot({ path: path.join(OUT, pre + 'logo' + suffix + '.png'), omitBackground: true });
  }
  await ctx.close();
}
await b.close();
