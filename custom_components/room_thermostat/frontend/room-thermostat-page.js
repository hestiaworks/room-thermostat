/**
 * Room Thermostat — the page.
 *
 * One file, one shadow root, no build step, on the same foundation as the
 * boiler and underfloor heating pages: one state object, the whole page drawn
 * as a string and morph-patched into the shadow root (never replaced), clicks
 * handled once through data-act, and the shared settings kit (save bar,
 * steppers, field errors, the route in the address). It is drawn from the
 * canvas design "Room Thermostat", which is the source of truth for layout and
 * wording; only what this release has a backend for is built.
 *
 * Two rules of the stylesheet, kept from every page of the system:
 *   1. A border is ALWAYS var(--line), never var(--accent). Accent means
 *      "this is the thing you selected", and is permitted on exactly four
 *      things: a primary button fill, the inset bar of the ONE selected row,
 *      the underline of the ONE active tab, and a focus ring.
 *   2. Accent as text is var(--accent-ink), never var(--accent).
 *
 * Routes:  #rooms · #rooms/<id>/now · #rooms/<id>/settings · #rooms/new
 *          #house/history · #house/season · #house/weather · #house/links   (old #history and #house still open)
 */

const FONT_FACES = `/* Barlow and Roboto Mono are what the design and the page are drawn in.
   They are served from this integration rather than from Google Fonts:
   plenty of Home Assistant installs cannot reach the internet, and the one
   that can should not be telling a third party who is looking at its admin
   page. */
@font-face { font-family:Barlow; font-style:normal; font-weight:400; font-display:swap;
  src:url('/room_thermostat/frontend/fonts/barlow-400.woff2') format('woff2'); }
@font-face { font-family:Barlow; font-style:normal; font-weight:500; font-display:swap;
  src:url('/room_thermostat/frontend/fonts/barlow-500.woff2') format('woff2'); }
@font-face { font-family:Barlow; font-style:normal; font-weight:600; font-display:swap;
  src:url('/room_thermostat/frontend/fonts/barlow-600.woff2') format('woff2'); }
@font-face { font-family:Barlow; font-style:normal; font-weight:700; font-display:swap;
  src:url('/room_thermostat/frontend/fonts/barlow-700.woff2') format('woff2'); }
/* One variable file covers the two weights the mono role uses. Latin only:
   it sets identifiers, which are ASCII. */
@font-face { font-family:'Roboto Mono'; font-style:normal; font-weight:400 500; font-display:swap;
  src:url('/room_thermostat/frontend/fonts/roboto-mono-latin.woff2') format('woff2');
  unicode-range:U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC,
    U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }`;

// @font-face inside a shadow root is ignored by Chromium, so the faces go in the document.
const installFonts = () => {
  const id = "room-thermostat-fonts";
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = FONT_FACES;
  document.head.appendChild(style);
};

const STYLES = `
:host{display:block;height:100%}
.bp{--canvas:#0E1012;--surface:#171B1F;--raised:#242B33;--wash:#33200F;--ink:#F2F5F7;--muted:#949CA3;--disabled:#4A5158;--line:#2F373E;--accent:#F36D21;--accent-ink:#FF9455;--on-accent:#0E1012;--danger:#D24A3F;--ok:#34C759;--ok-wash:#12301E;--pending:#FF9500;--c-floor:#5B9BEF;--c-rad:#F36D21;--c-ac:#B58CFF;--c-hum:#4FC3C9;--c-win:#8FA8C2;--c-mix:#7FD1A5;--c-base:#3A434C;--danger-wash:#3A1714;
min-height:100%;background:var(--canvas);color:var(--ink);font:400 14px/1.5 Barlow,system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-x:clip}
.bp.light{--canvas:#EFF1EE;--surface:#FFFFFF;--raised:#E4E7E2;--wash:#FFE4D4;--ink:#14171A;--muted:#636A65;--disabled:#A8ADA6;--line:#C7CCC6;--accent-ink:#C9560F;--on-accent:#FFFFFF;--danger:#C0392B;--ok:#147A4D;--ok-wash:#DFF7EB;--c-floor:#2E6FE0;--c-ac:#7A4FD6;--c-hum:#0F8A91;--c-win:#4F6A86;--c-mix:#1E8A57;--c-base:#C9CEC8;--danger-wash:#FBE3E0}
.bp *,.bp *::before,.bp *::after{box-sizing:border-box}
.bp{container:page / inline-size}
.bp button,.bp input,.bp select{font-family:Barlow,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.appbar{min-height:calc(56px + env(safe-area-inset-top, 0px));padding:env(safe-area-inset-top, 0px) 32px 0;display:flex;flex-wrap:wrap;align-items:center;gap:12px;border-bottom:1px solid var(--line)}
.mark{width:8px;height:8px;background:var(--accent);flex:none}
.appname{font:700 15px/1 Barlow}
.crumb{display:flex;align-items:center;gap:10px;min-width:0}
.back{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;margin-left:-6px;border:1px solid var(--line);border-radius:2px;background:transparent;color:var(--ink);font:500 20px/1 Barlow,sans-serif;cursor:pointer;flex:none}.back:hover{border-color:var(--muted)}
.crumb a{font:400 13px/1 Barlow;color:var(--accent-ink);text-decoration:none;cursor:pointer;white-space:nowrap}
.crumb a:hover{text-decoration:underline}
.crumb .sep{font:400 13px/1 Barlow;color:var(--disabled)}
.spacer{flex:1}
.bp a{color:var(--accent-ink);text-decoration:none}
.bp a:hover{text-decoration:underline}
.id{font:500 12px/1.4 'Roboto Mono',monospace;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.tabs{height:44px;display:flex;padding:0 32px;border-bottom:1px solid var(--line);overflow-x:auto}
.tabs button{height:100%;border:0;border-radius:0;background:transparent;color:var(--muted);padding:0 16px;font:600 14px/1 Barlow;cursor:pointer}
.tabs button:hover{color:var(--ink)}
.tabs button.active{color:var(--ink);box-shadow:inset 0 -2px 0 var(--accent)}
.btn{height:36px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid var(--line);border-radius:2px;background:var(--raised);color:var(--ink);font:600 14px/1 Barlow;cursor:pointer;white-space:nowrap}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn.quiet{background:transparent;border-color:transparent;color:var(--muted)}
.btn.quiet:hover{color:var(--ink)}
.btn.dangerq{background:transparent;border-color:var(--line);color:var(--danger)}
.btn.danger{background:var(--danger);border-color:var(--danger);color:#fff}
.btn.sm{height:28px;padding:0 12px;font-size:13px}
.btn:disabled{opacity:.45;cursor:default}
.btn:focus-visible,.tabs button:focus-visible,.seg button:focus-visible,.bp input:focus-visible,.rlist .rrow:focus-visible,.lnk:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
main{max-width:1180px;margin:0 auto;padding:32px 32px calc(40px + env(safe-area-inset-bottom, 0px));display:flex;flex-direction:column;gap:26px}
section{min-width:0}
.sl{font:600 11px/1 Barlow;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-bottom:12px;min-height:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sl .est{letter-spacing:0;text-transform:none;font-weight:400;font-size:12px}
.sl .btn{margin-left:auto;letter-spacing:0;text-transform:none}
.band{border:1px solid var(--line);background:var(--surface)}
.band > * + *{border-top:1px solid var(--line)}
.row{min-height:40px;display:flex;align-items:center;gap:12px;padding:6px 16px;flex-wrap:wrap}
.row.tall{min-height:60px;padding-top:12px;padding-bottom:12px}
.row .grow > .sub,.row .grow > .id{margin-top:4px}
.row .val{min-width:64px;text-align:right}
.row .grow{flex:1;min-width:0}
.row .sub{font:400 13px/1.4 Barlow;color:var(--muted)}
.status{flex:none;display:inline-block;min-width:84px;text-align:center;padding:5px 10px;border-radius:999px;white-space:nowrap;font:600 11px/1 Barlow;letter-spacing:.12em;text-transform:uppercase}
.status.online{background:var(--ok-wash);color:var(--ok)}
.status.waiting{background:var(--wash);color:var(--pending)}
.status.offline{background:var(--raised);color:var(--muted)}
.status.holding{background:color-mix(in srgb,var(--c-return) 16%,transparent);color:var(--c-return)}
.row.smember{padding-left:40px;background:var(--canvas)}
.row.smember > .grow{border-left:1px solid var(--line);padding-left:12px}
.grid{display:grid;gap:1px;background:var(--line);border:1px solid var(--line)}
.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.g2{grid-template-columns:repeat(2,minmax(0,1fr))}
.cell{background:var(--surface);padding:16px 20px;display:flex;flex-direction:column;gap:6px;min-width:0}
.lbl{font:600 11px/1 Barlow;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.huge{font:700 56px/1 Barlow}
.big{font:700 30px/1.1 Barlow}
.read{font:700 20px/1.2 Barlow}
.unit{font:600 15px/1 Barlow;color:var(--muted);margin-left:2px}
.small{font:400 13px/1.45 Barlow;color:var(--muted)}
.split{display:flex;flex-wrap:wrap;gap:26px;align-items:stretch}
.split > *{flex:1 1 420px;min-width:0;display:flex;flex-direction:column}
.split > * > .band{flex:1}
.legend{display:flex;flex-wrap:wrap;gap:8px;padding:12px 20px 14px;font:400 12px/1 Barlow;color:var(--muted)}
.sw{width:14px;height:3px;display:inline-block;flex:none}
.sw.box{height:10px;width:10px}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:2px;overflow:hidden;flex:none}
.seg button{height:34px;border:0;border-right:1px solid var(--line);background:var(--surface);color:var(--muted);padding:0 14px;font:600 13px/1 Barlow;cursor:pointer}
.seg button:last-child{border-right:0}
.seg button.on{background:var(--accent);color:var(--on-accent)}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.check{display:inline-flex;align-items:center;gap:8px;font:400 13px/1 Barlow;color:var(--ink);cursor:pointer}
.check input{width:16px;height:16px;accent-color:#F36D21;margin:0}
.check.off{color:var(--disabled);cursor:default}
.form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;padding:20px}
.form .field.wide{grid-column:1 / -1}
.quiet{display:flex;align-items:center;gap:8px}
.inp.time{width:104px}
.mixrow{border-top:1px solid var(--line)}
.status.mixing{background:color-mix(in srgb,var(--c-mix) 18%,transparent);color:var(--c-mix)}
.form.g3f{grid-template-columns:repeat(3,minmax(0,1fr))}
.field{display:flex;flex-direction:column;gap:6px;min-width:0}
.field .fl{font:600 12px/1 Barlow;color:var(--muted);display:flex;align-items:center;min-height:20px}
.field .hint{font:400 12px/1.5 Barlow;color:var(--muted)}
.inp{height:36px;padding:0 10px;border:1px solid var(--line);border-radius:2px;background:var(--canvas);color:var(--ink);font:400 14px/1 Barlow;width:100%}
.inpu{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
.inpu .inp{width:96px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border:0;border-radius:2px;background:var(--raised);color:var(--ink);font:600 12px/1 Barlow;white-space:nowrap}
.chip i{width:8px;height:8px;display:inline-block}
.chip.off{color:var(--muted)}
button.chip{cursor:pointer;height:28px}
button.chip:disabled{cursor:default;opacity:.55}
button.chip:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.legend button.chip{border:0;cursor:pointer}
.rlist .rh,.rlist .rrow{display:grid;grid-template-columns:minmax(0,2.2fr) 110px 150px minmax(0,1.6fr) minmax(0,1.2fr) 20px;align-items:center;gap:12px;padding:12px 16px;min-height:64px;color:var(--ink);text-decoration:none}
.c-target > .small{margin-top:4px}
.rlist .rrow{cursor:pointer}
.rlist .rrow > *{min-width:0}
.rlist .rrow + .rrow{border-top:1px solid var(--line)}
.rlist .rh{min-height:36px;padding-top:0;padding-bottom:0}
.rlist .rrow:hover{background:var(--raised)}
.rlist .nm{font:600 15px/1.3 Barlow}
.rlist .nm + .small{margin-top:4px}
.mini{display:inline-flex;align-items:center;gap:4px}
.mini button{width:32px;height:32px;border:1px solid var(--line);border-radius:2px;background:var(--raised);color:var(--ink);font:600 16px/1 Barlow;cursor:pointer;flex:none}
.mini button:hover{border-color:var(--muted)}
.mini button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.mini .read{min-width:50px;text-align:center;font-size:17px}
.chev{color:var(--muted)}
.stepper{display:flex;align-items:center;gap:0;border:1px solid var(--line);border-radius:2px;width:max-content}
.stepper button{width:40px;height:40px;border:0;background:var(--raised);color:var(--ink);font:600 20px/1 Barlow;cursor:pointer}
.stepper button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.stepper .v{min-width:92px;text-align:center;font:700 22px/1 Barlow}
.danger-zone{display:flex;align-items:center;gap:12px;padding:16px;flex-wrap:wrap}
.sugg{box-shadow:inset 3px 0 0 var(--accent)}
.lnk{background:none;border:0;padding:0;color:var(--accent-ink);font:600 13px/1.4 Barlow;cursor:pointer;text-decoration:underline}
.hb{display:grid;grid-template-columns:110px minmax(0,1fr) 150px;align-items:center;gap:12px;min-height:32px}
.hb-l{font:600 13px/1 Barlow}
.hb-t{height:14px;background:var(--raised);border-radius:2px;overflow:hidden}
.hb-f{height:100%;background:var(--c-floor)}
.hb-v{font:400 14px/1 Barlow;white-space:nowrap}
.chart{padding:16px 20px 12px}
.dd{position:relative;display:inline-block;flex:none;max-width:100%}
.dd.block{display:block}
.dd.block .dd-btn{width:100%}
.dd-btn{height:36px;padding:0 32px 0 12px;background:var(--canvas);border:1px solid var(--line);border-radius:2px;font:500 14px/1 Barlow,sans-serif;color:var(--ink);position:relative;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;cursor:pointer;text-align:left}
.dd-btn.mono{font:500 13px/1 'Roboto Mono',monospace}
.dd-btn::after{content:'▾';position:absolute;right:12px;top:50%;transform:translateY(-50%);color:var(--muted);font-family:Barlow,sans-serif}
.dd-btn:focus-visible,.dd.open .dd-btn{outline:2px solid var(--accent);outline-offset:1px}
.dd.disabled .dd-btn{color:var(--disabled);cursor:default}
.dd.disabled .dd-btn::after{color:var(--disabled)}
.dd-scrim{position:fixed;inset:0;z-index:19}
.dd-menu{position:absolute;top:calc(100% + 4px);left:0;min-width:100%;z-index:20;background:var(--raised);border:1px solid var(--line);border-radius:2px;padding:4px 0;box-shadow:0 8px 24px rgba(0,0,0,.35)}
.bp.light .dd-menu{box-shadow:0 8px 24px rgba(0,0,0,.12)}
.dd-menu.right{left:auto;right:0}
.dd-opt{display:flex;align-items:center;gap:12px;height:36px;padding:0 16px 0 36px;position:relative;color:var(--ink);white-space:nowrap;cursor:pointer}
.dd-opt:hover{background:var(--surface)}
.dd-opt.on{background:var(--wash);box-shadow:inset 3px 0 0 var(--accent)}
.dd-opt.on::before{content:'✓';position:absolute;left:14px;color:var(--accent-ink)}
.status.warn{background:var(--wash);color:var(--pending)}
/* from the canvas: problems, house mode, not-linked blocks, loop rows */
.status.crit{background:var(--danger-wash);color:var(--danger)}
.status.sev{min-width:84px;text-align:center}
.band > .row.notice{border:0;background:none;padding:12px 16px;box-shadow:inset 3px 0 0 var(--accent)}
.band > * + .row.notice,.band > .row.notice + *{border-top:1px solid var(--line)}
.band > .row.notice.warn{box-shadow:inset 3px 0 0 var(--pending)}
.band > .row.notice.crit{box-shadow:inset 3px 0 0 var(--danger)}
.hm .row.tall{flex-wrap:wrap}
.hm .hmf{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.hm .hmf .inp{width:auto;min-width:150px}
.hm .hmf .stp input.inp{width:68px;min-width:0}
.notlinked{display:flex;align-items:center;gap:12px;padding:14px 16px;border:1px dashed var(--line);color:var(--muted);font:400 13px/1.4 Barlow;flex-wrap:wrap}
.split > * > .notlinked{align-self:stretch}
.lrow{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,200px) minmax(84px,auto);align-items:center;gap:12px;min-height:40px;padding:6px 16px}
.lrow > *{min-width:0}
.lrow.lhead{min-height:32px;border-top:1px solid var(--line)}
.small.ilbl{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}
/* from the canvas: schedules and Hold */
.ilbl{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}
.xax{display:flex;justify-content:space-between;margin:8px 0 0 34px;font:400 11px/1 Barlow;color:var(--muted)}
.held{color:var(--accent-ink);display:flex;align-items:center;gap:6px;margin-top:4px;flex-wrap:wrap}
.held button{background:none;border:0;padding:0;color:var(--accent-ink);font:600 13px/1.4 Barlow;cursor:pointer;text-decoration:underline}
.held button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.sched{display:flex;height:22px;background:var(--raised)}
.sched > div{display:flex;align-items:center;justify-content:center;font:600 10px/1 Barlow;color:var(--on-accent);overflow:hidden;white-space:nowrap;border-right:1px solid var(--surface)}
.sched > div:last-child{border-right:0}
.period{display:grid;grid-template-columns:110px auto minmax(0,1fr) 28px;gap:12px;align-items:center;padding:6px 16px}
.period .inpu{flex-wrap:nowrap}
.period > .small{overflow-wrap:anywhere}
.period.lbl{padding-top:14px;padding-bottom:4px}
.period input[type=text].inp{min-width:0}
.holdrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
/* settings kit, shared by the Boiler, Underfloor heating and Room Thermostat pages */
.save-state{font:400 13px/1.2 Barlow,sans-serif;color:var(--muted);white-space:nowrap}
.save-state.dirty{color:var(--accent-ink)}
.save-state.ok{color:var(--ok)}
button.save-state.bad{border:0;background:none;padding:0;color:var(--danger);text-decoration:underline;cursor:pointer;white-space:normal;text-align:right;max-width:280px}
.stp{display:inline-flex;align-items:stretch;flex:none;border:1px solid var(--line);border-radius:2px;background:var(--canvas)}
.stp input.inp{border:0;border-radius:0;width:68px;min-width:0;text-align:center;padding:0 4px;-moz-appearance:textfield;appearance:textfield}
.stp .inp::-webkit-outer-spin-button,.stp .inp::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.stp .sb{width:36px;min-height:36px;border:0;background:var(--raised);color:var(--ink);font:500 18px/1 Barlow,sans-serif;cursor:pointer;touch-action:manipulation;-webkit-user-select:none;user-select:none;padding:0}
.stp .sb:first-child{border-right:1px solid var(--line)}
.stp .sb:last-child{border-left:1px solid var(--line)}
.stp .sb:disabled{color:var(--disabled);cursor:default}
.stp .sb:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.stp.err{border-color:var(--danger)}
.inp.err{border-color:var(--danger)}
.ferr{flex-basis:100%;font:400 13px/1.4 Barlow,sans-serif;color:var(--danger)}
.notice{padding:12px 20px;border:1px solid var(--line);background:var(--wash);font:400 13px/1.5 Barlow;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.notice.error{background:var(--danger-wash);border-color:var(--danger)}
.empty{padding:20px 16px;color:var(--muted)}
.confirm{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 16px;background:var(--wash)}
.confirm .grow{flex:1 1 220px}
.dim{opacity:.5;pointer-events:none}
.band > .row.selected{background:var(--wash);box-shadow:inset 3px 0 0 var(--accent)}
.optional{font:400 12px/1 Barlow;color:var(--muted);margin-left:6px}
.picker{padding:12px 16px;display:flex;flex-direction:column;gap:8px;background:var(--canvas)}
.pk-results{max-height:240px;overflow:auto;border:1px solid var(--line)}
.pk-results button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:8px 12px;border:0;border-top:1px solid var(--line);background:none;color:var(--ink);text-align:left;cursor:pointer;font:400 14px/1.3 Barlow}
.pk-results button:first-child{border-top:0}
.pk-results button:hover{background:var(--raised)}
.pk-results button.on{background:var(--wash)}
.pk-results small{font:400 11px/1.3 'Roboto Mono',monospace;color:var(--muted);overflow-wrap:anywhere}
.bp input[type=number]{-moz-appearance:textfield}
.bp input[type=number]::-webkit-inner-spin-button,.bp input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
/* Info helper: a 20 px "i" after a term; tap opens an explanation. Shared spec across Boiler, UFH and Room Thermostat. */
.info-wrap{position:relative;display:inline-flex;align-items:center;vertical-align:middle;margin-left:6px;flex:none;letter-spacing:0;text-transform:none}
.info{position:relative;width:20px;height:20px;padding:0;border:1px solid var(--line);border-radius:50%;background:transparent;color:var(--muted);font:600 12px/1 Barlow,sans-serif;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none}
.info::before{content:'';position:absolute;inset:-12px}
.info:hover{color:var(--ink);border-color:var(--muted)}
.info:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.info-pop{position:absolute;top:calc(100% + 8px);left:-8px;z-index:20;width:max-content;max-width:min(300px,calc(100vw - 32px));background:var(--raised);border:1px solid var(--line);border-radius:2px;padding:12px 14px;box-shadow:0 8px 24px rgba(0,0,0,.35);font:400 13px/1.45 Barlow,sans-serif;color:var(--ink);white-space:normal;text-align:left}
.bp.light .info-pop{box-shadow:0 8px 24px rgba(0,0,0,.12)}
.info-pop b{display:block;font:600 14px/1.3 Barlow,sans-serif;margin-bottom:4px}
/* the house's explanation, in words */
.prose{padding:16px 20px;font:400 14px/1.6 Barlow;color:var(--muted);max-width:820px}
.prose p{margin:0}
.prose p + p{margin-top:12px}
.prose b{color:var(--ink);font-weight:600}
/* history and weather (0.22), from the canvas */
.bp{--c-set:#F2F5F7;--c-return:#5B9BEF;--hum-band:rgba(79,195,201,.10);--heat-band:rgba(243,109,33,.12)}
.bp.light{--c-set:#14171A;--c-return:#2E6FE0;--c-hum:#0F8A91;--hum-band:rgba(15,138,145,.10)}
.plot{position:relative;height:200px;margin-left:34px}
.plot svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.plot-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center}
.ylab{position:absolute;left:-34px;width:28px;text-align:right;font:400 11px/1 Barlow;color:var(--muted);transform:translateY(-50%)}
.xax.abs{display:block;position:relative;height:11px}
.xax.abs span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.legend span{display:inline-flex;align-items:center;gap:6px}
.lanes{display:flex;flex-direction:column;gap:6px;margin-top:12px}
.lane{display:grid;grid-template-columns:34px minmax(0,1fr);align-items:center}
.lane .ln{font:600 10px/1 Barlow;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);overflow:hidden;white-space:nowrap}
.lane .cells{display:flex;height:12px;background:var(--raised)}
.lane .cells > div{flex:1}
.htable{display:grid;grid-template-columns:minmax(150px,1.6fr) repeat(5,minmax(96px,1fr));gap:12px;align-items:center;padding:10px 16px;min-width:720px}
.htable .was{display:block;font-size:12px}
.wx-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:14px 20px 0}
.wx-read{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px;margin:12px 20px 4px;padding:10px 12px;background:var(--raised);border-radius:2px;min-height:40px}
.band > .wx-read,.band > .wx-stack,.band > .wx-xax,.band > .wx-gk{border-top:0}
.wx-d{font:600 14px/1.2 Barlow}
.wx-v{white-space:nowrap;font:400 13px/1.3 Barlow}
.wx-v b{font-weight:600}
.wx-stack{position:relative;padding:4px 20px 0;margin-right:64px;--pl:54px;--pr:20px}
.wx-pt{font:600 12px/1.3 Barlow;color:var(--muted);margin:14px 0 6px 34px}
.wx-pt .small{font-weight:400}
.wx-p{position:relative;margin-left:34px}
.wx-p svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.wx-rl{position:absolute;left:calc(100% + 6px);transform:translateY(-50%);font:600 12px/1 Barlow;white-space:nowrap}
.wx-g{position:relative;height:22px;margin:6px 0 0 34px}
.wx-gc{position:absolute;top:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:1px}
.wg{display:inline-block;font-style:normal}
.wg.sun{width:9px;height:9px;border-radius:50%;background:var(--pending)}
.wg.cloud{width:12px;height:7px;border-radius:4px;background:var(--muted);opacity:.7}
.wg.wind{font:700 11px/1 Barlow;color:var(--c-hum)}
.wx-gk{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:10px 20px 0 54px}
.wx-gk > span{display:inline-flex;align-items:center;gap:6px}
.wx-cl{position:absolute;right:4px;color:var(--c-ac)}
.wx-x{position:absolute;top:0;bottom:0;width:0;border-left:1px dashed var(--ink);opacity:.55;pointer-events:none}
.wx-snap{position:absolute;top:0;bottom:0;left:var(--pl);right:var(--pr);display:flex}
.wx-snap button{flex:1;min-width:0;border:0;background:transparent;cursor:pointer;padding:0}
.wx-snap button:hover{background:var(--ink);opacity:.05}
.wx-snap button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.wx-xax{position:relative;height:16px;margin:8px 84px 0 54px;font:400 11px/1 Barlow;color:var(--muted)}
.wx-xax span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.lg{display:inline-flex;align-items:center;gap:6px;background:none;border:1px solid var(--line);border-radius:2px;padding:4px 8px;color:var(--muted);font:400 12px/1 Barlow;cursor:pointer}
.lg.off{opacity:.55;text-decoration:line-through}
.lg:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.wx-n{margin-top:auto;opacity:.85}
.wx-was{font-variant-numeric:tabular-nums}
.rk{display:grid;grid-template-columns:170px minmax(0,1fr) 210px;align-items:center;gap:6px 12px;min-height:34px}
.rk-l{font:600 13px/1.2 Barlow;min-width:0}
.rk-v{font:400 14px/1.2 Barlow;white-space:nowrap}
.rk-n{grid-column:2/-1;margin:-4px 0 6px}
.rk .hb-f.hot{background:var(--accent)}
.wx-later{opacity:.9}
.wx-later .chart{padding-top:8px}
.wx-fl{position:absolute;transform:translate(-50%,-120%);white-space:nowrap}
.plot.dual{margin-right:40px}
.ylab.r{left:auto;right:-40px;text-align:left}
.xax.dual{margin-right:40px}
.lanes.dual{padding-right:40px}
.sw.edge{border:1px solid var(--line)}
/* 0.23, from the canvas: whole house confirm, schedule edited on Now, forecast, the chart kit's weather strips */
.bp{--c-out:#E0C25A}
.bp.light{--c-out:#8C6A00}
.seg button.pend{background:var(--wash);color:var(--ink);box-shadow:inset 0 -2px 0 var(--accent)}
.seg button:disabled{color:var(--disabled);cursor:default}
.seg button.on:disabled{background:var(--raised);color:var(--muted)}
.hm .row.confirm{background:var(--wash);box-shadow:inset 3px 0 0 var(--accent);padding:12px 16px}
.hm .row.confirm .grow > div:first-child{font-weight:600}
.sedit-days{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.sedit-foot{justify-content:flex-end}
.tog{flex:none;display:inline-flex;align-items:center;gap:10px;background:none;border:0;padding:0;cursor:pointer;color:var(--ink);font:600 13px/1 Barlow}
.tog .track{position:relative;width:44px;height:26px;border-radius:13px;background:var(--raised);border:1px solid var(--line);transition:background .15s}
.tog .track::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:var(--muted);transition:transform .15s,background .15s}
.tog.on .track{background:var(--accent);border-color:var(--accent)}
.tog.on .track::after{transform:translateX(18px);background:var(--on-accent)}
.tog:focus-visible .track{outline:2px solid var(--accent);outline-offset:2px}
.tog:disabled{opacity:.6;cursor:default}
.fc-prog{height:6px;background:var(--raised);border-radius:3px;overflow:hidden;margin:10px 0 8px;max-width:420px}
.fc-prog > div{height:100%;background:var(--c-floor)}
.fp-ctl{display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:flex-end}
.fp-for{margin-top:4px}
.fpart .grow > .sub{margin-top:4px}
.ck.wxk{--pr:44px}
.ck .wx-g{position:relative;height:22px;margin:6px var(--pr) 0 var(--pl)}
.ck .wx-gk{margin:10px var(--pr) 0 var(--pl)}
.ck .wx-cl{position:absolute;right:4px;color:var(--c-ac)}
@container page (max-width:640px){
 .wx-stack{margin-right:0;padding:4px 16px 0;--pl:50px;--pr:16px}
 .wx-rl{display:none}
 .wx-xax{margin:8px 16px 0 50px}
 .rk{grid-template-columns:minmax(0,1fr) auto}
 .rk-v{white-space:normal;text-align:right}
 .rk-v .small{display:block;white-space:nowrap}
 .rk .hb-t{grid-column:1/-1;grid-row:2}
 .rk-n{grid-column:1/-1}
 .wx-gk{margin:10px 16px 0}
 .xax.abs span:nth-child(even){visibility:hidden}
}
@container page (max-width:760px){
 .appbar,.tabs{padding-left:16px;padding-right:16px}
 main{padding:20px 16px calc(40px + env(safe-area-inset-bottom, 0px));gap:22px}
 .g4{grid-template-columns:repeat(2,minmax(0,1fr))}
 .g3{grid-template-columns:minmax(0,1fr)}
 .form,.form.g3f{grid-template-columns:minmax(0,1fr)}
 .cell{padding:14px 16px}
 .huge{font-size:44px}
 .big{font-size:26px}
 .chart{padding:14px 16px 10px}
 .hide-sm{display:none !important}
 .rlist .rh{display:none}
 .rlist .rrow{grid-template-columns:minmax(0,1fr) auto 16px;row-gap:8px;padding:10px 16px}
 .rlist .rrow .c-next{display:none}
 .rlist .rrow .c-target{grid-column:1/-1;grid-row:2;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
 .rlist .rrow .c-target > .small,.rlist .rrow .held{margin-top:0}
 .period{grid-template-columns:84px auto minmax(0,1fr) 28px;gap:8px}
 .rlist .rrow .c-heat{grid-column:1/-1;grid-row:3}
 .lrow{grid-template-columns:minmax(0,1fr) minmax(84px,auto)}
 .lrow > .small{grid-column:1/-1;grid-row:2}
 .lrow.lhead > :nth-child(2){display:none}
 .row.tall:has(> .status.sev){display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px;row-gap:6px;align-items:center}
 .row.tall:has(> .status.sev) > .status.sev{grid-column:1;grid-row:1;justify-self:start;min-width:0}
 .row.tall:has(> .status.sev) > .grow{grid-column:1 / -1;grid-row:2}
 .row.tall:has(> .status.sev) > :not(.status):not(.grow){grid-column:2;grid-row:1;justify-self:end}
 .dd-menu{max-width:calc(100vw - 32px)}
 .stepper button{width:36px}
 .stepper .v{min-width:72px;font-size:20px}
 .hb{grid-template-columns:64px minmax(0,1fr) 96px}
 .save-state{display:none}
 .save-state.ok,button.save-state.bad{display:inline;max-width:150px}
 .sl{white-space:normal;row-gap:4px}
 .sl .est{line-height:1.4}
 .appbar{flex-wrap:nowrap;gap:8px}
 .appname{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
 .appbar .btn{flex:none}
 .appbar .btn:not(.sm){padding:0 12px}
 .row{flex-wrap:wrap}
 .row > .grow{flex:1 1 220px}
 .confirm{padding:14px 16px}
 .notice{padding:12px 16px}
 .prose{padding:14px 16px}
 .bp input,.bp select{font-size:16px}
 .fp-ctl{flex-basis:100%;justify-content:space-between}
 .hm .row.confirm > .grow{flex-basis:100%}
 .hm .row.confirm > .btn.quiet{margin-left:auto}
}

/* ===== phone header ("Module header" design, as on NSPanel Companion) =====
   On a desk nothing here shows: ☰ is hidden and the save bar sits in the header as it always has. */
.save-bar{display:flex;align-items:center;gap:12px}
.bar-icon,.bar-action > svg{display:none}
@container page (max-width:760px){
 /* One line: ☰ (or ‹ on a sub-page), the name, its status and at most one icon. The actions used
    to share it, and the name was cut down to its first three letters to make room for them. The
    notch's inset goes on top of the 52px, not instead of any of it. */
 .appbar{min-height:calc(52px + env(safe-area-inset-top, 0px));padding:env(safe-area-inset-top, 0px) 8px 0;gap:4px;flex-wrap:nowrap}
 .bar-icon{display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;padding:0;border:0;border-radius:2px;background:transparent;color:var(--ink);cursor:pointer}
 .bar-icon:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
 .appbar .mark{margin-right:6px}
 .appname{font:700 18px/1.2 Barlow;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
 .appbar .status{padding:4px 8px;margin-left:4px}
 /* The header and the tabs stay at the top together: a bar with nothing under it reads as
    detached. 96px plus the notch, always. */
 .chrome{position:sticky;top:0;z-index:10;background:var(--canvas)}
 /* Save and Revert leave the header for the bottom of the screen, and only while there is
    something to save, something just saved or a problem to show. The page keeps room under its
    last row for the bar while it is there. */
 .save-bar{position:fixed;left:0;right:0;bottom:0;z-index:10;gap:8px;padding:10px 16px calc(10px + env(safe-area-inset-bottom, 0px));background:var(--surface);border-top:1px solid var(--line)}
 .save-bar.idle{display:none}
 .save-bar .save-state,.save-bar .save-state.ok,.save-bar button.save-state.bad{display:block;flex:1;min-width:0;max-width:none;font-size:14px;text-align:left;white-space:normal}
 .save-bar .btn{flex:none;height:44px}
 /* A class, not :has(): WebKit left the padding as it was when the bar came and went. */
 .bp.save-room main{padding-bottom:calc(88px + env(safe-area-inset-bottom, 0px))}
 /* A room's pages: ‹ in the place of ☰, and "ROOMS" over the room's name. */
 .appbar > .back{display:none}
 .appbar .crumb{flex-direction:column;align-items:flex-start;gap:2px;min-width:0}
 .appbar .crumb a{font:600 11px/1 Barlow;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);white-space:nowrap}
 .appbar .crumb .sep{display:none}
 .appbar .crumb .appname{display:block;font:700 18px/1.15 Barlow;max-width:100%}
 /* Add room becomes an icon with its name kept for a screen reader. */
 .appbar .bar-action{width:44px;height:44px;padding:0;flex:none;border:0;background:transparent;color:var(--ink)}
 .bar-action > svg{display:block}
 .bar-label{display:none}
}
/* 0.24 · Areas from Home Assistant: the shared area picker (canvas v63, as Rooms and Areas) */
.ac{position:relative;max-width:640px}
.ac-box{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:44px;padding:5px 6px;border:1px solid var(--line);border-radius:2px;background:var(--canvas)}
.ac.open .ac-box{outline:2px solid var(--accent);outline-offset:1px}
.ac.err .ac-box{border-color:var(--danger)}
.ac-box input{flex:1 1 120px;min-width:80px;height:32px;border:0;background:transparent;color:var(--ink);font:400 14px/1 Barlow;padding:0 6px;outline:none}
.bp .ac-box input:focus-visible{outline:none}
.tok{display:inline-flex;align-items:center;gap:6px;padding:4px 4px 4px 10px;border:1px solid var(--line);border-radius:2px;background:var(--raised);max-width:100%;min-width:0}
.tok .tt{display:flex;flex-direction:column;gap:2px;min-width:0}
.tok .tn{font:600 13px/1.2 Barlow;color:var(--ink)}
.tok .tx{width:28px;height:28px;border:0;background:none;color:var(--muted);font:400 16px/1 Barlow;cursor:pointer;flex:none}
.tok .tx:hover{color:var(--ink)}
.tok .tx:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.tok.sug{border-style:dashed;background:var(--wash)}
.sugtag{font:600 10px/1 Barlow;letter-spacing:.1em;text-transform:uppercase;color:var(--accent-ink);margin-left:2px}
.ac-menu{position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:20;background:var(--raised);border:1px solid var(--line);border-radius:2px;padding:4px 0;box-shadow:0 8px 24px rgba(0,0,0,.35);max-height:280px;overflow:auto}
.bp.light .ac-menu{box-shadow:0 8px 24px rgba(0,0,0,.12)}
.ac-opt{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:40px;padding:6px 14px;border:0;background:none;color:var(--ink);font:400 14px/1.3 Barlow;text-align:left;cursor:pointer}
.ac-opt:hover,.ac-opt.hi{background:var(--surface)}
.ac-opt .meta{font:400 12px/1.3 Barlow;color:var(--muted);text-align:right}
.ac-opt:disabled{cursor:default;color:var(--muted)}
.ac-opt:disabled:hover{background:none}
.ac-opt b{font-weight:700;color:var(--accent-ink)}
.ac-none{padding:10px 14px;font:400 13px/1.4 Barlow;color:var(--muted)}
.ac-foot{padding:8px 14px;border-top:1px solid var(--line);font:400 12px/1.4 Barlow;color:var(--muted)}
.fieldblock{display:flex;flex-direction:column;gap:8px;padding:16px 20px}
.fieldblock .fl{font:600 12px/1 Barlow;color:var(--muted)}
.fieldblock .hint{font:400 12px/1.5 Barlow;color:var(--muted)}
.fieldblock .ferr{align-self:flex-start}
.sug{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--line);background:var(--canvas)}
.sug .grow{flex:1;min-width:0}
.mono{font:400 12px/1.4 'Roboto Mono',monospace;color:var(--muted);overflow-wrap:anywhere}
.sug .mono{font-size:13px;color:var(--ink)}
.fb-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ac-row > .ac{flex:1 1 300px;min-width:0}
.fb-hum{display:inline-flex;align-items:center;gap:12px;margin-left:auto;min-width:0;max-width:100%}
.collapsed > span:nth-child(3){white-space:nowrap}
.collapsed{display:flex;align-items:center;gap:12px;width:100%;padding:14px 20px;border:0;background:none;color:var(--muted);font:400 13px/1.4 Barlow;text-align:left;cursor:pointer}
.collapsed .spacer{flex:1}
.band > * + .collapsed{border-top:1px solid var(--line)}
.collapsed:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.exnote{box-shadow:inset 3px 0 0 var(--pending)}
.loopnote{margin:-6px 0 10px}
@container page (max-width:760px){
 .fieldblock{padding-left:16px;padding-right:16px}
 .collapsed{padding-left:16px;padding-right:16px}
 .ac-menu{max-height:240px}
}
`;

/** The phone header's icons: stroke glyphs that take the text colour (the same as NSPanel Companion's). */
const BAR_ICONS = {
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  add: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---- Settings kit, shared by the Boiler, Underfloor heating and Room Thermostat pages -----------
const LOST = "Lost the connection to Home Assistant, reconnecting…";
// Home Assistant rejects in several shapes: {code, message}, {error: {code, message}}, a number.
const errText = (err) => {
  if (err == null) return "Something went wrong.";
  if (typeof err === "string") return err;
  const msg = err.message || err.error?.message || "";
  if (err === 3 || err.code === 3 || err.error?.code === 3 || /connection lost/i.test(msg)) return LOST;
  return msg || (typeof err.code === "string" ? err.code : "") || "Home Assistant refused the request.";
};
const errCode = (err) => (typeof err?.code === "string" ? err.code : typeof err?.error?.code === "string" ? err.error.code : "");
// Unsaved changes = leaves of the draft that differ from what is saved; changing one back makes it 0.
const countDiff = (a, b) => {
  if (a === b) return 0;
  const oa = a !== null && typeof a === "object", ob = b !== null && typeof b === "object";
  if (!oa || !ob) return (a ?? null) === (b ?? null) || (a != null && b != null && Number(a) === Number(b) && !isNaN(Number(a))) ? 0 : 1;
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  let n = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) n += countDiff(a[k], b[k]);
  return n;
};
// − / + around a number input. step, min and max are in the units shown.
const stepperHtml = (inputHtml, { min = null, max = null, value = null, err = "" } = {}) => {
  const v = value === "" || value == null ? null : Number(value);
  return `<span class="stp${err ? " err" : ""}"><button type="button" class="sb" data-sb="-1" aria-label="Less"${v != null && min != null && v <= min ? " disabled" : ""}>−</button>${inputHtml}<button type="button" class="sb" data-sb="1" aria-label="More"${v != null && max != null && v >= max ? " disabled" : ""}>+</button></span>`;
};
const ferrHtml = (err) => (err ? `<span class="ferr" role="alert">${esc(err)}</span>` : "");

// Make `target`'s children look like `source`'s, touching only what differs.
// Nodes are matched by position; a focused input keeps what is being typed.
function morphChildren(target, source) {
  const a = Array.from(target.childNodes);
  const b = Array.from(source.childNodes);
  for (let i = 0; i < b.length; i++) {
    if (!a[i]) { target.appendChild(b[i].cloneNode(true)); continue; }
    morphNode(a[i], b[i]);
  }
  for (let i = a.length - 1; i >= b.length; i--) target.removeChild(a[i]);
}

function morphNode(old, fresh) {
  if (old.nodeType !== fresh.nodeType || old.nodeName !== fresh.nodeName) {
    old.replaceWith(fresh.cloneNode(true));
    return;
  }
  if (old.nodeType === Node.TEXT_NODE || old.nodeType === Node.COMMENT_NODE) {
    if (old.nodeValue !== fresh.nodeValue) old.nodeValue = fresh.nodeValue;
    return;
  }
  if (old.nodeType !== Node.ELEMENT_NODE) return;
  const focused = old === old.getRootNode().activeElement && (old.tagName === "INPUT" || old.tagName === "SELECT");
  for (const { name } of Array.from(old.attributes)) if (!fresh.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of Array.from(fresh.attributes)) {
    if (focused && name === "value") continue;
    if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  }
  if (old.tagName === "INPUT" && !focused) {
    if (old.type === "checkbox") old.checked = fresh.hasAttribute("checked");
    else if (fresh.hasAttribute("value") && old.value !== fresh.getAttribute("value")) old.value = fresh.getAttribute("value");
  }
  if (old.tagName === "STYLE") {
    if (old.textContent !== fresh.textContent) old.textContent = fresh.textContent;
    return;
  }
  morphChildren(old, fresh);
}

// ---- this page's words and numbers -------------------------------------------------------------

/** Home Assistant's mode names, in the design's words and the design's order. */
const MODES = [["heat", "Heat"], ["heat_cool", "Heat / cool"], ["cool", "Cool"], ["dry", "Dry"], ["fan_only", "Fan only"], ["off", "Off"]];
const MODE_WORD = Object.fromEntries(MODES);
/** The air conditioner controls a room may show (const.CONTROLS). */
const CONTROLS = [["fan_mode", "Fan speed"], ["swing_mode", "Swing"], ["swing_horizontal_mode", "Side-to-side swing"], ["preset_mode", "Presets"]];
const STRATEGIES = [["passthrough", "Pass-through"], ["gated", "Gating"]];
/** A room with no schedule yet (model.Room.schedule). */
const SCHED_EMPTY = { on: false, every_day: true, weekdays: [], weekend: [] };
/** The canvas's floor-setback explainer (INFO.setback). */
const SETBACK_INFO = ["Setback on a heated floor", "A floor takes 2–5 hours to warm up again after it cools. A large night drop, such as 3 °C, will not recover by morning, and catching up costs more than it saved. Keep the night setback to about 1 °C, or none."];
/** Hold durations, in the canvas's words; the value is minutes, or "next" for until the next change. */
const HOLD_FOR = [["60", "for 1 h"], ["120", "for 2 h"], ["240", "for 4 h"], ["next", "until next change"]];
/** A new room starts from the record's own defaults (model.Room). */
const NEW_ROOM = {
  schedule: SCHED_EMPTY,
  name: "", temperature_sensor: null, humidity_sensor: null, cooler: null, heaters: [], inverted_heaters: [],
  visible_controls: CONTROLS.map(([k]) => k), cooling_strategy: "gated", offset_correction: false, parked_setpoint: 17,
  cool_cold_tolerance: 0.5, cool_hot_tolerance: 0.5, cool_min_on: 900, cool_min_off: 900,
  heat_cold_tolerance: 0.3, heat_hot_tolerance: 0.3, heat_min_on: 300, heat_min_off: 300,
  valve_travel: 180, allow_ac_heat: false, frost_temperature: 5,
  mix_air: false, mix_run: 600, mix_every: 3600, mix_when: "heating", mix_quiet_from: "23:00", mix_quiet_to: "07:00", mix_fan: null,
  extra_sensors: [], stale_minutes: 90, hold_minutes: 10, windows: [], window_delay_min: 1, window_pause_cooling: true,
  boost_start: 1, boost_stop: 0.3, floor: false, keep_warm: false, keep_warm_margin: 3, follow: null, towel_rail: false,
};
/** The canvas's explainers (INFO.stale, INFO.window), with this house's numbers and what the room really does. */
const HOLD_INFO = ["Offline sensor", "A restart or a Zigbee hiccup can take a sensor offline for a few seconds. For this long it keeps its last reading, so the room's temperature doesn't jump. A helper that combines sensors is read through each of them, so this works inside it too. 0 turns it off."];
const STALE_INFO = ["Silent sensor", "A sensor that has not reported for this long is left out of the room average. If every sensor in the room is silent, the room has no reading: its heating runs 10 min in every hour so nothing can freeze, and the room shows a critical problem."];
const windowInfo = (mins, floorMins) => ["Window pause", `Radiators and the air conditioner pause after a window has been open ${mins === 1 ? "about a minute" : `${plainT(mins)} min`}, so walking through a door does not count.${floorMins == null ? "" : ` Floor loops wait longer (${plainT(floorMins)} min): the floor keeps giving off heat for hours anyway, so closing a loop for a short airing saves almost nothing.`} Everything resumes when the window closes.`];
/** Underfloor heating's own page, where its loops and its floor window delay are changed. */
const UFH_PAGE = "/underfloor-heating#settings";
/** The area picker's state, reset with every screen. */
const AREA_UI = { ac: null, acq: "", acHi: 0, areaSug: null, addMore: false, nameTouched: false, autoPicked: {} };
/** "1, 2, 3 and 4" — the canvas's andList. */
const andList = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0] == null ? "" : String(a[0]));
/** A name as compared with an area's: "Thermostat", case and spacing ignored (model._plain). */
const plainName = (n) => String(n || "").replace(/_/g, " ").toLowerCase().split(/\s+/).filter((w) => w && w !== "thermostat").join(" ");
/** Add room: the name from the areas, "Living room / kitchen". */
const nameFromAreas = (names) => names.map((a, i) => (i === 0 ? a.charAt(0) + a.slice(1).toLowerCase() : a.toLowerCase())).join(" / ");

const number = (value, digits = 1) =>
  value === null || value === undefined || value === "" || Number.isNaN(Number(value)) ? "—" : Number(value).toFixed(digits);
const deg = (value) => (value === null || value === undefined ? "—" : `${number(value)}°`);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---- clock words: 24-hour, English day and month names, as the canvas writes them -------------
const pad2 = (n) => String(n).padStart(2, "0");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hhmm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** "Mon 1 Dec" */
const dayLabel = (d) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
/** "05:40" today, "Sat 05:40" on another day. */
const clockOf = (d) => (sameDay(d, new Date()) ? hhmm(d) : `${DAYS[d.getDay()]} ${hhmm(d)}`);
/** ISO 8601 with the local offset, which is what house/update takes for away_until. */
const isoLocal = (d) => {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00${sign}${pad2(Math.floor(Math.abs(off) / 60))}:${pad2(Math.abs(off) % 60)}`;
};
/** The value a datetime-local input shows. */
const inputLocal = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${hhmm(d)}`;
const tomorrowAt18 = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(18, 0, 0, 0); return d; };
/** 17 → "17", 17.5 → "17.5" */
const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** Today (or another moment) as YYYY-MM-DD in a time zone. */
const isoDayIn = (d, tz) => {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); } catch (_e) { return isoDay(d); }
};
/** A day's ISO date at a local hour, in seconds. */
const dayT = (iso, hour) => { const [y, m, d] = String(iso).split("-").map(Number); return new Date(y, m - 1, d, hour).getTime() / 1000; };
/** One decimal with a real minus sign: −2.7 */
/** A whole number as it is, anything else to one decimal, with a real minus sign: −5, −2.7 */
const numT = (x) => (Number.isInteger(Number(x)) ? `${x < 0 ? "−" : ""}${Math.abs(x)}` : num1(Number(x)));
const num1 = (x) => { const r = Math.round(x * 10) / 10; return `${r < 0 ? "−" : ""}${Math.abs(r).toFixed(1)}`; };
const plainT = (v) => (Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(1));
/** loop 5 · loops 1–4 · loops 1, 3 */
const loopsLabel = (nums) => {
  const n = [...new Set(nums)].sort((a, b) => a - b);
  if (n.length === 1) return `loop ${n[0]}`;
  return n[n.length - 1] - n[0] === n.length - 1 ? `loops ${n[0]}–${n[n.length - 1]}` : `loops ${n.join(", ")}`;
};

// ---- schedules: periods are {from: "HH:MM", temp}; the clock is Home Assistant's -------------
/** "06:30" → 390; anything else → null. */
const minsOf = (s) => {
  const m = /^(\d\d):(\d\d)$/.exec(String(s ?? ""));
  return m && Number(m[1]) <= 23 && Number(m[2]) <= 59 ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const clockText = (m) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
/** "6:30", "630", "0630" → "06:30"; anything else is left as typed, for the check to name. */
const tidyClock = (s) => {
  const m = /^\s*(\d{1,2})[:.]?(\d{2})\s*$/.exec(String(s ?? ""));
  return m && Number(m[1]) <= 23 && Number(m[2]) <= 59 ? `${pad2(Number(m[1]))}:${m[2]}` : s;
};
/** By time; a period with no readable time goes last, where it is easy to find. */
const sortPeriods = (list) => [...(list || [])].sort((a, b) => (minsOf(a.from) ?? 9999) - (minsOf(b.from) ?? 9999));
/** 112 → "1 h 52 min", as the canvas writes a duration. */
const durText = (m) => {
  const h = Math.floor(m / 60), mm = m % 60;
  return (h ? `${h} h` : "") + (mm ? `${h ? " " : ""}${mm} min` : "") || "less than a minute";
};
/**
 * Why a schedule cannot be saved, as the server says it (schedule.schedule_problem), and where:
 * {msg, list, i, part} or null.
 */
const schedProblem = (s) => {
  const bad = (msg, list = null, i = null, part = null) => ({ msg, list, i, part });
  if (!s || typeof s !== "object" || !Array.isArray(s.weekdays || []) || !Array.isArray(s.weekend || [])) return bad("The schedule could not be read.");
  for (const key of ["weekdays", "weekend"]) {
    const seen = new Set();
    for (const [i, p] of (s[key] || []).entries()) {
      const t = minsOf(p?.from);
      if (t === null) return bad("Times are written as HH:MM, from 00:00 to 23:59.", key, i, "from");
      if (seen.has(t)) return bad(`Two periods start at ${clockText(t)}. Give each its own time.`, key, i, "from");
      seen.add(t);
      const v = p.temp;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 5 || v > 30) return bad("A period's target must be between 5 and 30 °C.", key, i, "temp");
    }
  }
  if (s.on) {
    const used = s.every_day !== false ? ["weekdays"] : ["weekdays", "weekend"];
    for (const key of used) {
      if ((s[key] || []).length) continue;
      if (used.length === 1) return bad("Add at least one period.", key);
      return bad(`Add at least one period for ${key === "weekdays" ? "Mon–Fri" : "Sat–Sun"}, or choose Every day.`, key);
    }
  }
  return null;
};
/**
 * The day bar, as the canvas draws it: 00:00–24:00, a period at or above the day's highest
 * temperature in accent, the rest in the base colour, the temperature written where it fits.
 * Before the first period the day carries on from the last one of the day before.
 */
const schedBarHtml = (list, carry = null) => {
  const ps = sortPeriods(list).filter((p) => minsOf(p.from) !== null && typeof p.temp === "number" && Number.isFinite(p.temp));
  if (!ps.length) return `<div class="sched"></div>`;
  const segs = [];
  const first = minsOf(ps[0].from);
  if (first > 0) segs.push([0, first, carry ?? ps[ps.length - 1].temp]);
  ps.forEach((p, i) => segs.push([minsOf(p.from), i + 1 < ps.length ? minsOf(ps[i + 1].from) : 1440, p.temp]));
  const top = Math.max(...segs.map((x) => x[2]));
  return `<div class="sched">${segs.filter(([a, b]) => b > a).map(([a, b, t]) => {
    const w = ((b - a) / 1440) * 100;
    const hi = t >= top;
    return `<div style="width:${w.toFixed(3)}%;background:${hi ? "var(--accent)" : "var(--c-base)"};color:${hi ? "var(--on-accent)" : "var(--ink)"}" title="${clockText(a)} → ${number(t)} °C">${w > 8 ? `${number(t)}°` : ""}</div>`;
  }).join("")}</div><div class="xax" style="margin-left:0"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>`;
};
const zoneFormats = {};
/** A moment on Home Assistant's clock: {day 0–6 (Sun first), mins since midnight, hhmm}. */
const zoned = (d, tz) => {
  try {
    const f = (zoneFormats[tz || ""] ||= new Intl.DateTimeFormat("en-US", { timeZone: tz || undefined, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));
    const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
    const h = Number(parts.hour) % 24, m = Number(parts.minute);
    const day = DAYS.indexOf(parts.weekday);
    if (day < 0 || !Number.isFinite(h) || !Number.isFinite(m)) throw new Error("unreadable");
    return { day, mins: h * 60 + m, hhmm: `${pad2(h)}:${pad2(m)}` };
  } catch (_e) {
    return { day: d.getDay(), mins: d.getHours() * 60 + d.getMinutes(), hhmm: hhmm(d) };
  }
};
const ON_STATES = ["on", "open", "opening"];
const OFF_STATES = ["off", "closed", "closing"];
/** Every temperature sensor of a room, the record's temperature_sensor first. */
const sensorsOf = (room) => [room?.temperature_sensor, ...(room?.extra_sensors || [])].filter(Boolean);
/** A heater's state honouring "wired the other way round". */
const heaterOn = (state, inverted) => Boolean(state) && (inverted ? OFF_STATES : ON_STATES).includes(state.state);
const SEV = {
  critical: ["Critical", "status sev crit", 0],
  warning: ["Warning", "status sev warn", 1],
  info: ["Info", "status sev offline", 2],
};
const FLOOR = "background:var(--c-floor)";
const RAD = "background:var(--c-rad)";
const MIX = "background:var(--c-mix)";
const AC = "background:var(--c-ac)";
const OFF_DOT = "background:var(--disabled)";
const RATE_INFO = ["Heating rate", "How fast the room temperature is changing, measured over the last 30–60 minutes. A heated floor rises slowly, often 0.2–0.5 °C/h; radiators and the air conditioner are faster. Near zero while heating means the heat only just covers what the room loses."];
const CONTROL = { controlled: ["Controlled", "status online"], own_settings: ["Own settings", "status offline"], falling_back: ["Falling back", "status warn"] };

/**
 * Rate of change from a recorder answer: least squares over the last hour, in °C/h.
 * The reading holds until it changes, so the last value is carried to now.
 */
const rateOf = (points, now) => {
  // One point an hour old is a sensor that has not moved: steady, not unknown.
  if (points.length < 1 || now - points[0].t < 1800) return "Rate unknown yet";
  const pts = [...points, { t: now, v: points[points.length - 1].v }];
  const mt = pts.reduce((s, p) => s + p.t, 0) / pts.length;
  const mv = pts.reduce((s, p) => s + p.v, 0) / pts.length;
  const cov = pts.reduce((s, p) => s + (p.t - mt) * (p.v - mv), 0);
  const varT = pts.reduce((s, p) => s + (p.t - mt) ** 2, 0);
  const perHour = varT ? (cov / varT) * 3600 : 0;
  const mins = Math.min(60, Math.round((now - points[0].t) / 60));
  const word = perHour >= 0.05 ? `Rising ${perHour.toFixed(1)} °C/h` : perHour <= -0.05 ? `Falling ${Math.abs(perHour).toFixed(1)} °C/h` : "Steady";
  return `${word} · last ${mins} min`;
};

/** House · History: a colour per room, in the canvas's order. */
const HX_COLOURS = ["var(--accent)", "var(--c-ac)", "var(--ok)", "var(--c-floor)", "var(--pending)", "var(--c-return)", "var(--muted)", "var(--c-hum)", "#D08CB8", "#E8C15F"];
/** The canvas's explanations for the history and weather screens. */
const HX_INFO = {
  humBand: ["Humidity band", "40–60 % is comfortable and healthy indoors. Below about 35 % for hours the air is dry: static, dry eyes and throat, common in winter. Above about 70 % for hours, moisture condenses on cold walls and windows and mould can start, especially in a bathroom. At normal room temperatures humidity barely changes how warm the air feels."],
  heatRate: ["Typical heating rate", "How fast this room usually warms while its heat source runs: the median over the last 7 days. 1 divided by this number is roughly how many hours one degree takes, so +0.35 °C/h is about 3 hours per degree."],
  coolRate: ["Cooling rate", "How fast the room loses heat with all heating off, measured overnight and shown with the outside temperature at the time. Rooms that cool fastest lose the most heat, often through a door or window. Later this tells the system how early to start heating before a schedule change."],
  overshoot: ["Overshoot after heating stops", "How far the room keeps rising after its heat source switches off. A heated floor keeps releasing heat for hours after the valve closes, so it often overshoots by half a degree or more; radiators barely do. This is the data a later \"close early\" feature learns from."],
  wxRooms: ["Rooms that feel the cold most", "For each room: how many more hours its heating runs for every 1 °C colder outside, and how much more on windy days. A room high on this list loses heat fastest. It is the place to look for draughts or missing insulation, and it shows whether a fix worked."],
  wxForecast: ["Forecast", "The next 48 hours are predicted from the Met.no forecast and how this house reacted to similar weather before. It needs 30 heating days that cover at least a 10 °C spread of outside temperatures; until then it only collects. It is off until you switch it on, and each part only suggests until you set it to act on its own."],
};

/** Where an address points. Old addresses (#house, #history) still open the screen they meant. */
const parseRoute = (hash) => {
  const [a, b, c] = String(hash || "").replace(/^#/, "").split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch (_e) { return p; } });
  if (a === "history") return { view: "house", tab: "history" };
  if (a === "house") return { view: "house", tab: ["history", "weather", "links"].includes(b) ? b : "season" };
  if (a === "rooms" && b === "new") return { view: "room", id: "new", tab: "settings" };
  if (a === "rooms" && b) return { view: "room", id: b, tab: ["settings", "history"].includes(c) ? c : "now" };
  return { view: "rooms" };
};
const hashOf = (r) => (r.view === "house" ? `#house/${r.tab}`
  : r.view === "room" ? (r.id === "new" ? "#rooms/new" : `#rooms/${encodeURIComponent(r.id)}/${r.tab}`) : "#rooms");

// =================================================================================================
// Chart kit — one chart that behaves as the Boiler History chart does: ‹ − + › to move and zoom,
// drag (and pinch) to move, Ctrl/⌘ + wheel to zoom, double-click to show everything, tap a column
// to read every visible series (with "was" values when comparing), a crosshair, and legend chips
// that switch series on and off. Self-contained, so it can be copied whole into the Boiler and
// Underfloor heating pages: add CK_STYLES to the page's styles, make one `new ChartKit({ render })`,
// send it the stack's pointer, wheel and dblclick events and every click whose data-act starts
// with "ck-". A chart is drawn with `kit.html(key, config)`; what it shows (zoom, the moment being
// read, hidden series) is kept per key in the kit, so a live update redraws without losing it.
// =================================================================================================
const CK_STYLES = `
.ck{--pl:34px;--pr:0px;position:relative}
.ck.dual{--pr:40px}
.ck-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-bottom:10px}
.ck-top > .small{flex:1 1 260px;min-width:0}
.ck-ctl{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.seg.zoom button{min-width:36px;font-size:16px;padding:0 10px}
.seg.zoom button:disabled{color:var(--disabled);cursor:default}
.bc-read{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;min-height:40px;padding:8px 12px;background:var(--canvas);border:1px solid var(--line);margin-bottom:14px;font:400 13px/1.3 Barlow}
.bc-t{font:500 13px/1 'Roboto Mono',monospace;color:var(--ink)}
.bc-v{display:inline-flex;align-items:center;gap:6px;color:var(--muted);white-space:nowrap}
.bc-v b{color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums}
.bc-v .was{font-size:12px}
.bc-v.wrap{white-space:normal;display:inline}
.ck-stack{position:relative;touch-action:pan-y;cursor:grab;-webkit-user-select:none;user-select:none}
.ck-stack.dragging{cursor:grabbing}
.ck-pt{font:600 12px/1.3 Barlow;color:var(--muted);margin:14px 0 6px var(--pl)}
.ck-pt:first-child{margin-top:0}
.ck-pt .small{font-weight:400}
.ck-p{position:relative;margin:0 var(--pr) 0 var(--pl)}
.ck-p svg{position:absolute;inset:0;width:100%;height:100%;overflow:hidden}
.ck-y{position:absolute;left:calc(-1 * var(--pl));width:calc(var(--pl) - 6px);text-align:right;font:400 11px/1 Barlow;color:var(--muted);transform:translateY(-50%);white-space:nowrap}
.ck-y.r{left:auto;right:calc(-1 * var(--pr));width:calc(var(--pr) - 6px);text-align:left}
.ck-rl{position:absolute;left:calc(100% + 6px);transform:translateY(-50%);font:600 12px/1 Barlow;white-space:nowrap}
.ck-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;font:400 13px/1.45 Barlow;color:var(--muted)}
.ck-lanes{display:flex;flex-direction:column;gap:6px;margin:12px var(--pr) 0 0}
.ck-lane{display:grid;grid-template-columns:var(--pl) minmax(0,1fr);align-items:center}
.ck-lane .ln{font:600 10px/1 Barlow;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);overflow:hidden;white-space:nowrap}
.ck-lane svg{display:block;width:100%;height:12px;background:var(--raised)}
.cx{position:absolute;top:0;bottom:0;width:0;border-left:1px dashed var(--ink);opacity:.6;pointer-events:none;z-index:2}
.csnap{position:absolute;top:0;bottom:0;left:var(--pl);right:var(--pr);display:flex;z-index:3}
.csnap button{flex:1;min-width:0;border:0;background:transparent;padding:0;cursor:crosshair}
.csnap button:hover{background:rgba(127,127,127,.08)}
.csnap button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.ck-xax{position:relative;height:14px;margin:8px var(--pr) 0 var(--pl);font:400 11px/1 Barlow;color:var(--muted)}
.ck-xax span{position:absolute;top:0;white-space:nowrap}
.lg{display:inline-flex;align-items:center;gap:6px;background:none;border:1px solid var(--line);border-radius:2px;padding:4px 8px;color:var(--muted);font:400 12px/1 Barlow;cursor:pointer}
.lg.off{opacity:.55;text-decoration:line-through}
.lg:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.lg-hint{align-self:center}
.charthint{color:var(--muted);font:400 12px/1.4 Barlow;margin-left:auto;align-self:center}
.sw.dash{background:none;border-top:2px dashed var(--c-set);height:0}
.sw.odash{background:none;border-top:2px dashed var(--c-out);height:0}
.sw.fdash{background:none;border-top:2px dashed var(--c-floor);height:0}
@container page (max-width:760px){
 .charthint{margin-left:0;flex-basis:100%}
 .ck-xax span.alt{display:none}
 .ck.slim{--pr:0px}
 .ck.slim .ck-rl{display:none}
}
`;

class ChartKit {
  /** host: { render() } — the page redraws itself; the kit only keeps what each chart shows. */
  constructor(host) {
    this.host = host;
    this.st = {};
    this.cfg = {};
    this.g = null;
    this.moved = false;
    this.dragEnd = 0;
  }

  static esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /** What one chart shows: span and offset from the end (seconds), the moment read, hidden series. */
  state(key) {
    return (this.st[key] ||= { span: null, off: 0, at: null, hidden: new Set() });
  }

  /** A new range: show all of it and read the default moment again. Hidden series stay hidden. */
  reset(key) {
    const s = this.state(key);
    Object.assign(s, { span: null, off: 0, at: null });
  }

  _clamp(key) {
    const s = this.state(key), c = this.cfg[key];
    if (!c) return s;
    const full = Math.max(1, c.end - c.start);
    const min = Math.min(c.min || full, full);
    let span = s.span == null ? full : Math.min(Math.max(s.span, min), full);
    if (c.unit) span = Math.min(full, Math.max(c.unit, Math.round(span / c.unit) * c.unit));
    s.span = span >= full ? null : span;
    let off = Math.min(Math.max(s.off, 0), full - span);
    if (c.unit) off = Math.round(off / c.unit) * c.unit;
    s.off = Math.min(Math.max(off, 0), full - span);
    return s;
  }

  /** The window being shown: t0…t1 and x(t) across a 1000-wide plot. */
  win(key) {
    const c = this.cfg[key];
    const s = this._clamp(key);
    const full = Math.max(1, c.end - c.start);
    const span = s.span == null ? full : s.span;
    const t1 = c.end - s.off, t0 = t1 - span;
    return { t0, t1, span, full, off: s.off, hidden: s.hidden,
      x: (t) => ((t - t0) / span) * 1000, f: (t) => (t - t0) / span,
      atStart: s.off >= full - span - 0.5, atEnd: s.off <= 0.5 };
  }

  // ---- clicks: ck-nav (key:how), ck-pick (key:t), ck-series (key:id), ck-reset (key) ----------

  click(act, v) {
    const i = v.indexOf(":");
    const key = i < 0 ? v : v.slice(0, i), arg = i < 0 ? "" : v.slice(i + 1);
    if (!this.cfg[key]) return;
    const s = this.state(key);
    if (act === "ck-pick") {
      // A drag ends on a column; that is not a tap.
      if (Date.now() - this.dragEnd < 400) return;
      s.at = Number(arg);
    } else if (act === "ck-series") {
      s.hidden.has(arg) ? s.hidden.delete(arg) : s.hidden.add(arg);
    } else if (act === "ck-reset") {
      this.reset(key);
    } else if (act === "ck-nav") {
      const w = this.win(key);
      if (arg === "back") s.off = w.off + w.span / 2;
      else if (arg === "fwd") s.off = w.off - w.span / 2;
      else {
        const span = arg === "in" ? w.span / 2 : w.span * 2;
        // Zoom about the moment being read; with none, the right edge stays put.
        const mid = s.at != null && s.at >= w.t0 && s.at <= w.t1 ? s.at : null;
        s.span = span;
        s.off = mid == null ? w.off : this.cfg[key].end - (mid + span / 2);
      }
    }
    this._clamp(key);
    this.host.render();
  }

  // ---- gestures --------------------------------------------------------------------------------

  down(e) {
    const stack = e.target.closest?.("[data-ck]");
    if (!stack || !this.cfg[stack.dataset.ck]) return;
    const key = stack.dataset.ck;
    // A first finger starts a new gesture. A finger whose lift never reached the page (the element
    // under it redrawn mid-drag) must not linger and turn this tap into a pinch.
    if (!this.g || this.g.key !== key || e.isPrimary) this.g = { key, pointers: new Map() };
    const g = this.g;
    g.stack = stack;
    g.pointers.set(e.pointerId, { x: e.clientX, x0: e.clientX });
    for (const p of g.pointers.values()) p.x0 = p.x;
    const w = this.win(key);
    g.start = { span: w.span, off: w.off, width: stack.getBoundingClientRect().width || 1 };
    if (g.pointers.size === 2) { const [p, q] = [...g.pointers.values()]; g.pinch0 = Math.abs(p.x - q.x) || 1; }
    this.moved = false;
  }

  move(e) {
    const g = this.g;
    if (!g || !g.pointers.has(e.pointerId)) return;
    g.pointers.get(e.pointerId).x = e.clientX;
    const s = this.state(g.key);
    if (g.pointers.size === 1) {
      const dx = e.clientX - g.pointers.get(e.pointerId).x0;
      if (Math.abs(dx) < 6 && !this.moved) return;
      // Hold the finger only once it drags: held from the start, a plain click lands on the
      // chart instead of the moment under it, and the read-out never moves.
      if (!g.drag) { try { g.stack.setPointerCapture(e.pointerId); } catch (_) { /* not every browser allows it */ } }
      this.moved = true;
      g.drag = true;
      s.span = g.start.span;
      s.off = g.start.off + (dx / g.start.width) * g.start.span; // drag right = back in time
    } else if (g.pointers.size === 2 && g.pinch0) {
      const [p, q] = [...g.pointers.values()];
      this.moved = true;
      g.drag = true;
      s.span = g.start.span * (g.pinch0 / (Math.abs(p.x - q.x) || 1));
    }
    this._clamp(g.key);
    this._frame ||= requestAnimationFrame(() => { this._frame = null; this.host.render(); });
  }

  up(e) {
    const g = this.g;
    if (!g) return;
    g.pointers.delete(e.pointerId);
    if (!g.pointers.size) {
      const was = g.drag;
      this.g = null;
      if (was) { this.dragEnd = Date.now(); this.moved = false; this.host.render(); }
    }
  }

  wheel(e) {
    const stack = e.target.closest?.("[data-ck]");
    if (!stack || !this.cfg[stack.dataset.ck] || !(e.ctrlKey || e.metaKey)) return; // plain scrolling scrolls the page
    e.preventDefault();
    const w = this.win(stack.dataset.ck);
    this.state(stack.dataset.ck).span = w.span * (e.deltaY > 0 ? 1.25 : 1 / 1.25);
    this._clamp(stack.dataset.ck);
    this.host.render();
  }

  dbl(e) {
    const stack = e.target.closest?.("[data-ck]");
    if (!stack || !this.cfg[stack.dataset.ck]) return;
    this.reset(stack.dataset.ck);
    this.host.render();
  }

  // ---- helpers for the charts' own drawing -----------------------------------------------------

  /** Evenly spaced values over start…end as [t, v] at each bucket's middle. */
  static buckets(values, start, end) {
    const n = (values || []).length;
    const step = (end - start) / Math.max(1, n);
    return (values || []).map((v, i) => [start + (i + 0.5) * step, typeof v === "number" && Number.isFinite(v) ? v : null]);
  }

  /** The point nearest t, within `within` seconds; null when there is none or it has no value. */
  static at(points, t, within = Infinity) {
    if (!points || !points.length) return null;
    let lo = 0, hi = points.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid][0] < t) lo = mid + 1; else hi = mid; }
    const cand = [points[lo], points[lo - 1]].filter(Boolean).sort((a, b) => Math.abs(a[0] - t) - Math.abs(b[0] - t))[0];
    return cand && Math.abs(cand[0] - t) <= within ? cand : null;
  }

  /** Path data for the points inside the window (one either side), broken where nothing was recorded. */
  static path(points, w, y) {
    const out = [];
    let open = false;
    const n = (points || []).length;
    for (let i = 0; i < n; i++) {
      const [t, v] = points[i];
      const next = points[i + 1], prev = points[i - 1];
      if (t < w.t0 && !(next && next[0] >= w.t0)) continue;
      if (t > w.t1 && !(prev && prev[0] <= w.t1)) continue;
      if (v === null || v === undefined) { open = false; continue; }
      out.push(`${open ? "L" : "M"}${w.x(t).toFixed(1)} ${y(v).toFixed(1)}`);
      open = true;
    }
    return out.join(" ");
  }

  /** Values of the points inside the window. */
  static seen(points, w) {
    return (points || []).filter(([t, v]) => t >= w.t0 && t <= w.t1 && typeof v === "number").map(([, v]) => v);
  }

  /** Spans [a, b] as rects across the plot. */
  static spans(spans, w, height, fill) {
    return (spans || []).filter(([a, b]) => b > w.t0 && a < w.t1).map(([a, b]) => {
      const x0 = Math.max(0, w.x(a)), x1 = Math.min(1000, w.x(b));
      return `<rect x="${x0.toFixed(1)}" y="0" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${height}" fill="${fill}"></rect>`;
    }).join("");
  }

  /** A tick ladder: lo…hi in `step`s, with y(v) for a plot `height` high. */
  static scale(lo, hi, height, step) {
    const y = (v) => height - ((v - lo) / Math.max(1e-9, hi - lo)) * height;
    const ticks = [];
    for (let v = hi; v >= lo - 1e-9; v -= step) ticks.push({ v: Math.round(v * 100) / 100, y: y(v), top: `${((y(v) / height) * 100).toFixed(2)}%` });
    return { lo, hi, y, ticks };
  }

  static grid(ticks, extra = "") {
    return ticks.map((t) => `<line x1="0" x2="1000" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"${extra}></line>`).join("");
  }

  static ylabs(ticks, fmt, right = false) {
    return ticks.map((t) => `<div class="ck-y${right ? " r" : ""}" style="top:${t.top}">${ChartKit.esc(fmt(t.v))}</div>`).join("");
  }

  static two(n) { return String(n).padStart(2, "0"); }

  /** Clock-aligned time labels for the window, as the Underfloor heating page's _clockAxis. */
  static axis(w, { now = null } = {}) {
    const D = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const hours = w.span / 3600;
    const marks = [];
    const d = new Date(w.t0 * 1000);
    const hm = (x) => `${ChartKit.two(x.getHours())}:${ChartKit.two(x.getMinutes())}`;
    if (hours <= 80) {
      const every = hours <= 3 ? 0.5 : hours <= 8 ? 1 : hours <= 30 ? 3 : 12;
      d.setMinutes(0, 0, 0);
      for (let t = d.getTime() / 1000; t <= w.t1; t += 1800) {
        const x = new Date(t * 1000), h = x.getHours() + x.getMinutes() / 60;
        if (t < w.t0 || Math.abs(h / every - Math.round(h / every)) > 1e-6) continue;
        marks.push([t, every >= 12 ? `${D[x.getDay()]} ${hm(x)}` : hm(x)]);
      }
    } else {
      const days = w.span / 86400;
      const every = days <= 10 ? 1 : days <= 20 ? 2 : days <= 45 ? 5 : days <= 100 ? 14 : 30;
      d.setHours(12, 0, 0, 0);
      const marksAll = [];
      for (; d.getTime() / 1000 <= w.t1; d.setDate(d.getDate() + 1)) if (d.getTime() / 1000 >= w.t0) marksAll.push(new Date(d));
      // Counted back from the latest day, so the newest day is always labelled.
      marksAll.reverse().forEach((x, k) => { if (k % every === 0) marks.push([x.getTime() / 1000, days <= 10 ? `${D[x.getDay()]} ${x.getDate()}` : `${x.getDate()} ${M[x.getMonth()]}`]); });
      marks.reverse();
    }
    const out = [];
    let k = 0;
    if (now != null && now >= w.t0 && now <= w.t1) out.push(`<span style="left:${(w.f(now) * 100).toFixed(2)}%;transform:${w.f(now) < 0.02 ? "none" : "translateX(-50%)"}">now</span>`);
    for (const [t, label] of marks) {
      const p = w.f(t) * 100;
      if (now != null && Math.abs(p - w.f(now) * 100) < 9) continue;
      const tr = p < 2 ? "none" : p > 98 ? "translateX(-100%)" : "translateX(-50%)";
      out.push(`<span${k++ % 2 ? ' class="alt"' : ""} style="left:${p.toFixed(2)}%;transform:${tr}">${ChartKit.esc(label)}</span>`);
    }
    return out.join("");
  }

  // ---- the chart -------------------------------------------------------------------------------

  /**
   * config:
   *   start, end      the whole range (seconds); min: the shortest window; unit: snap the window to whole units
   *   summary(w)      the line above the chart
   *   controls        extra html beside ‹ − + › (range presets, dates)
   *   readout(t, w)   → { t, time, vals: [{k, v, was, swc, sw}], tail } for the moment t
   *   defaultAt       "end" (latest, the default) or "start" (now, for a forecast); latest: the word after it
   *   panels(w)       the plots, lanes and labels inside the stack (w.at is the moment read)
   *   snaps(w)        the moments the tap columns read (default 48 even columns)
   *   axis(w)         the time labels (default ChartKit.axis)
   *   legend          [{id, label, swc, sw}] chips; extras: html after them; hint: the words at the end
   *   cls             "dual" for a right-hand axis, "slim" to drop the right gutter on a phone
   */
  html(key, c) {
    this.cfg[key] = { start: c.start, end: c.end, min: c.min, unit: c.unit };
    const s = this.state(key);
    const w = this.win(key);
    const E = ChartKit.esc;
    const atRaw = s.at != null && s.at >= w.t0 && s.at <= w.t1 ? s.at : null;
    const fallback = c.defaultAt === "start" ? w.t0 : w.t1;
    const rd = c.readout(atRaw ?? fallback, w) || { t: atRaw ?? fallback, time: "", vals: [] };
    const edge = c.defaultAt === "start" ? w.atStart : w.atEnd;
    w.at = rd.t;
    const nav = `<div class="seg zoom" role="group" aria-label="Move and zoom the chart">
      <button type="button" data-act="ck-nav" data-v="${E(key)}:back" aria-label="Earlier"${w.atStart ? " disabled" : ""}>‹</button><button type="button" data-act="ck-nav" data-v="${E(key)}:out" aria-label="Zoom out"${w.span >= w.full ? " disabled" : ""}>−</button><button type="button" data-act="ck-nav" data-v="${E(key)}:in" aria-label="Zoom in"${w.span <= Math.min(c.min || w.full, w.full) + 1 ? " disabled" : ""}>+</button><button type="button" data-act="ck-nav" data-v="${E(key)}:fwd" aria-label="Later"${w.atEnd ? " disabled" : ""}>›</button></div>`;
    const read = `<div class="bc-read" aria-live="polite"><span class="bc-t">${E(rd.time)}${atRaw == null && edge && c.latest ? E(c.latest) : ""}</span>${
      rd.vals.map((v) => `<span class="bc-v">${v.swc ? `<i class="${E(v.swc)}" style="${E(v.sw || "")}"></i>` : ""}${E(v.k)} <b>${E(v.v)}</b>${v.was != null ? `<span class="was">was ${E(v.was)}</span>` : ""}</span>`).join("")}${
      rd.tail ? `<span class="bc-v small wrap">${E(rd.tail)}</span>` : ""}</div>`;
    const snaps = c.snaps ? c.snaps(w) : Array.from({ length: 48 }, (_, k) => w.t0 + ((k + 0.5) * w.span) / 48);
    const label = c.snapLabel || ((t) => new Date(t * 1000).toLocaleString());
    const cross = rd.t >= w.t0 && rd.t <= w.t1 ? `<div class="cx" style="left:calc(var(--pl) + (100% - var(--pl) - var(--pr)) * ${w.f(rd.t).toFixed(4)})"></div>` : "";
    const dragging = this.g && this.g.key === key && this.g.drag;
    const changed = w.span < w.full || w.off > 0.5;
    const chips = (c.legend || []).map((g) => {
      const off = s.hidden.has(g.id);
      return `<button type="button" class="lg${off ? " off" : ""}" aria-pressed="${!off}" data-act="ck-series" data-v="${E(key)}:${E(g.id)}"><i class="${E(g.swc)}" style="${E(off ? "" : g.sw || "")}"></i>${E(g.label)}</button>`;
    }).join("");
    const hint = changed ? `<button type="button" class="btn sm quiet" data-act="ck-reset" data-v="${E(key)}">${E(c.resetWord || "Show the whole range")}</button>`
      : E(`${c.hint || "Tap the chart to read it"} · ‹ › to move, − + to zoom · or drag the chart`);
    return `<div class="chart"><div class="ck${c.cls ? ` ${c.cls}` : ""}">
      <div class="ck-top"><span class="small">${E(c.summary ? c.summary(w) : "")}</span><div class="ck-ctl">${nav}${c.controls || ""}</div></div>
      ${read}
      <div class="ck-stack${dragging ? " dragging" : ""}" data-ck="${E(key)}">
        ${c.panels(w)}
        ${cross}
        <div class="csnap">${snaps.map((t) => `<button type="button" data-act="ck-pick" data-v="${E(key)}:${Math.round(t)}" aria-label="Read ${E(label(t))}"></button>`).join("")}</div>
      </div>
      <div class="ck-xax">${c.axis ? c.axis(w) : ChartKit.axis(w)}</div>${c.after || ""}
    </div></div>
    <div class="legend"><span class="small lg-hint">Show:</span>${chips}${c.extras || ""}<span class="charthint">${hint}</span></div>`;
  }
}
// ===================================================== end of the Chart kit ======================

// =================================================================================================
// Period picker kit — the one period picker every chart page uses, as the Boiler's History had it:
// ‹ › step the period, the period button opens presets beside a two-month calendar (one month, as a
// sheet from the bottom, on a phone), and "vs" opens what to compare with. Self-contained, so it is
// copied whole between the Boiler, Room Thermostat and Underfloor heating pages: add PK_STYLES to the
// page's styles, make one `new PeriodKit({ render, tz })`, send it every click whose data-act starts
// with "pp-" and call `kit.place(root)` after each render. A picker is drawn with `kit.bar(key, cfg)`
// and read with `kit.sel(key, cfg)`; what it holds (the period, the comparison, an open panel and its
// draft) is kept per key in the kit, so a redraw keeps it. Days are Home Assistant's (tz()).
// cfg:
//   presets   the periods offered, in order: h6 h24 d3 (rolling up to now), today yesterday last7
//             last30 last90 month lastmonth since, custom (the calendar)
//   initial   the preset a fresh picker shows
//   compare   the comparisons offered, in order: previous before_module lastyear custom none; [] = none
//   first     the earliest day that can be picked (YYYY-MM-DD), or null
//   maxDays   the longest period in days, or null
//   since     the first day of "Since this module", or null (the preset is then off)
//   before    [first, last] days of "Before this module", or null (the comparison is then off)
//   yearDays  last year as this many days back (364 keeps the weekday); default the same date
//   note      (draft, isCompare) => words added to the panel's footer, or null
//   onChange  (sel) => …, after a period or a comparison is applied or stepped
// sel: { preset, label, rolling, hours (rolling) | null, days [first, last] | null, start, end (seconds),
//   cmp: { kind: previous | lastyear | before_module | custom | none, label, days [first, last] | null,
//   shiftDays (custom on hours: the same hours that many days before) | null, start, end (seconds) | null } }
// =================================================================================================
const PK_STYLES = `
.pk-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.pk-group{position:relative;display:inline-flex;gap:4px;align-items:center;min-width:0}
.pk-vs{font:400 13px/1.45 Barlow,sans-serif;color:var(--muted)}
.pk-nav{height:28px;width:36px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:2px;background:var(--raised);color:var(--ink);font:600 16px/1 Barlow,sans-serif;cursor:pointer;white-space:nowrap}
.pk-nav:disabled{color:var(--disabled);opacity:.45;cursor:default}
.pk-btn{height:36px;min-width:0;padding:0 32px 0 12px;background:var(--canvas);border:1px solid var(--line);border-radius:2px;font:600 14px/1 Barlow,sans-serif;color:var(--ink);position:relative;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;text-align:left}
.pk-btn::after{content:'▾';position:absolute;right:12px;top:50%;transform:translateY(-50%);color:var(--muted)}
.pk-nav:focus-visible,.pk-btn:focus-visible,.pk-act:focus-visible,.pk-presets button:focus-visible,.pk-grid button:focus-visible,.pk-mh button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.pk-scrim{position:fixed;inset:0;z-index:29}
.pk-panel{position:absolute;top:calc(100% + 8px);left:0;z-index:30;display:grid;width:max-content;grid-template-columns:220px auto;background:var(--surface);border:1px solid var(--line);box-shadow:0 8px 24px rgba(0,0,0,.35);max-width:calc(100vw - 32px);text-align:left}
.pk-presets{display:flex;flex-direction:column;padding:8px;border-right:1px solid var(--line);gap:2px}
.pk-title{font:600 11px/1 Barlow,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);padding:8px 10px 6px}
.pk-presets button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;padding:8px 10px;border:0;border-radius:2px;background:none;color:var(--ink);font:400 14px/1.2 Barlow,sans-serif;cursor:pointer}
.pk-presets button .meta{font-size:12px;color:var(--muted)}
.pk-presets button.on{background:var(--wash);box-shadow:inset 3px 0 0 var(--accent)}
.pk-presets button:disabled{color:var(--disabled);cursor:default}
.pk-presets button:disabled .meta{color:var(--disabled)}
.pk-cals{display:flex;flex-direction:column;min-width:0}
.pk-months{display:flex;gap:24px;padding:16px 20px}
.pk-mh{display:flex;align-items:center;justify-content:space-between;gap:8px;font:600 14px/1 Barlow,sans-serif;color:var(--ink);margin-bottom:12px;min-height:28px}
.pk-mh button{width:28px;height:28px;border:0;background:none;color:var(--ink);font-size:16px;cursor:pointer;border-radius:2px}
.pk-mh button:disabled{visibility:hidden}
.pk-month.second .pk-mh button[data-v$="|-1"]{visibility:hidden}
.pk-grid{display:grid;grid-template-columns:repeat(7,36px);gap:2px}
.pk-grid .dow{font:600 11px/1 Barlow,sans-serif;color:var(--muted);text-align:center;padding:6px 0}
.pk-grid button{height:36px;border:0;background:none;color:var(--ink);font:400 14px/1 Barlow,sans-serif;cursor:pointer;border-radius:2px;font-variant-numeric:tabular-nums}
.pk-grid button.in{background:var(--wash)}
.pk-grid button.end{background:var(--accent);color:var(--on-accent);font-weight:700}
.pk-grid button.today{box-shadow:inset 0 0 0 1px var(--line)}
.pk-grid button:disabled{color:var(--disabled);cursor:default}
.pk-grid .blank{visibility:hidden}
.pk-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 20px;border-top:1px solid var(--line)}
.pk-foot .pk-sel{min-width:0;flex:1 1 180px;font:400 13px/1.45 Barlow,sans-serif;color:var(--muted)}
.pk-act{height:28px;padding:0 12px;display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:2px;background:var(--raised);color:var(--ink);font:600 13px/1 Barlow,sans-serif;cursor:pointer;white-space:nowrap}
.pk-act.quiet{background:transparent;border-color:transparent;color:var(--muted)}
.pk-act.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.pk-act:disabled{opacity:.45;cursor:default}
@container page (max-width:760px){
 .pk-panel{position:fixed;left:0;right:0;top:auto;bottom:0;width:auto;max-width:none;max-height:88vh;overflow:auto;grid-template-columns:1fr;border-radius:12px 12px 0 0;padding-bottom:env(safe-area-inset-bottom, 0px)}
 .pk-presets{flex-direction:row;flex-wrap:wrap;border-right:0;border-bottom:1px solid var(--line);gap:6px}
 .pk-title{width:100%}
 .pk-presets button{border:1px solid var(--line);padding:8px 12px}
 .pk-presets button .meta{display:none}
 .pk-months{justify-content:center;padding:16px}
 .pk-month.first{display:none}
 .pk-month.second .pk-mh button[data-v$="|-1"]:not(:disabled){visibility:visible}
 .pk-scrim{background:rgba(0,0,0,.5)}
 .pk-month{flex:1;max-width:420px}
 .pk-grid{grid-template-columns:repeat(7,minmax(36px,1fr))}
 .pk-foot{padding:12px 16px}
}
`;

class PeriodKit {
  /** host: { render(), tz() } — the page redraws itself and knows Home Assistant's time zone. */
  constructor(host) {
    this.host = host;
    this.st = {};
    this.cfg = {};
    this.open = null; // { key, which: "range" | "cmp", draft }
  }

  static PRESETS = {
    h6: ["Last 6 h", 6], h24: ["Last 24 h", 24], d3: ["Last 3 days", 72],
    today: ["Today"], yesterday: ["Yesterday"], last7: ["Last 7 days"], last30: ["Last 30 days"], last90: ["Last 90 days"],
    month: ["This month"], lastmonth: ["Last month"], since: ["Since this module"], custom: ["Custom range"],
  };

  static COMPARE = { previous: "Previous period", before_module: "Before this module ≈", lastyear: "Same period last year", custom: "Custom range", none: "Nothing" };

  static esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---- days as YYYY-MM-DD; noon keeps a day clear of DST edges -----------------------------------

  static dOf(iso) { return new Date(iso + "T12:00"); }
  static isoOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
  static addDays(iso, n) { const d = PeriodKit.dOf(iso); d.setDate(d.getDate() + n); return PeriodKit.isoOf(d); }
  static addMonths(iso, n) { const d = PeriodKit.dOf(iso); d.setDate(1); d.setMonth(d.getMonth() + n); return PeriodKit.isoOf(d); }
  static monthEnd(iso) { const d = PeriodKit.dOf(iso); d.setMonth(d.getMonth() + 1, 0); return PeriodKit.isoOf(d); }
  static daysIn(a, b) { return Math.round((PeriodKit.dOf(b) - PeriodKit.dOf(a)) / 86400000) + 1; }
  static minIso(a, b) { return a < b ? a : b; }
  static maxIso(a, b) { return a > b ? a : b; }
  static yearBack(iso) { const d = PeriodKit.dOf(iso); d.setFullYear(d.getFullYear() - 1); return PeriodKit.isoOf(d); }
  static dayMon(iso) { const d = PeriodKit.dOf(iso); return `${d.getDate()} ${d.toLocaleDateString([], { month: "short" })}`; }
  static monthName(iso, withYear) { return PeriodKit.dOf(iso).toLocaleDateString([], withYear ? { month: "long", year: "numeric" } : { month: "long" }); }

  /** "16 Nov", "10 – 16 Nov", "28 Oct – 3 Nov", "October" (a whole month), with the year when not this one. */
  static fmtRange(a, b, thisYear = String(new Date().getFullYear())) {
    const yr = !a.startsWith(thisYear) || !b.startsWith(thisYear);
    if (a === b) return PeriodKit.dayMon(a) + (yr ? ` ${a.slice(0, 4)}` : "");
    if (a.endsWith("-01") && b === PeriodKit.monthEnd(a)) return PeriodKit.monthName(a, yr);
    if (a.slice(0, 7) === b.slice(0, 7)) return `${PeriodKit.dOf(a).getDate()} – ${PeriodKit.dayMon(b)}${yr ? ` ${b.slice(0, 4)}` : ""}`;
    return `${PeriodKit.dayMon(a)} – ${PeriodKit.dayMon(b)}${yr ? ` ${b.slice(0, 4)}` : ""}`;
  }

  // ---- moments in Home Assistant's time zone ------------------------------------------------------

  static dayIn(t, tz) {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t * 1000)); }
    catch (_e) { return PeriodKit.isoOf(new Date(t * 1000)); }
  }

  static hmIn(t, tz) {
    try { return new Intl.DateTimeFormat("en-GB", { timeZone: tz || undefined, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t * 1000)); }
    catch (_e) { const d = new Date(t * 1000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
  }

  /** Seconds at a day's midnight in a time zone; asking the zone's clock twice covers a DST edge. */
  static midnight(iso, tz) {
    const [y, mo, d] = iso.split("-").map(Number);
    const want = Date.UTC(y, mo - 1, d);
    try {
      const f = new Intl.DateTimeFormat("en-US", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
      let t = want;
      for (let i = 0; i < 3; i++) {
        const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
        const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
        if (!Number.isFinite(wall)) throw new Error("unreadable");
        if (wall === want) break;
        t += want - wall;
      }
      return t / 1000;
    } catch (_e) {
      return new Date(y, mo - 1, d).getTime() / 1000;
    }
  }

  /** "30 Nov 14:00 – 20:00", "29 Nov 14:00 – 30 Nov 14:00" */
  static fmtMoments(t0, t1, tz) {
    const a = PeriodKit.dayIn(t0, tz), b = PeriodKit.dayIn(t1, tz);
    const yr = b.slice(0, 4) !== PeriodKit.dayIn(Date.now() / 1000, tz).slice(0, 4) ? ` ${b.slice(0, 4)}` : "";
    return a === b ? `${PeriodKit.dayMon(a)}${yr} ${PeriodKit.hmIn(t0, tz)} – ${PeriodKit.hmIn(t1, tz)}`
      : `${PeriodKit.dayMon(a)} ${PeriodKit.hmIn(t0, tz)} – ${PeriodKit.dayMon(b)}${yr} ${PeriodKit.hmIn(t1, tz)}`;
  }

  // ---- state --------------------------------------------------------------------------------------

  tz() { return this.host.tz?.(); }
  today() { return PeriodKit.dayIn(Date.now() / 1000, this.tz()); }
  /** Now, to the minute: a question about a rolling period stays the same for a minute. */
  now() { return Math.floor(Date.now() / 60000) * 60; }

  state(key, cfg) {
    if (cfg) this.cfg[key] = cfg;
    const c = this.cfg[key] || {};
    if (!this.st[key]) {
      const p = c.initial || (c.presets || ["last7"])[0];
      this.st[key] = { period: this._periodOf(p, c) || { preset: "custom", start: this.today(), end: this.today() }, cmp: { kind: "none" } };
    }
    return this.st[key];
  }

  /** Set a picker from the page (a preset key, or {start, end} days), as if it had been applied. */
  set(key, { period, cmp } = {}, quiet = false) {
    const s = this.state(key), c = this.cfg[key] || {};
    if (period) s.period = typeof period === "string" ? this._periodOf(period, c) || s.period : { preset: "custom", ...period };
    if (cmp) s.cmp = typeof cmp === "string" ? { kind: cmp } : cmp;
    if (!quiet) this._changed(key);
  }

  _hours(preset) { return PeriodKit.PRESETS[preset]?.[1] || null; }

  /** A preset's period: rolling hours, or days; null when it cannot be had (Since, before a takeover). */
  _periodOf(preset, c) {
    if (this._hours(preset)) return { preset, hours: this._hours(preset) };
    const t = this.today(), A = PeriodKit.addDays, M = PeriodKit.addMonths;
    const r = {
      today: [t, t], yesterday: [A(t, -1), A(t, -1)], last7: [A(t, -6), t], last30: [A(t, -29), t], last90: [A(t, -89), t],
      month: [t.slice(0, 8) + "01", t], lastmonth: [M(t, -1), PeriodKit.monthEnd(M(t, -1))],
      since: c.since ? [c.since, t] : null,
    }[preset];
    return r ? { preset, start: r[0], end: r[1] } : null;
  }

  /** The period as moments: rolling hours end now; days run from the first midnight to the one after the last. */
  _window(p) {
    if (p.hours) { const end = this.now(); return [end - p.hours * 3600, end]; }
    if (p.t0 != null) return [p.t0, p.t1];
    const tz = this.tz();
    return [PeriodKit.midnight(p.start, tz), PeriodKit.midnight(PeriodKit.addDays(p.end, 1), tz)];
  }

  _periodLabel(p) {
    if (p.hours) return PeriodKit.PRESETS[p.preset][0];
    if (p.t0 != null) return PeriodKit.fmtMoments(p.t0, p.t1, this.tz());
    if (p.preset === "today" && p.start === this.today()) return "Today";
    if (p.preset === "yesterday") return "Yesterday";
    if (p.preset === "month") return PeriodKit.monthName(p.start);
    if (p.preset === "since") return `Since ${PeriodKit.dayMon(p.start)}`;
    return PeriodKit.fmtRange(p.start, p.end, this.today().slice(0, 4));
  }

  /** The comparison's days (days periods) or moments (hours), or null when there is none. */
  _cmpOf(cmp, p, c) {
    const kind = cmp.kind;
    if (kind === "none" || !kind) return null;
    const hours = p.hours || p.t0 != null;
    if (hours) {
      const [t0, t1] = this._window(p), len = t1 - t0;
      const back = (days) => ({ start: t0 - days * 86400, end: t1 - days * 86400, shiftDays: days });
      if (kind === "previous") return { start: t0 - len, end: t1 - len };
      if (kind === "lastyear") {
        const d = PeriodKit.dayIn(t1, this.tz());
        return back(c.yearDays || PeriodKit.daysIn(PeriodKit.yearBack(d), d) - 1);
      }
      if (kind === "custom" && cmp.start) return back(PeriodKit.daysIn(cmp.start, PeriodKit.dayIn(t1 - 1, this.tz())) - 1);
      if (kind === "before_module" && c.before) return { days: c.before };
      return null;
    }
    const n = PeriodKit.daysIn(p.start, p.end), A = PeriodKit.addDays;
    if (kind === "previous") return { days: [A(p.start, -n), A(p.start, -1)] };
    if (kind === "lastyear") return { days: c.yearDays ? [A(p.start, -c.yearDays), A(p.end, -c.yearDays)] : [PeriodKit.yearBack(p.start), PeriodKit.yearBack(p.end)] };
    if (kind === "custom" && cmp.start) return { days: [cmp.start, cmp.end] };
    if (kind === "before_module" && c.before) return { days: c.before };
    return null;
  }

  _cmpLabel(cmp, p, c) {
    const kind = cmp.kind || "none";
    if (kind === "custom") {
      const r = this._cmpOf(cmp, p, c);
      if (!r) return "Custom range";
      return r.days ? PeriodKit.fmtRange(...r.days, this.today().slice(0, 4)) : `Same hours on ${PeriodKit.dayMon(cmp.start)}`;
    }
    return PeriodKit.COMPARE[kind] || PeriodKit.COMPARE.previous;
  }

  /** What a picker shows, for the page's questions. */
  sel(key, cfg) {
    const s = this.state(key, cfg), c = this.cfg[key] || {}, p = s.period;
    const [start, end] = this._window(p);
    const allowed = c.compare || [];
    const kind = allowed.includes(s.cmp.kind) ? s.cmp.kind : "none";
    const r = kind === "none" ? null : this._cmpOf({ ...s.cmp, kind }, p, c);
    const tz = this.tz();
    const cmp = !r ? { kind: "none", label: PeriodKit.COMPARE.none, days: null, shiftDays: null, start: null, end: null }
      : { kind, label: this._cmpLabel({ ...s.cmp, kind }, p, c), days: r.days || null, shiftDays: r.shiftDays ?? null,
        start: r.days ? PeriodKit.midnight(r.days[0], tz) : r.start, end: r.days ? PeriodKit.midnight(PeriodKit.addDays(r.days[1], 1), tz) : r.end };
    return { preset: p.preset, label: this._periodLabel(p), rolling: !!p.hours, hours: p.hours || null,
      days: p.hours || p.t0 != null ? null : [p.start, p.end], start, end, cmp };
  }

  _changed(key) {
    const c = this.cfg[key];
    if (c?.onChange) c.onChange(this.sel(key));
  }

  // ---- clicks: pp-open (key|range|cmp), pp-close, pp-preset (key|preset), pp-day (key|iso),
  //      pp-month (key|±1), pp-apply (key), pp-step (key|±1) -------------------------------------

  click(act, v) {
    const i = v.indexOf("|");
    const key = i < 0 ? v : v.slice(0, i), arg = i < 0 ? "" : v.slice(i + 1);
    if (!this.cfg[key]) return;
    const o = this.open && this.open.key === key ? this.open : null, d = o?.draft;
    if (act === "pp-open") return this._openPanel(key, arg);
    if (act === "pp-close") { this.open = null; }
    else if (act === "pp-step") return this._step(key, Number(arg));
    else if (act === "pp-preset" && d) this._pickPreset(key, arg);
    else if (act === "pp-day" && d) this._pickDay(key, arg);
    else if (act === "pp-month" && d) d.month = PeriodKit.addMonths(d.month, Number(arg));
    else if (act === "pp-apply" && d) return this._apply(key);
    this.host.render();
  }

  _openPanel(key, which) {
    if (this.open && this.open.key === key && this.open.which === which) { this.open = null; this.host.render(); return; }
    const s = this.state(key), c = this.cfg[key], p = s.period, t = this.today();
    let draft;
    if (which === "range") {
      draft = p.hours ? { preset: p.preset, start: null, end: null, hours: p.hours }
        : p.t0 != null ? { preset: "custom", start: PeriodKit.dayIn(p.t0, this.tz()), end: PeriodKit.dayIn(p.t1 - 1, this.tz()) }
          : { preset: p.preset, start: p.start, end: p.end };
    } else {
      const kind = (c.compare || []).includes(s.cmp.kind) ? s.cmp.kind : "none";
      const r = this._cmpOf({ ...s.cmp, kind }, p, c);
      draft = { preset: kind, start: r?.days?.[0] || (kind === "custom" ? s.cmp.start : null) || null, end: r?.days?.[1] || (kind === "custom" ? s.cmp.end : null) || null };
    }
    draft.half = false;
    draft.month = (draft.end || t).slice(0, 8) + "01";
    this.open = { key, which, draft };
    this.host.render();
  }

  _single(key) {
    // A comparison for a period of hours is the same hours on another day: one day is picked.
    const p = this.state(key).period;
    return this.open?.which === "cmp" && (p.hours || p.t0 != null);
  }

  _pickPreset(key, k) {
    const d = this.open.draft, c = this.cfg[key], p = this.state(key).period;
    d.preset = k; d.half = false; d.hours = null;
    if (this.open.which === "range") {
      const r = this._periodOf(k, c);
      if (r?.hours) { d.hours = r.hours; d.start = d.end = null; }
      else if (r) { d.start = r.start; d.end = r.end; d.month = r.end.slice(0, 8) + "01"; }
    } else if (k === "none") {
      d.start = d.end = null;
    } else if (k !== "custom") {
      const r = this._cmpOf({ kind: k }, p, c);
      if (r?.days) { d.start = r.days[0]; d.end = r.days[1]; d.month = d.end.slice(0, 8) + "01"; }
      else if (r) { d.start = d.end = PeriodKit.dayIn(r.end - 1, this.tz()); d.month = d.end.slice(0, 8) + "01"; }
    }
  }

  _pickDay(key, iso) {
    const d = this.open.draft, c = this.cfg[key];
    if (this._single(key)) { d.start = d.end = iso; d.half = false; }
    else if (d.half && d.start) {
      let a = PeriodKit.minIso(d.start, iso), b = PeriodKit.maxIso(d.start, iso);
      if (c.maxDays && PeriodKit.daysIn(a, b) > c.maxDays) { if (iso < d.start) a = PeriodKit.addDays(b, -(c.maxDays - 1)); else b = PeriodKit.addDays(a, c.maxDays - 1); }
      d.start = a; d.end = b; d.half = false;
    } else { d.start = d.end = iso; d.half = true; }
    d.preset = "custom"; d.hours = null;
  }

  _apply(key) {
    const o = this.open, d = o.draft, s = this.state(key);
    if (o.which === "range") {
      if (d.hours) s.period = { preset: d.preset, hours: d.hours };
      else if (d.start) s.period = { preset: d.preset, start: d.start, end: d.end };
      else return;
    } else {
      if (d.preset === "custom" && !d.start) return;
      s.cmp = d.preset === "custom" ? { kind: "custom", start: d.start, end: d.end } : { kind: d.preset };
    }
    this.open = null;
    this._changed(key);
    this.host.render();
  }

  /** ‹ › a period's length earlier or later: a month by months, rolling hours to the hours before. */
  _step(key, dir) {
    const s = this.state(key), c = this.cfg[key], p = s.period, t = this.today();
    if (p.hours || p.t0 != null) {
      const [t0, t1] = this._window(p), len = t1 - t0, now = this.now();
      if (dir > 0 && t1 >= now) return;
      const a = t0 + dir * len, b = t1 + dir * len;
      // Back at now: the rolling preset it came from again.
      s.period = b >= now - 60 ? { preset: p.from || p.preset, hours: len / 3600 } : { preset: "moments", from: p.from || p.preset, t0: a, t1: b };
    } else {
      let start, end;
      if (p.start.endsWith("-01") && (p.end === PeriodKit.monthEnd(p.start) || p.preset === "month")) {
        start = PeriodKit.addMonths(p.start, dir);
        end = PeriodKit.minIso(PeriodKit.monthEnd(start), t);
      } else {
        const n = PeriodKit.daysIn(p.start, p.end);
        start = PeriodKit.addDays(p.start, dir * n);
        end = PeriodKit.addDays(p.end, dir * n);
      }
      if (start > t || (dir < 0 && c.first && end < c.first)) return;
      end = PeriodKit.minIso(end, t);
      const preset = (c.presets || []).filter((k) => !this._hours(k) && k !== "custom")
        .find((k) => { const r = this._periodOf(k, c); return r && r.start === start && r.end === end; }) || "custom";
      s.period = { preset, start, end };
    }
    this.open = null;
    this._changed(key);
    this.host.render();
  }

  // ---- drawing ------------------------------------------------------------------------------------

  /** The picker: ‹ period › and, when comparisons are offered, "vs" and the comparison. */
  bar(key, cfg) {
    const s = this.state(key, cfg), c = this.cfg[key], p = s.period, E = PeriodKit.esc;
    const o = this.open && this.open.key === key ? this.open.which : null;
    const t = this.today();
    const atEnd = p.hours || (p.t0 != null ? false : p.end >= t);
    const atStart = !p.hours && p.t0 == null && c.first && p.start <= c.first;
    const sel = this.sel(key);
    const cmp = (c.compare || []).length ? `<span class="pk-vs">vs</span>
      <div class="pk-group"><button type="button" class="pk-btn" data-act="pp-open" data-v="${E(key)}|cmp" aria-label="Compare with: ${E(sel.cmp.label)}" aria-haspopup="dialog" aria-expanded="${o === "cmp"}">${E(sel.cmp.label)}</button>${o === "cmp" ? this._panel(key) : ""}</div>` : "";
    return `<div class="pk-bar" data-pk="${E(key)}">
      <div class="pk-group"><button type="button" class="pk-nav" data-act="pp-step" data-v="${E(key)}|-1" aria-label="Previous period" ${atStart ? "disabled" : ""}>‹</button>
        <button type="button" class="pk-btn" data-act="pp-open" data-v="${E(key)}|range" aria-label="Period: ${E(sel.label)}" aria-haspopup="dialog" aria-expanded="${o === "range"}">${E(sel.label)}</button>
        <button type="button" class="pk-nav" data-act="pp-step" data-v="${E(key)}|1" aria-label="Next period" ${atEnd ? "disabled" : ""}>›</button>${o === "range" ? this._panel(key) : ""}</div>${cmp}</div>`;
  }

  _panel(key) {
    const o = this.open, d = o.draft, isCmp = o.which === "cmp", c = this.cfg[key], p = this.state(key).period;
    const t = this.today(), tz = this.tz(), E = PeriodKit.esc, K = E(key);
    const first = c.first || null;
    const thisYear = t.slice(0, 4);
    const fr = (a, b) => PeriodKit.fmtRange(a, b, thisYear);
    let presets;
    if (isCmp) {
      presets = (c.compare || []).map((k) => {
        if (k === "none") return [k, "Nothing", "this period only"];
        if (k === "custom") return [k, "Custom range", this._single(key) ? "the same hours on a day you pick" : "pick on the calendar"];
        const r = this._cmpOf({ kind: k }, p, c);
        if (k === "before_module") return [k, "Before this module", r ? `${fr(...r.days)} · estimated` : "this module has not taken over yet", !r];
        const early = r && first && (r.days ? r.days[0] : PeriodKit.dayIn(r.start, tz)) < first;
        const what = !r ? "" : r.days ? fr(...r.days) : PeriodKit.fmtMoments(r.start, r.end, tz);
        if (k === "lastyear") return [k, "Same period last year", early || !r ? "not enough data yet" : what, early || !r];
        return [k, "Previous period", `${what} · same length`];
      });
    } else {
      presets = (c.presets || []).map((k) => {
        const label = PeriodKit.PRESETS[k]?.[0] || k;
        if (k === "custom") return [k, label, "pick on the calendar"];
        const r = this._periodOf(k, c);
        if (!r) return [k, label, "this module has not taken over yet", true];
        if (r.hours) return [k, label, "up to now"];
        const meta = k === "since" ? `from ${PeriodKit.dayMon(r.start)}` : k === "lastmonth" ? PeriodKit.monthName(r.start) : fr(r.start, r.end);
        return [k, label, meta];
      });
    }
    const title = isCmp ? "Compare with" : "Show";
    const presetHtml = presets.map(([k, label, meta, dis]) =>
      `<button type="button" class="${d.preset === k ? "on" : ""}" data-act="pp-preset" data-v="${K}|${k}" ${dis ? "disabled" : ""}><span>${E(label)}</span><span class="meta">${E(meta)}</span></button>`).join("");

    // While a range is half picked, days that would make it longer than maxDays are off.
    const far = (iso) => c.maxDays && d.half && d.start && PeriodKit.daysIn(PeriodKit.minIso(iso, d.start), PeriodKit.maxIso(iso, d.start)) > c.maxDays;
    // The same hours on another day: the day these hours end on, or a later one, is not another day.
    const lastDay = this._single(key) ? PeriodKit.dayIn(this._window(p)[1] - 1, tz) : null;
    const month = (m, cls, navPrev, navNext) => {
      const offset = (PeriodKit.dOf(m).getDay() + 6) % 7, last = PeriodKit.monthEnd(m);
      const cells = [];
      for (let i = 0; i < offset; i++) cells.push(`<span class="blank"></span>`);
      for (let iso = m; iso <= last; iso = PeriodKit.addDays(iso, 1)) {
        const off = iso > t || (first && iso < first) || far(iso) || (lastDay && iso >= lastDay);
        let mark = "";
        if (!off && d.start && iso >= d.start && iso <= d.end) mark = iso === d.start || iso === d.end ? "end" : "in";
        cells.push(`<button type="button" class="${mark}${iso === t ? " today" : ""}" data-act="pp-day" data-v="${K}|${iso}" aria-label="${E(PeriodKit.dayMon(iso))}" ${off ? "disabled" : ""}>${PeriodKit.dOf(iso).getDate()}</button>`);
      }
      const back = `<button type="button" data-act="pp-month" data-v="${K}|-1" aria-label="Earlier month" ${!navPrev ? "disabled" : ""}>‹</button>`;
      const fwd = `<button type="button" data-act="pp-month" data-v="${K}|1" aria-label="Later month" ${!navNext ? "disabled" : ""}>›</button>`;
      return `<div class="pk-month${cls}"><div class="pk-mh">${back}<span>${E(PeriodKit.monthName(m, true))}</span>${fwd}</div><div class="pk-grid">${
        ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((w) => `<span class="dow">${w}</span>`).join("")}${cells.join("")}</div></div>`;
    };
    // Two months, ending at the one in view; on a phone only the later one shows.
    const firstMonth = first ? first.slice(0, 8) + "01" : null, thisMonth = t.slice(0, 8) + "01";
    const later = PeriodKit.minIso(d.month, thisMonth), earlier = PeriodKit.addMonths(later, -1);
    const canBack = (m) => !firstMonth || PeriodKit.addMonths(m, -1) >= firstMonth;
    const months = month(earlier, " first", canBack(earlier), false) + month(later, " second", canBack(later) || canBack(earlier), later < thisMonth);

    let selText;
    if (isCmp && d.preset === "none") selText = "No comparison";
    else if (!isCmp && d.hours) selText = `${PeriodKit.PRESETS[d.preset][0]} · up to now`;
    else if (this._single(key) && (d.start || d.preset !== "custom")) {
      const r = this._cmpOf(d.preset === "custom" ? { kind: "custom", start: d.start } : { kind: d.preset }, p, c);
      selText = !r ? "No comparison" : r.days ? `${fr(...r.days)} · ${PeriodKit.daysIn(...r.days)} days`
        : `${PeriodKit.fmtMoments(r.start, r.end, tz)} · ${d.preset === "previous" ? "same length" : "the same hours"}`;
    } else if (!d.start) selText = isCmp && !this._single(key) ? "No comparison" : "Tap a day";
    else if (d.half) selText = `${PeriodKit.dayMon(d.start)} · tap another day for a range`;
    else { const n = PeriodKit.daysIn(d.start, d.end); selText = `${fr(d.start, d.end)} · ${n} ${n === 1 ? "day" : "days"}`; }
    const note = c.note && d.start && !(isCmp && d.preset === "none") ? c.note(d, isCmp) || "" : "";
    const ready = isCmp ? d.preset !== "custom" || !!d.start : !!(d.hours || d.start);
    return `<div class="pk-scrim" data-act="pp-close" data-v="${K}"></div><div class="pk-panel${isCmp ? " cmp" : ""}" role="dialog" aria-label="${title}">
      <div class="pk-presets"><div class="pk-title">${title}</div>${presetHtml}</div>
      <div class="pk-cals"><div class="pk-months">${months}</div>
        <div class="pk-foot"><span class="pk-sel">${E(selText + note)}</span><button type="button" class="pk-act quiet" data-act="pp-close" data-v="${K}">Cancel</button><button type="button" class="pk-act primary" data-act="pp-apply" data-v="${K}" ${ready ? "" : "disabled"}>Apply</button></div></div></div>`;
  }

  /** After a render: an open panel is moved left until it sits on the screen (the phone sheet is full width). */
  place(root) {
    const vw = window.innerWidth || document.documentElement.clientWidth;
    for (const panel of root.querySelectorAll(".pk-panel")) {
      panel.style.transform = "";
      if (getComputedStyle(panel).position === "fixed") continue;
      const box = panel.getBoundingClientRect();
      const over = box.right - (vw - 16);
      const shift = over > 0 ? Math.max(over, 0) : 0;
      const left = box.left - shift;
      const fix = left < 16 ? shift - (16 - left) : shift;
      if (fix > 0) panel.style.transform = `translateX(-${Math.ceil(fix)}px)`;
    }
  }
}
// ===================================================== end of the Period picker kit ===============

// =================================================================================================
// Links kit — the Linked modules section, the same on the Boiler, Underfloor heating and Room
// Thermostat pages (canvas v67, prop `links`). Self-contained, copied whole between the three pages:
// add LK_STYLES to the page's styles, make one `new LinksKit({ self, ws, link, unlink, render })`,
// call `kit.watch(shown)` on every render (it loads `<domain>/links` while shown, every 10 s), draw
// `kit.html()` where the section goes, and send it every click whose data-act starts with "lk-".
// =================================================================================================
const LK_STYLES = `
.sl.lk-sl{gap:10px;height:auto;min-height:20px;overflow:visible;flex-wrap:wrap;white-space:normal}
.lk-iw{position:relative;display:inline-flex;align-items:center;letter-spacing:0;text-transform:none}
.lk-i{width:20px;height:20px;padding:0;border-radius:50%;border:1px solid var(--line);background:transparent;color:var(--muted);font:600 12px/1 Barlow,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;position:relative}
.lk-i::before{content:'';position:absolute;inset:-12px}
.lk-i:hover,.lk-i[aria-expanded="true"]{border-color:var(--accent);color:var(--accent-ink)}
.lk-i:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.lk-pop{position:absolute;top:calc(100% + 8px);left:-8px;z-index:30;width:max-content;max-width:min(320px,calc(100vw - 32px));background:var(--raised);border:1px solid var(--line);border-radius:2px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;font:400 13px/1.45 Barlow,sans-serif;color:var(--ink);white-space:normal;text-align:left;box-shadow:0 8px 24px rgba(0,0,0,.35)}
.lk-pop b{font-weight:600}
.lk-row{display:flex;flex-direction:column;gap:10px;padding:16px 20px}
.lk-row + .lk-row{border-top:1px solid var(--line)}
.lk-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px}
.lk-head .spacer{flex:1}
.lk-name{font:600 15px/1.2 Barlow}
.lk-pill{min-width:0}
.lk-sec{display:inline-flex;align-items:center;gap:6px;font:400 12px/1 Barlow;color:var(--muted)}
.lk-sec i{width:9px;height:7px;border:1.5px solid var(--ok);border-radius:1px;position:relative;margin-top:4px}
.lk-sec i::before{content:'';position:absolute;left:50%;transform:translateX(-50%);top:-6px;width:5px;height:5px;border:1.5px solid var(--ok);border-bottom:0;border-radius:3px 3px 0 0}
.lk-flows{display:flex;flex-direction:column;gap:6px}
.lk-flows.off{opacity:.6}
.lk-flow{display:grid;grid-template-columns:170px minmax(0,1fr);gap:12px;font:400 14px/1.45 Barlow;color:var(--ink)}
.lk-dir{font:600 12px/1.6 Barlow;color:var(--muted)}
.lk-note{font:400 13px/1.45 Barlow;color:var(--pending)}
.lk-tip{font:400 12px/1.4 Barlow;color:var(--muted)}
.lk-facts{display:flex;flex-wrap:wrap;gap:4px 16px;font:400 12px/1.4 Barlow;color:var(--muted)}
.lk-facts span + span::before{content:'·';margin-right:16px;margin-left:-8px;color:var(--disabled)}
.lk-confirm{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:12px 14px;background:var(--wash);box-shadow:inset 3px 0 0 var(--accent)}
.lk-ct{flex:1 1 280px;display:flex;flex-direction:column;gap:4px;font:400 13px/1.45 Barlow;color:var(--ink)}
.lk-ct b{font-weight:600;font-size:14px}
.lk-cb{display:flex;gap:8px;margin-left:auto}
.btn.lk-unlink{background:transparent;border-color:var(--danger);color:var(--danger)}
@container page (max-width:760px){
 .lk-row{padding:14px 16px}
 /* The (i) ends the heading on a phone: the popover opens leftwards, so it stays on screen
    (the canvas opens it rightwards, past the screen edge). */
 .lk-pop{left:auto;right:-8px}
 .lk-head > .btn{margin-left:auto}
 .lk-flow{grid-template-columns:minmax(0,1fr);gap:2px}
 .lk-facts span + span::before{display:none}
 .lk-facts{flex-direction:column}
}
`;

const LK_DOMAINS = { rt: "room_thermostat", boiler: "ebus_boiler", ufh: "underfloor_heating" };
const LK_KEYS = { room_thermostat: "rt", ebus_boiler: "boiler", underfloor_heating: "ufh" };
const LK_NAMES = { rt: "Room Thermostat", boiler: "Boiler", ufh: "Underfloor heating" };
// What flows, per direction: LK_FLOW[from][to]. Wording from the canvas, verbatim.
const LK_FLOW = {
  rt: { boiler: "Rooms that want heat ask the Boiler for it every minute. The Boiler picks the flow temperature; the warmest request wins.",
    ufh: "Rooms heated by the floor tell Underfloor heating when they want heat; it opens their loops." },
  boiler: { rt: "The Boiler reports its state and the flow it is sending, so each room can show whether heat is on its way.",
    ufh: "The Boiler reports its flow and burner state, so Underfloor heating can check the floor got warm water." },
  ufh: { rt: "Underfloor heating reports which loops are open and how warm the floor water is, room by room.",
    boiler: "While any loop is open, Underfloor heating asks the Boiler for the floor’s water temperature." },
};
// How the receiving side treats requests (shown on the receiving page).
const LK_RECV = {
  boiler: { rt: "Room Thermostat’s rooms ask for heat. Requests stop counting after 10 min without a renewal.",
    ufh: "Underfloor heating asks for floor water while loops are open. Requests stop counting after 10 min without a renewal." },
  ufh: { rt: "Room Thermostat tells each loop’s areas when they want heat. With no news for 10 min a loop counts as no demand and closes." },
};
const LK_UNLINK = {
  "rt-boiler": "Rooms will stop asking the Boiler for heat. The boiler then runs on its own settings.",
  "rt-ufh": "Rooms will stop telling Underfloor heating when they want heat. Its loops then stay as you set them on its page.",
  "boiler-rt": "Room Thermostat’s rooms will stop asking for heat. The boiler then runs on its own settings unless Underfloor heating asks.",
  "boiler-ufh": "Underfloor heating will stop asking for floor water. The floor then only gets heat when something else makes the boiler run.",
  "ufh-rt": "Rooms will stop opening and closing loops. Loops then stay as you set them on this page; the supply guard still applies.",
  "ufh-boiler": "The floor will stop asking the Boiler for water. Loops can still open, but the boiler only runs when something else asks.",
};
const LK_INFO = "Modules talk to each other only through Home Assistant, never directly. Only a Home Assistant admin can link or unlink them. Every request has to be renewed; one that is not renewed within 10 minutes stops counting. The module that receives a request always applies its own safety limits, whatever it is asked.";
const lkEsc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

class LinksKit {
  /** self: "rt" | "boiler" | "ufh"; ws(msg) → Promise (throws on error); link(domain), unlink(domain) → Promise. */
  constructor({ self, ws, link, unlink, render }) {
    Object.assign(this, { self, ws, link, unlink, render });
    this.data = null;
    this.info = false;
    this.confirm = null; // the domain whose Unlink is being confirmed
    this.busy = null;
    this.err = {};
    this._timer = null;
  }

  /** Loads while shown, again every 10 s for the ages; stops when hidden. Cheap to call on every render. */
  watch(shown) {
    if (shown && !this._timer) {
      this.load();
      this._timer = setInterval(() => this.load(), 10000);
    } else if (!shown && this._timer) {
      clearInterval(this._timer);
      this._timer = null;
      this.info = false;
      this.confirm = null;
    }
  }

  stop() { this.watch(false); }

  async load() {
    try {
      this.data = await this.ws({ type: `${LK_DOMAINS[this.self]}/links` });
      this.err.load = null;
    } catch (err) {
      this.err.load = err?.message || String(err);
    }
    this.render();
  }

  static ago(at, now) {
    const s = Math.max(0, Math.round(now - at));
    return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
  }

  /** What came across the link lately, in the pair's words (the same on both of its pages). */
  facts(o, m, now) {
    const f = m.facts || {};
    const pair = [this.self, o].sort().join("-");
    const n = f.count ?? 0;
    if (pair === "boiler-rt") {
      return `${f.at ? "Last request " + LinksKit.ago(f.at, now) : "No request yet"} · ${n ? `${n} ${n === 1 ? "room" : "rooms"} asking` : "no rooms asking"}`;
    }
    if (pair === "rt-ufh") {
      return `${f.at ? "Last update " + LinksKit.ago(f.at, now) : "No update yet"} · ${n ? `${n} ${n === 1 ? "area wants" : "areas want"} heat` : "no areas want heat"}`;
    }
    return `${f.at ? "Last request " + LinksKit.ago(f.at, now) : "No request yet"} · ${typeof f.flow === "number" ? `asking ${Math.round(f.flow)} °C` : "not asking now"}`;
  }

  html() {
    const self = this.self;
    const head = `<div class="sl lk-sl">Linked modules <span class="est">— what each module sends and receives</span><span class="lk-iw"><button type="button" class="lk-i" aria-label="How linking works" aria-expanded="${this.info}" data-act="lk-info">i</button>${this.info
      ? `<div class="dd-scrim" data-act="lk-info-close"></div><div class="lk-pop" role="dialog"><b>How linking works</b><span>${LK_INFO}</span></div>` : ""}</span></div>`;
    if (!this.data) {
      return `<section>${head}<div class="band"><div class="lk-row"><div class="${this.err.load ? "lk-note" : "lk-dir"}">${lkEsc(this.err.load || "Loading…")}</div></div></div></section>`;
    }
    const now = Date.now() / 1000;
    const rows = this.data.modules.map((m) => {
      const o = LK_KEYS[m.domain];
      if (!o) return "";
      const status = m.state;
      const linked = status === "linked";
      const confirm = this.confirm === m.domain && linked;
      const pill = { linked: "Linked", none: "Not linked", missing: "Not installed", update: "Update needed" }[status];
      const pillCls = "status " + (linked ? "online" : status === "update" ? "waiting" : "offline") + " lk-pill";
      const note = status === "none" ? "Not linked: nothing flows between the two. Link them to start."
        : status === "missing" ? `${LK_NAMES[o]} is not installed in Home Assistant. Install it from HACS, then link it here.`
        : status === "update" ? `Needs ${LK_NAMES[o]} ${m.needs} or newer (installed: ${m.version}). Nothing flows until it is updated.` : "";
      const flows = status === "missing" ? "" : `<div class="lk-flows${linked ? "" : " off"}">${[
        ["To " + LK_NAMES[o], LK_FLOW[self][o]],
        ["From " + LK_NAMES[o], (LK_RECV[self] && LK_RECV[self][o]) || LK_FLOW[o][self]],
      ].map(([dir, text]) => `<div class="lk-flow"><span class="lk-dir">${dir}</span><span>${text}</span></div>`).join("")}</div>`;
      const busy = this.busy === m.domain;
      const act = linked ? ["Unlink", "btn sm quiet", "lk-ask"] : status === "none" ? [busy ? "Linking…" : "Link", "btn sm", "lk-link"]
        : [status === "missing" ? "How to install" : "Update in HACS", "btn sm", "lk-hacs"];
      const facts = linked ? `<div class="lk-facts"><span>${lkEsc(this.facts(o, m, now))}</span><span>${LK_NAMES[self]} ${lkEsc(this.data.version)} · ${LK_NAMES[o]} ${lkEsc(m.version)}</span></div>` : "";
      // Older than it could be, though everything flows: what updating it adds.
      const tip = linked && m.newer ? `<div class="lk-tip">${LK_NAMES[o]} ${lkEsc(m.newer.version)} or newer adds ${lkEsc(m.newer.what)}.</div>` : "";
      const err = this.err[m.domain] ? `<div class="lk-note" role="alert">${lkEsc(this.err[m.domain])}</div>` : "";
      const title = `Unlink ${LK_NAMES[o]}?`;
      return `<div class="lk-row" data-lk="${m.domain}">
        <div class="lk-head"><span class="lk-name">${LK_NAMES[o]}</span><span class="${pillCls}">${pill}</span>${linked
          ? `<span class="lk-sec"><i aria-hidden="true"></i>Only admins can change this link</span>` : ""}<span class="spacer"></span>${confirm ? ""
          : `<button class="${act[1]}" data-act="${act[2]}" data-v="${m.domain}"${busy ? " disabled" : ""}>${act[0]}</button>`}</div>
        ${flows}${note ? `<div class="lk-note">${lkEsc(note)}</div>` : ""}${tip}${facts}${err}
        ${confirm ? `<div class="lk-confirm" role="alertdialog" aria-label="${title}"><div class="lk-ct"><b>${title}</b><span>${LK_UNLINK[self + "-" + o]}</span></div>
          <div class="lk-cb"><button class="btn sm quiet" data-act="lk-keep" data-v="${m.domain}">Keep linked</button><button class="btn sm lk-unlink" data-act="lk-unlink" data-v="${m.domain}"${busy ? " disabled" : ""}>Unlink</button></div></div>` : ""}
      </div>`;
    }).join("");
    return `<section>${head}<div class="band">${rows}</div></section>`;
  }

  async click(act, v) {
    if (act === "lk-info") this.info = !this.info;
    else if (act === "lk-info-close") this.info = false;
    else if (act === "lk-ask") { this.confirm = v; this.err[v] = null; }
    else if (act === "lk-keep") this.confirm = null;
    else if (act === "lk-hacs") {
      // HACS is where every module is installed and updated.
      history.pushState(null, "", "/hacs/dashboard");
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      return;
    } else if (act === "lk-link" || act === "lk-unlink") {
      this.busy = v;
      this.err[v] = null;
      this.render();
      try {
        await (act === "lk-link" ? this.link(v) : this.unlink(v));
        this.confirm = null;
      } catch (err) {
        this.err[v] = err?.message || String(err);
      }
      this.busy = null;
      await this.load();
      return;
    }
    this.render();
  }
}

class RoomThermostatPage extends HTMLElement {
  constructor() {
    super();
    this._root = this.attachShadow({ mode: "open" });
    // Not `hidden` or `title`: those are reflected DOM attributes, and a
    // custom element may not gain an attribute in its constructor. Assigning
    // one throws NotSupportedError and leaves a page that silently never renders.
    this._s = { route: parseRoute(location.hash), houseTab: "season", span: "7d", openDd: null, openInfo: null, pk: null, pkq: "", confirmDelete: false, sug: "pending", sugWhy: false, sugFrom: null, holdFor: {}, schedList: "weekdays", ...AREA_UI };
    // The Chart kit keeps what each chart shows (zoom, the moment read, hidden series) across redraws.
    this._ck = new ChartKit({ render: () => this._render() });
    // The Period picker kit keeps each history screen's period and comparison: house, room and wx.
    this._pk = new PeriodKit({ render: () => this._render(), tz: () => this._hass?.config?.time_zone });
    // The Links kit: House · Linked modules. Linking goes through the other module's Link (as before);
    // unlinking through this module, which tells the other one first.
    this._lk = new LinksKit({ self: "rt", render: () => this._render(), ws: (msg) => this._hass.callWS(msg),
      link: async (domain) => { await this._hass.callWS({ type: `${domain}/link`, domain: "room_thermostat" }); await this._load(); },
      unlink: async (domain) => { await this._hass.callWS({ type: "room_thermostat/links/unlink", domain }); await this._load(); } });
    this._rooms = null;
    this._house = null;
    this._areas = null; // room_thermostat/areas: Home Assistant's areas, their rooms and sensors, and suggestions
    this._history = null;
    this._draft = null;
    this._saved = null;
    this._error = null;
    this._fieldErr = null;
    this._busy = false;
    this._pending = {}; // targets and modes asked for, shown until Home Assistant agrees
    this._timers = {};
    this._subs = {}; // boiler and underfloor heating, while a screen that shows them is open
    this._rates = {}; // room id → rate-of-change text
    this._linkErr = {};
    this._linkBusy = null;
    this._hmErr = null; // a house mode field the server refused: {field, msg}
    this._root.addEventListener("click", (e) => {
      const sb = e.target.closest(".sb");
      if (sb) { if (e.detail === 0) this._stepBy(sb, Number(sb.dataset.sb)); return; }
      this._click(e);
    });
    this._root.addEventListener("pointerdown", (e) => { if (e.target.closest(".sb")) this._holdStart(e); else this._ck.down(e); });
    this._root.addEventListener("pointermove", (e) => this._ck.move(e));
    this._root.addEventListener("pointerup", (e) => this._ck.up(e));
    this._root.addEventListener("pointercancel", (e) => this._ck.up(e));
    this._root.addEventListener("wheel", (e) => this._ck.wheel(e), { passive: false });
    this._root.addEventListener("dblclick", (e) => this._ck.dbl(e));
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) this._root.addEventListener(ev, () => this._holdStop());
    this._root.addEventListener("input", (e) => this._input(e));
    this._root.addEventListener("change", (e) => this._input(e));
    this._root.addEventListener("keydown", (e) => this._key(e));
    // The area picker opens as its field is entered, by tap, click or Tab.
    this._root.addEventListener("focusin", (e) => {
      const key = e.target.dataset?.acQ;
      if (key && this._s.ac !== key) this._set({ ac: key, acq: "", acHi: 0, openDd: null, openInfo: null, pk: null });
    });
    // Periods are put in time order once the list is left, never under the caret.
    this._root.addEventListener("focusout", (e) => {
      if (!e.target.dataset?.period || e.relatedTarget?.dataset?.period) return;
      if (this._sortSchedule()) this._render();
    });
    this._onHash = () => this._go(parseRoute(location.hash), { write: false });
    // An open list closes on a click anywhere else, as a list does — including
    // outside this page, where the shadow root never hears it.
    this._outside = (e) => {
      if (!this._s.pk && !this._s.openDd && !this._s.openInfo && !this._s.ac) return;
      if (e.composedPath().includes(this)) return;
      Object.assign(this._s, { pk: null, openDd: null, openInfo: null, ac: null, acq: "" });
      this._render();
    };
  }

  set hass(value) {
    const first = !this._hass;
    this._hass = value;
    if (first && this.isConnected) this._load();
    // Live values are entity state, which arrives every few seconds. The page
    // is patched, not replaced, so an open list stays open and the scroll
    // stays put; a field being typed in is left alone entirely.
    else if (this._rooms && !this._editing()) this._render();
    if (this._rooms) this._syncHouseMode();
  }

  /** The house mode changes without this page: Away ends on its own, or
   * another screen picks a mode. Each room carries it, so a room that
   * disagrees with the page's copy means re-reading it. Only the mode fields
   * are taken, so unsaved Season edits are left alone. */
  _syncHouseMode() {
    if (this._houseSyncing || !this._house) return;
    const seen = Object.values(this._hass.states || {}).find(
      (st) => st.entity_id.startsWith("climate.") && st.attributes?.room_id && st.attributes.house_mode);
    if (!seen || seen.attributes.house_mode === (this._house.mode || "schedule")) return;
    this._houseSyncing = true;
    this._hass.callWS({ type: "room_thermostat/rooms/list" }).then((record) => {
      const h = record.house || {};
      Object.assign(this._house, { mode: h.mode, away_until: h.away_until, away_temperature: h.away_temperature });
      this._render();
    }).catch(() => {}).finally(() => { this._houseSyncing = false; });
  }

  get hass() {
    return this._hass;
  }

  set narrow(_v) {}
  set route(_v) {}
  set panel(_v) {}

  connectedCallback() {
    installFonts();
    window.addEventListener("hashchange", this._onHash);
    window.addEventListener("click", this._outside);
    // "last command 12 s ago" moves on by itself; one text node, not a render.
    this._tick = setInterval(() => this._tickAgo(), 1000);
    this._go(parseRoute(location.hash), { write: "replace", scroll: false });
    if (this._hass && !this._rooms) this._load();
  }

  disconnectedCallback() {
    window.removeEventListener("hashchange", this._onHash);
    this._lk.stop();
    window.removeEventListener("click", this._outside);
    this._holdStop();
    clearInterval(this._tick);
    clearInterval(this._rateTimer);
    this._rateTimer = null;
    this._syncSubs(false);
  }

  // ---- what the boiler and underfloor heating say, while a screen shows it -----------------------

  /** Subscribe while Rooms or a room's Now is open and the module is linked; unsubscribe otherwise. */
  _syncSubs(allowed = true) {
    const r = this._s.route;
    const showing = allowed && this.isConnected && Boolean(this._rooms) && Boolean(this._hass?.connection)
      && (r.view === "rooms" || (r.view === "room" && r.tab === "now" && r.id !== "new"));
    this._sub("boiler", "ebus_boiler/subscribe", showing && Boolean(this._house?.boiler_link));
    // A room's Settings also needs to know which heaters are floor loops: the Schedule's floor setback.
    const floorWanted = showing || (allowed && this.isConnected && Boolean(this._rooms) && Boolean(this._hass?.connection) && r.view === "room" && r.tab === "settings");
    this._sub("ufh", "underfloor_heating/subscribe", floorWanted && Boolean(this._house?.ufh_link));
  }

  _sub(key, type, want) {
    const s = (this._subs[key] ||= { unsub: null, pending: false, data: null, failed: null, want: false });
    s.want = want;
    if (!want) {
      if (s.unsub) { try { s.unsub(); } catch (_e) { /* already gone */ } }
      Object.assign(s, { unsub: null, data: null, failed: null });
      return;
    }
    // A failure is not for ever: the module may have been starting, or just linked. Try again after 30 s.
    if (s.unsub || s.pending || (s.failed && Date.now() - (s.failedAt || 0) < 30000)) return;
    s.failed = null;
    s.pending = true;
    let first = true;
    this._hass.connection.subscribeMessage((event) => {
      s.data = event;
      if (first || !this._editing()) this._render();
      first = false;
    }, { type }).then((unsub) => {
      s.pending = false;
      if (!s.want) { try { unsub(); } catch (_e) { /* gone */ } return; }
      s.unsub = unsub;
    }).catch((err) => {
      // Not installed, or refused: the screen shows the not-linked block.
      s.pending = false;
      s.failed = errText(err) || "failed";
      s.failedAt = Date.now();
      clearTimeout(s.retry);
      s.retry = setTimeout(() => { if (this.isConnected && s.want) this._render(); }, 30500);
      this._render();
    });
  }

  /** The module's latest push, or null if it is not linked, not installed or has not answered yet. */
  _feed(key) {
    const s = this._subs[key];
    return s && s.want && !s.failed ? s.data : null;
  }

  /** linked | waiting | not-linked */
  _feedState(key) {
    const s = this._subs[key];
    const link = key === "boiler" ? this._house?.boiler_link : this._house?.ufh_link;
    if (!link || s?.failed) return "not-linked";
    return s?.data ? "linked" : "waiting";
  }

  _agoText() {
    const at = this._feed("boiler")?.control?.last_sent_at;
    if (typeof at !== "number") return "no command sent yet";
    const s = Math.max(0, Math.round(Date.now() / 1000 - at));
    return `last command ${s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`} ago`;
  }

  _tickAgo() {
    const el = this._root.getElementById("boiler-ago");
    if (el) { const t = this._agoText(); if (el.textContent !== t) el.textContent = t; }
    // "1 h 52 min left" moves on once a minute; a patch, so nothing open closes.
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== this._minute) {
      this._minute = minute;
      if (this._rooms && this._s.route.view !== "house" && !this._editing()) this._render();
    }
  }

  // ---- rate of change, from the recorder -------------------------------------------------------

  async _loadRate(roomId) {
    const room = this._room(roomId);
    const sensor = room?.temperature_sensor;
    if (!sensor) return;
    const start = Date.now() / 1000 - 3600;
    let text = "Rate unknown yet";
    try {
      const res = await this._hass.callWS({
        type: "history/history_during_period", start_time: new Date(start * 1000).toISOString(),
        entity_ids: [sensor], minimal_response: true, no_attributes: true,
      });
      const points = (res?.[sensor] || []).map((x) => ({
        t: Math.max(start, Number(x.lu ?? x.lc ?? Date.parse(x.last_updated || x.last_changed) / 1000)),
        v: Number(x.s ?? x.state),
      })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v));
      text = rateOf(points, Date.now() / 1000);
    } catch (_err) { /* no recorder: the rate is simply unknown */ }
    this._rates[roomId] = text;
    if (!this._editing()) this._render();
  }

  async _load() {
    try {
      const [record, areas] = await Promise.all([
        this._hass.callWS({ type: "room_thermostat/rooms/list" }),
        // The page works without it (an area line and the picker are all it adds).
        this._hass.callWS({ type: "room_thermostat/areas" }).catch(() => null),
      ]);
      this._areas = areas && Array.isArray(areas.areas) ? areas : null;
      this._rooms = record.rooms || [];
      this._house = record.house || {};
      if (this._error === LOST) this._error = null;
    } catch (err) {
      this._error = errText(err);
    }
    this._enter();
    this._render();
  }

  _editing() {
    const a = this._root.activeElement;
    return a && (a.tagName === "INPUT" || a.tagName === "SELECT");
  }

  /** State patch, as the sibling pages take it; a route goes through _go. */
  _set(patch) {
    const { route, ...rest } = patch;
    Object.assign(this._s, rest);
    if (route) this._go(typeof route === "string" ? parseRoute(route) : route);
    else this._render();
  }

  /**
   * Go somewhere. A new screen is a new entry in the browser's history, so
   * Back returns from a room to the list; a tab within a screen replaces it.
   */
  _go(route, { write = "auto", scroll = true } = {}) {
    const was = this._s.route;
    const same = was && was.view === route.view && was.id === route.id;
    this._s.route = route;
    if (route.view === "house") this._s.houseTab = route.tab;
    Object.assign(this._s, { openDd: null, openInfo: null, pk: null, pkq: "", confirmDelete: false, hmPend: null, ...AREA_UI, autoPicked: {} });
    // The schedule editor belongs to one room's Now; anywhere else it is closed.
    if (!(route.view === "room" && route.tab === "now" && this._se?.id === route.id)) this._se = null;
    this._fieldErr = null;
    this._hmErr = null;
    this._linkErr = {};
    const hash = hashOf(route);
    if (write && location.hash !== hash) {
      const how = write === "replace" || (write === "auto" && same) || !location.hash ? "replaceState" : "pushState";
      try { history[how](history.state, "", location.pathname + location.search + hash); } catch (_e) { /* an embedding that forbids it */ }
    }
    this._enter();
    this._render();
    if (scroll && !same) window.scrollTo?.(0, 0);
  }

  /** What a screen needs when it opens: a fresh draft to edit, the history to draw. */
  _enter() {
    const r = this._s.route;
    if (!this._rooms) return;
    clearInterval(this._rateTimer);
    this._rateTimer = null;
    if (r.view === "room" && r.tab === "now" && r.id !== "new") {
      // When Room · Now opens, and every 5 min while it stays open.
      this._loadRate(r.id);
      this._rateTimer = setInterval(() => this._loadRate(r.id), 300000);
    }
    if (r.view === "room" && r.tab === "settings") {
      const found = r.id === "new" ? { ...clone(NEW_ROOM) } : this._room(r.id);
      // A record from before schedules has none; the draft starts from the empty one, which is no change.
      const room = found ? { ...found, schedule: found.schedule || clone(SCHED_EMPTY) } : null;
      this._s.schedList = "weekdays";
      if (room && !Array.isArray(room.areas)) room.areas = [];
      this._saved = room ? clone(room) : null;
      this._draft = room ? clone(room) : null;
      this._suggestInto();
    } else if (r.view === "house" && r.tab === "season") {
      this._saved = clone(this._house);
      this._draft = clone(this._house);
    } else {
      this._saved = null;
      this._draft = null;
    }
    if (r.view === "house" && r.tab === "season" && (!this._history || this._history.span !== this._s.span)) this._loadHistory();
    if (r.view === "house" && r.tab === "history") this._loadHouseHistory();
    if (r.view === "house" && r.tab === "weather") this._loadWeather();
    if (r.view === "room" && r.tab === "history" && r.id !== "new") this._loadRoomHistory(r.id);
  }

  _room(id) {
    return (this._rooms || []).find((room) => room.id === id) || null;
  }

  async _ws(msg) {
    try {
      return await this._hass.callWS(msg);
    } catch (err) {
      this._error = errText(err);
      this._render();
      return null;
    }
  }

  // ---- what a room is doing -------------------------------------------------------------------

  /** room id → its climate entity and its problem sensor, rebuilt when the states change. */
  _index() {
    const states = this._hass?.states || {};
    if (this._idx && this._idx.states === states) return this._idx;
    const climate = {}, problems = {};
    for (const state of Object.values(states)) {
      const id = state.attributes?.room_id;
      if (id === undefined) continue;
      if (state.entity_id?.startsWith("climate.")) climate[id] = state;
      else if (state.entity_id?.startsWith("binary_sensor.") && Array.isArray(state.attributes.problems)) problems[id] = state;
    }
    this._idx = { states, climate, problems };
    return this._idx;
  }

  climateOf(room) {
    // Joined by id rather than by name: two rooms may be named alike, and a
    // room being renamed would otherwise lose its entity mid-edit.
    const state = this._index().climate[room.id];
    return state && state.attributes?.room_id === room.id ? state : null;
  }

  /** This room's open problems, worst first. */
  problemsOf(room) {
    const list = this._index().problems[room.id]?.attributes?.problems || [];
    return list.filter((p) => p && p.title).slice().sort((a, b) => (SEV[a.severity]?.[2] ?? 3) - (SEV[b.severity]?.[2] ?? 3));
  }

  /** The area of the room's thermostat, if Home Assistant has one for it. */
  areaOf(entityId) {
    const h = this._hass || {};
    const ent = h.entities?.[entityId];
    const areaId = ent?.area_id || (ent?.device_id ? h.devices?.[ent.device_id]?.area_id : null);
    return areaId ? h.areas?.[areaId]?.name || "" : "";
  }

  // ---- areas (0.24): a room is one or more Home Assistant areas ------------------------------------

  async _loadAreas() {
    try {
      const areas = await this._hass.callWS({ type: "room_thermostat/areas" });
      this._areas = areas && Array.isArray(areas.areas) ? areas : null;
    } catch (_e) { return; }
    // Arrived after the screen opened: a room with no areas yet gets its suggestion now.
    if (this._suggestInto()) this._render();
    else if (!this._editing()) this._render();
  }

  /** area id → {id, name, room, sensors, …} from the areas command; Home Assistant's own list as a fallback. */
  _areaIdx() {
    if (this._areaMap && this._areaMap.src === this._areas) return this._areaMap.idx;
    const idx = {};
    for (const a of this._areas?.areas || []) idx[a.id] = a;
    this._areaMap = { src: this._areas, idx };
    return idx;
  }

  /** An area by id (a loop may send {id, name}); its id when Home Assistant no longer has it. */
  areaName(a) {
    if (a && typeof a === "object") return a.name || this.areaName(a.id);
    return this._areaIdx()[a]?.name || this._hass?.areas?.[a]?.name || String(a ?? "");
  }

  /** Every area, by name. */
  _allAreas() {
    return Object.values(this._areaIdx()).slice().sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The room an area is, from the record (so a save shows at once), or null. */
  _ownerOf(areaId) {
    return (this._rooms || []).find((r) => (r.areas || []).includes(areaId)) || null;
  }

  /** The areas suggested for a room that has none yet, still free. Offered, never saved here. */
  _suggestedFor(roomId) {
    const room = this._room(roomId);
    if (!room || (room.areas || []).length) return [];
    return (this._areas?.suggestions?.[roomId] || []).filter((a) => this._areaIdx()[a] && !this._ownerOf(a));
  }

  /**
   * Room · Settings of a room with no areas: its suggestion is shown in the picker, dashed. It is
   * not in the draft, so no save sends it: it becomes the room's areas only through "Use suggested"
   * or once the owner edits the Areas field.
   */
  _suggestInto() {
    const r = this._s.route;
    const d = this._draft;
    this._s.areaSug = null;
    if (!d || r.view !== "room" || r.tab !== "settings" || r.id === "new" || (d.areas || []).length || (this._saved?.areas || []).length) return false;
    const sug = this._suggestedFor(r.id);
    if (!sug.length) return false;
    this._s.areaSug = sug.slice();
    return true;
  }

  /** The areas the picker shows: the draft's, or (while it has none) the suggestion. */
  _areaSel() {
    const own = this._draft?.areas || [];
    return own.length || !this._s.areaSug?.length ? own : this._s.areaSug;
  }

  /** The suggestion becomes the draft's areas: "Use suggested", or the owner editing the field. */
  _takeSuggestion() {
    const d = this._draft;
    if (!d || !this._s.areaSug?.length || (d.areas || []).length) { this._s.areaSug = null; return; }
    d.areas = this._s.areaSug.slice();
    this._s.areaSug = null;
  }

  /** The temperature (or humidity) sensors placed in these areas: [{id, area}]. */
  _areaSensors(ids, kind = "temperature") {
    const out = [];
    for (const id of ids || []) {
      for (const sn of this._areaIdx()[id]?.sensors || []) {
        if (sn.device_class === kind && !out.some((o) => o.id === sn.entity_id)) out.push({ id: sn.entity_id, area: id });
      }
    }
    return out;
  }

  /** The area each temperature and humidity sensor is placed in. */
  _sensorArea(entityId) {
    for (const a of this._allAreas()) if ((a.sensors || []).some((sn) => sn.entity_id === entityId)) return a.id;
    return null;
  }

  /** The shared area picker: tokens, a field to type in, and the areas that match. */
  _areaPicker(key, sel, { roomId = null, suggested = false, aria = "Areas", err = "" } = {}) {
    const open = this._s.ac === key;
    const q = open ? this._s.acq || "" : "";
    const toks = sel.map((id) => {
      const name = this.areaName(id);
      return `<span class="tok${suggested ? " sug" : ""}"><span class="tt"><span class="tn">${esc(name)}${suggested ? `<span class="sugtag"> · suggested</span>` : ""}</span></span><button type="button" class="tx" data-act="ac-drop" data-v="${esc(id)}" aria-label="Remove ${esc(name)}">×</button></span>`;
    }).join("");
    let menu = "";
    if (open) {
      const opts = this._acOptions(sel, q, roomId);
      const hi = this._acHi(opts);
      const mark = (name) => {
        const i = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
        return i < 0 ? esc(name) : `${esc(name.slice(0, i))}<b>${esc(name.slice(i, i + q.length))}</b>${esc(name.slice(i + q.length))}`;
      };
      const list = opts.length ? opts.map((o, i) => `<button type="button" class="ac-opt${i === hi ? " hi" : ""}" role="option" aria-selected="${i === hi}" data-act="ac-pick" data-v="${esc(o.id)}"${o.owner ? " disabled" : ""}><span>${mark(o.name)}</span><span class="meta">${o.owner ? `already in ${esc(o.owner.name)}` : ""}</span></button>`).join("")
        : `<div class="ac-none">${this._areas ? (q ? "No area matches." : "No more areas.") : "Reading Home Assistant's areas…"}</div>`;
      menu = `<div class="ac-menu" role="listbox" aria-label="${esc(aria)}">${list}<div class="ac-foot">Areas come from Home Assistant. Missing one? Add it in Home Assistant.</div></div>`;
    }
    return `<div class="ac${open ? " open" : ""}${err ? " err" : ""}" data-ac="${esc(key)}"><div class="ac-box">${toks}<input type="text" data-ac-q="${esc(key)}" data-field="areas" value="${esc(q)}" placeholder="${sel.length ? "Add an area…" : "Type to find an area…"}" aria-label="${esc(aria)}" role="combobox" aria-expanded="${open}" autocomplete="off"></div>${menu}</div>`;
  }

  /** The areas the picker offers: not chosen, matching what was typed; another room's are shown but disabled. */
  _acOptions(sel, q, roomId) {
    const t = (q || "").trim().toLowerCase();
    return this._allAreas().filter((a) => !sel.includes(a.id) && (!t || a.name.toLowerCase().includes(t))).map((a) => {
      const owner = this._ownerOf(a.id);
      return { id: a.id, name: a.name, owner: owner && owner.id !== roomId ? owner : null };
    });
  }

  /** The highlighted option: the one the arrows moved to, or the first that can be picked. */
  _acHi(opts) {
    const want = Math.max(0, Math.min(this._s.acHi || 0, opts.length - 1));
    if (opts[want] && !opts[want].owner) return want;
    return opts.findIndex((o) => !o.owner);
  }

  _acPick(id) {
    const d = this._draft;
    if (!d || !id || this._areaSel().includes(id)) return;
    this._takeSuggestion();
    d.areas = [...(d.areas || []), id];
    Object.assign(this._s, { ac: null, acq: "", acHi: 0 });
    this._clearErr("areas");
    if (this._s.route.id === "new") this._fillFromAreas();
    this._root.activeElement?.blur();
    this._render();
  }

  _acDrop(id) {
    const d = this._draft;
    if (!d) return;
    this._takeSuggestion();
    d.areas = (d.areas || []).filter((x) => x !== id);
    this._clearErr("areas");
    if (this._s.route.id === "new") {
      // A sensor offered by the area goes with it, unless it was chosen by hand.
      const auto = this._s.autoPicked || {};
      for (const [sensor, area] of Object.entries(auto)) {
        if (area !== id) continue;
        delete auto[sensor];
        if (sensor === d.humidity_sensor) d.humidity_sensor = null;
        else this._dropSensor(sensor);
      }
      this._fillFromAreas();
    }
    this._render();
  }

  /** Add room: the name follows the areas until it is typed in, and the areas' sensors are used. */
  _fillFromAreas() {
    const d = this._draft;
    if (!this._s.nameTouched) d.name = nameFromAreas((d.areas || []).map((a) => this.areaName(a)));
    const auto = this._s.autoPicked || (this._s.autoPicked = {});
    if (!sensorsOf(d).length && !d.follow) {
      const first = this._areaSensors(d.areas)[0];
      if (first) { d.temperature_sensor = first.id; auto[first.id] = first.area; this._clearErr("temperature_sensor"); }
    }
    if (!d.humidity_sensor) {
      const hum = this._areaSensors(d.areas, "humidity")[0];
      if (hum) { d.humidity_sensor = hum.id; auto[hum.id] = hum.area; }
    }
  }

  _useSensor(id) {
    const d = this._draft;
    if (!d) return;
    if (sensorsOf(d).includes(id)) this._dropSensor(id);
    else this._pick("sensors", id);
    delete (this._s.autoPicked || {})[id];
    this._render();
  }

  _dropSensor(id) {
    const d = this._draft;
    const list = sensorsOf(d).filter((x) => x !== id);
    d.temperature_sensor = list[0] || null;
    d.extra_sensors = list.slice(1);
  }

  /** "Rename to Bedroom?" for a room still called "Bedroom Thermostat". */
  _renameTo(d, areas = d.areas) {
    const name = plainName(d.name);
    if (!name || !/thermostat/i.test(d.name || "")) return null;
    const area = (areas || []).map((a) => this.areaName(a)).find((n) => plainName(n) === name);
    return area || null;
  }

  /** Under a room's name on the list: its areas, its suggestion, or "no area". */
  _areaLine(room, live) {
    const ids = room.areas || [];
    if (ids.length) return ids.map((a) => this.areaName(a)).join(" · ");
    if (!this._areas) return live.entityId ? this.areaOf(live.entityId) : "";
    const sug = this._suggestedFor(room.id);
    return sug.length ? `${sug.map((a) => this.areaName(a)).join(" · ")} · suggested` : "no area";
  }

  _problemRow(p, prefix = "") {
    const [word, cls] = SEV[p.severity] || SEV.info;
    const title = prefix ? `${prefix}: ${p.title.charAt(0).toLowerCase()}${p.title.slice(1)}` : p.title;
    const at = p.when || (typeof p.since === "number" ? `since ${clockOf(new Date(p.since * 1000))}` : "");
    return `<div class="row tall"><span class="${cls}">${word}</span><div class="grow"><div>${esc(title)}</div>${p.detail ? `<div class="sub">${esc(p.detail)}</div>` : ""}</div>${at ? `<span class="small">${esc(at)}</span>` : ""}</div>`;
  }

  liveOf(room) {
    const state = room ? this.climateOf(room) : null;
    const attributes = state?.attributes || {};
    const pend = this._pending[room?.id] || {};
    const fresh = (p) => p && Date.now() - p.at < 8000;
    const mode = fresh(pend.mode) ? pend.mode.value : state?.state || "off";
    const action = attributes.hvac_action || "idle";
    const target = fresh(pend.target) ? pend.target.value : attributes.temperature;
    const hold = fresh(pend.hold) ? pend.hold.value : attributes.hold || null;
    const frost = number(room?.frost_temperature ?? 5);

    // The design's own sentences. "Idle" alone is what made the season
    // lockout look like a fault rather than a decision.
    let doing;
    if (!state) doing = "No reading — this room's thermostat has not started";
    else if (mode === "off") doing = `Off — frost protection still holds at ${frost} °C`;
    else if (mode === "heat" && attributes.heating_season === false) doing = "Idle — heating is out of season";
    else if (mode === "cool" && attributes.cooling_season === false) doing = "Idle — cooling is out of season";
    else if (action === "heating") doing = `Heating to ${number(target)} °C`;
    else if (action === "cooling") doing = `Cooling to ${number(target)} °C`;
    else if (action === "drying") doing = "Drying — no setpoint in this mode";
    else if (action === "fan") doing = "Running — fan only";
    else doing = "At target, idle";
    // The house mode overrules the room's own (the record's mode is the fallback while the attribute is new).
    const houseMode = attributes.house_mode || this._house?.mode || "schedule";
    const effective = attributes.effective_target ?? (houseMode === "away" ? this._house?.away_temperature : null);
    if (state && houseMode === "off") doing = `Heating is off in every room — frost protection still holds at ${frost} °C`;
    else if (state && houseMode === "away" && ["heat", "heat_cool"].includes(mode)) {
      doing = action === "heating" ? `Heating to ${number(effective)} °C · away` : `Away · held at ${number(effective)} °C`;
    }

    return {
      attributes,
      heatDemand: attributes.heat_demand === true,
      heatingSeason: attributes.heating_season !== false,
      houseMode,
      effective,
      entityId: state?.entity_id || null,
      mode,
      modes: attributes.hvac_modes || [],
      action,
      temperature: attributes.current_temperature,
      humidity: attributes.current_humidity,
      target,
      hold,
      step: Number(attributes.target_temp_step) || 0.5,
      min: attributes.min_temp ?? 5,
      max: attributes.max_temp ?? 35,
      doing,
    };
  }

  /** Nudge a target by one step. Sent once the taps stop, so five taps are one command. */
  _nudge(roomId, dir) {
    const room = this._room(roomId);
    const live = this.liveOf(room);
    if (!live.entityId || live.target == null) return;
    const value = Math.min(live.max, Math.max(live.min, Math.round((Number(live.target) + dir * live.step) / live.step) * live.step));
    const pend = (this._pending[roomId] ||= {});
    pend.target = { value: Number(value.toFixed(1)), at: Date.now() };
    // A changed target is a new hold on a scheduled room; an End hold still waiting must not hide it.
    delete pend.hold;
    this._render();
    clearTimeout(this._timers[roomId]);
    this._timers[roomId] = setTimeout(() => this.setTarget(roomId, value), 600);
  }

  async setTarget(roomId, value) {
    const live = this.liveOf(this._room(roomId));
    if (!live.entityId || value === "" || Number.isNaN(Number(value))) return;
    try {
      await this._hass.callService("climate", "set_temperature", { entity_id: live.entityId, temperature: Number(value) });
    } catch (err) {
      this._error = errText(err);
      delete this._pending[roomId]?.target;
      this._render();
    }
  }

  async setMode(roomId, mode) {
    // A command, not an edit to the record: it is never drafted, and never waits for Save.
    const live = this.liveOf(this._room(roomId));
    if (!live.entityId) return;
    (this._pending[roomId] ||= {}).mode = { value: mode, at: Date.now() };
    this._render();
    try {
      await this._hass.callService("climate", "set_hvac_mode", { entity_id: live.entityId, hvac_mode: mode });
    } catch (err) {
      this._error = errText(err);
      delete this._pending[roomId]?.mode;
      this._render();
    }
  }

  // ---- the house's seasons ----------------------------------------------------------------------

  seasonSensor() {
    return Object.values(this._hass?.states || {}).find(
      (state) => state.entity_id?.startsWith("binary_sensor.") && state.attributes?.damped !== undefined) || null;
  }

  coolingSensor() {
    return Object.values(this._hass?.states || {}).find((state) => {
      const a = state.attributes || {};
      return state.entity_id?.startsWith("binary_sensor.") && a.damped === undefined && a.limit !== undefined
        && a.hysteresis !== undefined && "outdoor" in a && a.averaging_hours === undefined;
    }) || null;
  }

  dampedNow() {
    const value = this.seasonSensor()?.attributes?.damped;
    return typeof value === "number" ? value : null;
  }

  seasonWord() {
    const house = this._house || {};
    if (!house.outdoor_sensor) return "Seasons off";
    const heat = this.seasonSensor();
    if (!heat || !["on", "off"].includes(heat.state)) return "Waiting for a reading";
    const cool = this.coolingSensor()?.state === "on";
    if (heat.state === "on") return cool ? "Heating and cooling season" : "Winter · heating season";
    return cool ? "Summer · cooling season" : "Out of season";
  }

  seasonExplainer() {
    const house = this._house || {};
    if (!house.outdoor_sensor) {
      return "No outdoor temperature is set, so nothing is held back: every room heats and cools exactly as it would have before.";
    }
    const damped = this.dampedNow();
    if (damped === null) {
      return `Waiting for a first reading from <b>${esc(house.outdoor_sensor)}</b>. Until one arrives nothing is held back.`;
    }
    const limit = Number(house.heat_limit);
    const hysteresis = Number(house.heat_limit_hysteresis);
    const inSeason = this.seasonSensor()?.state === "on";
    return `The outdoor average is <b>${number(damped)} °C</b> against a limit of ${number(limit)}. Heating is <b>${inSeason ? "in season" : "out of season"}</b>, ${inSeason
      ? `so a room below its setpoint heats. It leaves once the average passes ${number(limit + hysteresis)} °C.`
      : `so a room below its setpoint stays idle. It comes back once the average falls below ${number(limit)} °C.`} A change has to last ${esc(house.season_dwell_hours)} hours — the dwell — before it counts, because a mild autumn dips below the limit for a few hours every night.`;
  }

  // ---- events -----------------------------------------------------------------------------------

  _click(e) {
    // An open entity list closes on a click anywhere outside it.
    let closed = false;
    if (this._s.pk && !e.target.closest(".picker") && !e.target.closest('[data-act="pk-open"]')) {
      this._s.pk = null;
      this._s.pkq = "";
      closed = true;
    }
    // So does the area list.
    if (this._s.ac && !e.target.closest(`[data-ac="${CSS.escape(this._s.ac)}"]`)) {
      Object.assign(this._s, { ac: null, acq: "", acHi: 0 });
      closed = true;
    }
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled || el.dataset.act === "noop") { if (closed) this._render(); return; }
    if (el.tagName === "A") e.preventDefault();
    const act = el.dataset.act;
    const v = el.dataset.v;
    const d = this._draft;
    if (act === "ha-menu") { this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true })); return; }
    if (act.startsWith("ck-")) { this._ck.click(act, v); return; }
    if (act.startsWith("pp-")) { this._pk.click(act, v); return; }
    if (act.startsWith("lk-")) { this._lk.click(act, v); return; }
    if (act.startsWith("hx-")) { this._hxClick(act, v); return; }
    if (act === "go") this._go(parseRoute(v));
    else if (act === "open-room") this._go({ view: "room", id: v, tab: "now" });
    else if (act === "add-room") this._go({ view: "room", id: "new", tab: "settings" });
    else if (act === "house-tab") this._go({ view: "house", tab: v });
    else if (act === "info") this._set({ openInfo: this._s.openInfo === v ? null : v, openDd: null });
    else if (act === "close") this._set({ openInfo: null });
    else if (act === "dd") this._set({ openDd: this._s.openDd === v ? null : v, openInfo: null });
    else if (act === "dd-close") this._set({ openDd: null });
    else if (act === "dd-pick") { const i = v.lastIndexOf("|"); this._ddPick(v.slice(0, i), v.slice(i + 1)); }
    else if (act === "target") { const i = v.lastIndexOf(":"); this._nudge(v.slice(0, i), Number(v.slice(i + 1))); }
    else if (act === "room-history") {
      this._ck.state("house").hidden = new Set((this._rooms || []).filter((room) => room.id !== v).map((room) => room.id));
      this._go({ view: "house", tab: "history" });
    }
    else if (act === "ac-pick" && d) this._acPick(v);
    else if (act === "ac-drop" && d) this._acDrop(v);
    else if (act === "ac-use" && d) { this._takeSuggestion(); this._clearErr("areas"); this._render(); }
    else if (act === "rename" && d) { d.name = v; this._clearErr("name"); this._render(); }
    else if (act === "add-more") this._set({ addMore: !this._s.addMore });
    else if (act === "sensor-use" && d) this._useSensor(v);
    else if (act === "revert") this._revert();
    else if (act === "save") this._save();
    else if (act === "goto-err") this._gotoErr();
    else if (act === "pk-open") { this._s.pkq = ""; this._set({ pk: this._s.pk === v ? null : v, openDd: null }); if (this._s.pk) requestAnimationFrame(() => this._root.querySelector("[data-pk-search]")?.focus()); }
    else if (act === "pk-pick" && d) { const i = v.indexOf("|"); this._pick(v.slice(0, i), v.slice(i + 1)); }
    else if (act === "pk-clear" && d) this._pick(v, null);
    else if (act === "heater-drop" && d) {
      d.heaters = (d.heaters || []).filter((id) => id !== v);
      d.inverted_heaters = (d.inverted_heaters || []).filter((id) => id !== v);
      this._clearErr("heaters");
      this._render();
    }
    else if (act === "sensor-drop" && d) {
      // The first sensor is the record's temperature_sensor; the rest move up behind it.
      const list = sensorsOf(d).filter((id) => id !== v);
      d.temperature_sensor = list[0] || null;
      d.extra_sensors = list.slice(1);
      this._clearErr("temperature_sensor");
      this._clearErr("extra_sensors");
      this._render();
    }
    else if (act === "window-drop" && d) { d.windows = (d.windows || []).filter((id) => id !== v); this._clearErr("windows"); this._render(); }
    else if (act === "floor-add" && d) { d.floor = true; this._clearErr("heaters"); this._render(); }
    else if (act === "floor-drop" && d) { d.floor = false; d.keep_warm = false; this._render(); }
    else if (act === "rail-add" && d) { d.towel_rail = true; this._render(); }
    else if (act === "rail-drop" && d) { d.towel_rail = false; this._render(); }
    else if (act === "ufh-open") {
      // Home Assistant's own way to change panel: push the address and say so.
      try { history.pushState(null, "", UFH_PAGE); } catch (_e) { /* an embedding that forbids it */ }
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }
    else if (act === "control" && d) {
      const on = new Set(d.visible_controls || []);
      on.has(v) ? on.delete(v) : on.add(v);
      // Kept in the record's own order, so ticking one off and on again is no change.
      d.visible_controls = CONTROLS.map(([k]) => k).filter((k) => on.has(k));
      this._render();
    }
    else if (act === "delete-ask") this._set({ confirmDelete: true });
    else if (act === "delete-cancel") this._set({ confirmDelete: false });
    else if (act === "delete") this._delete();
    else if (act === "sug-apply" && d) { this._s.sugFrom = d.heat_limit; d.heat_limit = Number(v); this._s.sug = "applied"; this._render(); }
    else if (act === "sug-undo" && d) { d.heat_limit = this._s.sugFrom ?? this._saved?.heat_limit; this._s.sug = "pending"; this._render(); }
    else if (act === "sug-keep") this._set({ sug: "kept" });
    else if (act === "sug-why") this._set({ sugWhy: !this._s.sugWhy });
    else if (act === "hm") this._pickHouseMode(v);
    else if (act === "link") this._link(v);
    else if (act === "hold") this._startHold(v);
    else if (act === "end-hold") this._endHold([v]);
    else if (act === "end-hold-all") this._endHold(this._heldRooms().map((x) => x.room.id));
    else if (act === "hm-cancel") this._set({ hmPend: null });
    else if (act === "hm-go") this._hmConfirm();
    else if (act === "sched-edit") this._schedEdit(v);
    else if (act === "sched-cancel") { this._se = null; this._render(); }
    else if (act === "sched-save") this._schedSave();
    else if (act === "sched-days" && this._sd()) this._schedDays(v);
    else if (act === "period-add" && this._sd()) this._periodAdd();
    else if (act === "period-drop" && this._sd()) {
      const sd = this._sd();
      const key = this._schedKey(sd);
      sd.schedule[key] = (sd.schedule[key] || []).filter((_p, i) => i !== Number(v));
      this._seClear();
      this._render();
    }
  }

  // ---- schedules and Hold ---------------------------------------------------------------------

  /** Which of the draft's lists the period rows edit: Every day edits weekdays. */
  _schedKey(d) {
    return d.schedule.every_day !== false ? "weekdays" : this._s.schedList === "weekend" ? "weekend" : "weekdays";
  }

  /** The room's target as the page last heard it, for a new period; 20 °C before there is one. */
  _roomTarget() {
    const r = this._s.route;
    const t = r.id === "new" ? null : Number(this.liveOf(this._room(r.id)).target);
    return t != null && Number.isFinite(t) ? Math.min(30, Math.max(5, Math.round(t * 2) / 2)) : 20;
  }

  /** The schedule being edited in place on Room · Now (0.23): its own draft, saved on its own. */
  _sd() {
    return this._se?.draft || null;
  }

  _seClear() {
    if (this._se) this._se.err = null;
  }

  _schedEdit(roomId) {
    const room = this._room(roomId);
    if (!room) return;
    const z = zoned(new Date(), this._hass?.config?.time_zone);
    const sched = clone(room.schedule || SCHED_EMPTY);
    // The list today uses is the one opened.
    this._s.schedList = sched.every_day === false && (z.day === 0 || z.day === 6) ? "weekend" : "weekdays";
    this._se = { id: roomId, draft: { ...clone(room), schedule: sched }, err: null, busy: false };
    this._s.openInfo = null;
    this._render();
  }

  async _schedSave() {
    const se = this._se;
    if (!se || se.busy) return;
    this._sortSchedule();
    const s = se.draft.schedule;
    // Checked as the server checks it, in time order, and refused at the period.
    const sp = schedProblem(s);
    if (sp) {
      if (sp.list && s.every_day === false) this._s.schedList = sp.list;
      se.err = sp;
      this._render();
      return;
    }
    const schedule = {
      on: s.on === true, every_day: s.every_day !== false,
      weekdays: sortPeriods(s.weekdays).map((p) => ({ from: p.from, temp: Number(p.temp) })),
      weekend: sortPeriods(s.weekend).map((p) => ({ from: p.from, temp: Number(p.temp) })),
    };
    se.busy = true;
    se.err = null;
    this._render();
    try {
      const saved = await this._hass.callWS({ type: "room_thermostat/rooms/update", room_id: se.id, room: { schedule } });
      const i = this._rooms.findIndex((x) => x.id === se.id);
      if (i >= 0) this._rooms[i] = { ...this._rooms[i], ...(saved && typeof saved === "object" ? saved : {}), schedule: saved?.schedule || schedule, id: se.id };
      if (this._se === se) this._se = null;
      if (this._error === LOST) this._error = null;
    } catch (err) {
      se.busy = false;
      if (errCode(err).startsWith("invalid:")) se.err = { msg: errText(err) };
      else this._error = errText(err);
    }
    this._render();
  }

  _schedDays(v) {
    const s = this._sd().schedule;
    if (v === "every") {
      s.every_day = true;
      this._s.schedList = "weekdays";
    } else {
      // Leaving Every day with nothing for the weekend yet: it starts as a copy, not empty.
      if (s.every_day !== false && !(s.weekend || []).length) s.weekend = clone(s.weekdays || []);
      s.every_day = false;
      this._s.schedList = v === "weekend" ? "weekend" : "weekdays";
    }
    this._seClear();
    this._render();
  }

  _periodAdd() {
    const s = this._sd().schedule;
    const key = this._schedKey(this._sd());
    const list = sortPeriods(s[key]);
    const times = list.map((p) => minsOf(p.from)).filter((m) => m !== null);
    const from = times.length ? clockText(Math.min(23 * 60 + 59, Math.max(...times) + 60)) : "06:30";
    s[key] = [...list, { from, temp: this._roomTarget() }];
    this._seClear();
    this._render();
  }

  /** Turning the schedule on with nothing in it fills a day: 06:30 at the target, 22:30 a little lower. */
  _schedOn(on) {
    const s = this._sd().schedule;
    s.on = on;
    if (on) {
      const t = this._roomTarget();
      const drop = this.heatOf(this._sd()).floor ? 1 : 1.5;
      const day = () => [{ from: "06:30", temp: t }, { from: "22:30", temp: Math.max(5, t - drop) }];
      if (!(s.weekdays || []).length) s.weekdays = day();
      if (!(s.weekend || []).length) s.weekend = day();
    }
    this._seClear();
    this._render();
  }

  /** Put the draft's periods in time order; true if anything moved. */
  _sortSchedule() {
    const s = this._sd()?.schedule;
    if (!s) return false;
    let moved = false;
    for (const key of ["weekdays", "weekend"]) {
      for (const p of s[key] || []) { const t = tidyClock(p.from); if (t !== p.from) { p.from = t; moved = true; } }
      const sorted = sortPeriods(s[key]);
      if (sorted.some((p, i) => p !== s[key][i])) { s[key] = sorted; moved = true; }
    }
    return moved;
  }

  /** A room's schedule as Now and the list show it. */
  _schedOf(room, live) {
    const a = live.attributes;
    const rec = room.schedule || SCHED_EMPTY;
    const on = (a.schedule_on ?? rec.on) === true;
    return {
      on, rec,
      // A schedule only acts while the house follows it (Away and Off win, 0.20).
      active: on && Boolean(live.entityId) && live.houseMode === "schedule",
      heats: ["heat", "heat_cool"].includes(live.mode),
      next: a.next_change && a.next_change.at ? a.next_change : null,
      hold: live.hold && typeof live.hold === "object" ? live.hold : null,
    };
  }

  /** Rooms the schedule is not in charge of right now, because someone changed them by hand. */
  _heldRooms() {
    return (this._rooms || []).map((room) => ({ room, live: this.liveOf(room) }))
      .filter(({ room, live }) => { const s = this._schedOf(room, live); return s.active && s.hold; });
  }

  /** "22:30 → 20.5°"; a change more than a day off says which day. */
  _nextText(next) {
    const at = new Date(next.at);
    if (Number.isNaN(at.getTime())) return "—";
    const z = zoned(at, this._hass?.config?.time_zone);
    const far = at.getTime() - Date.now() > 86400000;
    return `${far ? `${DAYS[z.day]} ` : ""}${z.hhmm} → ${deg(next.temp)}`;
  }

  _untilClock(hold) {
    const at = hold?.until ? new Date(hold.until) : null;
    return at && !Number.isNaN(at.getTime()) ? zoned(at, this._hass?.config?.time_zone).hhmm : null;
  }

  async _startHold(roomId) {
    const room = this._room(roomId);
    const live = this.liveOf(room);
    if (!live.entityId || live.target == null) return;
    // A nudge still waiting to be sent is what is held, at once.
    clearTimeout(this._timers[roomId]);
    const pick = this._s.holdFor[roomId] || "120";
    const data = { entity_id: live.entityId, temperature: Number(live.target) };
    if (pick !== "next") data.minutes = Number(pick);
    const until = pick !== "next" ? new Date(Date.now() + data.minutes * 60000).toISOString() : live.attributes.next_change?.at || null;
    (this._pending[roomId] ||= {}).hold = { value: { target: data.temperature, until }, at: Date.now() };
    this._s.openDd = null;
    this._render();
    try {
      await this._hass.callService("room_thermostat", "hold", data);
    } catch (err) {
      this._error = errText(err);
      delete this._pending[roomId]?.hold;
      this._render();
    }
  }

  async _endHold(roomIds) {
    const asked = [];
    for (const id of roomIds) {
      const live = this.liveOf(this._room(id));
      if (!live.entityId) continue;
      const pend = (this._pending[id] ||= {});
      pend.hold = { value: null, at: Date.now() };
      const back = live.attributes.scheduled_target;
      if (typeof back === "number") pend.target = { value: back, at: Date.now() };
      asked.push([id, live.entityId]);
    }
    this._render();
    const failed = await Promise.all(asked.map(([id, entityId]) => this._hass.callService("room_thermostat", "end_hold", { entity_id: entityId })
      .then(() => null, (err) => { delete this._pending[id]?.hold; delete this._pending[id]?.target; return err; })));
    const err = failed.find(Boolean);
    if (err) { this._error = errText(err); this._render(); }
  }

  // ---- house mode: a command, sent at once, never drafted ----------------------------------------

  /**
   * Schedule applies at once. Away and Off ask first (0.23): the button is marked, Away shows its
   * Until and Every room at to fill in, and a confirm row says what will happen.
   */
  _pickHouseMode(mode) {
    const house = this._house || {};
    const cur = house.mode || "schedule";
    this._hmErr = null;
    if (mode === "schedule" || mode === cur) {
      this._s.hmPend = null;
      if (mode !== cur) this._houseUpdate({ mode });
      else this._render();
      return;
    }
    this._s.hmPend = mode;
    if (mode === "away") {
      const until = house.away_until ? new Date(house.away_until) : null;
      this._hmDraft = { until: until && until.getTime() > Date.now() ? until : tomorrowAt18(), temp: Number(house.away_temperature ?? 17) };
    }
    this._render();
  }

  async _hmConfirm() {
    const pend = this._s.hmPend;
    if (pend === "off") {
      this._s.hmPend = null;
      if (!(await this._houseUpdate({ mode: "off" }))) this._s.hmPend = "off";
      this._render();
      return;
    }
    if (pend !== "away") return;
    const d = this._hmDraft;
    if (!d.until || Number.isNaN(d.until.getTime()) || d.until.getTime() <= Date.now()) { this._hmErr = { field: "away_until", msg: "Pick a time in the future." }; this._render(); return; }
    if (!Number.isFinite(d.temp) || d.temp < 5 || d.temp > 25) { this._hmErr = { field: "away_temperature", msg: "Every room at: 5–25 °C" }; this._render(); return; }
    this._s.hmPend = null;
    if (!(await this._houseUpdate({ mode: "away", away_until: isoLocal(d.until), away_temperature: d.temp }))) this._s.hmPend = "away";
    this._render();
  }

  _hmInput(el, type) {
    const field = el.dataset.hm;
    // Away still to be confirmed: the fields fill in the question, nothing is sent yet.
    if (this._s.hmPend === "away" && (this._house?.mode || "schedule") !== "away" && this._hmDraft) {
      if (field === "away_until") {
        if (type !== "change") return;
        const at = new Date(el.value);
        if (!el.value || Number.isNaN(at.getTime())) return;
        this._hmDraft.until = at;
        this._hmErr = at.getTime() <= Date.now() ? { field, msg: "Pick a time in the future." } : null;
      } else if (field === "away_temperature") {
        const v = Number(el.value);
        if (el.value.trim() === "" || !Number.isFinite(v)) return;
        this._hmDraft.temp = Math.round(v * 10) / 10;
        if (this._hmErr?.field === field) this._hmErr = null;
        if (type !== "change") return;
      }
      this._render();
      return;
    }
    if (field === "away_until") {
      if (type !== "change") return;
      const at = new Date(el.value);
      if (!el.value || Number.isNaN(at.getTime())) return;
      if (at.getTime() <= Date.now()) { this._hmErr = { field, msg: "Pick a time in the future." }; this._render(); return; }
      this._houseUpdate({ away_until: isoLocal(at) });
      return;
    }
    if (field === "away_temperature") {
      const v = Number(el.value);
      clearTimeout(this._hmTimer);
      if (el.value.trim() === "" || !Number.isFinite(v)) return;
      // Shown at once, so a reading arriving mid-hold does not put the old number back;
      // sent once the taps stop, so holding + is one command.
      this._awayT = v;
      this._hmTimer = setTimeout(() => {
        if (v < 5 || v > 25) { this._hmErr = { field, msg: "Every room at: 5–25 °C" }; this._render(); return; }
        if (v !== Number(this._house?.away_temperature)) this._houseUpdate({ away_temperature: v });
        else { this._awayT = null; this._render(); }
      }, 600);
    }
  }

  async _houseUpdate(patch) {
    const before = this._house;
    this._hmErr = null;
    this._house = { ...before, ...patch };
    this._render();
    try {
      const saved = await this._hass.callWS({ type: "room_thermostat/house/update", house: patch });
      if (saved && typeof saved === "object" && "mode" in saved) this._house = saved;
      if (this._error === LOST) this._error = null;
    } catch (err) {
      this._house = before;
      const code = errCode(err);
      if (code.startsWith("invalid:")) this._hmErr = { field: code.slice(8), msg: errText(err) };
      else this._error = errText(err);
      if ("away_temperature" in patch) this._awayT = null;
      this._render();
      return false;
    }
    if ("away_temperature" in patch) this._awayT = null;
    this._render();
    return true;
  }

  async _link(which) {
    this._linkBusy = which;
    this._linkErr = { ...this._linkErr, [which]: null };
    this._render();
    try {
      await this._hass.callWS({ type: which === "boiler" ? "ebus_boiler/link" : "underfloor_heating/link", domain: "room_thermostat" });
      // A failed subscription is tried again once the record says it is linked.
      if (this._subs[which]) this._subs[which].failed = null;
      this._linkBusy = null;
      await this._load();
    } catch (err) {
      this._linkBusy = null;
      const msg = errText(err);
      this._linkErr = { ...this._linkErr, [which]: /unknown command/i.test(msg) || errCode(err) === "unknown_command"
        ? (which === "boiler" ? "Boiler is not installed in Home Assistant." : "Underfloor heating is not installed in Home Assistant.") : msg };
      this._render();
    }
  }

  _key(e) {
    const acKey = e.target.dataset?.acQ;
    if (acKey && this._draft) {
      const sel = this._areaSel();
      const roomId = this._s.route.id === "new" ? null : this._s.route.id;
      const opts = this._acOptions(sel, this._s.acq, roomId);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const dir = e.key === "ArrowDown" ? 1 : -1;
        let i = this._acHi(opts);
        for (let n = 0; n < opts.length; n++) { i = (i + dir + opts.length) % opts.length; if (!opts[i].owner) break; }
        this._set({ ac: acKey, acHi: i });
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const o = opts[this._acHi(opts)];
        if (o && !o.owner) { this._acPick(o.id); requestAnimationFrame(() => this._root.querySelector("[data-ac-q]")?.focus()); }
        return;
      }
      if (e.key === "Backspace" && !e.target.value && sel.length) {
        // The field is redrawn behind the token it lost: keep the caret in it, and never let
        // the key fall through to the page (Safari's Back).
        e.preventDefault();
        this._acDrop(sel[sel.length - 1]);
        this._root.querySelector(`[data-ac-q="${CSS.escape(acKey)}"]`)?.focus();
        return;
      }
      if (e.key === "Escape") { this._set({ ac: null, acq: "", acHi: 0 }); e.target.blur(); return; }
      if (e.key === "Tab") { Object.assign(this._s, { ac: null, acq: "", acHi: 0 }); setTimeout(() => this._render(), 0); }
    }
    if (e.key === "Escape" && (this._s.openDd || this._s.openInfo || this._s.pk)) {
      this._set({ openDd: null, openInfo: null, pk: null, pkq: "" });
      return;
    }
    const row = e.target.closest?.(".rrow");
    if (row && e.target === row && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      this._go({ view: "room", id: row.dataset.v, tab: "now" });
    }
  }

  _ddPick(key, value) {
    this._s.openDd = null;
    if (key.startsWith("mode:")) { this.setMode(key.slice(5), value); return; }
    if (key.startsWith("hold:")) this._s.holdFor = { ...this._s.holdFor, [key.slice(5)]: value };
    if (key === "strategy" && this._draft) this._draft.cooling_strategy = value;
    if (key === "mixfan" && this._draft) this._draft.mix_fan = value || null;
    if (key === "mixwhen" && this._draft) this._draft.mix_when = value;
    if (key === "follow" && this._draft) { this._draft.follow = value || null; this._clearErr("follow"); this._clearErr("temperature_sensor"); }
    this._render();
  }

  _pick(field, entityId) {
    const d = this._draft;
    if (field === "heaters") {
      if (entityId && !(d.heaters || []).includes(entityId)) d.heaters = [...(d.heaters || []), entityId];
    } else if (field === "sensors") {
      // A room with a sensor of its own follows nobody.
      if (entityId && !sensorsOf(d).includes(entityId)) {
        if (!d.temperature_sensor) d.temperature_sensor = entityId;
        else d.extra_sensors = [...(d.extra_sensors || []), entityId];
        d.follow = null;
      }
      this._clearErr("temperature_sensor");
      this._clearErr("follow");
      field = "extra_sensors";
    } else if (field === "windows") {
      if (entityId && !(d.windows || []).includes(entityId)) d.windows = [...(d.windows || []), entityId];
    } else {
      d[field] = entityId;
      if (field === "cooler" && !entityId) d.allow_ac_heat = false;
    }
    this._clearErr(field === "cooler" ? null : field);
    if (field === "cooler" && this._fieldErr && ["cooler", "heaters"].includes(this._fieldErr.field)) this._fieldErr = null;
    this._s.pk = null;
    this._s.pkq = "";
    this._render();
  }

  _clearErr(field) {
    if (this._fieldErr && (field === null || this._fieldErr.field === field)) this._fieldErr = null;
  }

  _input(e) {
    const el = e.target;
    if (el.dataset.pkSearch !== undefined) { this._s.pkq = el.value; this._render(); return; }
    if (el.dataset.acQ !== undefined) { if (e.type === "input") this._set({ ac: el.dataset.acQ, acq: el.value, acHi: 0 }); return; }
    if (el.dataset.hm) { this._hmInput(el, e.type); return; }
    const sd = this._sd();
    if (el.dataset.schedOn !== undefined) { if (sd) this._schedOn(el.checked); return; }
    if (el.dataset.period) {
      const [key, i, part] = el.dataset.period.split(":");
      const p = sd?.schedule?.[key]?.[Number(i)];
      if (!p) return;
      if (part === "from") p.from = el.value;
      else {
        const n = Number(el.value);
        p.temp = el.value.trim() === "" || !Number.isFinite(n) ? null : Math.round(n * 10) / 10;
      }
      if (this._se?.err) { this._seClear(); this._render(); return; }
      if (e.type === "change") this._render();
      return;
    }
    const d = this._draft;
    if (!d) return;
    if (el.dataset.inverted) {
      const id = el.dataset.inverted;
      const set = new Set(d.inverted_heaters || []);
      el.checked ? set.add(id) : set.delete(id);
      d.inverted_heaters = (d.heaters || []).filter((h) => set.has(h));
      this._render();
      return;
    }
    const field = el.dataset.field;
    if (!field || el.tagName === "BUTTON") return;
    if (el.type === "checkbox") { d[field] = el.checked; this._clearErr(field); this._render(); return; }
    if (el.type === "number") {
      const n = Number(el.value);
      if (el.value === "" || !Number.isFinite(n)) return;
      d[field] = Math.round(n * Number(el.dataset.scale || 1) * 1000) / 1000;
    } else d[field] = el.value;
    // Add room: a name typed in is kept; emptied, it follows the areas again.
    if (field === "name") this._s.nameTouched = el.value.trim() !== "";
    if (this._fieldErr && this._fieldErr.field === field) { this._fieldErr = null; this._render(); return; }
    if (e.type === "change") this._render();
    else this._refreshSaveBar();
  }

  // ---- settings kit: save bar, steppers, field errors, route in the address ----------------------

  _dirty() {
    return this._draft && this._saved ? countDiff(this._draft, this._saved) : 0;
  }

  _saveBar() {
    const n = this._dirty();
    const fe = this._fieldErr;
    const saved = this._savedAt && Date.now() - this._savedAt < 3000 && !n;
    const state = fe ? `<button type="button" class="save-state bad" id="save-state" data-act="goto-err">1 problem — ${esc(fe.msg)}</button>`
      : `<span class="save-state${n ? " dirty" : saved ? " ok" : ""}" id="save-state">${n ? `${n} unsaved change${n === 1 ? "" : "s"}` : saved ? "✓ Saved" : "No unsaved changes"}</span>`;
    const off = n && !this._busy ? "" : " disabled";
    const isNew = this._s.route.view === "room" && this._s.route.id === "new";
    // On a phone the bar sits at the bottom of the screen and is there only when it has something
    // to say: a change, a fresh ✓ or a problem. On a desk it stays in the header as it always was.
    const idle = !n && !saved && !fe;
    // The page keeps room under its last row while the bar is up; _render reads this for .bp.
    this._saveRoom = !idle;
    return `<div class="save-bar${idle ? " idle" : ""}">${state}<button class="btn quiet" id="revert-btn" data-act="revert"${n ? "" : " disabled"}>Revert</button><button class="btn primary" id="save-btn" data-act="save"${off}>${isNew ? "Add room" : "Save"}</button></div>`;
  }

  _refreshSaveBar() {
    // While typing: patch the count and the buttons only, so the focused field is left alone.
    const st = this._root.getElementById("save-state");
    if (!st || this._fieldErr) return;
    const n = this._dirty();
    st.textContent = n ? `${n} unsaved change${n === 1 ? "" : "s"}` : "No unsaved changes";
    st.className = "save-state" + (n ? " dirty" : "");
    for (const id of ["revert-btn", "save-btn"]) { const b = this._root.getElementById(id); if (b) b.disabled = !n; }
    // Typing a change brings the phone's bottom bar up, and typing it back out puts the bar away:
    // this path never re-renders, so the bar would otherwise stay as the last render left it.
    st.closest(".save-bar")?.classList.toggle("idle", !n);
    st.closest(".bp")?.classList.toggle("save-room", !!n);
  }

  _fieldErrFor(field) {
    return this._fieldErr && this._fieldErr.field === field ? this._fieldErr.msg : "";
  }

  _gotoErr() {
    const fe = this._fieldErr;
    if (!fe) return;
    const el = this._root.querySelector("[data-err]") || this._root.querySelector(`[data-field="${CSS.escape(fe.field)}"]`);
    (el?.closest(".field, .row, .cell, .period") || this._root.querySelector(".notice.error"))?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (el) setTimeout(() => el.focus({ preventScroll: true }), 300);
  }

  _checkLimits() {
    // The page knows each field's limits; refuse before asking the server, at the field.
    for (const el of this._root.querySelectorAll("input[data-field]")) {
      if (el.type === "checkbox" || el.disabled) continue;
      const raw = el.value.trim();
      const v = Number(raw), min = el.getAttribute("min"), max = el.getAttribute("max");
      const label = el.getAttribute("aria-label") || "This value";
      if (raw === "" || !Number.isFinite(v)) {
        if (el.getAttribute("inputmode") === "decimal" || el.type === "number") return { field: el.dataset.field, msg: `${label}: enter a number` };
        continue;
      }
      if ((min !== null && v < Number(min)) || (max !== null && v > Number(max))) {
        return { field: el.dataset.field, msg: `${label}: ${min !== null && max !== null ? `${min}–${max}` : min !== null ? `at least ${min}` : `at most ${max}`}` };
      }
    }
    return null;
  }

  _refused(err) {
    const code = errCode(err);
    if (code.startsWith("invalid:")) {
      this._fieldErr = { field: code.slice(8), msg: errText(err) };
      this._error = null;
    } else {
      this._error = errText(err);
    }
    this._render();
    requestAnimationFrame(() => this._gotoErr());
  }

  _stepBy(btn, dir) {
    const input = btn.parentElement.querySelector("input");
    if (!input || input.disabled) return;
    const step = Number(input.getAttribute("step")) || 1;
    const min = input.getAttribute("min"), max = input.getAttribute("max");
    const cur = input.value.trim() === "" ? (min !== null ? Number(min) : 0) : Number(input.value);
    if (!Number.isFinite(cur)) return;
    const dec = (String(step).split(".")[1] || "").length;
    let v = Math.round((cur + dir * step) / step) * step;
    if (min !== null) v = Math.max(v, Number(min));
    if (max !== null) v = Math.min(v, Number(max));
    input.value = v.toFixed(dec);
    this._input({ target: input, type: "change" });
  }

  _holdStart(e) {
    const btn = e.target.closest(".sb");
    if (!btn || btn.disabled) return;
    e.preventDefault();
    const dir = Number(btn.dataset.sb);
    this._holdStop();
    this._stepBy(btn, dir);
    this._hold = setTimeout(() => { this._hold = setInterval(() => {
      const again = this._root.contains(btn) ? btn : null;
      if (!again || again.disabled) return this._holdStop();
      this._stepBy(again, dir);
    }, 90); }, 450);
  }

  _holdStop() {
    if (this._hold) { clearTimeout(this._hold); clearInterval(this._hold); this._hold = null; }
  }

  _revert() {
    this._root.activeElement?.blur();
    this._draft = this._saved ? clone(this._saved) : null;
    this._error = null;
    this._fieldErr = null;
    Object.assign(this._s, { pk: null, openDd: null, confirmDelete: false, sug: "pending", ...AREA_UI, autoPicked: {} });
    this._suggestInto();
    this._render();
  }

  async _save() {
    const r = this._s.route;
    // The schedule is edited and saved on Room · Now (0.23), never through this save.
    const bad = this._checkLimits();
    if (bad) {
      this._fieldErr = bad;
      this._render();
      requestAnimationFrame(() => this._gotoErr());
      return;
    }
    this._busy = true;
    this._error = null;
    try {
      if (r.view === "house") {
        const saved = await this._hass.callWS({ type: "room_thermostat/house/update", house: this.housePayload() });
        this._house = saved;
        this._saved = clone(saved);
        this._draft = clone(saved);
        this._s.sug = this._s.sug === "applied" ? "kept" : this._s.sug;
      } else {
        const payload = this.roomPayload();
        const saved = r.id === "new"
          ? await this._hass.callWS({ type: "room_thermostat/rooms/create", room: payload })
          : await this._hass.callWS({ type: "room_thermostat/rooms/update", room_id: r.id, room: payload });
        const room = { ...payload, ...saved };
        const i = this._rooms.findIndex((x) => x.id === room.id);
        if (i >= 0) this._rooms[i] = room; else this._rooms.push(room);
        if (r.id === "new") {
          this._busy = false;
          this._go({ view: "room", id: room.id, tab: "settings" }, { scroll: false });
        }
        if (!Array.isArray(room.areas)) room.areas = [];
        this._saved = clone(room);
        this._draft = clone(room);
        this._suggestInto();
        // Which room each area is, and the suggestions left, have changed.
        this._loadAreas();
      }
      this._fieldErr = null;
      this._savedAt = Date.now();
      setTimeout(() => this._render(), 3100);
      this._busy = false;
      this._render();
    } catch (err) {
      this._busy = false;
      this._refused(err);
    }
  }

  housePayload() {
    const draft = clone(this._draft || {});
    // Clearing it is how seasons are switched off, so a null has to travel, never "".
    if (!String(draft.outdoor_sensor ?? "").trim()) draft.outdoor_sensor = null;
    for (const key of Object.keys(draft)) {
      if (key === "outdoor_sensor" || key.endsWith("_link") || draft[key] === null) continue;
      draft[key] = Number(draft[key]);
    }
    delete draft.boiler_link;
    delete draft.ufh_link;
    // House mode is changed on Rooms, at once, never through this save.
    delete draft.mode;
    delete draft.away_until;
    delete draft.away_temperature;
    // The forecast's settings are commands on Weather (forecast/settings), never this save:
    // Number() would turn its true/"suggest" into 1/NaN, which the server refuses.
    for (const key of Object.keys(draft)) if (key.startsWith("forecast_")) delete draft[key];
    return draft;
  }

  roomPayload() {
    const draft = clone(this._draft || {});
    draft.heaters = (draft.heaters || []).filter(Boolean);
    draft.inverted_heaters = (draft.inverted_heaters || []).filter((id) => draft.heaters.includes(id));
    for (const key of ["humidity_sensor", "cooler", "temperature_sensor"]) if (draft[key] === "") draft[key] = null;
    draft.name = String(draft.name || "").trim();
    // The server keeps what it is sent, and the string "off" is true in Python.
    draft.allow_ac_heat = draft.allow_ac_heat === true;
    draft.offset_correction = draft.offset_correction === true;
    draft.window_pause_cooling = draft.window_pause_cooling === true;
    draft.floor = draft.floor === true;
    draft.keep_warm = draft.keep_warm === true;
    draft.towel_rail = draft.towel_rail === true;
    draft.extra_sensors = (draft.extra_sensors || []).filter(Boolean);
    draft.windows = (draft.windows || []).filter(Boolean);
    // A room with a sensor of its own follows nobody; "" from the list is none.
    if (!draft.follow || draft.temperature_sensor) draft.follow = null;
    // The schedule has its own save on Room · Now; a Settings save never sends an old copy over it.
    delete draft.schedule;
    // Areas travel only when the owner changed them, so saving another field never writes them
    // (and a suggestion, which is not in the draft, is never saved by accident).
    draft.areas = (draft.areas || []).filter(Boolean);
    if (JSON.stringify(draft.areas) === JSON.stringify(this._saved?.areas || [])) delete draft.areas;
    delete draft.id;
    return draft;
  }

  async _delete() {
    const r = this._s.route;
    this._busy = true;
    try {
      await this._hass.callWS({ type: "room_thermostat/rooms/delete", room_id: r.id });
      this._rooms = this._rooms.filter((room) => room.id !== r.id);
      this._loadAreas();
      this._busy = false;
      this._go({ view: "rooms" });
    } catch (err) {
      this._busy = false;
      this._error = errText(err);
      this._s.confirmDelete = false;
      this._render();
    }
  }

  // ---- shared pieces ----------------------------------------------------------------------------

  _info(id, label, explain) {
    const open = this._s.openInfo === id;
    return `<span class="info-wrap"><button type="button" class="info" data-act="info" data-v="${esc(id)}" aria-label="Explain ${esc(label)}" aria-expanded="${open}">i</button>${
      open ? `<div class="dd-scrim" data-act="close"></div><div class="info-pop" role="dialog"><b>${esc(label)}</b>${esc(explain)}</div>` : ""}</span>`;
  }

  /** A custom dropdown, as the canvas draws it. Options are [value, label]. */
  _dd(key, opts, value, { aria = "", right = false, block = false, disabled = false, mono = false } = {}) {
    const open = this._s.openDd === key && !disabled;
    const cur = opts.find(([v]) => v === value);
    return `<div class="dd${block ? " block" : ""}${open ? " open" : ""}${disabled ? " disabled" : ""}" data-act="noop"><button type="button" class="dd-btn${mono ? " mono" : ""}" data-act="dd" data-v="${esc(key)}" aria-haspopup="listbox" aria-expanded="${open}" aria-label="${esc(aria)}"${disabled ? " disabled" : ""}>${esc(cur ? cur[1] : value ?? "—")}</button>${
      open ? `<div class="dd-scrim" data-act="dd-close"></div><div class="dd-menu${right ? " right" : ""}" role="listbox" data-act="noop">${opts.map(([v, label]) =>
        `<div class="dd-opt${v === value ? " on" : ""}" role="option" aria-selected="${v === value}" data-act="dd-pick" data-v="${esc(key)}|${esc(v)}">${esc(label)}</div>`).join("")}</div>` : ""}</div>`;
  }

  _modeDd(room, live, opts = {}) {
    const modes = MODES.filter(([m]) => live.modes.includes(m));
    if (!live.entityId || !modes.length) return `<span class="small">—</span>`;
    return this._dd(`mode:${room.id}`, modes, live.mode, { aria: `${room.name} mode`, ...opts });
  }

  _num(field, value, { scale = 1, step = 1, min = null, max = null, unit = "", aria = "" } = {}) {
    const shown = value == null || value === "" ? "" : Math.round((Number(value) / scale) * 100) / 100;
    const input = `<input class="inp num" type="number" inputmode="decimal" step="${step}"${min != null ? ` min="${min}"` : ""}${max != null ? ` max="${max}"` : ""} data-field="${field}" data-scale="${scale}" value="${shown}" aria-label="${esc(aria)}">`;
    const err = this._fieldErrFor(field);
    return `<span class="inpu">${stepperHtml(input, { min, max, value: shown, err })}${unit ? `<span class="small">${unit}</span>` : ""}${ferrHtml(err)}</span>`;
  }

  _check(field, on, label, { disabled = false } = {}) {
    return `<label class="check${disabled ? " off" : ""}"><input type="checkbox" data-field="${field}"${on ? " checked" : ""}${disabled ? " disabled" : ""}>${esc(label === "On" && !on ? "Off" : label)}</label>`;
  }

  // ---- entity pickers: a button opens a search over the entities that fit ---------------------

  _entityName(id) {
    return this._hass?.states?.[id]?.attributes?.friendly_name || id;
  }

  _fits(st, kind) {
    const [domain] = st.entity_id.split(".");
    const a = st.attributes || {};
    const dc = a.device_class;
    if (kind === "temp") return (domain === "sensor" && (dc === "temperature" || /°[CF]/.test(a.unit_of_measurement || ""))) || domain === "input_number" || domain === "number";
    if (kind === "hum") return (domain === "sensor" && (dc === "humidity" || a.unit_of_measurement === "%")) || domain === "input_number" || domain === "number";
    if (kind === "outdoor") return (domain === "sensor" && (dc === "temperature" || /°[CF]/.test(a.unit_of_measurement || ""))) || domain === "weather" || domain === "input_number" || domain === "number";
    // A room told to drive one of this integration's own thermostats would drive itself.
    if (kind === "climate") return domain === "climate" && a.room_id === undefined;
    if (kind === "heater") return ["valve", "switch", "input_boolean"].includes(domain) && !(this._draft?.heaters || []).includes(st.entity_id);
    if (kind === "sensor") return this._fits(st, "temp") && !sensorsOf(this._draft || {}).includes(st.entity_id);
    // A contact: on is open.
    if (kind === "contact") return ((domain === "binary_sensor" && (!dc || ["window", "door", "opening", "garage_door"].includes(dc))) || domain === "input_boolean")
      && !(this._draft?.windows || []).includes(st.entity_id);
    return false;
  }

  /** The search panel for one field, drawn under the row whose button opened it. */
  _pickerPanel(key, field, current, kind, { clearable = false, none = "None" } = {}) {
    if (this._s.pk !== key) return "";
    const q = (this._s.pkq || "").toLowerCase();
    // Capped: a house has thousands of entities, and a list that long is slower to draw than to scroll.
    // Sensors placed in the room's areas come first (0.24), and say where they are.
    const mine = new Set(["sensor", "temp", "hum"].includes(kind) ? this._draft?.areas || [] : []);
    const where = {};
    if (mine.size) for (const id of mine) for (const sn of this._areaIdx()[id]?.sensors || []) where[sn.entity_id] = this.areaName(id);
    const states = Object.values(this._hass?.states || {}).filter((st) => this._fits(st, kind))
      .map((st) => ({ id: st.entity_id, name: st.attributes?.friendly_name || st.entity_id, area: where[st.entity_id] || "" }))
      .filter((o) => !q || (o.name + " " + o.id).toLowerCase().includes(q))
      .sort((a, b) => (a.area ? 0 : 1) - (b.area ? 0 : 1) || a.name.localeCompare(b.name)).slice(0, 60);
    const clear = clearable && current ? `<button type="button" data-act="pk-clear" data-v="${esc(field)}"><b>${esc(none)}</b></button>` : "";
    return `<div class="picker" data-picker="${esc(field)}"><input class="inp" type="search" data-pk-search value="${esc(this._s.pkq || "")}" placeholder="Search entities…" autocomplete="off" aria-label="Search entities">
      <div class="pk-results">${clear}${states.length ? states.map((o) => `<button type="button" class="${o.id === current ? "on" : ""}" data-act="pk-pick" data-v="${esc(field)}|${esc(o.id)}"><b>${esc(o.name)}</b><small>${esc(o.id)}${o.area ? ` · in ${esc(o.area)}` : ""}</small></button>`).join("")
        : `<div class="small" style="padding:10px 12px">Nothing of that kind${q ? " matches" : " in this house"}.</div>`}</div></div>`;
  }

  _pickBtn(key, field, current, label = null) {
    return `<button type="button" class="btn sm" data-act="pk-open" data-v="${esc(key)}" data-field="${esc(field)}" aria-expanded="${this._s.pk === key}">${esc(label || (current ? "Change" : "Choose"))}</button>`;
  }

  // ---- render -----------------------------------------------------------------------------------

  _render() {
    this._syncSubs();
    const r = this._s.route;
    this._lk.watch(r.view === "house" && r.tab === "links" && !!this._hass);
    const body = !this._rooms
      ? `<main>${this._error ? "" : `<div class="empty">Reading the rooms…</div>`}</main>`
      : r.view === "house" ? (r.tab === "history" ? this.historyTab() : r.tab === "weather" ? this.weatherTab() : r.tab === "links" ? this.linksTab() : this.seasonTab())
        : r.view === "room" ? (r.tab === "settings" ? this.roomSettings() : r.tab === "history" ? this.roomHistory() : this.roomNow()) : this.roomsTab();
    // The header and the tabs travel together, so on a phone they can stay at the top as one. The
    // header is drawn first: its save bar says whether the page needs room for it at the bottom.
    this._saveRoom = false;
    const chrome = `<div class="chrome">${this._appbar()}${this._tabs()}</div>`;
    const html = `<style>${STYLES}${CK_STYLES}${PK_STYLES}${LK_STYLES}</style><div class="bp${this.classList.contains("light") ? " light" : ""}${this._saveRoom ? " save-room" : ""}">${chrome}${
      this._error ? `<div class="notice error" role="alert">${esc(this._error)}</div>` : ""}${body}</div>`;
    if (html === this._html) return;
    this._html = html;
    if (!this._root.firstChild) {
      this._root.innerHTML = html;
    } else {
      // Patch in place: only what changed is touched, so the page never jumps
      // to the top and no control is swapped under a finger mid-tap.
      const next = document.createElement("template");
      next.innerHTML = html;
      morphChildren(this._root, next.content);
    }
    this._placePopovers();
  }

  _placePopovers() {
    // A bubble or a list is nudged sideways until it sits wholly on the screen, 8 px from either edge.
    const vw = window.innerWidth || document.documentElement.clientWidth;
    for (const pop of this._root.querySelectorAll(".info-pop, .dd-menu")) {
      pop.style.transform = "";
      const box = pop.getBoundingClientRect();
      const shift = box.right > vw - 8 ? vw - 8 - box.right : 0;
      const left = box.left + shift;
      const fix = left < 8 ? shift + (8 - left) : shift;
      if (fix) pop.style.transform = `translateX(${Math.round(fix)}px)`;
    }
    this._pk.place(this._root);
  }

  _appbar() {
    const r = this._s.route;
    const adding = r.view === "room" && r.id === "new";
    const save = (r.view === "room" && r.tab === "settings" && this._draft && !adding) || (r.view === "house" && r.tab === "season" && this._draft);
    // Add room is the bar's one icon on a phone, where its words pushed the bar onto two lines; on
    // a desk it keeps them.
    const right = save ? this._saveBar() : r.view === "rooms" && this._rooms ? `<button class="btn sm bar-action" data-act="add-room" aria-label="Add room">${BAR_ICONS.add}<span class="bar-label">Add room</span></button>` : "";
    const name = r.view === "room" ? (r.id === "new" ? "New room" : this._room(r.id)?.name || "Room") : "";
    // A room's pages go back to Rooms: on a phone the ‹ icon in ☰'s place, with "ROOMS" over the
    // room's name; on a desk the boxed ‹ and the crumb as before. Elsewhere ☰, on a phone only,
    // where Home Assistant hides its own header and this is the way to its menu.
    // On a room's own pages the back button takes the mark's place.
    const left = r.view === "room"
      ? `<button type="button" class="bar-icon" data-act="go" data-v="#rooms" aria-label="Back to rooms">${BAR_ICONS.back}</button><button class="back" data-act="go" data-v="#rooms" aria-label="Back to rooms">‹</button><div class="crumb"><a href="#rooms" data-act="go" data-v="#rooms">Rooms</a><span class="sep">/</span><span class="appname">${esc(name)}</span></div>`
      : `<button type="button" class="bar-icon" data-act="ha-menu" aria-label="Open Home Assistant menu">${BAR_ICONS.menu}</button><span class="mark"></span><div class="appname">Room Thermostat</div>`;
    return `<div class="appbar">${left}<span class="small hide-sm">${esc(this.seasonWord())}</span><span class="spacer"></span>${right}</div>`;
  }

  _tabs() {
    const r = this._s.route;
    // Add room is drawn on the Rooms list (canvas v63), under its tabs.
    const tabs = r.view === "room" && r.id !== "new"
      ? [["now", "Now"], ["history", "History"], ["settings", "Settings"]].map(([k, label]) =>
        [label, k === r.tab, `#rooms/${encodeURIComponent(r.id)}/${k}`])
      : [["Rooms", r.view === "rooms" || r.view === "room", "#rooms"], ["House", r.view === "house", `#house/${this._s.houseTab}`]];
    return `<div class="tabs" role="tablist">${tabs.map(([label, on, hash]) =>
      `<button class="${on ? "active" : ""}" role="tab" aria-selected="${on}" data-act="go" data-v="${esc(hash)}">${label}</button>`).join("")}</div>`;
  }

  // ---- what heats a room, and whether it is on --------------------------------------------------

  /**
   * A heater is a floor loop if it is a loop's relay in Underfloor heating (when linked), or if its
   * id says under_floor; anything else is a radiator. The air conditioner is the room's cooler.
   */
  heatOf(room) {
    const states = this._hass?.states || {};
    const ufhLoops = this._feed("ufh")?.loops || [];
    const inv = new Set(room.inverted_heaters || []);
    const heaters = room.heaters || [];
    const isFloor = (h) => ufhLoops.some((l) => l.relay === h) || h.includes("under_floor");
    const floorIds = heaters.filter(isFloor);
    const radIds = heaters.filter((h) => !isFloor(h));
    // A loop is this room's by its relay, by Underfloor heating naming the room, or (0.24) by heating one of its areas.
    const mine = new Set(room.areas || []);
    const byArea = (l) => Array.isArray(l.areas) && l.areas.some((a) => mine.has(a && typeof a === "object" ? a.id : a));
    const loops = ufhLoops.filter((l) => floorIds.includes(l.relay) || (l.rooms || []).some((m) => m.id === room.id) || byArea(l));
    for (const h of floorIds) {
      if (loops.some((l) => l.relay === h)) continue;
      const m = /(\d+)$/.exec(h);
      loops.push({ n: m ? Number(m[1]) : null, relay: h, rooms: [], name: "", own: true });
    }
    loops.sort((a, b) => (a.n ?? 99) - (b.n ?? 99));
    const loopOn = (l) => (l.valve ? ["open", "opening"].includes(l.valve) : heaterOn(states[l.relay], inv.has(l.relay)));
    const latest = (ids) => {
      const t = ids.map((id) => Date.parse(states[id]?.last_changed || "")).filter(Number.isFinite);
      return t.length ? new Date(Math.max(...t)) : null;
    };
    // Heated by Underfloor heating (0.22): the room asks; its loops are Underfloor heating's.
    const a = this.climateOf(room)?.attributes || {};
    const floor = loops.length || room.floor === true ? {
      loops, nums: loops.map((l) => l.n).filter((n) => n != null),
      on: loops.length ? loops.some(loopOn) : a.floor_demand === true, since: latest(loops.map((l) => l.relay).filter(Boolean)),
      sharedLoop: loops.find((l) => (l.rooms || []).length > 1) || null,
      viaUfh: room.floor === true, keepWarm: room.floor === true && room.keep_warm === true,
    } : null;
    const rads = radIds.length ? { ids: radIds, on: radIds.some((h) => heaterOn(states[h], inv.has(h))), since: latest(radIds) } : null;
    // Beside a floor or radiators the air conditioner is a boost; alone it is the heater.
    const ac = room.cooler ? { id: room.cooler, boost: room.allow_ac_heat === true, alone: !floor && !rads,
      on: states[room.cooler]?.attributes?.hvac_action === "heating" || a.ac_boosting === true } : null;
    // A towel rail has no valve: it is warm whenever the boiler heats.
    const rail = room.towel_rail === true ? { on: this._feed("boiler")?.now?.flame === true } : null;
    const win = a.window_open === true ? { since: typeof a.window_since === "number" ? a.window_since : null, paused: a.window_paused === true } : null;
    // 0.25: the air conditioner's fan mixing the air.
    const mix = a.mixing && typeof a.mixing === "object" ? { ...a.mixing, last: a.mixing_state?.last_start ?? null } : null;
    return { floor, rads, ac, rail, win, mix };
  }

  _floorWord(floor) {
    return floor.nums.length ? `Floor · ${loopsLabel(floor.nums)}` : "Floor";
  }

  _chip(label, on, dot) {
    return `<span class="chip${on ? "" : " off"}"><i style="${on ? dot : OFF_DOT}"></i>${esc(label)}</span>`;
  }

  /** "Heating it now", as the canvas draws it. */
  _chips(live, heat, room = null) {
    // An open window comes first: it is why the rest may be off.
    const w = this._windowState(room, heat);
    const win = w ? this._chip(w.paused ? "Window open · paused" : "Window open · floor pauses soon", true, "background:var(--pending)") : "";
    if (!live.heatingSeason) return win + this._chip("Nothing · out of season", false);
    const out = [];
    if (heat.floor) out.push(this._chip(this._floorWord(heat.floor) + (heat.floor.sharedLoop ? " (shared)" : "") + (heat.floor.keepWarm ? " · keep warm" : ""), heat.floor.on, FLOOR));
    if (heat.rads) out.push(this._chip(heat.rads.ids.length === 1 ? "Radiator" : `Radiators ×${heat.rads.ids.length}`, heat.rads.on, RAD));
    if (heat.ac?.boost) out.push(this._chip(heat.ac.alone ? "Air conditioner" : "AC boost", heat.ac.on, AC));
    if (heat.rail) out.push(this._chip("Towel rail", heat.rail.on, RAD));
    return win + (out.join("") || this._chip("Nothing to heat with", false));
  }

  /**
   * An open window, as the room is affected by it: null while shut (or open too briefly to count);
   * {paused} once radiators or the air conditioner have paused; for a floor room, also how long
   * until Underfloor heating pauses its loops (floorIn, min; 0 once it has).
   */
  _windowState(room, heat) {
    if (!room || !heat?.win || heat.win.since == null) return null;
    const openMin = Math.max(0, (Date.now() / 1000 - heat.win.since) / 60);
    const pausesHere = Boolean(heat.rads) || (heat.ac?.boost === true);
    const floorDelay = heat.floor?.viaUfh ? (this._ufhWindowDelay() ?? 15) : null;
    const floorIn = floorDelay == null ? null : Math.max(0, Math.ceil(floorDelay - openMin));
    const paused = (heat.win.paused && pausesHere) || floorIn === 0;
    if (!paused && floorIn == null) return null;
    return { paused, floorIn, openMin: Math.floor(openMin), floorDelay, since: heat.win.since };
  }

  /** "1 sensor", "avg of 2" (the list) or "Average of 2 sensors" (Now); "no sensor", "no reading". */
  _sensorWord(room, live, form) {
    const n = sensorsOf(room).length;
    if (!n) {
      const lead = room.follow ? this._room(room.follow) : null;
      return lead && form !== "short" ? `No sensor · follows ${lead.name}` : form === "short" ? "no sensor" : "No sensor";
    }
    const count = n === 1 ? "1 sensor" : form === "short" ? `avg of ${n}` : `Average of ${n} sensors`;
    if (live.temperature == null) return form === "short" ? "no reading" : `${count} · no reading`;
    return count;
  }

  _notLinked(which, text) {
    const busy = this._linkBusy === which;
    const err = this._linkErr[which];
    return `<div class="notlinked"><div class="spacer">${esc(text)}</div><button class="btn sm" data-act="link" data-v="${which}"${busy ? " disabled" : ""}>${busy ? "Linking…" : "Link"}</button>${ferrHtml(err)}</div>`;
  }

  // ---- Rooms --------------------------------------------------------------------------------------

  roomsTab() {
    const rooms = this._rooms;
    if (!rooms.length) {
      return `<main><section><div class="sl">Rooms</div><div class="band"><div class="row tall"><div class="grow"><div>No rooms yet</div>
        <div class="sub">A room is a temperature sensor and whatever heats or cools it.</div></div><button class="btn primary" data-act="add-room">Add room</button></div></div></section></main>`;
    }
    const house = this._house || {};
    const hmode = house.mode || "schedule";
    const all = rooms.map((room) => ({ room, live: this.liveOf(room), heat: this.heatOf(room) }));
    const calling = all.filter((x) => x.live.heatDemand);
    const sections = [];

    // 0.24: rooms are Home Assistant areas. A house from before is asked once, plainly.
    const noArea = this._areas?.areas?.length ? rooms.find((room) => !(room.areas || []).length) : null;
    if (noArea) {
      sections.push(`<div class="band"><div class="row exnote"><div class="grow small">Pick an area for each room — suggested areas are filled in.</div><button type="button" class="btn sm" data-act="go" data-v="#rooms/${esc(encodeURIComponent(noArea.id))}/settings">Review</button></div></div>`);
    }

    const problems = rooms.flatMap((room) => this.problemsOf(room).map((p) => ({ p, room })))
      .sort((a, b) => (SEV[a.p.severity]?.[2] ?? 3) - (SEV[b.p.severity]?.[2] ?? 3));
    if (problems.length) {
      sections.push(`<section><div class="sl">Problems <span class="est">· ${problems.length} open · each is also a problem sensor in Home Assistant</span></div>
        <div class="band">${problems.map(({ p, room }) => this._problemRow(p, room.name)).join("")}</div></section>`);
    }

    sections.push(this._houseModeSection(house, hmode, hmode === "schedule" ? this._heldRooms().length : 0));

    const T = Number(this._awayT ?? house.away_temperature ?? 17);
    const until = house.away_until ? new Date(house.away_until) : null;
    const rows = all.map(({ room, live, heat }) => {
      const hasSensor = sensorsOf(room).length > 0;
      const area = this._areaLine(room, live);
      const frost = plainT(room.frost_temperature ?? 5);
      let target, next, chips;
      if (hmode === "away" || hmode === "off") {
        const away = hmode === "away";
        target = `<span class="read" style="font-size:17px">${away ? deg(live.effective ?? T) : "Off"}</span><div class="small">${away ? "Away" : `frost ${frost}°`}</div>`;
        next = away ? (until ? `until ${DAYS[until.getDay()]} ${hhmm(until)}` : "") : "when turned back on";
        // Away still heats a room that is below the away temperature, and then it says so.
        chips = away && live.action === "heating"
          ? this._chip(`${heat.floor ? "Floor" : heat.rads ? "Radiator" : "AC"} · away ${plainT(T)}°`, true, heat.floor ? FLOOR : heat.rads ? RAD : AC)
          : this._chip(away ? "Nothing · away" : "Nothing · heating off", false);
      } else {
        // A room with no sensor has no target of its own: the room it follows decides.
        const lead = !hasSensor && room.follow ? this._room(room.follow) : null;
        const canSet = hasSensor && live.entityId && live.target != null && live.mode !== "off";
        const sc = this._schedOf(room, live);
        // Changed by hand: until when, and the way back. The button is in the target cell,
        // which never opens the room.
        const held = canSet && sc.active && sc.hold;
        const until = held ? this._untilClock(sc.hold) : null;
        target = canSet
          ? `<div class="mini"><button type="button" data-act="target" data-v="${esc(room.id)}:-1" aria-label="Lower ${esc(room.name)} target">−</button><span class="read">${deg(live.target)}</span><button type="button" data-act="target" data-v="${esc(room.id)}:1" aria-label="Raise ${esc(room.name)} target">+</button></div>${held
            ? `<div class="small held">${until ? `until ${until}` : "changed by hand"}<button type="button" data-act="end-hold" data-v="${esc(room.id)}" aria-label="${esc(room.name)}: back to schedule">Schedule</button></div>`
            : `<div class="small">${esc(MODE_WORD[live.mode] || live.mode)}</div>`}`
          : `<span class="read" style="font-size:17px">${live.mode === "off" && live.entityId ? "Off" : "—"}</span><div class="small">${live.mode === "off" && live.entityId ? `frost ${frost}°` : lead ? `${esc(lead.name)} decides` : live.entityId ? esc(MODE_WORD[live.mode] || live.mode) : "not started"}</div>`;
        next = sc.on && sc.next ? this._nextText(sc.next) : "no schedule";
        chips = this._chips(live, heat, room);
      }
      return `<div class="rrow" role="link" tabindex="0" aria-label="Open ${esc(room.name)}" data-act="open-room" data-v="${esc(room.id)}" data-room="${esc(room.id)}">
        <div style="min-width:0"><div class="nm">${esc(room.name)}</div>${area ? `<div class="small">${esc(area)}</div>` : ""}</div>
        <div><span class="read">${hasSensor ? deg(live.temperature) : "—"}</span><div class="small">${esc(this._sensorWord(room, live, "short"))}</div></div>
        <div class="c-target" data-act="noop">${target}</div>
        <div class="c-heat chips">${chips}</div>
        <div class="c-next small">${esc(next)}</div>
        <span class="chev" aria-hidden="true">›</span></div>`;
    }).join("");
    sections.push(`<section><div class="sl">Rooms <span class="est">· ${calling.length ? `${calling.length} calling for heat` : "nothing calling for heat"}</span></div>
      <div class="band rlist"><div class="rh lbl"><span>Room</span><span>Now</span><span class="c-target">Target</span><span>Heating it now</span><span class="c-next">Next change</span><span></span></div>${rows}</div></section>`);

    sections.push(this._boilerList(calling.map((x) => x.room.name)));
    return `<main>${sections.join("")}</main>`;
  }

  /** Frost protection as one figure when every room has the same, otherwise the range. */
  _frostText() {
    const v = [...new Set((this._rooms || []).map((r) => Number(r.frost_temperature ?? 5)))].sort((a, b) => a - b);
    if (!v.length) return "5 °C";
    return v.length === 1 ? `${plainT(v[0])} °C` : `${plainT(v[0])}–${plainT(v[v.length - 1])} °C, set per room`;
  }

  _houseModeSection(house, hmode, heldCount = 0) {
    const pend = this._s.hmPend && this._s.hmPend !== hmode ? this._s.hmPend : null;
    const dr = pend === "away" ? this._hmDraft : null;
    const T = Number(dr ? dr.temp : this._awayT ?? house.away_temperature ?? 17);
    const until = dr ? dr.until : house.away_until ? new Date(house.away_until) : null;
    const frost = this._frostText();
    // The canvas's words once a room has a schedule; 0.20's while none does.
    const anySchedule = (this._rooms || []).some((room) => this._schedOf(room, this.liveOf(room)).on);
    const sub = hmode === "away" ? `Away until ${until && !dr ? `${dayLabel(until)} · ${hhmm(until)}` : house.away_until ? `${dayLabel(new Date(house.away_until))} · ${hhmm(new Date(house.away_until))}` : "you change it"} · every room at ${plainT(Number(this._awayT ?? house.away_temperature ?? 17))} °C`
      : hmode === "off" ? `Heating is off in every room. Frost protection (${frost}) still applies.`
        : anySchedule ? "Each room follows its own schedule." : "Each room keeps its own target.";
    const err = (f) => (this._hmErr?.field === f ? this._hmErr.msg : "");
    const seg = `<div class="seg" role="group" aria-label="House mode">${[["schedule", "Schedule"], ["away", "Away"], ["off", "Off"]].map(([k, label]) =>
      `<button type="button" class="${hmode === k ? "on" : pend === k ? "pend" : ""}" aria-pressed="${hmode === k}" data-act="hm" data-v="${k}">${label}</button>`).join("")}</div>`;
    const tInput = `<input class="inp num n" type="number" inputmode="decimal" step="0.5" min="5" max="25" data-hm="away_temperature" value="${T.toFixed(1)}" aria-label="Away temperature">`;
    const away = hmode === "away" || pend === "away" ? `<div class="row tall"><div class="hmf">
        <div class="inpu"><span class="small">Until</span><input class="inp${err("away_until") ? " err" : ""}" type="datetime-local" data-hm="away_until" value="${until ? inputLocal(until) : ""}" aria-label="Away until">${ferrHtml(err("away_until"))}</div>
        <div class="inpu"><span class="small">Every room at</span>${stepperHtml(tInput, { min: 5, max: 25, value: T, err: err("away_temperature") })}<span class="small">°C</span>${ferrHtml(err("away_temperature"))}</div>
        <span class="small">Frost protection (${esc(frost)}) still applies. ${anySchedule ? "The schedule resumes on its own at the end." : "Each room goes back to its own target at the end."}</span>
      </div></div>` : "";
    const n = (this._rooms || []).length;
    const confirm = pend === "away"
      ? `<div class="row tall confirm" role="alertdialog"><div class="grow"><div>Set every room to ${esc(number(T))} °C until ${until && !Number.isNaN(until.getTime()) ? esc(`${dayLabel(until)} · ${hhmm(until)}`) : "…"}?</div></div>
          <button type="button" class="btn sm quiet" data-act="hm-cancel">Cancel</button><button type="button" class="btn sm primary" data-act="hm-go">Go away</button></div>`
      : pend === "off"
        ? `<div class="row tall confirm" role="alertdialog"><div class="grow"><div>Turn heating off in all ${n} ${n === 1 ? "room" : "rooms"}?</div><div class="sub">Frost protection (${esc(frost)}) still applies.</div></div>
          <button type="button" class="btn sm quiet" data-act="hm-cancel">Cancel</button><button type="button" class="btn sm primary" data-act="hm-go">Turn off</button></div>` : "";
    const modeErr = err("mode") ? `<div class="row">${ferrHtml(err("mode"))}</div>` : "";
    const held = heldCount && !pend ? `<div class="row"><div class="grow small">${heldCount === 1 ? "1 room changed by hand" : `${heldCount} rooms changed by hand`}</div><button type="button" class="btn sm" data-act="end-hold-all">Back to schedule</button></div>` : "";
    return `<section><div class="sl">Whole house</div><div class="band hm">
      <div class="row tall"><div class="grow"><div>Whole house</div><div class="sub">${esc(sub)}</div></div>${seg}</div>${modeErr}${away}${confirm}${held}</div></section>`;
  }

  _boilerList(callingNames) {
    const head = `<div class="sl">From Boiler</div>`;
    const st = this._feedState("boiler");
    if (st === "not-linked") return `<section>${head}${this._notLinked("boiler", "Link Boiler so rooms can ask it for heat and set the flow temperature.")}</section>`;
    if (st === "waiting") return `<section>${head}<div class="band"><div class="empty">Reading the boiler…</div></div></section>`;
    const b = this._feed("boiler");
    const c = b.control || {};
    const now = b.now || {};
    const requests = b.requests || [];
    const win = requests.find((r) => r.winner);
    const [word, cls] = CONTROL[c.state] || [c.state || "—", "status offline"];
    const status = now.status ? [now.status.code, now.status.label].filter(Boolean).join(" · ") : "no status";
    return `<section>${head}<div class="grid g4">
      <div class="cell"><span class="lbl">Flow sent</span><span class="read">${c.flow_sent == null ? "—" : `${Math.round(c.flow_sent)}<span class="unit">°C</span>`}</span><span class="small">${esc(win ? `highest request · ${win.label}` : requests.length ? "highest request" : "nothing asking")}</span></div>
      <div class="cell"><span class="lbl">Rooms calling</span><span class="read">${callingNames.length}</span><span class="small">${esc(callingNames.join(", ") || "none")}</span></div>
      <div class="cell"><span class="lbl">Burner</span><span class="read">${now.flame ? `On${typeof now.modulation === "number" ? `<span class="unit">· ${Math.round(now.modulation)} %</span>` : ""}` : "Off"}</span><span class="small">${esc(status)}</span></div>
      <div class="cell"><span class="lbl">Control</span><span class="${cls}" style="align-self:flex-start">${esc(word)}</span><span class="small" id="boiler-ago">${esc(this._agoText())}</span></div>
    </div></section>`;
  }

  // ---- a room · Now -------------------------------------------------------------------------------

  _missing() {
    return `<main><section><div class="band"><div class="row tall"><div class="grow"><div>This room is not here any more</div><div class="sub">It may have been removed in another window.</div></div><button class="btn sm" data-act="go" data-v="#rooms">Back to rooms</button></div></div></section></main>`;
  }

  roomNow() {
    const room = this._room(this._s.route.id);
    if (!room) return this._missing();
    const live = this.liveOf(room);
    const heat = this.heatOf(room);
    const house = this._house || {};
    const hasSensor = sensorsOf(room).length > 0;
    const problems = this.problemsOf(room);
    const sections = [];

    const notices = problems.filter((p) => p.severity === "critical" || p.severity === "warning").map((p) => {
      const c = p.severity === "critical" ? "crit" : "warn";
      return `<div class="row tall notice ${c}"><div class="grow"><div>${esc(p.title)}</div>${p.detail ? `<div class="sub">${esc(p.detail)}</div>` : ""}</div><span class="status ${c}">${SEV[p.severity][0]}</span></div>`;
    });
    const win = this._windowNotice(room, live, heat);
    if (win) notices.push(win);
    if (notices.length) sections.push(`<div class="band">${notices.join("")}</div>`);

    const T = Number(house.away_temperature ?? 17);
    const until = house.away_until ? new Date(house.away_until) : null;
    const sc = this._schedOf(room, live);
    const canSet = live.entityId && live.target != null && live.mode !== "off";
    let underTarget;
    if (live.houseMode === "off") underTarget = `<span class="small">Heating is off in every room</span>`;
    else if (live.houseMode === "away") underTarget = `<span class="small">${esc(`Away · every room at ${plainT(T)} °C${until ? ` until ${DAYS[until.getDay()]} ${hhmm(until)}` : ""}`)}</span>`;
    else if (!sc.on) underTarget = `<span class="small">No schedule</span>`;
    // The schedule sets the heating target only; cooling, drying and the fan are left alone.
    else if (!sc.heats) underTarget = `<span class="small">The schedule sets the heating target only</span>`;
    else if (sc.hold) {
      const ends = sc.hold.until ? new Date(sc.hold.until) : null;
      const ok = ends && !Number.isNaN(ends.getTime());
      const left = ok ? Math.max(1, Math.ceil((ends.getTime() - Date.now()) / 60000)) : null;
      underTarget = `<span class="small">${esc(`Holding ${number(sc.hold.target ?? live.target)} °C${ok ? ` · ends ${this._untilClock(sc.hold)} · ${durText(left)} left` : ""}`)}</span>
        <div class="holdrow"><button type="button" class="btn sm" data-act="end-hold" data-v="${esc(room.id)}">End hold</button><span class="small">ends on its own</span></div>`;
    } else {
      underTarget = `<span class="small">${sc.next ? `Next: ${esc(this._nextText(sc.next))}` : "No change coming up"}</span>
        ${live.target == null ? "" : `<div class="holdrow"><button type="button" class="btn" data-act="hold" data-v="${esc(room.id)}">Hold ${number(live.target)} °C</button>${this._dd(`hold:${room.id}`, HOLD_FOR, this._s.holdFor[room.id] || "120", { aria: "Hold duration" })}</div>`}`;
    }
    const lead = !hasSensor && room.follow ? this._room(room.follow) : null;
    const target = !hasSensor
      ? `<span class="read">—</span><span class="small">${lead ? `Heats when ${esc(lead.name)} calls for heat. Add a sensor to give this room its own target` : "Add a sensor to give this room its own target"}</span>`
      : canSet
        ? `<div class="stepper"><button type="button" data-act="target" data-v="${esc(room.id)}:-1" aria-label="Lower target">−</button><span class="v">${number(live.target)} °C</span><button type="button" data-act="target" data-v="${esc(room.id)}:1" aria-label="Raise target">+</button></div>${underTarget}`
        : `<span class="read">—</span><span class="small">${live.mode === "off" ? "The room is off" : "No target in this mode"}</span>`;
    const rateWords = live.temperature == null ? "Rate unknown · no reading"
      : (this._rates[room.id] || "Measuring the rate…") + (heat.win ? " · window open" : "");
    const rate = hasSensor
      ? `<span class="small ilbl">${esc(rateWords)}${this._info("rate", RATE_INFO[0], RATE_INFO[1])}</span>` : "";
    sections.push(`<section><div class="sl">${esc(room.name)} now</div>
      <div class="grid g4">
        <div class="cell"><span class="lbl">Room</span><span class="huge">${live.temperature == null ? "—" : number(live.temperature)}${live.temperature == null ? "" : `<span class="unit" style="font-size:20px">°C</span>`}</span><span class="small" title="${esc(sensorsOf(room).join(", "))}">${esc(this._sensorWord(room, live, "long"))}</span>${rate}</div>
        <div class="cell"><span class="lbl">Target</span>${target}</div>
        <div class="cell"><span class="lbl">Mode</span><div style="align-self:flex-start;max-width:100%">${this._modeDd(room, live)}</div><span class="small">${esc(live.doing)}</span></div>
        <div class="cell"><span class="lbl">Humidity</span><span class="read">${live.humidity == null ? "—" : `${Math.round(live.humidity)} %`}</span><span class="small id">${esc(room.humidity_sensor || "No humidity sensor")}</span></div>
      </div></section>`);

    sections.push(`<div class="split">
      <section><div class="sl">Heat sources</div><div class="band">${this._sourceRows(room, live, heat)}</div></section>
      ${this._todaySchedule(sc, room)}
    </div>`);

    sections.push(`<div class="split">${this._ufhRoom(room, heat)}${this._boilerRoom(room, live)}</div>`);

    sections.push(`<section><div class="sl">Diagnostics <span class="est">· each is also a problem sensor in Home Assistant</span></div><div class="band">${problems.length
      ? problems.map((p) => this._problemRow(p)).join("")
      : `<div class="row tall"><div class="grow"><div>No problems</div><div class="sub">Sensors, windows and humidity are checked every minute.</div></div></div>`}</div></section>`);
    return `<main>${sections.join("")}</main>`;
  }

  /** Today's list on the day bar, the next change, which list today is, and Edit — the editor opens in place (0.23). */
  _todaySchedule(sc, room) {
    const head = `<div class="sl">Today's schedule</div>`;
    if (this._se && this._se.id === room.id) return `<section>${head}${this._scheduleEditor()}</section>`;
    const edit = `<button type="button" class="btn sm" data-act="sched-edit" data-v="${esc(room.id)}">Edit</button>`;
    if (!sc.on) return `<section>${head}<div class="band"><div class="row tall"><div class="grow"><div>No schedule</div><div class="sub">The room keeps its target until you change it.</div></div>${edit}</div></div></section>`;
    const rec = sc.rec;
    const z = zoned(new Date(), this._hass?.config?.time_zone);
    const keyOf = (day) => (rec.every_day !== false || (day >= 1 && day <= 5) ? "weekdays" : "weekend");
    const before = sortPeriods(rec[keyOf((z.day + 6) % 7)]).filter((p) => minsOf(p.from) !== null);
    const carry = before.length ? Number(before[before.length - 1].temp) : null;
    const which = rec.every_day !== false ? "Every day" : keyOf(z.day) === "weekdays" ? "Mon–Fri" : "Sat–Sun";
    return `<section>${head}<div class="band">
      <div style="padding:16px 20px 10px">${schedBarHtml(rec[keyOf(z.day)], carry)}</div>
      <div class="row"><div class="grow small">Next change</div><div class="val">${sc.next ? `Next: ${esc(this._nextText(sc.next))}` : "—"}</div></div>
      <div class="row"><div class="grow small">Schedule</div><div class="val">${which}</div>${edit}</div>
    </div></section>`;
  }

  /** The canvas's window notice on Now: what paused, after how long, and that frost protection still holds. */
  _windowNotice(room, live, heat) {
    const w = this._windowState(room, heat);
    if (!w) return "";
    const cooling = live.mode === "cool";
    const id = (room.windows || []).find((x) => this._hass?.states?.[x]?.state === "on") || "A window";
    const after = plainT(room.window_delay_min ?? 1);
    const title = w.floorIn > 0 && !w.paused ? `Window open · floor pauses in ${w.floorIn} min`
      : `Window open · ${cooling ? "cooling" : heat.floor && !heat.rads && !heat.ac?.boost ? "floor" : "heating"} paused`;
    const what = [heat.rads ? "Radiators" : null, heat.ac?.boost ? (heat.rads || heat.floor ? "AC" : "The air conditioner") : null].filter(Boolean).join(" and ");
    const floorPart = w.floorDelay == null ? "" : `floor loops after ${plainT(w.floorDelay)} min`;
    let how;
    if (cooling) how = "The air conditioner paused after " + after + " min.";
    else if (w.floorIn > 0 && !w.paused) how = `${what ? `${what} paused after ${after} min. ` : ""}Floor loops pause after ${plainT(w.floorDelay)} min: a short airing barely cools the floor.`;
    else how = [what ? `${what} paused after ${after} min` : null, floorPart || null].filter(Boolean).join(", ") + ".";
    const sub = `${id} open ${w.openMin} min. ${how} Frost protection still applies below ${plainT(room.frost_temperature ?? 5)} °C.`;
    return `<div class="row tall notice warn"><div class="grow"><div>${esc(title)}</div><div class="sub">${esc(sub)}</div></div><span class="status waiting">Window</span></div>`;
  }

  _sourceRows(room, live, heat) {
    const heating = live.heatingSeason;
    const pill = (on, word) => `<span class="status ${on ? "waiting" : "offline"}">${word}</span>`;
    const row = (dot, name, detail, p, cls = "") => `<div class="row tall${cls}"><span class="sw box" style="${dot}"></span><div class="grow"><div>${esc(name)}</div><div class="sub">${esc(detail)}</div></div>${p}</div>`;
    const since = (on, d) => `${on ? "Open" : "Closed"}${d ? ` since ${clockOf(d)}` : ""}`;
    const idle = "Idle — heating is out of season";
    const w = this._windowState(room, heat);
    const pausedSince = w ? `Paused · window open since ${clockOf(new Date(w.since * 1000))}` : "";
    const a = live.attributes || {};
    const target = Number(live.effective ?? live.target);
    const out = [];
    if (heat.floor) {
      const f = heat.floor;
      const sh = f.sharedLoop;
      const name = sh
        ? `Floor · ${f.nums.length > 1 ? loopsLabel(f.nums) : `loop ${sh.n}`} — shared with ${sh.rooms.filter((m) => m.id !== room.id).map((m) => m.name).join(", ")}`
        : f.nums.length > 1 ? `Floor · ${loopsLabel(f.nums)} · open together` : this._floorWord(f);
      const names = f.loops.map((l) => l.name).filter((n) => n && !/^loop\s*\d+$/i.test(String(n).trim()));
      const on = heating && f.on;
      let detail = heating ? since(f.on, f.since) + (names.length ? ` · ${names.join(", ")}` : "") : idle;
      let p = pill(on, on ? "Open" : "Closed");
      if (heating && w && f.viaUfh && w.floorIn > 0 && f.on) {
        const at = new Date((w.since + w.floorDelay * 60) * 1000);
        detail = `Open · pauses at ${clockOf(at)} if the window stays open`;
      } else if (heating && w && f.viaUfh && w.floorIn === 0 && a.floor_demand === true) {
        p = pill(true, "Paused");
        detail = pausedSince;
      }
      out.push(row(FLOOR, name, detail, p));
    }
    if (heat.rads) {
      const r = heat.rads;
      const on = heating && r.on;
      let detail = heating ? since(r.on, r.since) : idle;
      let p = pill(on, on ? "Open" : "Closed");
      if (heating && w?.paused && a.heat_call === true) { p = pill(true, "Paused"); detail = pausedSince; }
      out.push(row(RAD, r.ids.length === 1 ? "Radiator · 1 valve" : `Radiators · ${r.ids.length} valves`, detail, p));
    }
    if (heat.ac) {
      const ac = heat.ac;
      if (ac.boost && !ac.alone) {
        const on = heating && ac.on;
        const start = target - Number(room.boost_start ?? 1), stop = target - Number(room.boost_stop ?? 0.3);
        const below = Number(live.temperature);
        let detail = !heating ? idle : !Number.isFinite(target) ? (on ? "Boosting" : "Idle")
          : on && Number.isFinite(below) ? `Boosting · ${number(target - below)} °C below target, stops at ${number(stop)} °C`
            : `Idle · boosts below ${number(start)} °C, stops at ${number(stop)} °C`;
        let p = pill(on, on ? "Boosting" : "Ready");
        if (heating && w?.paused) { p = pill(true, "Paused"); detail = pausedSince; }
        out.push(row(AC, "Air conditioner · boost", detail, p));
      } else if (ac.boost) {
        const on = heating && ac.on;
        let detail = heating ? (on ? "Heating the room" : "Idle") : idle;
        let p = pill(on, on ? "Heating" : "Ready");
        if (heating && w?.paused) { p = pill(true, "Paused"); detail = pausedSince; }
        out.push(row(AC, "Air conditioner · the room's heater", detail, p));
      } else {
        out.push(row(AC, "Air conditioner", "Not used for heat in this room", pill(false, "Not for heat")));
      }
    }
    if (heat.mix) {
      const m = heat.mix, fan = m.fan ? ` · fan ${m.fan[0].toUpperCase()}${m.fan.slice(1)}` : "";
      const next = typeof m.last === "number" ? m.last + Number(room.mix_every ?? 3600) : null;
      const detail = m.on && typeof m.until === "number"
        ? `Mixing the air${fan} · ${Math.max(1, Math.round((m.until - Date.now() / 1000) / 60))} min left.${next ? ` Next run at ${hhmm(new Date(next * 1000))}.` : ""}`
        : m.why_not ? `Not now: ${m.why_not}.` : next && next * 1000 > Date.now() ? `Next run at ${hhmm(new Date(next * 1000))}${fan}.` : `Ready${fan}.`;
      out.push(row(MIX, "Air conditioner · mixing the air", detail, m.on ? `<span class="status mixing">Mixing</span>` : pill(false, "Waiting")));
    }
    if (heat.rail) out.push(row(RAD, "Towel rail", "No valve · warm whenever the boiler heats", pill(false, "No valve")));
    if (heat.floor?.keepWarm && heating) {
      const safety = Number.isFinite(target) ? `${number(target + Number(room.keep_warm_margin ?? 3))} °C` : `${plainT(room.keep_warm_margin ?? 3)} °C above target`;
      out.push(`<div class="row tall selected"><div class="grow"><div>Keep the floor warm</div><div class="sub">${esc(`The loop stays open all heating season. It closes only if the room passes ${safety}.`)}</div></div><span class="status waiting">On</span></div>`);
    }
    return out.join("") || `<div class="row tall"><div class="grow"><div>Nothing heats this room yet</div><div class="sub">Add a heater or an air conditioner in Settings.</div></div></div>`;
  }

  _ufhRoom(room, heat) {
    const head = `<div class="sl">From Underfloor heating</div>`;
    const st = this._feedState("ufh");
    if (st === "not-linked") return `<section>${head}${this._notLinked("ufh", "Link Underfloor heating to pick this room's loops by name and see their temperatures.")}</section>`;
    if (st === "waiting") return `<section>${head}<div class="band"><div class="empty">Reading underfloor heating…</div></div></section>`;
    const u = this._feed("ufh");
    const loops = (heat.floor?.loops || []).filter((l) => !l.own);
    if (!loops.length) return `<section>${head}<div class="notlinked">This room has no floor loop.</div></section>`;
    const m = u.manifold || {};
    const note = this._loopNote(room, loops);
    const rows = loops.map((l) => {
      const open = ["open", "opening"].includes(l.valve);
      const nm = `Loop ${l.n}${l.name && !/^loop\s*\d+$/i.test(String(l.name).trim()) ? ` · ${l.name}` : ""}`;
      return `<div class="lrow"><div>${esc(nm)}${open && typeof l.flow === "number" ? `<span class="small"> · ${number(l.flow)} l/min</span>` : ""}</div><div class="small">${open ? `supply ${number(m.supply)} · return ${number(m.return)}` : "closed"}</div><span class="status ${open ? "waiting" : "offline"}">${open ? "Open" : "Closed"}</span></div>`;
    });
    rows.push(`<div class="row"><div class="grow small">Supply and return are measured at the manifold.</div></div>`);
    const sh = loops.find((l) => (l.rooms || []).length > 1);
    if (sh) {
      const margin = u.shared?.[String(sh.n)]?.margin;
      rows.push(`<div class="lrow lhead"><span class="lbl">Rooms on loop ${sh.n}</span><span class="lbl">Now → target</span><span class="lbl">Role</span></div>`);
      for (const x of sh.rooms) {
        const [word, cls] = x.role === "opens" ? ["Opens", "waiting"] : x.role === "closes" ? ["Closes", "online"] : ["Takes part", "offline"];
        const temps = typeof x.temperature !== "number" ? "no sensor" : `${number(x.temperature)}° → ${typeof x.target === "number" ? `${number(x.target)}°` : "no target"}`;
        rows.push(`<div class="lrow"><div>${esc(x.name || x.id)}${x.id === room.id ? `<span class="small"> · this room</span>` : ""}</div><div class="small">${esc(temps)}</div><span class="status ${cls}">${word}</span></div>`);
      }
      rows.push(`<div class="row tall"><div class="grow small">The coldest room opens the loop. It closes when that room reaches target, or when any room is more than ${number(margin ?? 1.5)}&nbsp;°C over its own target.</div></div>`);
    }
    return `<section>${head}${note ? `<div class="small loopnote">${esc(note)}</div>` : ""}<div class="band">${rows.join("")}</div></section>`;
  }

  /**
   * "Loops 1, 2, 3 and 4 heat Living Room and Kitchen": the areas each loop heats, as Underfloor
   * heating (0.5) sends them; from an older one, the areas of the rooms on the loop, as today.
   */
  _loopNote(room, loops) {
    const nums = loops.map((l) => l.n).filter((n) => n != null);
    if (!nums.length) return "";
    const names = [];
    const add = (n) => { if (n && !names.includes(n)) names.push(n); };
    for (const l of loops) {
      // Underfloor heating 0.5 sends an empty list until its areas are saved: the old mapping then.
      if (Array.isArray(l.areas) && l.areas.length) { l.areas.forEach((a) => add(this.areaName(a))); continue; }
      const ids = (l.rooms || []).map((x) => x.id);
      if (!ids.includes(room.id)) ids.unshift(room.id);
      for (const id of ids) {
        const r = this._room(id);
        const areas = r?.areas || [];
        if (areas.length) areas.forEach((a) => add(this.areaName(a)));
        else add(r?.name || (l.rooms || []).find((x) => x.id === id)?.name);
      }
    }
    if (!names.length) return "";
    return `${nums.length > 1 ? `Loops ${andList(nums)} heat` : `Loop ${nums[0]} heats`} ${andList(names)}`;
  }

  _boilerRoom(room, live) {
    const head = `<div class="sl">From Boiler</div>`;
    const st = this._feedState("boiler");
    if (st === "not-linked") return `<section>${head}${this._notLinked("boiler", "Link Boiler so this room can ask it for heat.")}</section>`;
    if (st === "waiting") return `<section>${head}<div class="band"><div class="empty">Reading the boiler…</div></div></section>`;
    const b = this._feed("boiler");
    const req = (b.requests || []).find((r) => r.source === `room_thermostat.${room.id}` || r.source === `room_thermostat.${room.id}_floor`);
    const flow = b.control?.flow_sent;
    const idleWhy = live.houseMode === "off" || live.mode === "off" ? "Heating is off."
      : !live.heatingSeason ? "Heating is out of season."
        : !["heat", "heat_cool"].includes(live.mode) ? "The room is not set to heat." : "The room is at target.";
    const sub = req
      ? [typeof req.flow === "number" ? `${Math.round(req.flow)} °C` : null, req.kind === "floor" ? "floor minimum" : "radiators", "renewed every minute"].filter(Boolean).join(" · ")
      : idleWhy;
    const pill = req ? `<span class="status waiting">${req.winner ? "Winning" : "Sent"}</span>` : `<span class="status offline">Idle</span>`;
    return `<section>${head}<div class="band">
      <div class="row tall"><div class="grow"><div>${req ? "Asking the boiler for heat" : "Not asking for heat"}</div><div class="sub">${esc(sub)}</div></div>${pill}</div>
      <div class="row"><div class="grow small">Flow the boiler is sending</div><div class="val">${flow == null ? "—" : `${Math.round(flow)} °C`}</div></div>
    </div></section>`;
  }

  // ---- a room · Settings --------------------------------------------------------------------------

  _reading(id, unit) {
    const st = id ? this._hass?.states?.[id] : null;
    const ok = st && !["unavailable", "unknown"].includes(st.state);
    return {
      value: ok && !Number.isNaN(Number(st.state)) ? `${number(st.state, unit === "%" ? 0 : 1)} ${unit}` : "",
      pill: !id ? "" : ok ? `<span class="status online">Live</span>` : `<span class="status warn">No reading</span>`,
    };
  }

  roomSettings() {
    const d = this._draft;
    if (!d) return this._missing();
    const isNew = this._s.route.id === "new";
    const err = (f) => ferrHtml(this._fieldErrFor(f));
    const hasAc = Boolean(d.cooler);
    const sections = [];

    if (isNew) return this._addRoom(d);
    const controls = new Set(d.visible_controls || []);
    const shown = this._areaSel();
    const sug = !(d.areas || []).length && Boolean(this._s.areaSug?.length);
    const rename = this._renameTo(d, shown);
    sections.push(`<section><div class="sl">Room</div><div class="band"><div class="fieldblock" data-err-at="areas">
        <span class="fl">Areas</span>${sug ? `<div class="fb-row ac-row">${this._areaPicker("room", shown, { roomId: d.id, suggested: true, aria: "Areas of this room", err: this._fieldErrFor("areas") })}<button type="button" class="btn sm" data-act="ac-use">Use suggested</button></div>`
          : this._areaPicker("room", shown, { roomId: d.id, aria: "Areas of this room", err: this._fieldErrFor("areas") })}${err("areas")}
        <span class="hint">This room's device is placed in its first area in Home Assistant.</span>
      </div><div class="form">
      <div class="field"><span class="fl">Name</span><input class="inp${this._fieldErrFor("name") ? " err" : ""}" type="text" data-field="name" value="${esc(d.name || "")}" aria-label="Room name" placeholder="Bedroom">${err("name")}${rename
        ? `<div><button type="button" class="btn sm" data-act="rename" data-v="${esc(rename)}">Rename to ${esc(rename)}?</button></div>` : `<span class="hint">What this room is called, here and in Home Assistant.</span>`}</div>
      <div class="field"><span class="fl">Air conditioner controls to show</span><div class="chips">${CONTROLS.map(([k, label]) =>
        `<button type="button" class="chip${controls.has(k) ? "" : " off"}" data-act="control" data-v="${k}" aria-pressed="${controls.has(k)}"${hasAc ? "" : " disabled"}>${label}</button>`).join("")}</div>
        <span class="hint">${hasAc ? "Hide anything the unit reports but you never use." : "Set an air conditioner below to choose its controls."}</span></div>
    </div></div></section>`);

    sections.push(this._sensorsSection(d, isNew));
    sections.push(...this._restSections(d, hasAc));
    if (!isNew) {
      sections.push(`<section><div class="band">${this._s.confirmDelete
        ? `<div class="confirm" role="alertdialog"><div class="grow"><b>Remove ${esc(d.name || "this room")}?</b><div class="small">Its thermostat, its sensors and its device go with it. The heaters and the air conditioner stay, in their last state.</div></div><button class="btn sm quiet" data-act="delete-cancel">Cancel</button><button class="btn sm danger" data-act="delete"${this._busy ? " disabled" : ""}>Remove room</button></div>`
        : `<div class="danger-zone"><div class="grow small" style="flex:1">Removing the room stops controlling its devices. They keep their last state.</div><button class="btn dangerq" data-act="delete-ask">Remove room</button></div>`}</div></section>`);
    }
    return `<main>${sections.join("")}</main>`;
  }

  /** Windows, heat sources, the air conditioner's boost, keeping warm, heating and cooling. */
  _restSections(d, hasAc) {
    const sections = [];
    sections.push(this._windowsSection(d));
    sections.push(this._sourcesSection(d, hasAc));

    // The air conditioner beside other heat is a boost; on its own it is the heater.
    const otherHeat = (d.heaters || []).length > 0 || d.floor === true;
    const acHint = !hasAc ? "Needs an air conditioner above."
      : otherHeat ? "The floor or radiators stay the main heat. The air conditioner only boosts when the room is clearly below target."
        : "This room has nothing else to heat it, so the air conditioner is its heater.";
    // 0.25: the same block mixes the air with the unit's fan alone.
    const unit = hasAc ? this._hass?.states?.[d.cooler] : null;
    const fanModes = (unit?.attributes?.fan_modes || []).filter((m) => typeof m === "string");
    const canFan = !hasAc || !unit || (unit.attributes?.hvac_modes || []).includes("fan_only");
    const mixHint = !hasAc ? "Needs an air conditioner above."
      : !canFan ? "This air conditioner has no fan-only mode."
        : "Warm air gathers under the ceiling. The fan alone, without heating or cooling, stirs it back down for a few minutes at a time.";
    const mixOn = hasAc && canFan && d.mix_air === true;
    const every = (sec) => { const m = Math.round(sec / 60); return m === 60 ? "hour" : m % 60 === 0 ? `${m / 60} h` : `${m} min`; };
    const whenSeg = `<div class="seg" role="group" aria-label="When to mix">${[["heating", "While the room is heating"], ["always", "All day, in the heating season"]].map(([k, label]) =>
      `<button type="button" class="${(d.mix_when || "heating") === k ? "on" : ""}" aria-pressed="${(d.mix_when || "heating") === k}" data-act="dd-pick" data-v="mixwhen|${k}">${label}</button>`).join("")}</div>`;
    const fanOpts = [["", "Lowest it has"], ...fanModes.map((m) => [m, m[0].toUpperCase() + m.slice(1)])];
    const rule = `${(d.mix_when || "heating") === "always" ? "All day in the heating season" : "While the radiators or the floor are heating this room"}, run the fan for ${Math.round((d.mix_run ?? 600) / 60)} min once every ${every(d.mix_every ?? 3600)}, not between ${esc(d.mix_quiet_from || "23:00")} and ${esc(d.mix_quiet_to || "07:00")}.`;
    const acSection = `<section><div class="sl">Air conditioner</div><div class="band">
      <div class="row tall"><div class="grow"><div>Use the air conditioner for heat</div><div class="sub">${acHint}</div></div>${this._check("allow_ac_heat", d.allow_ac_heat === true, "On", { disabled: !hasAc })}</div>
      <div class="form${hasAc && otherHeat && d.allow_ac_heat === true ? "" : " dim"}">
        <div class="field"><span class="fl">Boost starts</span>${this._num("boost_start", d.boost_start ?? 1, { step: 0.1, min: 0.2, max: 3, unit: "°C below target", aria: "Boost starts below target" })}</div>
        <div class="field"><span class="fl">Boost stops</span>${this._num("boost_stop", d.boost_stop ?? 0.3, { step: 0.1, min: 0, max: 2, unit: "°C below target", aria: "Boost stops below target" })}<span class="hint">Stops before the target so the floor finishes the job without overshooting.</span></div>
      </div>
      <div class="row tall mixrow"><div class="grow"><div>Mix the air with its fan</div><div class="sub">${mixHint}</div></div>${this._check("mix_air", d.mix_air === true, "On", { disabled: !hasAc || !canFan })}</div>
      <div class="form${mixOn ? "" : " dim"}">
        <div class="field"><span class="fl">Run the fan for</span>${this._num("mix_run", d.mix_run ?? 600, { scale: 60, step: 5, min: 5, max: 60, unit: "min", aria: "Run the fan for" })}</div>
        <div class="field"><span class="fl">Once every</span>${this._num("mix_every", d.mix_every ?? 3600, { scale: 60, step: 15, min: 15, max: 1440, unit: "min", aria: "Once every" })}</div>
        <div class="field"><span class="fl">When</span>${whenSeg}</div>
        <div class="field"><span class="fl">Fan speed</span>${this._dd("mixfan", fanOpts, d.mix_fan || "", { aria: "Fan speed", disabled: !mixOn })}<span class="hint">The speeds this air conditioner offers. Low is quiet and feels least like a draught.</span></div>
        <div class="field"><span class="fl">Quiet hours: no mixing from … to …</span><span class="quiet"><input class="inp time" type="time" data-field="mix_quiet_from" value="${esc(d.mix_quiet_from || "23:00")}" aria-label="Quiet from"><span class="small">to</span><input class="inp time" type="time" data-field="mix_quiet_to" value="${esc(d.mix_quiet_to || "07:00")}" aria-label="Quiet until"></span></div>
        <div class="field wide"><span class="fl">What it does, with these numbers</span><span>${rule}</span><span class="hint">Skipped while a window or door is open, while the air conditioner heats or cools, and for an hour after anyone changes it by hand. It never turns heating or cooling on.</span></div>
      </div>
    </div></section>`;
    const warmSection = d.floor === true ? `<section><div class="sl">Keep the floor warm</div><div class="band">
      <div class="row tall"><div class="grow"><div>Keep the floor loop open</div><div class="sub">All heating season, whatever the air temperature. Off out of season.</div></div>${this._check("keep_warm", d.keep_warm === true, "On")}</div>
      <div class="form${d.keep_warm === true ? "" : " dim"}">
        <div class="field"><span class="fl">Safety: close the loop if the room is above target by</span>${this._num("keep_warm_margin", d.keep_warm_margin ?? 3, { step: 0.5, min: 1, max: 6, unit: "°C", aria: "Safety margin" })}<span class="hint">Opens again once it has cooled back below.</span></div>
      </div>
    </div></section>` : "";
    sections.push(warmSection ? `<div class="split">${acSection}${warmSection}</div>` : acSection);

    const frostInfo = this._info("frost", "Frost protection", "If the room falls below this temperature it is heated in any season and any mode, even Off. It reacts to the measured room temperature, not the forecast.");
    const heating = `<section><div class="sl">Heating</div><div class="band"><div class="form">
      <div class="field"><span class="fl">Start below target by</span>${this._num("heat_cold_tolerance", d.heat_cold_tolerance, { step: 0.1, min: 0.1, max: 3, unit: "°C", aria: "Heat start tolerance" })}</div>
      <div class="field"><span class="fl">Stop above target by</span>${this._num("heat_hot_tolerance", d.heat_hot_tolerance, { step: 0.1, min: 0.1, max: 3, unit: "°C", aria: "Heat stop tolerance" })}<span class="hint">Usually larger for a floor: a warm slab overshoots.</span></div>
      <div class="field"><span class="fl">Minimum run</span>${this._num("heat_min_on", d.heat_min_on, { scale: 60, step: 1, min: 0, max: 60, unit: "min", aria: "Heat minimum run" })}</div>
      <div class="field"><span class="fl">Minimum rest</span>${this._num("heat_min_off", d.heat_min_off, { scale: 60, step: 1, min: 0, max: 60, unit: "min", aria: "Heat minimum rest" })}</div>
      <div class="field"><span class="fl">Valve travel time</span>${this._num("valve_travel", d.valve_travel, { scale: 60, step: 0.5, min: 0, max: 15, unit: "min", aria: "Valve travel" })}<span class="hint">The room calls for heat only once the actuator has opened.</span></div>
      <div class="field"><span class="fl">Frost protection${frostInfo}</span>${this._num("frost_temperature", d.frost_temperature, { step: 0.5, min: 0, max: 15, unit: "°C", aria: "Frost temperature" })}<span class="hint">Below this the room is heated in any season and any mode, even Off.</span></div>
    </div></div></section>`;
    const cooling = `<section><div class="sl">Cooling</div><div class="band">${hasAc ? "" : `<div class="row"><div class="grow small">Used once the room has an air conditioner.</div></div>`}<div class="form${hasAc ? "" : " dim"}">
      <div class="field"><span class="fl">Strategy</span>${this._dd("strategy", STRATEGIES, d.cooling_strategy, { aria: "Cooling strategy", block: true, disabled: !hasAc })}<span class="hint">Pass-through lets the unit regulate itself and keeps an inverter modulating. Gating parks the unit and runs it on the room's own sensor, for a unit whose sensor reads its own air.</span></div>
      <div class="field"><span class="fl">Parked setpoint when gating</span>${this._num("parked_setpoint", d.parked_setpoint, { step: 0.5, min: 16, max: 30, unit: "°C", aria: "Parked setpoint" })}</div>
      <div class="field"><span class="fl">Start above target by</span>${this._num("cool_cold_tolerance", d.cool_cold_tolerance, { step: 0.1, min: 0.1, max: 3, unit: "°C", aria: "Cool start tolerance" })}</div>
      <div class="field"><span class="fl">Stop below target by</span>${this._num("cool_hot_tolerance", d.cool_hot_tolerance, { step: 0.1, min: 0.1, max: 3, unit: "°C", aria: "Cool stop tolerance" })}</div>
      <div class="field"><span class="fl">Minimum run</span>${this._num("cool_min_on", d.cool_min_on, { scale: 60, step: 5, min: 0, max: 60, unit: "min", aria: "Cool minimum run" })}</div>
      <div class="field"><span class="fl">Minimum rest</span>${this._num("cool_min_off", d.cool_min_off, { scale: 60, step: 5, min: 0, max: 60, unit: "min", aria: "Cool minimum rest" })}</div>
    </div><div class="row tall${hasAc ? "" : " dim"}"><div class="grow"><div>Correct the unit's setpoint for its sensor error</div><div class="sub">Only for a unit whose sensor is steadily off by a fixed amount.</div></div>${this._check("offset_correction", d.offset_correction === true, "On", { disabled: !hasAc })}</div></div></section>`;
    sections.push(`<div class="split">${heating}${cooling}</div>`);
    return sections;
  }

  /**
   * Add room (canvas v63): areas first; the name fills from them; the sensors placed in them are
   * offered, the first used. Everything else is as it is in a room's Settings, folded away.
   */
  _addRoom(d) {
    const err = (f) => ferrHtml(this._fieldErrFor(f));
    const areas = d.areas || [];
    const used = sensorsOf(d);
    const offered = this._areaSensors(areas);
    const rows = [...offered, ...used.filter((id) => !offered.some((o) => o.id === id)).map((id) => ({ id, area: this._sensorArea(id) }))].map((o) => {
      const on = used.includes(o.id);
      const st = this._hass?.states?.[o.id];
      const ok = st && Number.isFinite(Number(st.state));
      const where = [o.area ? `in ${this.areaName(o.area)}` : "", ok ? `${number(st.state)} °C now` : "no reading"].filter(Boolean).join(" · ");
      return `<div class="sug"><div class="grow"><div class="mono">${esc(o.id)}</div><div class="small">${esc(where)}</div></div><button type="button" class="btn sm${on ? " quiet" : ""}" data-act="sensor-use" data-v="${esc(o.id)}" aria-pressed="${on}">${on ? "Used ✓" : "Use"}</button></div>`;
    }).join("");
    const others = (this._rooms || []).filter((x) => x.temperature_sensor);
    const follow = used.length ? "" : `<div class="fb-row"><div class="grow small" style="flex:1 1 220px">No sensor of its own? It can follow another room: its heat runs whenever that room calls for heat.</div>${
      this._dd("follow", [["", "Don't follow"], ...others.map((x) => [x.id, x.name])], d.follow || "", { aria: "Room to follow", right: true })}</div>`;
    const top = ["areas", "name", "temperature_sensor", "extra_sensors", "humidity_sensor", "follow"];
    // A refusal about something folded away opens it, or the field it names could not be seen.
    const more = this._s.addMore || Boolean(this._fieldErr && !top.includes(this._fieldErr.field));
    const foot = `<div class="row"><span class="spacer"></span><button type="button" class="btn sm quiet" data-act="go" data-v="#rooms">Cancel</button><button type="button" class="btn sm primary" id="save-btn" data-act="save"${this._busy ? " disabled" : ""}>Add room</button></div>`;
    const sections = [`<section><div class="sl">Add room</div><div class="band">
      <div class="fieldblock" data-err-at="areas"><span class="fl">Areas</span>${this._areaPicker("new", areas, { aria: "Areas of the new room", err: this._fieldErrFor("areas") })}${err("areas")}
        <span class="hint">One room can cover several areas, such as an open living room and kitchen. An area belongs to one room only.</span></div>
      <div class="fieldblock"><span class="fl">Name</span><input class="inp${this._fieldErrFor("name") ? " err" : ""}" style="max-width:360px" type="text" data-field="name" value="${esc(d.name || "")}" aria-label="Room name" placeholder="Bedroom">${err("name")}
        <span class="hint">${areas.length ? "Filled in from the areas. Change it if you like." : "Pick the areas first, and the name fills in from them."}</span></div>
      <div class="fieldblock"><span class="fl">Sensors <span style="font-weight:400">— the room is controlled against their average</span></span>
        ${rows}${areas.length && !offered.length ? `<span class="small">No temperature sensor in these areas yet.</span>` : ""}
        <div class="fb-row">${this._pickBtn("sensor", "sensors", null, "Add temperature sensor")}<span class="fb-hum"><span class="small">Humidity</span><span class="id" title="${esc(d.humidity_sensor || "")}">${esc(d.humidity_sensor || "none")}</span>${this._pickBtn("hum", "humidity_sensor", d.humidity_sensor, d.humidity_sensor ? "Change" : "Choose")}</span></div>
        ${this._pickerPanel("sensor", "sensors", null, "sensor")}${this._pickerPanel("hum", "humidity_sensor", d.humidity_sensor, "hum", { clearable: true, none: "No humidity sensor" })}
        ${follow}${err("temperature_sensor")}${err("extra_sensors")}${err("follow")}
      </div>
      <button type="button" class="collapsed" data-act="add-more" aria-expanded="${more}"><span style="font-weight:600;color:var(--ink)">Windows, heat sources, schedule and the rest</span><span class="spacer"></span><span>as today</span><span aria-hidden="true">${more ? "▴" : "▾"}</span></button>
      ${more ? "" : foot}
    </div></section>`];
    if (more) {
      sections.push(...this._restSections(d, Boolean(d.cooler)));
      sections.push(`<section><div class="band">${foot}</div></section>`);
    }
    return `<main>${sections.join("")}</main>`;
  }

  /** Each sensor's value and whether it counts, as the room last worked it out (or from its state, for one just added). */
  _sensorRow(d, id, live) {
    const st = this._hass?.states?.[id];
    const known = (live?.attributes?.sensors || []).find((x) => x.entity_id === id);
    const ok = st && !["unavailable", "unknown"].includes(st.state) && Number.isFinite(Number(st.state));
    const reported = known?.last_reported ?? (st ? Date.parse(st.last_reported || st.last_updated || st.last_changed || "") / 1000 : null);
    const silentFor = Number.isFinite(reported) ? Date.now() / 1000 - reported : null;
    const remove = `<button type="button" class="btn sm quiet" data-act="sensor-drop" data-v="${esc(id)}" aria-label="Remove ${esc(id)}">Remove</button>`;
    if (known?.members) {
      // A helper read through its own sensors: each shows whether it counts.
      const name = st?.attributes?.friendly_name || id;
      const head = `<div class="row"><div class="grow"><div>${esc(name)}</div><span class="id" title="${esc(id)}">${esc(id)}</span><div class="sub">A helper of ${known.members.length} sensors. Room Thermostat reads each one, so it can tell when one goes offline.</div></div><span class="val">${known.value != null ? `${number(known.value)} °C` : "no reading"}</span>${this._sensorPill(known.state)}${remove}</div>`;
      return head + known.members.map((m) => this._memberRow(m)).join("");
    }
    if (known?.state === "holding") {
      return `<div class="row"><div class="grow"><span class="id" title="${esc(id)}">${esc(id)}</span><div class="sub">${esc(this._holdText(known))}</div></div><span class="val">${number(known.value)} °C</span>${this._sensorPill("holding")}${remove}</div>`;
    }
    const isLive = known ? known.live === true && ok : ok && (silentFor == null || silentFor < Number(d.stale_minutes ?? 90) * 60);
    const value = ok ? `${number(st.state)} °C${!isLive && silentFor != null ? ` · ${durText(Math.round(silentFor / 60))} ago` : ""}` : "no reading";
    return `<div class="row"><span class="id grow" title="${esc(id)}">${esc(id)}</span><span class="val">${esc(value)}</span><span class="status ${isLive ? "online" : "waiting"}">${isLive ? "Live" : "Silent"}</span>${remove}</div>`;
  }

  _sensorPill(state) {
    const [cls, word] = { live: ["online", "Live"], holding: ["holding", "Holding"] }[state] || ["waiting", "Silent"];
    return `<span class="status ${cls}">${word}</span>`;
  }

  _holdText(r) {
    const at = (t) => { const x = new Date(t * 1000); return `${hhmm(x)}:${pad2(x.getSeconds())}`; };
    return `Offline since ${at(r.offline_since)} · its last reading counts until ${hhmm(new Date(r.until * 1000))}`;
  }

  /** One sensor inside a helper. */
  _memberRow(m) {
    const st = this._hass?.states?.[m.entity_id];
    const name = st?.attributes?.friendly_name || m.entity_id;
    const sub = m.state === "holding" ? this._holdText(m) : m.state === "live" ? "reporting" : "offline · left out of the average";
    return `<div class="row smember"><div class="grow"><div>${esc(name)}</div><div class="sub">${esc(sub)}</div></div><span class="val">${m.value != null ? `${number(m.value)} °C` : "—"}</span>${this._sensorPill(m.state)}<span class="btn sm quiet" aria-hidden="true" style="visibility:hidden">Remove</span></div>`;
  }

  /** Sensors: the room is controlled against the average of those that report. */
  _sensorsSection(d, isNew) {
    const err = (f) => ferrHtml(this._fieldErrFor(f));
    const live = isNew ? null : this.liveOf(this._room(this._s.route.id));
    const ids = sensorsOf(d);
    const rows = ids.map((id) => this._sensorRow(d, id, live)).join("");
    const others = (this._rooms || []).filter((x) => x.id !== d.id && x.temperature_sensor);
    const follow = ids.length ? "" : `<div class="row tall"><div class="grow"><div>Follow another room</div><div class="sub">This room has no sensor. Its heat runs whenever the room it follows calls for heat.</div>${err("follow")}</div>${
      this._dd("follow", [["", "Don't follow"], ...others.map((x) => [x.id, x.name])], d.follow || "", { aria: "Room to follow", right: true })}</div>`;
    const hold = ids.length ? `<div class="row"><div class="grow small ilbl">A sensor that goes offline keeps its last reading for${this._info("hold", HOLD_INFO[0], HOLD_INFO[1])}</div>${
      this._num("hold_minutes", d.hold_minutes ?? 10, { step: 1, min: 0, max: 120, unit: "min", aria: "Offline sensor keeps its reading for" })}</div>` : "";
    const stale = ids.length ? `<div class="row"><div class="grow small ilbl">A sensor silent for longer than this drops out of the average${this._info("stale", STALE_INFO[0], STALE_INFO[1])}</div>${
      this._num("stale_minutes", d.stale_minutes ?? 90, { step: 5, min: 10, max: 720, unit: "min", aria: "Sensor silent after" })}</div>` : "";
    return `<section><div class="sl">Sensors <span class="est">— the room is controlled against their average</span></div><div class="band">
      ${rows}${follow}${hold}${stale}
      <div class="row">${this._pickBtn("sensor", "sensors", null, "Add temperature sensor")}<span class="spacer"></span><span class="small">Humidity</span><span class="id" title="${esc(d.humidity_sensor || "")}">${esc(d.humidity_sensor || "none")}</span>${this._pickBtn("hum", "humidity_sensor", d.humidity_sensor, d.humidity_sensor ? "Change" : "Choose")}${err("temperature_sensor")}${err("extra_sensors")}</div>
      ${this._pickerPanel("sensor", "sensors", null, "sensor")}
      ${this._pickerPanel("hum", "humidity_sensor", d.humidity_sensor, "hum", { clearable: true, none: "No humidity sensor" })}
    </div></section>`;
  }

  /** Underfloor heating's floor window delay, in minutes, while it is linked and has said. */
  _ufhWindowDelay() {
    const s = this._feed("ufh")?.settings;
    if (!s || s.window_pause === false) return null;
    return typeof s.window_delay_s === "number" ? s.window_delay_s / 60 : null;
  }

  /** Windows and doors: a contact open past the delay pauses radiators and the air conditioner. */
  _windowsSection(d) {
    const err = (f) => ferrHtml(this._fieldErrFor(f));
    const rows = (d.windows || []).map((id) => {
      const st = this._hass?.states?.[id];
      const pill = !st || ["unavailable", "unknown"].includes(st.state) ? `<span class="status warn">No reading</span>`
        : st.state === "on" ? `<span class="status waiting">Open</span>` : `<span class="status offline">Closed</span>`;
      return `<div class="row"><span class="id grow" title="${esc(id)}">${esc(id)}</span>${pill}<button type="button" class="btn sm quiet" data-act="window-drop" data-v="${esc(id)}" aria-label="Remove ${esc(id)}">Remove</button></div>`;
    }).join("") || `<div class="row tall"><div class="grow"><div>No contact sensor</div><div class="sub">Add a window or door sensor to pause heating and cooling while it is open.</div></div></div>`;
    const floorMins = this._ufhWindowDelay();
    const mins = Number(d.window_delay_min ?? 1);
    const [label, text] = windowInfo(mins, d.floor === true ? floorMins ?? 15 : null);
    const floorField = d.floor === true ? `<div class="field"><span class="fl">Pause floor loops after</span><div class="inpu"><span class="read" style="font-size:17px">${floorMins == null ? "—" : plainT(floorMins)}</span><span class="small">min open</span><button type="button" class="btn sm" data-act="ufh-open">Change in Underfloor heating</button></div><span class="hint">${
      floorMins == null ? (this._house?.ufh_link ? "Underfloor heating does not pause its loops for a window." : "Set in Underfloor heating once it is linked.") : "A short airing barely cools the floor, and the slab keeps giving off heat either way."}</span></div>` : "";
    return `<section><div class="sl">Windows and doors <span class="est">— optional · heating and cooling pause while one is open</span></div><div class="band">
      ${rows}
      <div class="form">
        <div class="field"><span class="fl ilbl">Pause radiators and AC after${this._info("window", label, text)}</span>${this._num("window_delay_min", mins, { step: 1, min: 0, max: 30, unit: "min open", aria: "Pause radiators and AC after" })}<span class="hint">Long enough that walking through a door does not count.</span></div>
        ${floorField}
      </div>
      <div class="row tall"><div class="grow"><div>Also pause cooling</div><div class="sub">The air conditioner stops cooling while a window is open.</div></div>${this._check("window_pause_cooling", d.window_pause_cooling !== false, "On")}</div>
      <div class="row tall"><div class="grow small">Frost protection still applies: below ${esc(plainT(d.frost_temperature ?? 5))} °C the room is heated even with a window open.</div></div>
      <div class="row">${this._pickBtn("contact", "windows", null, "Add contact sensor")}${err("windows")}</div>
      ${this._pickerPanel("contact", "windows", null, "contact")}
    </div></section>`;
  }

  /** Heat sources: the floor (Underfloor heating's loops), radiator valves, a towel rail, the air conditioner. */
  _sourcesSection(d, hasAc) {
    const err = (f) => ferrHtml(this._fieldErrFor(f));
    const ufh = this._feed("ufh");
    const relays = new Set((ufh?.loops || []).map((l) => l.relay).filter(Boolean));
    const isRelay = (h) => relays.has(h) || h.includes("under_floor");
    const out = [];
    if (d.floor === true) {
      // The loops that heat the room's saved areas (0.24), or that name the room.
      const mine = new Set(this._room(d.id)?.areas || []);
      const loops = (ufh?.loops || []).filter((l) => (l.rooms || []).some((m) => m.id === d.id)
        || (Array.isArray(l.areas) && l.areas.some((a) => mine.has(a && typeof a === "object" ? a.id : a))));
      const nums = loops.map((l) => l.n).filter((n) => n != null);
      const ids = loops.map((l) => l.relay).filter(Boolean).join(" · ");
      const sub = !this._house?.ufh_link ? "Link Underfloor heating to choose this room's loops."
        : loops.length ? ids : "No loops yet: choose them in Underfloor heating.";
      out.push(`<div class="row tall"><span class="sw box" style="${FLOOR}"></span><div class="grow"><div>${esc(nums.length ? `Floor · ${loopsLabel(nums)}` : "Floor")} · from Underfloor heating</div><div class="id" title="${esc(sub)}">${esc(sub)}</div></div><button type="button" class="btn sm" data-act="ufh-open">Change in Underfloor heating</button><button type="button" class="btn sm quiet" data-act="floor-drop">Remove</button></div>`);
    }
    const inverted = new Set(d.inverted_heaters || []);
    for (const id of d.heaters || []) {
      // A loop's relay listed here would fight Underfloor heating, which drives it.
      const relay = isRelay(id);
      const warn = relay ? `<div class="sub">This is a floor loop's relay. Remove it here and use Add floor loop: Underfloor heating drives its loops, and refuses to link while a relay is also a heater here.</div>` : "";
      out.push(`<div class="row tall"><span class="sw box" style="${relay ? FLOOR : RAD}"></span><div class="grow"><div>${esc(this._entityName(id))}</div><div class="id" title="${esc(id)}">${esc(id)}</div>${warn}</div>
        <label class="check"><input type="checkbox" data-inverted="${esc(id)}"${inverted.has(id) ? " checked" : ""}>Wired the other way round</label><button type="button" class="btn sm quiet" data-act="heater-drop" data-v="${esc(id)}">Remove</button></div>`);
    }
    if (d.towel_rail === true) {
      out.push(`<div class="row tall"><span class="sw box" style="${RAD}"></span><div class="grow"><div>Towel rail</div><div class="id">no valve · not controlled</div></div><button type="button" class="btn sm quiet" data-act="rail-drop">Remove</button></div>`);
    }
    if (hasAc) out.push(`<div class="row tall"><span class="sw box" style="${AC}"></span><div class="grow"><div>Air conditioner · ${esc(this._entityName(d.cooler))}</div><div class="id" title="${esc(d.cooler)}">${esc(d.cooler)}</div></div><button type="button" class="btn sm quiet" data-act="pk-clear" data-v="cooler">Remove</button></div>`);
    const none = out.length ? "" : `<div class="row tall"><div class="grow"><div>Nothing heats or cools this room yet</div><div class="sub">Add a floor loop, a radiator valve or an air conditioner. A radiator valve is a valve entity; a room may have several, and they open together.</div></div></div>`;
    const floorHint = d.floor === true ? "" : `<div class="row"><div class="grow small">A floor loop is heated by Underfloor heating, which chooses the loops and opens them.</div></div>`;
    return `<section><div class="sl">Heat sources</div><div class="band">${out.join("")}${none}${floorHint}
      <div class="row">${d.floor === true ? "" : `<button type="button" class="btn sm" data-act="floor-add">Add floor loop</button>`}${this._pickBtn("heater", "heaters", null, "Add radiator valve")}${d.towel_rail === true ? "" : `<button type="button" class="btn sm" data-act="rail-add">Add towel rail</button>`}${this._pickBtn("cooler", "cooler", d.cooler, hasAc ? "Change air conditioner" : "Set air conditioner")}${err("heaters")}${err("cooler")}</div>
      ${this._pickerPanel("heater", "heaters", null, "heater")}${this._pickerPanel("cooler", "cooler", d.cooler, "climate")}
    </div></section>`;
  }

  /** The canvas's Schedule section: which days, on or off, the day bar, the periods. */
  /** The schedule editor, in place on Room · Now, with its own Cancel and Save. */
  _scheduleEditor() {
    const se = this._se;
    const d = se.draft;
    const s = d.schedule;
    const every = s.every_day !== false;
    const key = this._schedKey(d);
    const list = s[key] || [];
    const fe = se.err;
    const seg = `<div class="seg" role="group" aria-label="Days">${[["weekdays", "Mon–Fri"], ["weekend", "Sat–Sun"], ["every", "Every day"]].map(([k, label]) => {
      const on = every ? k === "every" : k === key;
      return `<button type="button" class="${on ? "on" : ""}" aria-pressed="${on}" data-act="sched-days" data-v="${k}">${label}</button>`;
    }).join("")}</div>`;
    // Before the first period the day carries on from the last one: for Mon–Fri on a Monday that is
    // Sunday's, but the bar draws one list, so it carries its own.
    const bar = `<div style="padding:14px 16px 6px">${schedBarHtml(list)}</div>`;
    const setback = this.heatOf(d).floor
      ? `<div class="row tall"><div class="grow"><div class="ilbl">Small setback for a floor-heated room${this._info("setback", SETBACK_INFO[0], SETBACK_INFO[1])}</div><div class="sub">Night is 1 °C below the day target, with no daytime drop. A larger drop would not recover by morning.</div></div></div>` : "";
    const rows = list.map((p, i) => {
      const bad = fe && fe.list === key && fe.i === i ? fe.part : null;
      const from = `<input class="inp${bad === "from" ? " err" : ""}" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" autocomplete="off" data-period="${key}:${i}:from" value="${esc(p.from ?? "")}" aria-label="From"${bad === "from" ? " data-err" : ""}>`;
      const t = `<input class="inp num" type="number" inputmode="decimal" step="0.5" min="5" max="30" data-period="${key}:${i}:temp" value="${p.temp == null ? "" : number(p.temp)}" aria-label="Target"${bad === "temp" ? " data-err" : ""}>`;
      return `<div class="period">${from}<span class="inpu">${stepperHtml(t, { min: 5, max: 30, value: p.temp, err: bad === "temp" ? "1" : "" })}<span class="small">°C</span></span><span></span><button type="button" class="btn sm quiet" data-act="period-drop" data-v="${i}" aria-label="Remove period">×</button></div>`;
    }).join("");
    const err = fe ? `<div class="row" data-field="schedule" tabindex="-1">${ferrHtml(fe.msg)}</div>` : "";
    return `<div class="band">
      <div class="row sedit-days">${seg}<span class="spacer"></span><label class="check"><input type="checkbox" data-sched-on${s.on ? " checked" : ""}>Schedule on</label></div>
      ${bar}${setback}
      <div class="period lbl"><span>From</span><span>Target</span><span></span><span></span></div>
      ${rows || `<div class="row"><div class="grow small">No periods yet.</div></div>`}${err}
      <div class="row"><button type="button" class="btn sm" data-act="period-add">Add period</button></div>
      <div class="row sedit-foot"><button type="button" class="btn sm quiet" data-act="sched-cancel">Cancel</button><button type="button" class="btn sm primary" data-act="sched-save"${se.busy ? " disabled" : ""}>Save</button></div>
    </div>`;
  }

  // ---- House · Season -----------------------------------------------------------------------------

  _houseToolbar(right = "") {
    const tab = this._s.route.tab;
    return `<div class="toolbar"><div class="seg" role="group" aria-label="House view">${[["history", "History"], ["season", "Season"], ["weather", "Weather"], ["links", "Linked modules"]].map(([k, label]) =>
      `<button class="${tab === k ? "on" : ""}" aria-pressed="${tab === k}" data-act="house-tab" data-v="${k}">${label}</button>`).join("")}</div><span class="spacer"></span>${right}</div>`;
  }

  /** Days of the energy signature, in four-degree bands: how much the heating ran in each. */
  _bands(days) {
    const used = days.map((day) => ({ t: day.temp ?? day.outdoor, hours: day.hours })).filter((day) => typeof day.t === "number");
    if (!used.length) return [];
    const lo = Math.floor(Math.min(...used.map((x) => x.t)) / 4) * 4;
    const hi = Math.ceil((Math.max(...used.map((x) => x.t)) + 0.01) / 4) * 4;
    const out = [];
    for (let a = lo; a < hi; a += 4) {
      const inBand = used.filter((x) => x.t >= a && x.t < a + 4);
      if (inBand.length) out.push({ label: `${a} to ${a + 4} °C`, hours: inBand.reduce((s, x) => s + x.hours, 0) / inBand.length, days: inBand.length });
    }
    const top = Math.max(1, ...out.map((b) => b.hours));
    return out.map((b) => ({ ...b, width: Math.round((b.hours / top) * 100) }));
  }

  _suggestion() {
    const saved = Number(this._saved?.heat_limit);
    const bp = this._history?.balance_point;
    if (this._s.sug === "kept" || typeof bp !== "number" || !Number.isFinite(saved)) return "";
    const target = Math.round(bp * 2) / 2;
    if (Math.abs(target - saved) < 0.5 && this._s.sug !== "applied") return "";
    const later = target < saved;
    const t = `${number(target)} °C`;
    const pending = this._s.sug === "pending";
    const head = pending
      ? [later ? "Your heating season could switch on a little later" : "Your heating season could switch on a little earlier",
        later ? `Right now heating is allowed whenever it is below ${number(saved)} °C outside. But your rooms stopped needing heat at about ${t}. Changing the limit to ${t} means fewer days with the heating switched on for nothing. Rooms stay just as warm.`
          : `Right now heating is allowed only below ${number(saved)} °C outside. But your rooms kept needing heat up to about ${t}. Changing the limit to ${t} lets the heating run on those days instead of waiting for the room to fall far enough to heat anyway.`]
      : [`The heating season would switch on below ${t}`, "The limit in “How the season is decided” below is changed. Save to keep it; Undo puts it back."];
    const why = this._s.sugWhy ? `<div class="chart"><div class="small" style="margin-bottom:10px">Over the last 90 days, the warmer it was outside, the less the heating ran:</div>${this._bands(this._history.daily || []).map((b) =>
      `<div class="hb"><span class="hb-l">${esc(b.label)}</span><div class="hb-t"><div class="hb-f" style="width:${b.width}%"></div></div><span class="hb-v"><b>${b.hours.toFixed(1)} h</b> <span class="small">a day · ${b.days} ${b.days === 1 ? "day" : "days"}</span></span></div>`).join("")}
      <div class="small" style="margin-top:10px">Following that trend, the heating would run 0 hours a day at about ${t}.</div></div>` : "";
    return `<section><div class="sl">Suggestion</div><div class="band sugg">
      <div class="row tall"><div class="grow"><div style="font:600 16px/1.35 Barlow">${esc(head[0])}</div><div class="sub">${esc(head[1])}</div></div></div>
      ${pending ? `<div class="row"><div class="grow"></div><button class="btn sm quiet" data-act="sug-keep">Keep ${number(saved)} °C</button><button class="btn sm primary" data-act="sug-apply" data-v="${target}">Change to ${t}</button></div>
        <div class="row"><button class="lnk" data-act="sug-why">${this._s.sugWhy ? "Hide how this was worked out" : "How was this worked out?"}</button></div>${why}`
        : `<div class="row"><div class="grow"></div><button class="btn sm quiet" data-act="sug-undo">Undo</button></div>`}
    </div></section>`;
  }

  /** House · Linked modules: the Boiler and Underfloor heating, what goes each way, Link and Unlink. */
  linksTab() {
    return `<main>${this._houseToolbar()}${this._lk.html()}</main>`;
  }

  seasonTab() {
    const d = this._draft || {};
    const house = this._house || {};
    const heat = this.seasonSensor();
    const damped = this.dampedNow();
    const outdoor = heat?.attributes?.outdoor;
    const since = heat?.last_changed ? `since ${new Date(heat.last_changed).toLocaleDateString([], { day: "numeric", month: "short" })}` : "";
    const limit = Number(house.heat_limit);
    const outdoorErr = this._fieldErrFor("outdoor_sensor");
    const sections = [this._houseToolbar()];
    sections.push(`<section><div class="sl">Season now</div><div class="grid g4">
      <div class="cell"><span class="lbl">Now</span><span class="read">${esc(this.seasonWord())}</span><span class="small">${esc(house.outdoor_sensor ? since : "no outdoor sensor")}</span></div>
      <div class="cell"><span class="lbl">Outside</span><span class="read">${typeof outdoor === "number" ? `${number(outdoor)}<span class="unit">°C</span>` : "—"}</span><span class="small">${damped === null ? "no average yet" : `averaged over ${esc(house.damping_hours)} h: ${number(damped)} °C`}</span></div>
      <div class="cell"><span class="lbl">Heating season below</span><span class="read">${number(limit)}<span class="unit">°C</span></span><span class="small">outside average, averaged over ${esc(house.damping_hours)} h</span></div>
      <div class="cell"><span class="lbl">Leaves the season above</span><span class="read">${number(limit + Number(house.heat_limit_hysteresis))}<span class="unit">°C</span></span><span class="small">a crossing must hold ${esc(house.season_dwell_hours)} h</span></div>
    </div><div class="small" style="margin-top:8px;max-width:820px">${this.seasonExplainer()}</div></section>`);
    sections.push(this._suggestion());
    sections.push(`<section><div class="sl">How the season is decided</div><div class="band">
      <div class="form g3f">
        <div class="field"><span class="fl">Outdoor sensor</span><div class="dd block"><button type="button" class="dd-btn mono" data-act="pk-open" data-v="outdoor" data-field="outdoor_sensor" aria-haspopup="listbox" aria-expanded="${this._s.pk === "outdoor"}" aria-label="Outdoor sensor">${esc(d.outdoor_sensor || "None — nothing is held back")}</button></div>${ferrHtml(outdoorErr)}<span class="hint">A sensor or a weather entity. Put a sensor in shade: one in afternoon sun reads far too warm. Leave it empty and nothing is held back at all.</span></div>
        <div class="field"><span class="fl">Damping</span>${this._num("damping_hours", d.damping_hours, { step: 1, min: 1, max: 168, unit: "h", aria: "Damping hours" })}<span class="hint">The outside temperature is averaged over this long, so one warm afternoon does not end the season.</span></div>
        <div class="field"><span class="fl">A crossing must hold</span>${this._num("season_dwell_hours", d.season_dwell_hours, { step: 1, min: 0, max: 72, unit: "h", aria: "Season dwell hours" })}<span class="hint">A mild autumn dips below the limit for a few hours every night. Nothing changes until it has lasted this long.</span></div>
        <div class="field"><span class="fl">Heating season below</span><span class="inpu">${this._num("heat_limit", d.heat_limit, { step: 0.5, min: 0, max: 25, unit: "°C ±", aria: "Heating limit" })}${this._num("heat_limit_hysteresis", d.heat_limit_hysteresis, { step: 0.5, min: 0, max: 5, aria: "Heating hysteresis" })}</span><span class="hint">Heating leaves the season once the average passes the limit plus the margin.</span></div>
        <div class="field"><span class="fl">Cooling season above</span><span class="inpu">${this._num("cool_limit", d.cool_limit, { step: 0.5, min: 0, max: 40, unit: "°C ±", aria: "Cooling limit" })}${this._num("cool_limit_hysteresis", d.cool_limit_hysteresis, { step: 0.5, min: 0, max: 5, aria: "Cooling hysteresis" })}</span><span class="hint">Judged on the live reading rather than the average: a sunny afternoon still overheats a room that afternoon.</span></div>
        <div class="field"><span class="fl">Room override</span><span class="inpu">${this._num("heat_override", d.heat_override, { step: 0.5, min: 0, max: 10, unit: "K below", aria: "Heat anyway below target by" })}${this._num("cool_override", d.cool_override, { step: 0.5, min: 0, max: 10, unit: "K above", aria: "Cool anyway above target by" })}</span><span class="hint">A room this far below its target heats out of season anyway, or this far above it cools anyway.</span></div>
      </div>${this._pickerPanel("outdoor", "outdoor_sensor", d.outdoor_sensor, "outdoor", { clearable: true, none: "None — nothing is held back" })}
    </div></section>`);
    sections.push(this.howItWorks());
    return `<main>${sections.join("")}</main>`;
  }

  /**
   * The whole of it, in order, in words.
   *
   * Every number on this page is one clause of a single sentence, and the
   * sentence is never written down anywhere else.
   */
  howItWorks() {
    const house = this._draft || this._house || {};
    const limit = number(house.heat_limit);
    const back = number(Number(house.heat_limit) + Number(house.heat_limit_hysteresis));
    const cool = number(house.cool_limit);
    const coolBack = number(Number(house.cool_limit) - Number(house.cool_limit_hysteresis));
    return `<section><div class="sl">How the thermostat decides</div><div class="band"><div class="prose">
      <p><b>A room asks first.</b> Every room compares its own sensor with its setpoint. Below it, the room wants heat; above it, it wants cooling. That is the whole of what a room knows, and on its own it would run the heating in September because 20 °C is still below 22 °C.</p>
      <p><b>The house answers second.</b> A setpoint of 22 means "heat to 22" in January and "do nothing" in September, and the difference is the weather. So the house watches the outdoor temperature and decides once, for everybody, whether heating is in season at all. A room that wants heat out of season stays idle.</p>
      <p><b>It decides on an average, not a reading.</b> Outdoor temperature swings ten degrees between afternoon and dawn, and a threshold on the reading would put the heating on every night and take it off every afternoon. What is watched is a <b>${esc(house.damping_hours)}-hour average</b> — slow enough that one warm day does not end the season and one cold night does not start it.</p>
      <p><b>The limit is where your house stops heating itself.</b> Above about ${limit} °C outside, sun and cooking and bodies cover what the house loses, and a room that is a degree down is on its way up anyway. Heating leaves the season once the average passes <b>${back} °C</b> and comes back below <b>${limit} °C</b> — two thresholds, so a day sitting exactly on the line cannot flip it back and forth.</p>
      <p><b>And a change has to last ${esc(house.season_dwell_hours)} hours.</b> A mild autumn dips under the limit for a few hours every night even after the averaging. Without the wait, the season would turn over before dawn and back by mid-morning; with it, nothing counts until it has held.</p>
      <p><b>Cooling is judged differently, on purpose.</b> It follows the live reading rather than the average, because one sunny afternoon in an otherwise cold week genuinely overheats a room that afternoon. The cooling season starts above <b>${cool} °C</b> outside and ends once it falls below <b>${coolBack} °C</b>.</p>
      <p><b>Two things overrule all of it.</b> If a room drifts more than ${number(house.heat_override)} K below its setpoint the heating runs anyway — the weather is a guess and the room's own thermometer is not. And frost protection, set per room, heats whatever the mode and whatever the season: a thermostat switched off must not be able to freeze a pipe.</p>
    </div></div></section>`;
  }

  // ---- Season's suggestion reads the 90-day answer; nothing else does any more -------------------

  async _loadHistory() {
    const span = this._s.span;
    if (this._loadingSpan === span) return;
    this._loadingSpan = span;
    try {
      const data = await this._hass.callWS({ type: "room_thermostat/history", span });
      if (this._s.span === span) this._history = { ...data, span };
      if (this._error === LOST) this._error = null;
    } catch (err) {
      this._error = errText(err);
    }
    this._loadingSpan = null;
    this._render();
  }

  // ---- History, weather and forecast (0.23): every chart is the Chart kit's -----------------------

  /** What each history screen's picker offers: House · History, Room · History, House · Weather. */
  _pkCfg(key) {
    const reload = { house: () => this._loadHouseHistory(), room: () => this._loadRoomHistory(this._s.route.id),
      wx: () => { this._s.openInfo = null; this._loadWeather(); } }[key];
    // The recorder's day log keeps 400 days; the server refuses anything older.
    const base = { first: PeriodKit.addDays(this._pk.today(), -399), onChange: () => { this._ck.reset(key); reload(); } };
    const compare = ["previous", "lastyear", "custom", "none"];
    // Weather: whole days, compared day for day; last year is off before the first day the log has.
    if (key === "wx") return { ...base, ...(this._wxFirst && this._wxFirst > base.first ? { first: this._wxFirst } : {}),
      presets: ["last7", "last30", "last90", "month", "lastmonth", "custom"], initial: "last30", compare, yearDays: 364 };
    if (key === "room") return { ...base, presets: ["h24", "d3", "today", "yesterday", "last7", "month", "lastmonth", "custom"], initial: "h24", compare, yearDays: 364 };
    return { ...base, presets: ["h24", "today", "yesterday", "last7", "last30", "month", "lastmonth", "custom"], initial: "last7", compare, yearDays: 364 };
  }

  _sel(key) { return this._pk.sel(key, this._pkCfg(key)); }

  /** A picker's period as the history commands take it: the last 24 hours, or a window in seconds.
   * Null while the window has not had an hour yet (just after midnight, Today). */
  _range(sel) {
    if (sel.rolling && sel.hours === 24) return { span: "24h" };
    // The end of a day still to come is left as it is — the server stops at now.
    if (Math.min(sel.end, Date.now() / 1000) - sel.start < 3600) return null;
    return { span: "custom", start: sel.start, end: sel.end };
  }

  /** The comparison, as house_history and room_history take it; a picked window ends by now. */
  _cmpQ(sel) {
    const c = sel.cmp;
    if (c.kind === "previous") return { compare: "previous" };
    if (c.kind === "lastyear") return { compare: "last_year" };
    if (c.kind === "custom") return { compare: "custom", compare_start: c.start, compare_end: Math.min(c.end, Math.floor(Date.now() / 60000) * 60) };
    return {};
  }

  /** Why a range cannot be asked yet, in words. */
  _rangeWhy() {
    return "Pick at least one hour: this range has not had an hour yet.";
  }

  /** The question House · History asks, or null while its period has not had an hour. */
  _hhMsg() {
    const sel = this._sel("house"), range = this._range(sel);
    return range ? { type: "room_thermostat/house_history", ...range, ...this._cmpQ(sel) } : null;
  }

  /** The question Room · History asks. */
  _rhMsg(roomId) {
    const sel = this._sel("room"), range = this._range(sel);
    return range ? { type: "room_thermostat/room_history", room_id: roomId, ...range, ...this._cmpQ(sel) } : null;
  }

  /** The question House · Weather asks: whole days. */
  _wxMsg() {
    const sel = this._sel("wx");
    if (Math.min(sel.end, Date.now() / 1000) - sel.start < 3600) return null;
    return { type: "room_thermostat/weather", span: "custom", start: sel.start, end: sel.end, ...this._cmpQ(sel) };
  }

  /** What the faint lines are: "Previous period · 3–9 Nov", or the days picked. */
  static _cmpWords(sel, cmp) {
    const when = RoomThermostatPage._period(cmp.start, cmp.end);
    return sel.cmp.kind === "custom" ? when : `${sel.cmp.label} · ${when}`;
  }

  /**
   * Ask the server once per question and keep every answer under the question it answers.
   * One slot per screen lost answers: a range picked and picked back while the first answer
   * was on its way found the old answer already there and asked nothing, and the late answer
   * then took the slot — the screen waited for an answer that had been thrown away.
   * Opening the screen or picking a range always asks again; until the new answer comes, the
   * one already there for that question is shown rather than "Reading…".
   */
  async _ask(slot, key, msg) {
    const box = ((this._asked ||= {})[slot] ||= { answers: new Map(), pending: new Set() });
    const had = box.answers.get(key);
    if (box.pending.has(key)) return;
    box.pending.add(key);
    try {
      const data = await this._hass.callWS(msg);
      box.answers.delete(key);
      box.answers.set(key, { key, data });
      if (this._error === LOST) this._error = null;
    } catch (err) {
      // A range shorter than an hour is refused as "Pick a start before the end."; say what is meant.
      const short = errCode(err) === "invalid:start" && /before the end/i.test(errText(err)) && msg.end > msg.start;
      if (!had || had.error) box.answers.set(key, { key, error: short ? "Pick at least one hour: this range has not had an hour yet." : errText(err) });
      if (errText(err) === LOST) this._error = LOST;
    }
    box.pending.delete(key);
    while (box.answers.size > 8) box.answers.delete(box.answers.keys().next().value);
    this._render();
  }

  /** The answer to a question, if it has come. */
  _answer(slot, key) {
    return this._asked?.[slot]?.answers.get(key) || null;
  }

  _loadHouseHistory() {
    const msg = this._hhMsg();
    if (!msg) { this._render(); return; }
    this._ask("house", JSON.stringify(msg), msg);
  }

  _loadRoomHistory(roomId) {
    const msg = this._rhMsg(roomId);
    if (!msg) { this._render(); return; }
    this._ask("room", JSON.stringify(msg), msg);
  }

  _loadWeather() {
    const msg = this._wxMsg();
    if (msg) this._ask("weather", JSON.stringify(msg), msg);
    this._loadForecast();
  }

  async _loadForecast() {
    if (this._fcLoading) return;
    this._fcLoading = true;
    try {
      this._fcAns = { data: await this._hass.callWS({ type: "room_thermostat/forecast" }) };
    } catch (err) {
      if (!this._fcAns?.data) this._fcAns = { error: errText(err) };
    }
    this._fcLoading = false;
    this._render();
  }

  /** Forecast settings are commands, sent at once: the switch and each part's Suggest only / Act on its own. */
  async _fcSet(patch) {
    if (this._fcPend) return;
    this._fcPend = patch;
    this._fcErr = null;
    this._render();
    try {
      const data = await this._hass.callWS({ type: "room_thermostat/forecast/settings", ...patch });
      if (data && typeof data === "object") {
        this._fcAns = { data };
        // The house record carries the same settings; keep it in step so nothing stale is kept.
        if (this._house) {
          if (typeof data.enabled === "boolean") this._house.forecast_enabled = data.enabled;
          if (data.parts?.early_start?.mode) this._house.forecast_early_start = data.parts.early_start.mode;
          if (data.parts?.boiler_flow?.mode) this._house.forecast_boiler_flow = data.parts.boiler_flow.mode;
        }
      }
      if (this._error === LOST) this._error = null;
    } catch (err) {
      const code = errCode(err);
      if (code.startsWith("invalid:")) this._fcErr = { field: code.slice(8), msg: errText(err) };
      else this._error = errText(err);
    }
    this._fcPend = null;
    this._render();
  }

  _hxClick(act, v) {
    if (act === "hx-fc") { this._fcSet({ enabled: v === "on" }); return; }
    else if (act === "hx-fcpart") { const [part, mode] = v.split(":"); this._fcSet({ [part]: mode }); return; }
    this._render();
  }

  /** "16 Nov", "10–16 Nov", "28 Oct – 3 Nov" */
  static _period(start, end) {
    const a = new Date(start * 1000);
    const b = new Date((end - 1) * 1000);
    if (sameDay(a, b) || end - start <= 86400) return end - start <= 86400 && !sameDay(a, b) ? `${dayLabel(a)} ${hhmm(a)} – ${dayLabel(b)} ${hhmm(b)}` : dayLabel(b);
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}`;
    return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}${a.getFullYear() !== b.getFullYear() ? ` ${b.getFullYear()}` : ""}`;
  }

  /** A °C axis for the values in view: even degrees, 4° steps once the range is wide (rooms and outside together). */
  static _degScale(values, height) {
    const seen = values.filter((x) => typeof x === "number" && Number.isFinite(x));
    let lo = seen.length ? Math.floor(Math.min(...seen) / 2) * 2 : 16;
    let hi = seen.length ? Math.ceil(Math.max(...seen) / 2) * 2 : 24;
    if (hi - lo < 6) { const mid = (hi + lo) / 2; lo = Math.floor((mid - 3) / 2) * 2; hi = lo + 6; }
    const step = hi - lo > 12 ? 4 : 2;
    if (step === 4) { lo = Math.floor(lo / 4) * 4; hi = Math.ceil(hi / 4) * 4; }
    return ChartKit.scale(lo, hi, height, step);
  }

  static _deg(v) {
    return `${v < 0 ? "−" : ""}${Math.abs(v)}°`;
  }

  /** "Thu 12 Nov · 22:00": a moment, as the readout row says it. */
  static _when(t) {
    const d = new Date(t * 1000);
    return `${dayLabel(d)} · ${hhmm(d)}`;
  }

  // ---- House · History ----------------------------------------------------------------------------

  _historyToolbar() {
    return this._houseToolbar(this._pk.bar("house", this._pkCfg("house")));
  }

  historyTab() {
    const toolbar = this._historyToolbar();
    const msg = this._hhMsg();
    if (!msg) return `<main>${toolbar}<div class="band"><div class="empty">${esc(this._rangeWhy())}</div></div></main>`;
    const hh = this._answer("house", JSON.stringify(msg));
    if (!hh) return `<main>${toolbar}<div class="empty">Reading the history…</div></main>`;
    if (hh.error) return `<main>${toolbar}<div class="band"><div class="empty">${esc(hh.error)}</div></div></main>`;
    const data = hh.data;
    const sel = this._sel("house");
    const period = RoomThermostatPage._period(data.start, data.end);
    const cmp = sel.cmp.kind !== "none" && data.compare ? data.compare : null;
    const rooms = data.rooms.map((room, i) => ({ ...room, colour: HX_COLOURS[i % HX_COLOURS.length], pts: ChartKit.buckets(room.points, data.start, data.end) }));
    const label = cmp ? RoomThermostatPage._cmpWords(sel, cmp) : "";
    const chart = `<section><div class="sl">All rooms · ${esc(period)}${cmp ? `<span class="est">faint lines: ${esc(label)}</span>` : ""}</div>
      <div class="band">${this._houseChart(data, rooms, cmp)}</div></section>`;
    return `<main>${toolbar}${chart}${this._perRoom(data, rooms, period)}</main>`;
  }

  _houseChart(data, rooms, cmp) {
    const shift = cmp ? data.start - cmp.start : 0;
    const csrc = cmp ? (cmp.series || cmp.points || {}) : {};
    // The comparison drawn under this period: its moment t lies `shift` earlier.
    const back = (vals) => (cmp && Array.isArray(vals) ? ChartKit.buckets(vals, cmp.start, cmp.end).map(([t, x]) => [t + shift, x]) : null);
    const cmpOf = Object.fromEntries(rooms.map((r) => [r.id, back(Array.isArray(csrc) ? csrc.find((x) => x.id === r.id)?.points : csrc[r.id])]));
    const out = ChartKit.buckets(data.outdoor, data.start, data.end);
    const outB = back(cmp?.outdoor);
    const n = Math.max(1, data.buckets || data.outdoor.length || 1);
    const half = (data.end - data.start) / n / 2;
    const sensed = rooms.filter((r) => r.pts.some(([, x]) => x !== null));
    const H = 200;
    const val = (pts, t) => ChartKit.at(pts, t, half * 1.01)?.[1] ?? null;
    const t1 = (x) => (typeof x === "number" ? `${num1(x)} °C` : "—");
    const anyReading = sensed.length > 0;
    return this._ck.html("house", {
      start: data.start, end: data.end, min: Math.min(6 * 3600, data.end - data.start),
      summary: (w) => {
        const lows = sensed.map((r) => ({ r, s: ChartKit.seen(r.pts, w) })).filter((x) => x.s.length);
        if (!lows.length) return "Nothing recorded over this range yet.";
        const warm = lows.reduce((a, b) => (Math.max(...b.s) > Math.max(...a.s) ? b : a));
        const cold = lows.reduce((a, b) => (Math.min(...b.s) < Math.min(...a.s) ? b : a));
        const os = ChartKit.seen(out, w);
        return [`${lows.length} ${lows.length === 1 ? "room" : "rooms"} with a sensor`,
          `warmest ${warm.r.name} ${num1(Math.max(...warm.s))} °C`, `coldest ${cold.r.name} ${num1(Math.min(...cold.s))} °C`,
          os.length ? `outside ${num1(Math.min(...os))} to ${num1(Math.max(...os))} °C` : null].filter(Boolean).join(" · ");
      },
      latest: " · latest",
      readout: (t, w) => {
        const p = ChartKit.at(out, t) || [t];
        const at = p[0];
        const vals = sensed.filter((r) => !w.hidden.has(r.id)).map((r) => {
          const x = val(r.pts, at), was = cmpOf[r.id] ? val(cmpOf[r.id], at) : null;
          return { k: r.name, v: t1(x), was: cmpOf[r.id] ? t1(was).replace(" °C", "") : null, swc: "sw", sw: `background:${r.colour}` };
        });
        if (!w.hidden.has("out")) vals.push({ k: "Outside", v: t1(val(out, at)), was: outB ? t1(val(outB, at)).replace(" °C", "") : null, swc: "sw odash", sw: "" });
        return { t: at, time: RoomThermostatPage._when(at - half), vals, tail: cmp && (outB || Object.values(cmpOf).some(Boolean)) ? `was = ${RoomThermostatPage._when(at - half - shift)}` : "" };
      },
      snapLabel: (t) => RoomThermostatPage._when(t),
      panels: (w) => {
        const shown = sensed.filter((r) => !w.hidden.has(r.id));
        const showOut = !w.hidden.has("out");
        const values = [...shown.flatMap((r) => [...ChartKit.seen(r.pts, w), ...ChartKit.seen(cmpOf[r.id], w)]), ...(showOut ? [...ChartKit.seen(out, w), ...ChartKit.seen(outB, w)] : [])];
        const sc = RoomThermostatPage._degScale(values, H);
        const zero = sc.lo < 0 && sc.hi > 0 ? `<line x1="0" x2="1000" y1="${sc.y(0).toFixed(1)}" y2="${sc.y(0).toFixed(1)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"></line>` : "";
        const faint = shown.filter((r) => cmpOf[r.id]).map((r) => `<path d="${ChartKit.path(cmpOf[r.id], w, sc.y)}" fill="none" stroke="${r.colour}" stroke-opacity=".35" stroke-width="1.25" vector-effect="non-scaling-stroke"></path>`).join("")
          + (showOut && outB ? `<path d="${ChartKit.path(outB, w, sc.y)}" fill="none" stroke="var(--c-out)" stroke-opacity=".35" stroke-width="1.25" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"></path>` : "");
        const outLine = showOut ? `<path d="${ChartKit.path(out, w, sc.y)}" fill="none" stroke="var(--c-out)" stroke-width="1.75" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"></path>` : "";
        const lines = shown.map((r) => `<path d="${ChartKit.path(r.pts, w, sc.y)}" fill="none" stroke="${r.colour}" stroke-width="1.75" vector-effect="non-scaling-stroke"></path>`).join("");
        const noOut = showOut && !out.some(([, x]) => x !== null) ? (this._house?.outdoor_sensor ? "Nothing recorded outside over this range." : "No outdoor sensor: choose one on Season.") : "";
        return `<div class="ck-p" style="height:280px">${ChartKit.ylabs(sc.ticks, RoomThermostatPage._deg)}
          <svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none" aria-hidden="true">${ChartKit.grid(sc.ticks)}${zero}${faint}${outLine}${lines}</svg>${
          anyReading ? "" : `<div class="ck-empty">Nothing recorded over this range yet.</div>`}</div>${noOut ? `<div class="small" style="margin:8px 0 0 var(--pl)">${esc(noOut)}</div>` : ""}`;
      },
      legend: [...rooms.filter((r) => sensed.includes(r)).map((r) => ({ id: r.id, label: r.name, swc: "sw", sw: `background:${r.colour}` })),
        { id: "out", label: "Outside", swc: "sw odash", sw: "" }],
    });
  }

  _perRoom(data, rooms, period) {
    const sel = this._sel("house");
    const cmp = sel.cmp.kind !== "none" && data.compare ? data.compare : null;
    const t = (x) => (typeof x === "number" ? `${number(x)} °C` : "—");
    const k = (x) => (typeof x === "number" ? `${number(x)} K` : "—");
    const h = (x) => (typeof x === "number" ? `${Math.round(x)} h` : "—");
    const below = (r) => (!r || typeof r.below !== "number" ? "—" : r.below < 0.5 ? "—" : `${Math.round(r.below)} h · ${Math.round(r.below_kh || 0)} Kh`);
    const was = (text) => (cmp ? `<span class="small was">${esc(text)}</span>` : "");
    const rows = rooms.map((room) => ({ room, r: data.table.rooms[room.id], c: cmp?.rooms?.[room.id] }))
      .filter(({ r }) => r && (typeof r.cold === "number" || typeof r.ran === "number"));
    const label = cmp ? RoomThermostatPage._cmpWords(sel, cmp) : "";
    const partial = [data.table, cmp].filter(Boolean).find((tb) => tb.source === "days" && Object.values(tb.rooms || {}).some((r) => r.days && r.known < r.days));
    const partialNote = partial ? (() => {
      const r = Object.values(partial.rooms).find((x) => x.days && x.known < x.days);
      return ` Below target is known for ${r.known} of ${r.days} days${partial === cmp ? " in the comparison" : ""}: before Room Thermostat kept its own daily summary, only temperatures and heating hours were recorded for the long term, not targets.`;
    })() : "";
    return `<section><div class="sl">Per room · ${esc(period)}${cmp ? `<span class="est">small figures: ${esc(RoomThermostatPage._period(cmp.start, cmp.end))}${sel.cmp.kind === "custom" ? "" : `, ${esc(sel.cmp.label.toLowerCase())}`}</span>` : ""}</div>
      <div class="band" style="overflow-x:auto">
        <div class="htable lbl"><span>Room</span><span>Coldest</span><span>Warmest</span><span>Swing</span><span>Heating ran</span><span>Below target</span></div>
        ${rows.length ? rows.map(({ room, r, c }) => `<div class="htable">
          <span style="display:flex;align-items:center;gap:8px;min-width:0"><i class="sw box" style="background:${room.colour}"></i><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(room.name)}</span></span>
          <span>${t(r.cold)}${was(t(c?.cold))}</span>
          <span>${t(r.warm)}${was(t(c?.warm))}</span>
          <span>${k(r.swing)}${was(k(c?.swing))}</span>
          <span>${h(r.ran)}${was(h(c?.ran))}</span>
          <span>${below(r)}${was(below(c))}</span>
        </div>`).join("") : `<div class="empty">Nothing recorded over this range yet.</div>`}
      </div>
      <div class="small" style="margin-top:8px">Below target counts hours more than 0.3 °C under target while heating was allowed, and how deep: 1 Kh is one degree for one hour. Rooms without a sensor are left out.${esc(partialNote)}</div></section>`;
  }

  // ---- Room · History -----------------------------------------------------------------------------

  roomHistory() {
    const room = this._room(this._s.route.id);
    if (!room) return this._missing();
    const sel = this._sel("room");
    const msg = this._rhMsg(room.id);
    const rh = msg ? this._answer("room", JSON.stringify(msg)) : null;
    const d = rh?.data || null;
    const toolbar = `<div class="toolbar">${this._pk.bar("room", this._pkCfg("room"))}</div>`;
    if (!msg) return `<main>${toolbar}<div class="band"><div class="empty">${esc(this._rangeWhy())}</div></div></main>`;
    if (!rh) return `<main>${toolbar}<div class="empty">Reading the history…</div></main>`;
    if (rh.error) return `<main>${toolbar}<div class="band"><div class="empty">${esc(rh.error)}</div></div></main>`;
    const cmp = sel.cmp.kind !== "none" && d.compare ? d.compare : null;
    return `<main>${toolbar}${this._roomKpis(room, d, cmp)}${this._roomRates(room, d)}${this._roomChart(room, d, cmp)}</main>`;
  }

  _whenText(ts, d) {
    if (typeof ts !== "number") return "";
    const at = new Date(ts * 1000);
    return d.end - d.start <= 86400 ? `at ${hhmm(at)}` : `${DAYS[at.getDay()]} ${at.getDate()} at ${hhmm(at)}`;
  }

  _roomKpis(room, d, cmp) {
    const f = d.figures || {};
    const c = cmp ? cmp.figures || {} : null;
    const kinds = [...new Set((d.lanes || []).filter((l) => l.kind === "floor" || l.kind === "radiator").map((l) => (l.kind === "floor" ? "Floor" : "Radiators")))];
    const fromDays = f.source === "days" ? `over ${f.days} days` : "";
    const deg1 = (x) => (typeof x === "number" ? `${number(x)} °C` : "—");
    const hrs = (x) => (typeof x === "number" ? `${Math.round(x)} h` : "—");
    const cell = (label, value, unit, sub, was) => `<div class="cell"><span class="lbl">${label}</span><span class="read">${value}${value === "—" ? "" : `<span class="unit">${unit}</span>`}</span><span class="small">${esc(sub)}</span>${
      cmp ? `<span class="small">was ${esc(was)}</span>` : ""}</div>`;
    const acOn = room.allow_ac_heat && typeof d.ac_ran === "number";
    return `<section><div class="grid g4">
      ${cell("Coldest", number(f.cold), "°C", this._whenText(f.cold_at, d) || fromDays, deg1(c?.cold))}
      ${cell("Warmest", number(f.warm), "°C", this._whenText(f.warm_at, d) || fromDays, deg1(c?.warm))}
      ${cell("Heating ran", typeof f.ran === "number" ? String(Math.round(f.ran)) : "—", "h", kinds.join(" and ") || "no heater", hrs(c?.ran))}
      ${cell("AC boost ran", acOn ? number(d.ac_ran) : "—", "h", room.allow_ac_heat ? "the air conditioner heating" : "not used for heat", acOn && typeof cmp?.ac_ran === "number" ? `${number(cmp.ac_ran)} h` : "—")}
    </div></section>`;
  }

  _roomRates(room, d) {
    const r = d.rates || {};
    const sign = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(/0$/, "")}`;
    const kinds = [...new Set((d.lanes || []).filter((l) => l.kind === "floor" || l.kind === "radiator").map((l) => (l.kind === "floor" ? "the floor" : "the radiators")))];
    const heatSub = r.heat ? `while ${kinds.join(" and ") || "the heating"} ${kinds.length > 1 ? "run" : kinds[0] === "the floor" ? "runs" : "run"} · ${r.heat.runs} ${r.heat.runs === 1 ? "run" : "runs"}` : "no heating run of half an hour or more in 7 days";
    const coolSub = r.cool ? `overnight${typeof r.cool.outside === "number" ? ` at ${number(r.cool.outside, 0)} °C outside` : ""} · ${r.cool.spans} ${r.cool.spans === 1 ? "night" : "nights"}` : "needs a night of two hours or more with nothing heating";
    const last = r.over?.last;
    const overSub = last ? `last: heating stopped at ${number(last.from)}, peaked ${number(last.peak)} at ${hhmm(new Date(last.peak_at * 1000))}` : "no heating run has ended in 7 days";
    const cell = (key, label, value, unit, sub) => `<div class="cell"><span class="lbl ilbl">${label}${this._info(key, HX_INFO[key][0], HX_INFO[key][1])}</span><span class="read">${value}${value === "—" ? "" : `<span class="unit">${unit}</span>`}</span><span class="small">${esc(sub)}</span></div>`;
    return `<section><div class="sl">How this room heats and cools <span class="est">— 7-day medians</span></div><div class="grid g3">
      ${cell("heatRate", "Heating rate · typical", r.heat ? sign(r.heat.rate) : "—", "°C/h", heatSub)}
      ${cell("coolRate", "Cooling rate", r.cool ? sign(r.cool.rate) : "—", "°C/h", coolSub)}
      ${cell("overshoot", "Overshoot after heating stops", r.over ? sign(r.over.rise) : "—", "°C", overSub)}
    </div></section>`;
  }

  _roomChart(room, d, cmp) {
    const temp = ChartKit.buckets(d.temp, d.start, d.end);
    const target = ChartKit.buckets(d.target, d.start, d.end);
    const hasHum = Array.isArray(d.humidity);
    const hum = hasHum ? ChartKit.buckets(d.humidity, d.start, d.end) : null;
    const out = ChartKit.buckets(d.outdoor || [], d.start, d.end);
    const shift = cmp ? d.start - cmp.start : 0;
    const back = (vals) => (cmp && Array.isArray(vals) ? ChartKit.buckets(vals, cmp.start, cmp.end).map(([t, x]) => [t + shift, x]) : null);
    const tempB = back(cmp?.temp);
    const outB = back(cmp?.outdoor);
    const half = (d.end - d.start) / Math.max(1, d.temp.length) / 2;
    const val = (pts, t) => ChartKit.at(pts, t, half * 1.01)?.[1] ?? null;
    const H = 200;
    const hy = (h) => H - ((Math.max(20, Math.min(80, h)) - 20) / 60) * H;
    const FILL = { floor: "var(--c-floor)", ac: "var(--c-ac)", radiator: "var(--c-rad)", window: "var(--c-win)", mix: "var(--c-mix)" };
    const SHORT = { floor: "FLR", ac: "AC", window: "WIN", mix: "MIX" }, NAME = { floor: "Floor", ac: "AC boost", window: "Window or door open", mix: "Fan mixed the air" };
    const all = (d.lanes || []).map((l) => ({ ...l, short: SHORT[l.kind] || "RAD", name: NAME[l.kind] || "Radiators", fill: FILL[l.kind] || FILL.radiator }));
    // 0.25: windows and the fan's runs are lanes too, but not heat: each has its own Show switch.
    const lanes = all.filter((l) => l.kind !== "window" && l.kind !== "mix");
    const win = all.find((l) => l.kind === "window") || null, mix = all.find((l) => l.kind === "mix") || null;
    const inSpan = (l, t) => (l?.spans || []).find(([a, b]) => a <= t && t < b) || null;
    const within = (l, w) => (l?.spans || []).filter(([a, b]) => b > w.t0 && a < w.t1);
    const SEV_WORD = { wet: "Humidity above 70 %", dry: "Humidity below 35 %" };
    const SUB = {
      wet: "Moisture condenses on cold walls and windows at this level, and mould can start if it happens most days. Ventilate or run the extractor fan longer.",
      dry: "Dry air: static, dry eyes and throat. Common in winter when cold outside air is heated.",
    };
    const notes = (d.humidity_notes || []).map((n) => {
      const a = new Date(n.from * 1000);
      const b = new Date(n.to * 1000);
      const day = sameDay(a, new Date()) ? "today" : sameDay(a, new Date(Date.now() - 86400000)) ? "yesterday" : `${DAYS[a.getDay()]} ${a.getDate()}`;
      return `<div class="row tall"><span class="status sev offline">Info</span><div class="grow"><div>${SEV_WORD[n.kind]} for ${esc(durText(Math.round((n.to - n.from) / 60)))}</div><div class="sub">${SUB[n.kind]}</div></div><span class="small">${esc(`${day} ${hhmm(a)}–${hhmm(b)}`)}</span></div>`;
    }).join("");
    const nothing = !temp.some(([, x]) => x !== null);
    const t1 = (x) => (typeof x === "number" ? `${num1(x)} °C` : "—");
    const running = (t) => lanes.filter((l) => (l.spans || []).some(([a, b]) => a <= t && t < b)).map((l) => l.name);
    const legend = [
      { id: "temp", label: "Room °C", swc: "sw", sw: "background:var(--accent)" },
      { id: "target", label: "Target", swc: "sw dash", sw: "" },
      ...(hasHum ? [{ id: "hum", label: "Humidity % (right)", swc: "sw", sw: "background:var(--c-hum)" }] : []),
      { id: "out", label: "Outside °C", swc: "sw odash", sw: "" },
      { id: "heat", label: "Heating on", swc: "sw box edge", sw: "background:var(--heat-band)" },
      ...(mix ? [{ id: "mix", label: "Fan mixed the air", swc: "sw box", sw: "background:var(--c-mix)" }] : []),
      ...(win ? [{ id: "win", label: "Window or door open", swc: "sw box", sw: "background:var(--c-win)" }] : []),
    ];
    const extras = `${hasHum ? `<span><i class="sw box edge" style="background:var(--hum-band)"></i>40–60 % humidity</span>` : ""}${lanes.map((l) => `<span><i class="sw box" style="background:${l.fill}"></i>${esc(l.name)} ran</span>`).join("")}`;
    const chart = this._ck.html("room", {
      start: d.start, end: d.end, min: Math.min(3 * 3600, d.end - d.start), cls: hasHum ? "dual" : "",
      summary: (w) => {
        const ts = ChartKit.seen(temp, w), os = ChartKit.seen(out, w);
        const on = (d.heating || []).reduce((s, [a, b]) => s + Math.max(0, Math.min(b, w.t1) - Math.max(a, w.t0)), 0);
        return [ts.length ? `Room ${num1(Math.min(...ts))} to ${num1(Math.max(...ts))} °C` : "No room reading in this range",
          os.length ? `outside ${num1(Math.min(...os))} to ${num1(Math.max(...os))} °C` : null,
          `heating on ${Math.round((on / w.span) * 100)} % of the time`,
          win && !w.hidden.has("win") ? (() => { const m = Math.round(within(win, w).reduce((x, [a, b]) => x + Math.min(b, w.t1) - Math.max(a, w.t0), 0) / 60); return m ? `windows open ${durText(m)}` : "windows shut"; })() : null,
          mix && !w.hidden.has("mix") ? (() => { const n = within(mix, w).length; return n ? `fan mixed ${n} ${n === 1 ? "time" : "times"}` : null; })() : null].filter(Boolean).join(" · ");
      },
      latest: " · latest",
      readout: (t, w) => {
        const at = (ChartKit.at(temp, t) || [t])[0];
        const hid = w.hidden;
        const vals = [];
        if (!hid.has("temp")) vals.push({ k: "Room", v: t1(val(temp, at)), was: tempB ? t1(val(tempB, at)).replace(" °C", "") : null, swc: "sw", sw: "background:var(--accent)" });
        if (!hid.has("target")) vals.push({ k: "Target", v: t1(val(target, at)), swc: "sw dash", sw: "" });
        if (hasHum && !hid.has("hum")) { const h = val(hum, at); vals.push({ k: "Humidity", v: typeof h === "number" ? `${Math.round(h)} %` : "—", swc: "sw", sw: "background:var(--c-hum)" }); }
        if (!hid.has("out")) vals.push({ k: "Outside", v: t1(val(out, at)), was: outB ? t1(val(outB, at)).replace(" °C", "") : null, swc: "sw odash", sw: "" });
        const ran = running(at);
        const heatOn = ran.length || (d.heating || []).some(([a, b]) => a <= at && at < b);
        vals.push({ k: "Heating", v: ran.length ? ran.join(" + ") : heatOn ? "on" : "off", swc: "sw box", sw: heatOn ? "background:var(--accent)" : "background:var(--disabled)" });
        if (win && !hid.has("win")) { const o = inSpan(win, at); vals.push({ k: "Window", v: o ? `open since ${hhmm(new Date(o[0] * 1000))}` : "shut", swc: "sw box", sw: o ? "background:var(--c-win)" : "background:var(--disabled)" }); }
        if (mix && !hid.has("mix")) { const o = inSpan(mix, at); if (o) vals.push({ k: "Fan", v: "mixing the air", swc: "sw box", sw: "background:var(--c-mix)" }); }
        return { t: at, time: RoomThermostatPage._when(at - half), vals, tail: cmp && (tempB || outB) ? `was = ${RoomThermostatPage._when(at - half - shift)}` : "" };
      },
      snapLabel: (t) => RoomThermostatPage._when(t),
      panels: (w) => {
        const hid = w.hidden;
        const values = [...(hid.has("temp") ? [] : [...ChartKit.seen(temp, w), ...ChartKit.seen(tempB, w)]), ...(hid.has("target") ? [] : ChartKit.seen(target, w)),
          ...(hid.has("out") ? [] : ChartKit.seen(out, w))];
        const sc = RoomThermostatPage._degScale(values.length ? values : ChartKit.seen(temp, w), H);
        const zero = sc.lo < 0 && sc.hi > 0 ? `<line x1="0" x2="1000" y1="${sc.y(0).toFixed(1)}" y2="${sc.y(0).toFixed(1)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"></line>` : "";
        const showHum = hasHum && !hid.has("hum");
        const humTicks = [80, 60, 40, 20].map((v) => ({ v, top: `${(((80 - v) / 60) * 100).toFixed(2)}%` }));
        const line = (pts, stroke, extra = "") => `<path d="${ChartKit.path(pts, w, sc.y)}" fill="none" stroke="${stroke}" vector-effect="non-scaling-stroke"${extra}></path>`;
        return `<div class="ck-p" style="height:260px">${ChartKit.ylabs(sc.ticks, RoomThermostatPage._deg)}${showHum ? ChartKit.ylabs(humTicks, (v) => `${v}%`, true) : ""}
          <svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none" aria-hidden="true">
            ${hid.has("heat") ? "" : ChartKit.spans(d.heating, w, H, "var(--heat-band)")}
            ${win && !hid.has("win") ? `<g opacity=".18">${ChartKit.spans(win.spans, w, H, "var(--c-win)")}</g>` : ""}
            ${showHum ? `<rect x="0" y="${hy(60).toFixed(1)}" width="1000" height="${(hy(40) - hy(60)).toFixed(1)}" fill="var(--hum-band)"></rect>` : ""}
            ${ChartKit.grid(sc.ticks)}${zero}
            ${tempB && !hid.has("temp") ? line(tempB, "var(--accent)", ' stroke-opacity=".35" stroke-width="1.5"') : ""}
            ${showHum ? `<path d="${ChartKit.path(hum, w, hy)}" fill="none" stroke="var(--c-hum)" stroke-width="1.5" vector-effect="non-scaling-stroke"></path>` : ""}
            ${hid.has("out") ? "" : line(out, "var(--c-out)", ' stroke-width="1.5" stroke-dasharray="6 4"')}
            ${hid.has("target") ? "" : line(target, "var(--c-set)", ' stroke-width="1.5" stroke-dasharray="4 4"')}
            ${hid.has("temp") ? "" : line(temp, "var(--accent)", ' stroke-width="2"')}
          </svg>${nothing ? `<div class="ck-empty">Nothing recorded over this range yet.</div>` : ""}</div>
          ${(() => { const shown = [...lanes, ...(mix && !hid.has("mix") ? [mix] : []), ...(win && !hid.has("win") ? [win] : [])]; return shown.length ? `<div class="ck-lanes">${shown.map((l) => `<div class="ck-lane"><span class="ln" title="${esc(l.name)}">${l.short}</span><svg viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true">${ChartKit.spans(l.spans, w, 12, l.fill)}</svg></div>`).join("")}</div>` : ""; })()}`;
      },
      legend, extras,
    });
    return `<section><div class="sl"><span class="ilbl">Temperature, humidity and heating${hasHum ? this._info("humBand", HX_INFO.humBand[0], HX_INFO.humBand[1]) : ""}</span></div>
      <div class="band">${chart}${notes}</div></section>`;
  }

  // ---- House · Weather ----------------------------------------------------------------------------

  weatherTab() {
    const sel = this._sel("wx");
    const toolbar = this._houseToolbar();
    const msg = this._wxMsg();
    const wx = msg ? this._answer("weather", JSON.stringify(msg)) : null;
    const controls = this._wxControls();
    const cmpOf = (data) => (sel.cmp.kind !== "none" && data?.compare ? data.compare : null);
    const head = (data) => `<div class="sl">Weather and heating <span class="est">· ${esc(data?.days?.length ? RoomThermostatPage._period(dayT(data.days[0].date, 0), dayT(data.days[data.days.length - 1].date, 24)) : sel.label)}</span>${
      cmpOf(data) ? `<span class="est">faint: ${esc(RoomThermostatPage._cmpWords(sel, cmpOf(data)))}</span>` : ""}</div>`;
    const waiting = (text) => `<section>${head(null)}<div class="band"><div class="chart"><div class="ck-top"><span class="small"></span><div class="ck-ctl">${controls}</div></div></div><div class="empty">${esc(text)}</div></div></section>`;
    const forecast = this._forecastSection(wx?.data);
    if (!msg) return `<main>${toolbar}${waiting(this._rangeWhy())}${forecast}</main>`;
    if (!wx) return `<main>${toolbar}${waiting("Reading the weather…")}${forecast}</main>`;
    if (wx.error) return `<main>${toolbar}${waiting(wx.error)}${forecast}</main>`;
    const data = wx.data;
    // The first day the log has: "Same period last year" is off before it, as on Underfloor heating.
    if (data.first_day && data.first_day !== this._wxFirst) { this._wxFirst = data.first_day; requestAnimationFrame(() => this._render()); }
    if (!data.days?.length) return `<main>${toolbar}${waiting("Nothing recorded over this range yet.")}${forecast}</main>`;
    const cmp = cmpOf(data);
    return `<main>${toolbar}<section>${head(data)}<div class="band">${this._wxChart(data, cmp)}</div></section>${this._wxStats(data, cmp)}${this._wxRooms(data)}${forecast}</main>`;
  }

  _wxControls() {
    return this._pk.bar("wx", this._pkCfg("wx"));
  }

  _wxSourceInfo(data) {
    const src = data.source || {};
    const name = src.name || "the weather entity";
    const label = src.met_no ? "Weather from Met.no" : `Weather from ${name}`;
    const where = src.met_no ? `the Met.no weather service in Home Assistant (${name})` : `${name} in Home Assistant`;
    const text = src.entity_id
      ? `Outside temperature, wind and cloud come from ${where}. ${src.met_no ? "Met.no has no sunshine sensor, so" : "With no sunshine sensor,"} a sunny day means one with little cloud. Home Assistant does not keep wind or cloud in its long-term history, so this module keeps its own summary of each day, from the day it is installed.`
      : "There is no weather entity in Home Assistant, so there is no wind or cloud to show. Add the Met.no integration to get them.";
    return { label, text };
  }

  _wxChart(data, cmp) {
    const D = data.days.map((d) => ({ ...d, t: dayT(d.date, 12) }));
    // The earlier period, day for day under this one: C[i] is the day drawn under D[i], or null.
    const C = cmp ? D.map((d, i) => (cmp.days?.[i] ? { ...cmp.days[i], t: d.t } : null)) : null;
    const cAt = (d) => (C ? C[D.indexOf(d)] ?? null : undefined);
    // The earlier day drawn under D[i], as a date, whether or not anything was recorded on it.
    const c0 = cmp ? new Date(cmp.start * 1000 + 12 * 3600 * 1000) : null;
    const cmpDate = (i) => new Date(c0.getFullYear(), c0.getMonth(), c0.getDate() + i, 12);
    const start = dayT(D[0].date, 0), end = dayT(D[D.length - 1].date, 24);
    const f1 = (x) => (typeof x === "number" ? num1(x) : "—");
    const roomName = Object.fromEntries((this._rooms || []).map((r) => [r.id, r.name]));
    const targets = (this._rooms || []).map((room) => this.liveOf(room).target).filter((x) => typeof x === "number");
    const comfort = targets.length ? targets.reduce((a, b) => a + b, 0) / targets.length : 21;
    const src = this._wxSourceInfo(data);
    const inWin = (w) => D.filter((d) => d.t >= w.t0 && d.t <= w.t1);
    const pick = (t, w) => { const list = inWin(w); return list.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), list[list.length - 1] || D[D.length - 1]); };
    let gk = "";
    const chart = this._ck.html("wx", {
      start, end, unit: 86400, min: Math.min(7 * 86400, end - start), cls: "slim wxk",
      controls: this._wxControls(),
      summary: (w) => {
        const W = inWin(w);
        const known = W.filter((d) => d.known && !d.today && typeof d.out === "number");
        const coldest = known.length ? known.reduce((a, b) => (b.out < a.out ? b : a)) : null;
        const ins = W.map((d) => d.inside).filter((x) => typeof x === "number");
        const totH = W.reduce((s, d) => s + (typeof d.heat === "number" ? d.heat : 0), 0);
        const cd = coldest ? new Date(coldest.t * 1000) : null;
        return [`${Math.round(totH)} heating hours`, coldest ? `coldest day ${DAYS[cd.getDay()]} ${cd.getDate()} at ${f1(coldest.out)} °C` : null,
          ins.length ? `inside held ${Math.min(...ins).toFixed(1)}–${Math.max(...ins).toFixed(1)} °C` : null].filter(Boolean).join(" · ");
      },
      latest: "",
      readout: (t, w) => {
        const c = pick(t, w);
        const hid = w.hidden;
        const top = Object.entries(c.rooms || {}).filter(([, x]) => typeof x === "number" && x > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
        // "was": the same field on the earlier day; one it did not record reads "not recorded".
        const p = cAt(c);
        const was = (fmt, key) => (p === undefined ? null : !p || typeof p[key] !== "number" ? "not recorded" : fmt(p));
        const outW = (d) => `${f1(d.out)} °C`;
        const vals = !c.known ? [] : [
          ...(hid.has("out") ? [] : [{ k: "Outside", v: typeof c.out === "number" ? `${f1(c.out)} °C (${f1(c.out_min)} to ${f1(c.out_max)})` : "not recorded", was: was(outW, "out"), swc: "sw", sw: "background:var(--c-floor)" }]),
          { k: "Wind", v: typeof c.wind === "number" ? `${c.wind.toFixed(0)} m/s${typeof c.gust === "number" ? `, gusts ${c.gust.toFixed(0)}` : ""}` : "not recorded", was: was((d) => `${d.wind.toFixed(0)} m/s`, "wind") },
          { k: "Cloud", v: typeof c.cloud === "number" ? `${Math.round(c.cloud)} %${c.cloud < 30 ? " · sunny" : ""}` : "not recorded", was: was((d) => `${Math.round(d.cloud)} %`, "cloud") },
          ...(hid.has("heat") ? [] : [{ k: "Heating", v: typeof c.heat === "number" ? `${c.heat.toFixed(1)} h` : "—", was: was((d) => `${d.heat.toFixed(1)} h`, "heat"), swc: "sw box", sw: "background:var(--c-rad)" }]),
          ...((c.cool > 0 || p?.cool > 0) && !hid.has("heat") ? [{ k: "Cooling", v: `${(c.cool || 0).toFixed(1)} h`, was: was((d) => `${d.cool.toFixed(1)} h`, "cool"), swc: "sw box", sw: "background:var(--c-ac)" }] : []),
          ...(hid.has("ins") ? [] : [{ k: "Inside", v: typeof c.inside === "number" ? `${c.inside.toFixed(1)} °C` : "—", was: was((d) => `${d.inside.toFixed(1)} °C`, "inside"), swc: "sw", sw: "background:var(--accent)" }]),
        ];
        const whenWas = !C ? "" : `was = ${dayLabel(cmpDate(D.indexOf(c)))}${p ? "" : " · not recorded"}`;
        const tail = [!c.known ? "Nothing recorded this day." : top.length ? `Most heating: ${top.map(([id, x]) => `${roomName[id] || id} ${x.toFixed(1)} h`).join(" · ")}` : "No heating this day", whenWas].filter(Boolean).join(" · ");
        return { t: c.t, time: `${dayLabel(new Date(c.t * 1000))}${c.today ? " · today so far" : ""}`, vals, tail };
      },
      snaps: (w) => inWin(w).map((d) => d.t),
      snapLabel: (t) => dayLabel(new Date(t * 1000)),
      panels: (w) => {
        const hid = w.hidden;
        const W = inWin(w);
        const N = Math.max(1, W.length);
        const cx = w.at;
        // The earlier days under the days in view (C is aligned to D, so to W by position).
        const WC = C ? W.map((d) => C[D.indexOf(d)]) : [];
        const lineOf = (key, y, list = W) => {
          const parts = [];
          let open = false;
          for (const d of list) {
            if (!d) { open = false; continue; }
            if (typeof d[key] !== "number") { open = false; continue; }
            parts.push(`${open ? "L" : "M"}${w.x(d.t).toFixed(1)} ${y(d[key]).toFixed(1)}`);
            open = true;
          }
          return parts.join(" ");
        };
        const out = [];
        // Outside
        if (!hid.has("out")) {
          const mins = [...W, ...WC].map((d) => d?.out_min ?? d?.out).filter((x) => typeof x === "number");
          const maxs = [...W, ...WC].map((d) => d?.out_max ?? d?.out).filter((x) => typeof x === "number");
          const oLo = mins.length ? Math.floor(Math.min(...mins) / 5) * 5 : -5;
          const oHi = maxs.length ? Math.max(oLo + 5, Math.ceil(Math.max(...maxs) / 5) * 5) : 15;
          const sc = ChartKit.scale(oLo, oHi, 120, oHi - oLo > 20 ? 10 : 5);
          const bandOf = (list) => {
            const band = [];
            let run = [];
            list.concat([{}]).forEach((d) => {
              if (d && typeof d.out_min === "number" && typeof d.out_max === "number") { run.push(d); return; }
              if (run.length) {
                band.push(`${run.map((k, j) => `${j ? "L" : "M"}${w.x(k.t).toFixed(1)} ${sc.y(k.out_max).toFixed(1)}`).join(" ")} ${run.slice().reverse().map((k) => `L${w.x(k.t).toFixed(1)} ${sc.y(k.out_min).toFixed(1)}`).join(" ")} Z`);
                run = [];
              }
            });
            return band;
          };
          const band = bandOf(W);
          // The earlier period: a faint band and a thin line under this one's.
          const faint = C ? bandOf(WC).map((p) => `<path d="${p}" fill="var(--c-floor)" fill-opacity=".07" stroke="var(--c-floor)" stroke-opacity=".25" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"></path>`).join("")
            + `<path d="${lineOf("out", sc.y, WC)}" fill="none" stroke="var(--c-floor)" stroke-opacity=".4" stroke-width="1.25" vector-effect="non-scaling-stroke"></path>` : "";
          const lastOut = [...W].reverse().find((d) => typeof d.out === "number");
          const glyphs = W.length <= 31 ? `<div class="wx-g" aria-hidden="true">${W.map((d) => {
            const sky = typeof d.cloud !== "number" ? "" : d.cloud < 30 ? "wg sun" : d.cloud >= 60 ? "wg cloud" : "";
            const windy = typeof d.wind === "number" && d.wind >= 7;
            return sky || windy ? `<span class="wx-gc" style="left:${(w.f(d.t) * 100).toFixed(2)}%">${sky ? `<i class="${sky}"></i>` : ""}${windy ? `<i class="wg wind">≋</i>` : ""}</span>` : "";
          }).join("")}</div>` : "";
          out.push(`<div class="ck-pt">Outside · °C <span class="small">· line = daily average, band = coldest to warmest</span></div>
            <div class="ck-p" style="height:120px">${ChartKit.ylabs(sc.ticks, (v) => `${v < 0 ? "−" : ""}${Math.abs(v)}`)}
              ${lastOut ? `<div class="ck-rl" style="top:${((sc.y(lastOut.out) / 120) * 100).toFixed(1)}%;color:var(--c-floor)">${f1(lastOut.out)}°</div>` : ""}
              <svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">${ChartKit.grid(sc.ticks)}
                ${oLo < 0 && oHi > 0 ? `<line x1="0" x2="1000" y1="${sc.y(0).toFixed(1)}" y2="${sc.y(0).toFixed(1)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"></line>` : ""}
                ${faint}${band.map((p) => `<path d="${p}" fill="var(--c-floor)" fill-opacity=".16" stroke="none"></path>`).join("")}
                <path d="${lineOf("out", sc.y)}" fill="none" stroke="var(--c-floor)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>
              </svg></div>${glyphs}`);
          gk = glyphs ? `<div class="wx-gk small"><span><i class="wg sun"></i>sunny (little cloud)</span><span><i class="wg cloud"></i>cloudy</span><span><i class="wg wind">≋</i>windy</span><span class="ilbl">${esc(src.label)}${this._info("wxSource", src.label, src.text)}</span></div>` : "";
        } else gk = "";
        // Heating, cooling below the line
        if (!hid.has("heat")) {
          const hasCool = [...W, ...WC].some((d) => d?.cool > 0);
          const HH = 110, CH = hasCool ? 36 : 0, TH = HH + CH;
          const hy = (x) => HH - (Math.min(24, x) / 24) * HH;
          // Comparing, each day has two bars side by side: the earlier day's, faint, on the left.
          const full = Math.max(2, (86400 / w.span) * 1000 * 0.68);
          const bw = C ? Math.max(1, full / 2) : full;
          const barsOf = (d, x, faint) => (d.heat > 0 ? `<rect x="${x.toFixed(1)}" y="${hy(d.heat).toFixed(1)}" width="${bw.toFixed(1)}" height="${(HH - hy(d.heat)).toFixed(1)}" fill="${!faint && d.t === cx ? "var(--accent)" : "var(--c-rad)"}"${faint ? ` fill-opacity=".35"` : ""}></rect>` : "")
            + (d.cool > 0 ? `<rect x="${x.toFixed(1)}" y="${HH}" width="${bw.toFixed(1)}" height="${((Math.min(12, d.cool) / 12) * CH).toFixed(1)}" fill="var(--c-ac)"${faint ? ` fill-opacity=".35"` : ""}></rect>` : "");
          const bars = W.map((d, i) => {
            const x = w.x(d.t) - full / 2;
            return C ? (WC[i] ? barsOf(WC[i], x, true) : "") + barsOf(d, x + bw, false) : barsOf(d, x, false);
          }).join("");
          const ticks = [24, 12, 0].map((v) => ({ v, y: hy(v), top: `${((hy(v) / TH) * 100).toFixed(2)}%` }));
          out.push(`<div class="ck-pt">Heating · hours a day <span class="small">· hours, averaged over rooms</span></div>
            <div class="ck-p" style="height:${TH}px">${ChartKit.ylabs(ticks, (v) => (v ? `${v} h` : "0"))}
              <svg viewBox="0 0 1000 ${TH}" preserveAspectRatio="none" aria-hidden="true">${ChartKit.grid(ticks)}${bars}
                <line x1="0" x2="1000" y1="${HH}" y2="${HH}" stroke="var(--muted)" stroke-width="1" vector-effect="non-scaling-stroke"></line></svg>
              ${hasCool ? `<div class="wx-cl small" style="top:${HH + 4}px">cooling (AC) below the line</div>` : ""}</div>`);
        }
        // Inside
        if (!hid.has("ins")) {
          const ins = [...W, ...WC].map((d) => d?.inside).filter((x) => typeof x === "number");
          const iLo = Math.min(Math.floor(comfort) - 2, ...ins.map(Math.floor));
          const iHi = Math.max(Math.ceil(comfort) + 2, ...ins.map(Math.ceil));
          const iy = (x) => 70 - ((x - iLo) / (iHi - iLo)) * 70;
          const ticks = [iHi, Math.round((iHi + iLo) / 2), iLo].map((v) => ({ v, y: iy(v), top: `${((iy(v) / 70) * 100).toFixed(2)}%` }));
          const lastIn = [...W].reverse().find((d) => typeof d.inside === "number");
          out.push(`<div class="ck-pt">Inside · house average · °C <span class="small">· flat = comfort held</span></div>
            <div class="ck-p" style="height:70px">${ChartKit.ylabs(ticks, String)}
              ${lastIn ? `<div class="ck-rl" style="top:${((iy(lastIn.inside) / 70) * 100).toFixed(1)}%;color:var(--accent-ink)">${lastIn.inside.toFixed(1)}°</div>` : ""}
              <svg viewBox="0 0 1000 70" preserveAspectRatio="none" aria-hidden="true">
                <rect x="0" y="${iy(comfort + 0.5).toFixed(1)}" width="1000" height="${(iy(comfort - 0.5) - iy(comfort + 0.5)).toFixed(1)}" fill="var(--ok)" fill-opacity=".10"></rect>
                ${ChartKit.grid(ticks)}
                ${C ? `<path d="${lineOf("inside", iy, WC)}" fill="none" stroke="var(--accent)" stroke-opacity=".4" stroke-width="1.25" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>` : ""}
                <path d="${lineOf("inside", iy)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>
              </svg></div>`);
        }
        if (!out.length) out.push(`<div class="ck-p" style="height:60px"><div class="ck-empty">Every series is hidden. Turn one on below.</div></div>`);
        void N;
        return out.join("");
      },
      get after() { return gk; },
      legend: [{ id: "out", label: "Outside", swc: "sw", sw: "background:var(--c-floor)" },
        { id: "heat", label: [...D, ...(C || [])].some((d) => d?.cool > 0) ? "Heating / cooling" : "Heating", swc: "sw box", sw: "background:var(--c-rad)" },
        { id: "ins", label: "Inside", swc: "sw", sw: "background:var(--accent)" }],
      hint: "Tap a day to read it",
    });
    return chart;
  }

  _wxStats(data, cmp) {
    const e = data.effects || {};
    const enough = typeof e.per_degree === "number";
    const lacking = `needs ${e.needed} heating days, has ${e.heating_days}`;
    const pct = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)} %`;
    const group = (g, word, others) => (g && typeof g.pct === "number" ? null : g ? `needs 3 ${word} and 3 ${others} heating days, has ${g.days} and ${g.others}` : lacking);
    const limit = number(this._house?.heat_limit);
    const stats = [
      { key: "wxsCold", label: "Each 1 °C colder", value: enough ? `+${e.per_degree.toFixed(1)} h a day` : "—", sub: enough ? "of heating, per room on average" : lacking, n: enough ? `based on ${e.heating_days} heating days` : "",
        info: "Compare a 5 °C day with a 4 °C day: the 4 °C day needed about this much more heating. It is the clearest single number for how well the house keeps heat. If it falls after an improvement, such as a new door seal, the house got better." },
      { key: "wxsWind", label: "Windy days", value: e.windy && typeof e.windy.pct === "number" ? pct(e.windy.pct) : "—", sub: group(e.windy, "windy", "calm") || "more heating than a calm day at the same temperature", n: e.windy && typeof e.windy.pct === "number" ? `based on ${e.windy.days} windy and ${e.windy.others} calm days` : "",
        info: "Days with an average wind of 7 m/s or more, compared with calm days that had the same outside temperature. Wind pushes cold air through gaps, such as around a door." },
      { key: "wxsSun", label: "Sunny days", value: e.sunny && typeof e.sunny.pct === "number" ? pct(e.sunny.pct) : "—", sub: group(e.sunny, "sunny", "cloudy") || "less heating than a cloudy day at the same temperature", n: e.sunny && typeof e.sunny.pct === "number" ? `based on ${e.sunny.days} sunny and ${e.sunny.others} cloudy days` : "",
        info: "Met.no reports cloud cover, not sunshine, so a \"sunny\" day here is one with less than 30 % cloud. Sun through the windows warms the rooms for free." },
      { key: "wxsStart", label: "Heating starts below", value: typeof e.starts_below === "number" ? `about ${number(e.starts_below)} °C` : "—", sub: typeof e.starts_below === "number" ? "outside, as a daily average" : lacking, n: enough ? `based on ${e.heating_days} heating days` : "", link: true,
        info: `On days warmer than this the rooms needed no heating at all. The heating season setting (${limit} °C now) decides when heating is allowed; the Season tab shows whether it is worth changing.` },
    ];
    // A windy or sunny figure that says "more" for a negative number would read backwards.
    if (e.windy && e.windy.pct < 0) stats[1].sub = "less heating than a calm day at the same temperature";
    if (e.sunny && e.sunny.pct > 0) stats[2].sub = "more heating than a cloudy day at the same temperature";
    // Comparing: the same figure worked out from the earlier days, or "—" when they cannot give it.
    const ce = cmp ? cmp.effects || {} : null;
    if (ce) {
      const w = [typeof ce.per_degree === "number" ? `+${ce.per_degree.toFixed(1)} h a day` : null,
        ce.windy && typeof ce.windy.pct === "number" ? pct(ce.windy.pct) : null,
        ce.sunny && typeof ce.sunny.pct === "number" ? pct(ce.sunny.pct) : null,
        typeof ce.starts_below === "number" ? `about ${number(ce.starts_below)} °C` : null];
      stats.forEach((s, i) => { s.was = w[i] || "—"; });
    }
    return `<section><div class="sl">What the weather does to your house <span class="est">· worked out from the days above</span>${
      cmp ? `<span class="est">was: ${esc(RoomThermostatPage._period(cmp.start, cmp.end))}, ${esc(this._sel("wx").cmp.kind === "custom" ? "the days picked" : this._sel("wx").cmp.label.toLowerCase())}</span>` : ""}</div>
      <div class="grid g4">${stats.map((s) => `<div class="cell"><span class="lbl ilbl">${s.label}${this._info(s.key, s.label, s.info)}</span>
        <span class="read">${esc(s.value)}</span>${s.was ? `<span class="small wx-was">was ${esc(s.was)}</span>` : ""}<span class="small">${esc(s.sub)}</span>
        ${s.link ? `<button class="lnk" data-act="go" data-v="#house/season">See Season</button>` : ""}<span class="small wx-n">${esc(s.n)}</span></div>`).join("")}</div></section>`;
  }

  _wxRooms(data) {
    const ranked = (data.rooms || []).filter((r) => typeof r.per_degree === "number" && r.per_degree > 0);
    const most = Math.max(0.01, ...ranked.map((r) => r.per_degree));
    const rows = ranked.length ? ranked.map((r, i) => `<div class="rk"><span class="rk-l">${esc(r.name)}</span>
        <div class="hb-t"><div class="hb-f${i === 0 && ranked.length > 1 ? " hot" : ""}" style="width:${Math.round((r.per_degree / most) * 100)}%"></div></div>
        <span class="rk-v"><b>+${r.per_degree.toFixed(2)} h per °C</b> <span class="small">${typeof r.windy === "number" ? `${r.windy >= 0 ? "+" : "−"}${Math.abs(r.windy)} % on windy days` : ""}</span></span></div>`).join("")
      : `<div class="small">Each room needs 10 days with heating in this range before it can be ranked${(data.rooms || []).length ? `; the most so far is ${Math.max(...data.rooms.map((r) => r.heating_days))}` : ""}. Try 90 d.</div>`;
    return `<section><div class="sl ilbl">Rooms that feel the cold most <span class="est">· extra heating for each 1 °C colder outside</span>${this._info("wxRooms", HX_INFO.wxRooms[0], HX_INFO.wxRooms[1])}</div>
      <div class="band"><div class="chart">${rows}
        <div class="small" style="margin-top:10px">Longer bar = the room needs much more heat when it gets colder: it loses heat fastest.</div></div></div></section>`;
  }

  // ---- House · Weather · Forecast (0.23) ----------------------------------------------------------

  _forecastSection(wxData) {
    const head = `<div class="sl ilbl">Forecast${this._info("wxForecast", HX_INFO.wxForecast[0], HX_INFO.wxForecast[1])}</div>`;
    const ans = this._fcAns;
    if (!ans) return `<section>${head}<div class="band"><div class="empty">Reading the forecast…</div></div></section>`;
    if (ans.error) return `<section>${head}<div class="band"><div class="row tall"><div class="grow"><div>The forecast could not be read</div><div class="sub">${esc(ans.error)}</div></div></div></div></section>`;
    const f = ans.data || {};
    const pend = this._fcPend || {};
    const on = "enabled" in pend ? pend.enabled === true : f.enabled === true;
    const ready = f.state === "ready" || (f.state !== "collecting" && Boolean(f.learned));
    const live = ready && on;
    const busy = Boolean(this._fcPend);
    const fe = this._fcErr;
    const errAt = (field) => (fe && fe.field === field ? `<div class="row">${ferrHtml(fe.msg)}</div>` : "");
    const rows = [];
    rows.push(`<div class="row tall"><div class="grow"><div>Use the forecast</div><div class="sub">Predictions use the Met.no forecast and how this house reacted to similar days. Nothing changes on its own: each part below can only suggest until you let it act.</div></div>
      <button type="button" class="tog${on ? " on" : ""}" role="switch" aria-checked="${on}" aria-label="Use the forecast" data-act="hx-fc" data-v="${on ? "off" : "on"}"${busy ? " disabled" : ""}><span class="track"></span>${on ? "On" : "Off"}</button></div>${errAt("enabled")}`);
    const p = f.progress || {};
    const need = p.need || 30;
    if (!ready) {
      const days = Number(p.days) || 0;
      const range = typeof p.low === "number" && typeof p.high === "number" ? `, outside from ${numT(p.low)} to ${numT(p.high)} °C so far` : " so far";
      rows.push(`<div class="row tall"><div class="grow">
          <div>Collecting · ${days} of ${need} heating days${range} (needs a ${plainT(p.spread_need ?? 10)} °C spread)</div>
          <div class="fc-prog" role="progressbar" aria-label="Data collected" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${days}"><div style="width:${Math.min(100, Math.round((days / need) * 100))}%"></div></div>
          <div class="sub">${on ? "Starts by itself once enough is collected." : "Collecting runs even while the forecast is off."}</div>
        </div><span class="status offline">Collecting</span></div>`);
    } else {
      const l = f.learned || {};
      rows.push(`<div class="row"><div class="grow small">Learned from ${esc(l.days ?? "—")} heating days${typeof l.low === "number" && typeof l.high === "number" ? `, outside from ${numT(l.low)} to ${numT(l.high)} °C` : ""}. The forecast is fetched every hour.</div><span class="${on ? "status online" : "status offline"}">${on ? "Ready" : "Off"}</span></div>`);
    }
    const hours = (f.hours || []).filter((h) => typeof h.t === "number");
    rows.push(hours.length > 1 ? this._fcChart(f, hours, live, wxData)
      : `<div class="row"><div class="grow small">No forecast to show: ${wxData?.source?.entity_id === null ? "there is no weather entity." : "the weather entity gave none yet."}</div></div>`);
    rows.push(this._fcParts(f, ready, on, live, busy, errAt, pend));
    return `<section>${head}<div class="band">${rows.join("")}</div></section>`;
  }

  _fcChart(f, hours, live, wxData) {
    const step = Math.max(600, hours[1].t - hours[0].t);
    const start = hours[0].t, end = hours[hours.length - 1].t + step;
    const out = hours.map((h) => [h.t, typeof h.outside === "number" ? h.outside : null]);
    const H = 150;
    const hy = (v) => H - Math.min(1, Math.max(0, v)) * H * 0.6;
    const nearest = (t) => hours.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    const when = (t) => { const d = new Date(t * 1000); return `${DAYS[d.getDay()]} ${hhmm(d)}`; };
    // Met.no unless the weather entity says otherwise.
    const st = typeof f.source === "string" ? this._hass?.states?.[f.source] : null;
    const src = st ? (/met\.no/i.test(String(st.attributes?.attribution || "")) ? "Met.no" : st.attributes?.friendly_name || f.source)
      : wxData?.source?.met_no === false ? (wxData.source.name || "the forecast") : "Met.no";
    const legend = [{ id: "out", label: "Outside · forecast", swc: "sw", sw: "background:var(--c-floor)" }];
    if (live) legend.push({ id: "heat", label: "Predicted heating · hours per hour, house average", swc: "sw box", sw: "background:var(--c-rad)" });
    return this._ck.html("fc", {
      start, end, min: Math.min(6 * 3600, end - start), cls: "dual", defaultAt: "start", latest: " · now",
      summary: (w) => {
        const seen = hours.filter((h) => h.t >= w.t0 && h.t <= w.t1 && typeof h.outside === "number");
        const cold = seen.length ? seen.reduce((a, b) => (b.outside < a.outside ? b : a)) : null;
        const tm = f.tomorrow;
        return [`Next ${Math.round((end - start) / 3600)} h from ${src}`, cold ? `coldest ${num1(cold.outside)} °C ${when(cold.t)}` : null,
          live && tm && typeof tm.hours_per_room === "number" ? `about ${Math.round(tm.hours_per_room)} h of heating tomorrow` : null].filter(Boolean).join(" · ");
      },
      readout: (t, w) => {
        const h = nearest(t);
        const vals = [];
        if (!w.hidden.has("out")) vals.push({ k: "Outside", v: typeof h.outside === "number" ? `${num1(h.outside)} °C` : "—", swc: "sw", sw: "background:var(--c-floor)" });
        if (live && !w.hidden.has("heat")) vals.push({ k: "Heating", v: typeof h.heat_h === "number" ? `${Math.round(h.heat_h * 60)} min that hour` : "—", swc: "sw box", sw: "background:var(--c-rad)" });
        if (typeof h.wind === "number") vals.push({ k: "Wind", v: `${Math.round(h.wind)} m/s` });
        return { t: h.t, time: when(h.t), vals };
      },
      snaps: (w) => hours.filter((h) => h.t >= w.t0 && h.t < w.t1).map((h) => h.t),
      snapLabel: when,
      axis: (w) => ChartKit.axis(w, { now: start }),
      panels: (w) => {
        const showOut = !w.hidden.has("out"), showBars = live && !w.hidden.has("heat");
        const temps = ChartKit.seen(out, w);
        const lo = Math.min(-10, Math.floor(Math.min(...temps, 0) / 5) * 5), hi = Math.max(10, Math.ceil(Math.max(...temps, 0) / 5) * 5);
        const sc = ChartKit.scale(lo, hi, H, hi - lo > 30 ? 10 : 5);
        const bw = (step / w.span) * 1000;
        const bars = showBars ? hours.filter((h) => typeof h.heat_h === "number" && h.heat_h > 0 && h.t + step > w.t0 && h.t < w.t1).map((h) =>
          `<rect x="${(w.x(h.t) + bw * 0.1).toFixed(1)}" y="${hy(h.heat_h).toFixed(1)}" width="${(bw * 0.8).toFixed(1)}" height="${(H - hy(h.heat_h)).toFixed(1)}" fill="var(--c-rad)" fill-opacity=".55"></rect>`).join("") : "";
        const hTicks = [[1, "1 h"], [0.5, "½ h"], [0, "0"]].map(([v, l]) => ({ v: l, top: `${((hy(v) / H) * 100).toFixed(2)}%` }));
        return `<div class="ck-p" style="height:150px">${ChartKit.ylabs(sc.ticks, RoomThermostatPage._deg)}${showBars ? ChartKit.ylabs(hTicks, String, true) : ""}
          <svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none" aria-hidden="true">${ChartKit.grid(sc.ticks)}
            <line x1="0" x2="1000" y1="${sc.y(0).toFixed(1)}" y2="${sc.y(0).toFixed(1)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"></line>
            ${bars}
            ${showOut ? `<path d="${ChartKit.path(out, w, sc.y)}" fill="none" stroke="var(--c-floor)" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"></path>` : ""}
          </svg></div>`;
      },
      legend,
    });
  }

  /** The forecast's three parts, with what each says, its pill, and Suggest only | Act on its own. */
  _fcParts(f, ready, on, live, busy, errAt, pend) {
    const tz = this._hass?.config?.time_zone;
    // Moments arrive as epoch seconds or ISO text; both read as the house's clock.
    const clock = (x) => { const d = new Date(typeof x === "number" ? x * 1000 : x); return Number.isNaN(d.getTime()) ? "—" : zoned(d, tz).hhmm; };
    const P = f.parts || {};
    const floorOf = Object.fromEntries((this._rooms || []).map((r) => [r.id, this.heatOf(r).floor]));
    const tm = f.tomorrow;
    const partOf = (h) => (h < 6 ? "night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening");
    const cT = tm?.coldest ? tm.coldest.temp ?? tm.coldest.outside : null;
    const coldest = typeof cT === "number" ? (() => { const d = new Date((typeof tm.coldest.t === "number" ? tm.coldest.t * 1000 : tm.coldest.t)); return ` · coldest ${num1(cT)} °C ${Number.isNaN(d.getTime()) ? "" : `${DAYS[d.getDay()]} ${partOf(d.getHours())}`}`; })() : "";
    // What a part cannot do yet, in words.
    const NOTE = { no_forecast: "No forecast from the weather entity yet", not_linked: "Link Boiler so this part can ask it for a flow",
      no_boiler_flow: "Waiting to learn the base flow the boiler sends" };
    const sugs = P.early_start?.suggestions || [];
    const fl = P.boiler_flow?.suggestion || null;
    const parts = [
      { id: "tomorrow", title: "Heating tomorrow", for: "Room Thermostat · it only informs", seg: false, state: P.tomorrow?.state,
        lines: P.tomorrow?.note && NOTE[P.tomorrow.note] ? [NOTE[P.tomorrow.note]] : [tm && typeof tm.hours_per_room === "number" ? `About ${Math.round(tm.hours_per_room)} h per room tomorrow${typeof tm.today_hours === "number" ? ` (today ${Math.round(tm.today_hours)} h)` : ""}${coldest}` : "Waiting for tomorrow's forecast"],
        note: f.yesterday && typeof f.yesterday.predicted === "number" ? `Yesterday: predicted ${number(f.yesterday.predicted)} h, ran ${typeof f.yesterday.actual === "number" ? `${number(f.yesterday.actual)} h` : "—"}` : "",
        info: "Tomorrow's forecast is matched with past days that had a similar outside temperature, wind and cloud. The hours the rooms heated on those days, averaged over rooms, are the prediction. The Yesterday line shows how close the last prediction came. This part only tells you; it changes nothing." },
      { id: "early_start", title: "Start warming earlier on cold mornings", for: "Room Thermostat schedules · floor rooms most", seg: true, state: P.early_start?.state, mode: P.early_start?.mode,
        lines: P.early_start?.note && NOTE[P.early_start.note] ? [NOTE[P.early_start.note]] : sugs.length ? sugs.map((s) => `${s.room}: start the ${clock(s.change_at)} change at ${clock(s.start_at)} (${floorOf[s.room_id] ? "floor warms" : "warms"} ${typeof s.rate === "number" ? number(s.rate) : "—"} °C/h, ${typeof s.outside === "number" ? numT(s.outside) : "—"} °C outside)`) : ["No room needs an earlier start"],
        actNote: sugs.length ? `Acting: the room starts its schedule change that much earlier. Tomorrow ${sugs.map((s) => `${s.room} starts at ${clock(s.start_at)}`).join(", ")}.` : "Acting: a room starts its schedule change earlier when a cold morning needs it.",
        info: "Each room has learned how fast it warms at a given outside temperature. When a cold morning means a room would reach its next target late, the change is started earlier by the time it needs. A heated floor warms slowly, so floor rooms move most. Never more than 3 h early." },
      { id: "boiler_flow", title: "Boiler flow before a cold, windy night", for: "Boiler", seg: true, state: P.boiler_flow?.state, mode: P.boiler_flow?.mode,
        lines: P.boiler_flow?.note && NOTE[P.boiler_flow.note] && !fl ? [NOTE[P.boiler_flow.note]] : [fl ? `Raise the base flow ${plainT(fl.from_flow)} → ${plainT(fl.to_flow)} °C from ${clock(fl.start)} (${typeof fl.coldest === "number" ? numT(fl.coldest) : "—"} °C${typeof fl.wind === "number" ? `, wind ${Math.round(fl.wind)} m/s` : ""})` : "No cold, windy night in the next 12 hours"],
        actNote: fl ? `Acting: Room Thermostat asks the Boiler for ${plainT(fl.to_flow)} °C from ${clock(fl.start)}. Boiler still keeps its own limits.` : "Acting: Room Thermostat asks the Boiler for a higher flow before a cold, windy night. Boiler still keeps its own limits.",
        info: "On a cold, windy night the rooms lose heat faster than the usual flow temperature can replace. From how the rooms coped on similar nights, this works out the base flow that keeps them at target, and from what time. Acting means Room Thermostat asks the Boiler for that flow." },
    ];
    return parts.map((pt) => {
      const mode = pt.id in pend ? pend[pt.id] : pt.mode;
      const acting = live && pt.seg && mode === "act";
      const [pill, cls] = !ready ? ["Collecting", "status offline"] : !on ? ["Off", "status offline"]
        : pt.state === "collecting" ? ["Collecting", "status offline"] : acting || pt.state === "acts" ? ["Acts", "status online"] : ["Suggests", "status waiting"];
      const lines = !ready ? ["Waiting for enough data"] : !on ? ["The forecast is switched off"] : pt.lines;
      const note = live ? (acting ? pt.actNote : pt.note || "") : "";
      const seg = pt.seg ? `<div class="seg" role="group" aria-label="${esc(pt.title)}: suggest or act">${[["suggest", "Suggest only"], ["act", "Act on its own"]].map(([k, label]) => {
        const sel = (k === "act") === (mode === "act");
        return `<button type="button" class="${sel ? "on" : ""}" aria-pressed="${sel}" data-act="hx-fcpart" data-v="${pt.id}:${k}"${!live || busy ? " disabled" : ""}>${label}</button>`;
      }).join("")}</div>` : "";
      return `<div class="row tall fpart"><div class="grow">
          <div class="ilbl">${esc(pt.title)}${this._info(`fc-${pt.id}`, pt.title, pt.info)}</div>
          ${lines.map((l) => `<div class="sub">${esc(l)}</div>`).join("")}${note ? `<div class="sub">${esc(note)}</div>` : ""}
          <div class="small fp-for">For ${esc(pt.for)}</div>
        </div><div class="fp-ctl"><span class="${cls}">${pill}</span>${seg}</div></div>${errAt(pt.id)}`;
    }).join("");
  }

}

/*
 * Home Assistant instantiates `ha-panel-<component_name>` for a panel
 * registered from an integration, so that is the name that has to exist. The
 * bare name is defined too, for the preview and anyone embedding it directly.
 */
customElements.get("ha-panel-room-thermostat-page") || customElements.define("ha-panel-room-thermostat-page", RoomThermostatPage);
customElements.get("room-thermostat-page") || customElements.define("room-thermostat-page", class extends RoomThermostatPage {});
