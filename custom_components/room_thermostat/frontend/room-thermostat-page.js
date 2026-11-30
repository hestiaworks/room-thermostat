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
 *          #house/history · #house/season   (old #history and #house still open)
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
.bp{--canvas:#0E1012;--surface:#171B1F;--raised:#242B33;--wash:#33200F;--ink:#F2F5F7;--muted:#949CA3;--disabled:#4A5158;--line:#2F373E;--accent:#F36D21;--accent-ink:#FF9455;--on-accent:#0E1012;--danger:#D24A3F;--ok:#34C759;--ok-wash:#12301E;--pending:#FF9500;--c-floor:#5B9BEF;--c-rad:#F36D21;--c-ac:#B58CFF;--c-hum:#4FC3C9;--c-base:#3A434C;--danger-wash:#3A1714;
min-height:100%;background:var(--canvas);color:var(--ink);font:400 14px/1.5 Barlow,system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-x:clip}
.bp.light{--canvas:#EFF1EE;--surface:#FFFFFF;--raised:#E4E7E2;--wash:#FFE4D4;--ink:#14171A;--muted:#636A65;--disabled:#A8ADA6;--line:#C7CCC6;--accent-ink:#C9560F;--on-accent:#FFFFFF;--danger:#C0392B;--ok:#147A4D;--ok-wash:#DFF7EB;--c-floor:#2E6FE0;--c-ac:#7A4FD6;--c-hum:#0F8A91;--c-base:#C9CEC8;--danger-wash:#FBE3E0}
.bp *,.bp *::before,.bp *::after{box-sizing:border-box}
.bp{container:page / inline-size}
.bp button,.bp input,.bp select{font-family:Barlow,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.appbar{min-height:calc(56px + env(safe-area-inset-top, 0px));padding:env(safe-area-inset-top, 0px) 32px 0;display:flex;flex-wrap:wrap;align-items:center;gap:12px;border-bottom:1px solid var(--line)}
.mark{width:8px;height:8px;background:var(--accent);flex:none}
.appname{font:700 15px/1 Barlow}
.crumb{display:flex;align-items:center;gap:10px;min-width:0}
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
.hx-dates{flex-wrap:nowrap}
.hx-dates .inp{width:auto;min-width:0}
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
}
`;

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
  extra_sensors: [], stale_minutes: 90, windows: [], window_delay_min: 1, window_pause_cooling: true,
  boost_start: 1, boost_stop: 0.3, floor: false, keep_warm: false, keep_warm_margin: 3, follow: null, towel_rail: false,
};
/** The canvas's explainers (INFO.stale, INFO.window), with this house's numbers and what the room really does. */
const STALE_INFO = ["Silent sensor", "A sensor that has not reported for this long is left out of the room average. If every sensor in the room is silent, the room has no reading: its heating runs 10 min in every hour so nothing can freeze, and the room shows a critical problem."];
const windowInfo = (mins, floorMins) => ["Window pause", `Radiators and the air conditioner pause after a window has been open ${mins === 1 ? "about a minute" : `${plainT(mins)} min`}, so walking through a door does not count.${floorMins == null ? "" : ` Floor loops wait longer (${plainT(floorMins)} min): the floor keeps giving off heat for hours anyway, so closing a loop for a short airing saves almost nothing.`} Everything resumes when the window closes.`];
/** Underfloor heating's own page, where its loops and its floor window delay are changed. */
const UFH_PAGE = "/underfloor-heating#settings";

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
  wxForecast: ["Forecast and suggestions", "Once the house has a full heating season of data, the next 48 hours are predicted from the Met.no forecast and how the house reacted to similar weather before. The suggestions below are examples of what it will say. They stay suggestions until you switch them to automatic."],
};

/** Where an address points. Old addresses (#house, #history) still open the screen they meant. */
const parseRoute = (hash) => {
  const [a, b, c] = String(hash || "").replace(/^#/, "").split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch (_e) { return p; } });
  if (a === "history") return { view: "house", tab: "history" };
  if (a === "house") return { view: "house", tab: ["history", "weather"].includes(b) ? b : "season" };
  if (a === "rooms" && b === "new") return { view: "room", id: "new", tab: "settings" };
  if (a === "rooms" && b) return { view: "room", id: b, tab: ["settings", "history"].includes(c) ? c : "now" };
  return { view: "rooms" };
};
const hashOf = (r) => (r.view === "house" ? `#house/${r.tab}`
  : r.view === "room" ? (r.id === "new" ? "#rooms/new" : `#rooms/${encodeURIComponent(r.id)}/${r.tab}`) : "#rooms");

class RoomThermostatPage extends HTMLElement {
  constructor() {
    super();
    this._root = this.attachShadow({ mode: "open" });
    // Not `hidden` or `title`: those are reflected DOM attributes, and a
    // custom element may not gain an attribute in its constructor. Assigning
    // one throws NotSupportedError and leaves a page that silently never renders.
    this._s = { route: parseRoute(location.hash), houseTab: "season", span: "7d", openDd: null, openInfo: null, pk: null, pkq: "", confirmDelete: false, sug: "pending", sugWhy: false, sugFrom: null, holdFor: {}, schedList: "weekdays" };
    this._hidden = new Set();
    this._rooms = null;
    this._house = null;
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
    this._root.addEventListener("pointerdown", (e) => { if (e.target.closest(".sb")) this._holdStart(e); });
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) this._root.addEventListener(ev, () => this._holdStop());
    this._root.addEventListener("input", (e) => this._input(e));
    this._root.addEventListener("change", (e) => this._input(e));
    this._root.addEventListener("keydown", (e) => this._key(e));
    // Periods are put in time order once the list is left, never under the caret.
    this._root.addEventListener("focusout", (e) => {
      if (!e.target.dataset?.period || e.relatedTarget?.dataset?.period) return;
      if (this._sortSchedule()) this._render();
    });
    this._onHash = () => this._go(parseRoute(location.hash), { write: false });
    // An open list closes on a click anywhere else, as a list does — including
    // outside this page, where the shadow root never hears it.
    this._outside = (e) => {
      if (!this._s.pk && !this._s.openDd && !this._s.openInfo) return;
      if (e.composedPath().includes(this)) return;
      Object.assign(this._s, { pk: null, openDd: null, openInfo: null });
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
      const record = await this._hass.callWS({ type: "room_thermostat/rooms/list" });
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
    Object.assign(this._s, { openDd: null, openInfo: null, pk: null, pkq: "", confirmDelete: false });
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
      this._saved = room ? clone(room) : null;
      this._draft = room ? clone(room) : null;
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
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled || el.dataset.act === "noop") { if (closed) this._render(); return; }
    if (el.tagName === "A") e.preventDefault();
    const act = el.dataset.act;
    const v = el.dataset.v;
    const d = this._draft;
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
      this._hidden = new Set((this._rooms || []).filter((room) => room.id !== v).map((room) => room.id));
      this._go({ view: "house", tab: "history" });
    }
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
    else if (act === "sched-days" && d) this._schedDays(v);
    else if (act === "period-add" && d) this._periodAdd();
    else if (act === "period-drop" && d) {
      const key = this._schedKey(d);
      d.schedule[key] = (d.schedule[key] || []).filter((_p, i) => i !== Number(v));
      this._clearErr("schedule");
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

  _schedDays(v) {
    const s = this._draft.schedule;
    if (v === "every") {
      s.every_day = true;
      this._s.schedList = "weekdays";
    } else {
      // Leaving Every day with nothing for the weekend yet: it starts as a copy, not empty.
      if (s.every_day !== false && !(s.weekend || []).length) s.weekend = clone(s.weekdays || []);
      s.every_day = false;
      this._s.schedList = v === "weekend" ? "weekend" : "weekdays";
    }
    this._clearErr("schedule");
    this._render();
  }

  _periodAdd() {
    const s = this._draft.schedule;
    const key = this._schedKey(this._draft);
    const list = sortPeriods(s[key]);
    const times = list.map((p) => minsOf(p.from)).filter((m) => m !== null);
    const from = times.length ? clockText(Math.min(23 * 60 + 59, Math.max(...times) + 60)) : "06:30";
    s[key] = [...list, { from, temp: this._roomTarget() }];
    this._clearErr("schedule");
    this._render();
  }

  /** Turning the schedule on with nothing in it fills a day: 06:30 at the target, 22:30 a little lower. */
  _schedOn(on) {
    const s = this._draft.schedule;
    s.on = on;
    if (on) {
      const t = this._roomTarget();
      const drop = this.heatOf(this._draft).floor ? 1 : 1.5;
      const day = () => [{ from: "06:30", temp: t }, { from: "22:30", temp: Math.max(5, t - drop) }];
      if (!(s.weekdays || []).length) s.weekdays = day();
      if (!(s.weekend || []).length) s.weekend = day();
    }
    this._clearErr("schedule");
    this._render();
  }

  /** Put the draft's periods in time order; true if anything moved. */
  _sortSchedule() {
    const s = this._draft?.schedule;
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

  _pickHouseMode(mode) {
    const house = this._house || {};
    if ((house.mode || "schedule") === mode) return;
    const patch = { mode };
    if (mode === "away") {
      const until = house.away_until ? new Date(house.away_until) : null;
      patch.away_until = isoLocal(until && until.getTime() > Date.now() ? until : tomorrowAt18());
      patch.away_temperature = Number(house.away_temperature ?? 17);
    }
    this._houseUpdate(patch);
  }

  _hmInput(el, type) {
    const field = el.dataset.hm;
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
    }
    if ("away_temperature" in patch) this._awayT = null;
    this._render();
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
    if (key.startsWith("hx-")) { this._hxDd(key, value); return; }
    if (key.startsWith("mode:")) { this.setMode(key.slice(5), value); return; }
    if (key.startsWith("hold:")) this._s.holdFor = { ...this._s.holdFor, [key.slice(5)]: value };
    if (key === "strategy" && this._draft) this._draft.cooling_strategy = value;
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
    if (el.dataset.hm) { this._hmInput(el, e.type); return; }
    if (el.dataset.hx !== undefined) { this._hxInput(el, e); return; }
    const d = this._draft;
    if (!d) return;
    if (el.dataset.schedOn !== undefined) { this._schedOn(el.checked); return; }
    if (el.dataset.period) {
      const [key, i, part] = el.dataset.period.split(":");
      const p = d.schedule?.[key]?.[Number(i)];
      if (!p) return;
      if (part === "from") p.from = el.value;
      else {
        const n = Number(el.value);
        p.temp = el.value.trim() === "" || !Number.isFinite(n) ? null : Math.round(n * 10) / 10;
      }
      if (this._fieldErr?.field === "schedule") { this._fieldErr = null; this._render(); return; }
      if (e.type === "change") this._render();
      else this._refreshSaveBar();
      return;
    }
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
    return `${state}<button class="btn quiet" id="revert-btn" data-act="revert"${n ? "" : " disabled"}>Revert</button><button class="btn primary" id="save-btn" data-act="save"${off}>${isNew ? "Add room" : "Save"}</button>`;
  }

  _refreshSaveBar() {
    // While typing: patch the count and the buttons only, so the focused field is left alone.
    const st = this._root.getElementById("save-state");
    if (!st || this._fieldErr) return;
    const n = this._dirty();
    st.textContent = n ? `${n} unsaved change${n === 1 ? "" : "s"}` : "No unsaved changes";
    st.className = "save-state" + (n ? " dirty" : "");
    for (const id of ["revert-btn", "save-btn"]) { const b = this._root.getElementById(id); if (b) b.disabled = !n; }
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
    Object.assign(this._s, { pk: null, openDd: null, confirmDelete: false, sug: "pending" });
    this._render();
  }

  async _save() {
    const r = this._s.route;
    // The schedule is checked as the server checks it, in time order, and refused at the period.
    const sched = r.view === "room" && this._draft?.schedule;
    if (sched) this._sortSchedule();
    const sp = sched ? schedProblem(sched) : null;
    const bad = this._checkLimits() || (sp && { field: "schedule", ...sp });
    if (bad) {
      if (sp && bad.field === "schedule" && sp.list && sched.every_day === false) this._s.schedList = sp.list;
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
        this._saved = clone(room);
        this._draft = clone(room);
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
    const s = draft.schedule || clone(SCHED_EMPTY);
    draft.schedule = {
      on: s.on === true, every_day: s.every_day !== false,
      weekdays: sortPeriods(s.weekdays).map((p) => ({ from: p.from, temp: Number(p.temp) })),
      weekend: sortPeriods(s.weekend).map((p) => ({ from: p.from, temp: Number(p.temp) })),
    };
    delete draft.id;
    return draft;
  }

  async _delete() {
    const r = this._s.route;
    this._busy = true;
    try {
      await this._hass.callWS({ type: "room_thermostat/rooms/delete", room_id: r.id });
      this._rooms = this._rooms.filter((room) => room.id !== r.id);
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
    const states = Object.values(this._hass?.states || {}).filter((st) => this._fits(st, kind))
      .map((st) => ({ id: st.entity_id, name: st.attributes?.friendly_name || st.entity_id }))
      .filter((o) => !q || (o.name + " " + o.id).toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60);
    const clear = clearable && current ? `<button type="button" data-act="pk-clear" data-v="${esc(field)}"><b>${esc(none)}</b></button>` : "";
    return `<div class="picker" data-picker="${esc(field)}"><input class="inp" type="search" data-pk-search value="${esc(this._s.pkq || "")}" placeholder="Search entities…" autocomplete="off" aria-label="Search entities">
      <div class="pk-results">${clear}${states.length ? states.map((o) => `<button type="button" class="${o.id === current ? "on" : ""}" data-act="pk-pick" data-v="${esc(field)}|${esc(o.id)}"><b>${esc(o.name)}</b><small>${esc(o.id)}</small></button>`).join("")
        : `<div class="small" style="padding:10px 12px">Nothing of that kind${q ? " matches" : " in this house"}.</div>`}</div></div>`;
  }

  _pickBtn(key, field, current, label = null) {
    return `<button type="button" class="btn sm" data-act="pk-open" data-v="${esc(key)}" data-field="${esc(field)}" aria-expanded="${this._s.pk === key}">${esc(label || (current ? "Change" : "Choose"))}</button>`;
  }

  // ---- render -----------------------------------------------------------------------------------

  _render() {
    this._syncSubs();
    const r = this._s.route;
    const body = !this._rooms
      ? `<main>${this._error ? "" : `<div class="empty">Reading the rooms…</div>`}</main>`
      : r.view === "house" ? (r.tab === "history" ? this.historyTab() : r.tab === "weather" ? this.weatherTab() : this.seasonTab())
        : r.view === "room" ? (r.tab === "settings" ? this.roomSettings() : r.tab === "history" ? this.roomHistory() : this.roomNow()) : this.roomsTab();
    const html = `<style>${STYLES}</style><div class="bp${this.classList.contains("light") ? " light" : ""}">${this._appbar()}${this._tabs()}${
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
  }

  _appbar() {
    const r = this._s.route;
    const save = (r.view === "room" && r.tab === "settings" && this._draft) || (r.view === "house" && r.tab === "season" && this._draft);
    const right = save ? this._saveBar() : r.view === "rooms" && this._rooms ? `<button class="btn sm" data-act="add-room">Add room</button>` : "";
    const name = r.view === "room" ? (r.id === "new" ? "New room" : this._room(r.id)?.name || "Room") : "";
    const left = r.view === "room"
      ? `<div class="crumb"><a href="#rooms" data-act="go" data-v="#rooms">Rooms</a><span class="sep">/</span><span class="appname">${esc(name)}</span></div>`
      : `<div class="appname">Room Thermostat</div>`;
    return `<div class="appbar"><span class="mark"></span>${left}<span class="small hide-sm">${esc(this.seasonWord())}</span><span class="spacer"></span>${right}</div>`;
  }

  _tabs() {
    const r = this._s.route;
    const tabs = r.view === "room"
      ? (r.id === "new" ? [["settings", "Settings"]] : [["now", "Now"], ["history", "History"], ["settings", "Settings"]]).map(([k, label]) =>
        [label, k === r.tab, `#rooms/${encodeURIComponent(r.id)}/${k}`])
      : [["Rooms", r.view === "rooms", "#rooms"], ["House", r.view === "house", `#house/${this._s.houseTab}`]];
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
    const loops = ufhLoops.filter((l) => floorIds.includes(l.relay) || (l.rooms || []).some((m) => m.id === room.id));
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
    return { floor, rads, ac, rail, win };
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
      const area = live.entityId ? this.areaOf(live.entityId) : "";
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

  _houseModeSection(house, hmode, heldCount = 0) {
    const T = Number(this._awayT ?? house.away_temperature ?? 17);
    const until = house.away_until ? new Date(house.away_until) : null;
    // The canvas's words once a room has a schedule; 0.20's while none does.
    const anySchedule = (this._rooms || []).some((room) => this._schedOf(room, this.liveOf(room)).on);
    const sub = hmode === "away" ? `Away until ${until ? `${dayLabel(until)} · ${hhmm(until)}` : "you change it"} · every room at ${plainT(T)} °C`
      : hmode === "off" ? "Heating is off in every room. Frost protection still applies."
        : anySchedule ? "Each room follows its own schedule." : "Each room keeps its own target.";
    const err = (f) => (this._hmErr?.field === f ? this._hmErr.msg : "");
    const seg = `<div class="seg" role="group" aria-label="House mode">${[["schedule", "Schedule"], ["away", "Away"], ["off", "Off"]].map(([k, label]) =>
      `<button type="button" class="${hmode === k ? "on" : ""}" aria-pressed="${hmode === k}" data-act="hm" data-v="${k}">${label}</button>`).join("")}</div>`;
    const tInput = `<input class="inp num n" type="number" inputmode="decimal" step="0.5" min="5" max="25" data-hm="away_temperature" value="${T.toFixed(1)}" aria-label="Away temperature">`;
    const away = hmode === "away" ? `<div class="row tall"><div class="hmf">
        <div class="inpu"><span class="small">Until</span><input class="inp${err("away_until") ? " err" : ""}" type="datetime-local" data-hm="away_until" value="${until ? inputLocal(until) : ""}" aria-label="Away until">${ferrHtml(err("away_until"))}</div>
        <div class="inpu"><span class="small">Every room at</span>${stepperHtml(tInput, { min: 5, max: 25, value: T, err: err("away_temperature") })}<span class="small">°C</span>${ferrHtml(err("away_temperature"))}</div>
        <span class="small">Frost protection still applies. ${anySchedule ? "The schedule resumes on its own at the end." : "Each room goes back to its own target at the end."}</span>
      </div></div>` : "";
    const modeErr = err("mode") ? `<div class="row">${ferrHtml(err("mode"))}</div>` : "";
    const held = heldCount ? `<div class="row"><div class="grow small">${heldCount === 1 ? "1 room changed by hand" : `${heldCount} rooms changed by hand`}</div><button type="button" class="btn sm" data-act="end-hold-all">Back to schedule</button></div>` : "";
    return `<section><div class="sl">House mode</div><div class="band hm">
      <div class="row tall"><div class="grow"><div>All rooms</div><div class="sub">${esc(sub)}</div></div>${seg}</div>${modeErr}${away}${held}</div></section>`;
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
      ${this._todaySchedule(sc)}
    </div>`);

    sections.push(`<div class="split">${this._ufhRoom(room, heat)}${this._boilerRoom(room, live)}</div>`);

    sections.push(`<section><div class="sl">Diagnostics <span class="est">· each is also a problem sensor in Home Assistant</span></div><div class="band">${problems.length
      ? problems.map((p) => this._problemRow(p)).join("")
      : `<div class="row tall"><div class="grow"><div>No problems</div><div class="sub">Sensors, windows and humidity are checked every minute.</div></div></div>`}</div></section>`);
    return `<main>${sections.join("")}</main>`;
  }

  /** Today's list on the day bar, the next change, and which list today is. */
  _todaySchedule(sc) {
    const head = `<div class="sl">Today's schedule</div>`;
    if (!sc.on) return `<section>${head}<div class="band"><div class="row tall"><div class="grow"><div>No schedule</div><div class="sub">The room keeps its target until you change it.</div></div></div></div></section>`;
    const rec = sc.rec;
    const z = zoned(new Date(), this._hass?.config?.time_zone);
    const keyOf = (day) => (rec.every_day !== false || (day >= 1 && day <= 5) ? "weekdays" : "weekend");
    const before = sortPeriods(rec[keyOf((z.day + 6) % 7)]).filter((p) => minsOf(p.from) !== null);
    const carry = before.length ? Number(before[before.length - 1].temp) : null;
    const which = rec.every_day !== false ? "Every day" : keyOf(z.day) === "weekdays" ? "Mon–Fri" : "Sat–Sun";
    return `<section>${head}<div class="band">
      <div style="padding:16px 20px 10px">${schedBarHtml(rec[keyOf(z.day)], carry)}</div>
      <div class="row"><div class="grow small">Next change</div><div class="val">${sc.next ? `Next: ${esc(this._nextText(sc.next))}` : "—"}</div></div>
      <div class="row"><div class="grow small">Schedule</div><div class="val">${which}</div></div>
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
    return `<section>${head}<div class="band">${rows.join("")}</div></section>`;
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

    const controls = new Set(d.visible_controls || []);
    sections.push(`<section><div class="sl">Room</div><div class="band"><div class="form">
      <div class="field"><span class="fl">Name</span><input class="inp${this._fieldErrFor("name") ? " err" : ""}" type="text" data-field="name" value="${esc(d.name || "")}" aria-label="Room name" placeholder="Bedroom">${err("name")}<span class="hint">What this room is called, here and in Home Assistant.</span></div>
      <div class="field"><span class="fl">Air conditioner controls to show</span><div class="chips">${CONTROLS.map(([k, label]) =>
        `<button type="button" class="chip${controls.has(k) ? "" : " off"}" data-act="control" data-v="${k}" aria-pressed="${controls.has(k)}"${hasAc ? "" : " disabled"}>${label}</button>`).join("")}</div>
        <span class="hint">${hasAc ? "Hide anything the unit reports but you never use." : "Set an air conditioner below to choose its controls."}</span></div>
    </div></div></section>`);

    sections.push(this._sensorsSection(d, isNew));
    sections.push(this._windowsSection(d));
    sections.push(this._sourcesSection(d, hasAc));

    // The air conditioner beside other heat is a boost; on its own it is the heater.
    const otherHeat = (d.heaters || []).length > 0 || d.floor === true;
    const acHint = !hasAc ? "Needs an air conditioner above."
      : otherHeat ? "The floor or radiators stay the main heat. The air conditioner only boosts when the room is clearly below target."
        : "This room has nothing else to heat it, so the air conditioner is its heater.";
    const acSection = `<section><div class="sl">Heat with the air conditioner</div><div class="band">
      <div class="row tall"><div class="grow"><div>Use the air conditioner for heat</div><div class="sub">${acHint}</div></div>${this._check("allow_ac_heat", d.allow_ac_heat === true, "On", { disabled: !hasAc })}</div>
      <div class="form${hasAc && otherHeat && d.allow_ac_heat === true ? "" : " dim"}">
        <div class="field"><span class="fl">Boost starts</span>${this._num("boost_start", d.boost_start ?? 1, { step: 0.1, min: 0.2, max: 3, unit: "°C below target", aria: "Boost starts below target" })}</div>
        <div class="field"><span class="fl">Boost stops</span>${this._num("boost_stop", d.boost_stop ?? 0.3, { step: 0.1, min: 0, max: 2, unit: "°C below target", aria: "Boost stops below target" })}<span class="hint">Stops before the target so the floor finishes the job without overshooting.</span></div>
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
    sections.push(this._scheduleSection(d));
    sections.push(`<div class="split">${heating}${cooling}</div>`);

    if (!isNew) {
      sections.push(`<section><div class="band">${this._s.confirmDelete
        ? `<div class="confirm" role="alertdialog"><div class="grow"><b>Remove ${esc(d.name || "this room")}?</b><div class="small">Its thermostat, its sensors and its device go with it. The heaters and the air conditioner stay, in their last state.</div></div><button class="btn sm quiet" data-act="delete-cancel">Cancel</button><button class="btn sm danger" data-act="delete"${this._busy ? " disabled" : ""}>Remove room</button></div>`
        : `<div class="danger-zone"><div class="grow small" style="flex:1">Removing the room stops controlling its devices. They keep their last state.</div><button class="btn dangerq" data-act="delete-ask">Remove room</button></div>`}</div></section>`);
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
    const isLive = known ? known.live === true && ok : ok && (silentFor == null || silentFor < Number(d.stale_minutes ?? 90) * 60);
    const value = ok ? `${number(st.state)} °C${!isLive && silentFor != null ? ` · ${durText(Math.round(silentFor / 60))} ago` : ""}` : "no reading";
    return `<div class="row"><span class="id grow" title="${esc(id)}">${esc(id)}</span><span class="val">${esc(value)}</span><span class="status ${isLive ? "online" : "waiting"}">${isLive ? "Live" : "Silent"}</span><button type="button" class="btn sm quiet" data-act="sensor-drop" data-v="${esc(id)}" aria-label="Remove ${esc(id)}">Remove</button></div>`;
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
    const stale = ids.length ? `<div class="row"><div class="grow small ilbl">A sensor silent for longer than this drops out of the average${this._info("stale", STALE_INFO[0], STALE_INFO[1])}</div>${
      this._num("stale_minutes", d.stale_minutes ?? 90, { step: 5, min: 10, max: 720, unit: "min", aria: "Sensor silent after" })}</div>` : "";
    return `<section><div class="sl">Sensors <span class="est">— the room is controlled against their average</span></div><div class="band">
      ${rows}${follow}${stale}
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
      const loops = (ufh?.loops || []).filter((l) => (l.rooms || []).some((m) => m.id === d.id));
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
  _scheduleSection(d) {
    const s = d.schedule;
    const every = s.every_day !== false;
    const key = this._schedKey(d);
    const list = s[key] || [];
    const fe = this._fieldErr?.field === "schedule" ? this._fieldErr : null;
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
    return `<section><div class="sl">Schedule</div><div class="band">
      <div class="row">${seg}<span class="spacer"></span><label class="check"><input type="checkbox" data-sched-on${s.on ? " checked" : ""}>Schedule on</label></div>
      ${bar}${setback}
      <div class="period lbl"><span>From</span><span>Target</span><span></span><span></span></div>
      ${rows || `<div class="row"><div class="grow small">No periods yet.</div></div>`}${err}
      <div class="row"><button type="button" class="btn sm" data-act="period-add">Add period</button></div>
    </div></section>`;
  }

  // ---- House · Season -----------------------------------------------------------------------------

  _houseToolbar(right = "") {
    const tab = this._s.route.tab;
    return `<div class="toolbar"><div class="seg" role="group" aria-label="House view">${[["history", "History"], ["season", "Season"], ["weather", "Weather"]].map(([k, label]) =>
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

  // ---- History and weather (0.22): House · History, Room · History, House · Weather ---------------

  /** What the history screens are showing, kept apart from the rest of the page's state. */
  _hv() {
    if (!this._hx) {
      const to = new Date();
      const from = new Date(to.getTime() - 6 * 86400000);
      const day = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
      this._hx = { span: "7d", compare: true, cmp: "previous", from: day(from), to: day(to), rspan: "24h", wspan: "30d", wxHidden: {}, wxCross: null };
    }
    return this._hx;
  }

  /** A custom range as timestamps: from the start of the first day to the end of the last.
   * The end is the last day's midnight even when that is still to come — the server stops at now.
   * Stopping at Date.now() here made the question different at every render, so its answer,
   * filed under the question it was asked with, was never the one the screen looked for. */
  _customRange() {
    const v = this._hv();
    const a = new Date(`${v.from}T00:00`);
    const b = new Date(`${v.to}T00:00`);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
    b.setDate(b.getDate() + 1);
    return b > a ? { start: a.getTime() / 1000, end: b.getTime() / 1000 } : null;
  }

  /** The question House · History asks, or null when the custom days make no sense. */
  _hhMsg() {
    const v = this._hv();
    const msg = { type: "room_thermostat/house_history", span: v.span };
    if (v.span === "custom") {
      const range = this._customRange();
      if (!range) return null;
      Object.assign(msg, range);
    }
    if (v.compare) msg.compare = v.cmp;
    return msg;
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
      if (!had || had.error) box.answers.set(key, { key, error: errText(err) });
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
    const span = this._hv().rspan;
    this._ask("room", `${roomId}|${span}`, { type: "room_thermostat/room_history", room_id: roomId, span });
  }

  _loadWeather() {
    const span = this._hv().wspan;
    this._ask("weather", span, { type: "room_thermostat/weather", span });
  }

  _hxClick(act, v) {
    const s = this._hv();
    if (act === "hx-span") { s.span = v; this._loadHouseHistory(); }
    else if (act === "hx-room") { this._hidden.has(v) ? this._hidden.delete(v) : this._hidden.add(v); }
    else if (act === "hx-rspan") { s.rspan = v; this._loadRoomHistory(this._s.route.id); }
    else if (act === "hx-wspan") { s.wspan = v; s.wxCross = null; this._s.openInfo = null; this._loadWeather(); }
    else if (act === "hx-wxs") { s.wxHidden = { ...s.wxHidden, [v]: !s.wxHidden[v] }; }
    else if (act === "hx-day") { s.wxCross = Number(v); this._s.openInfo = null; }
    this._render();
  }

  _hxDd(key, value) {
    if (key === "hx-cmp") { this._hv().cmp = value; this._loadHouseHistory(); }
    this._render();
  }

  _hxInput(el, e) {
    const s = this._hv();
    if (el.dataset.hx === "compare") { s.compare = el.checked; this._loadHouseHistory(); this._render(); return; }
    if (e.type !== "change") return;
    if (el.dataset.hx === "from" || el.dataset.hx === "to") { s[el.dataset.hx] = el.value; this._loadHouseHistory(); this._render(); }
  }

  /** Where a moment sits across a window, 0–1. */
  static _at(t, start, end) {
    return Math.max(0, Math.min(1, (t - start) / Math.max(1, end - start)));
  }

  /** A series as path data, broken where nothing was recorded. */
  static _path(points, y, width = 1000) {
    const n = points.length;
    const parts = [];
    let open = false;
    points.forEach((value, i) => {
      if (value === null || value === undefined) { open = false; return; }
      parts.push(`${open ? "L" : "M"}${((i / Math.max(1, n - 1)) * width).toFixed(1)} ${y(value).toFixed(1)}`);
      open = true;
    });
    return parts.join(" ");
  }

  /** Time labels at real clock boundaries: 3-hourly over a day, daily over a week, weekly beyond. */
  _timeAxis(start, end) {
    const span = end - start;
    const out = [];
    const place = (t, label) => {
      const f = RoomThermostatPage._at(t, start, end);
      // A label hard against either end would sit on its neighbour; it is left out.
      if (f < 0.04 || f > 0.96) return;
      const edge = "";
      out.push(`<span style="left:${(f * 100).toFixed(2)}%${edge}">${esc(label)}</span>`);
    };
    const d = new Date(start * 1000);
    if (span <= 2 * 86400) {
      const step = span <= 86400 ? 3 : 6;
      d.setMinutes(0, 0, 0);
      d.setHours(Math.ceil(d.getHours() / step) * step);
      for (; d.getTime() / 1000 <= end; d.setHours(d.getHours() + step)) place(d.getTime() / 1000, hhmm(d));
    } else if (span <= 10 * 86400) {
      d.setHours(12, 0, 0, 0);
      for (; d.getTime() / 1000 <= end; d.setDate(d.getDate() + 1)) {
        if (d.getTime() / 1000 >= start) place(d.getTime() / 1000, `${DAYS[d.getDay()]} ${d.getDate()}`);
      }
    } else {
      const every = span <= 45 * 86400 ? 7 : 14;
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() + 1);
      for (; d.getTime() / 1000 <= end; d.setDate(d.getDate() + every)) place(d.getTime() / 1000, `${d.getDate()} ${MONTHS[d.getMonth()]}`);
    }
    return `<div class="xax abs">${out.join("")}</div>`;
  }

  /** "16 Nov", "10–16 Nov", "28 Oct – 3 Nov" */
  static _period(start, end) {
    const a = new Date(start * 1000);
    const b = new Date((end - 1) * 1000);
    if (sameDay(a, b) || end - start <= 86400) return end - start <= 86400 && !sameDay(a, b) ? `${dayLabel(a)} ${hhmm(a)} – ${dayLabel(b)} ${hhmm(b)}` : dayLabel(b);
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}`;
    return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}${a.getFullYear() !== b.getFullYear() ? ` ${b.getFullYear()}` : ""}`;
  }

  /** Temperature ticks for a chart of `height`: even degrees, at least the canvas's 16–26. */
  static _tempScale(values, height, floor = 16, ceil = 26) {
    const seen = values.filter((x) => typeof x === "number");
    let lo = Math.min(floor, ...seen.map((x) => Math.floor(x / 2) * 2));
    let hi = Math.max(ceil, ...seen.map((x) => Math.ceil(x / 2) * 2));
    if (hi - lo > 20) { lo = Math.floor(lo / 4) * 4; hi = Math.ceil(hi / 4) * 4; }
    const step = hi - lo > 12 ? 4 : 2;
    const y = (v) => height - ((v - lo) / (hi - lo)) * height;
    const ticks = [];
    for (let v = hi; v >= lo; v -= step) ticks.push({ v, y: y(v), top: `${((y(v) / height) * 100).toFixed(2)}%` });
    return { y, ticks };
  }

  /** The outside strip's scale: at least −6 to 14, ticks at 12 and 0 as the canvas has them. */
  static _outScale(values, height) {
    const seen = values.filter((x) => typeof x === "number");
    const lo = Math.min(-6, ...seen.map((x) => Math.floor(x / 6) * 6));
    const hi = Math.max(14, ...seen.map((x) => Math.ceil(x / 6) * 6 + 2));
    const y = (v) => height - ((v - lo) / (hi - lo)) * height;
    const top = Math.floor((hi - 2) / 12) * 12 || 12;
    const ticks = [...new Set([top, 0, lo < -12 ? Math.ceil(lo / 12) * 12 : null])].filter((v) => v !== null && v > lo && v < hi)
      .map((v) => ({ v, top: `${((y(v) / height) * 100).toFixed(2)}%` }));
    return { y, ticks };
  }

  _ylabs(ticks, unit = "°", right = false) {
    return ticks.map((t) => `<div class="ylab${right ? " r" : ""}" style="top:${t.top}">${t.v < 0 ? "−" : ""}${Math.abs(t.v)}${unit}</div>`).join("");
  }

  // ---- House · History ----------------------------------------------------------------------------

  _historyToolbar() {
    const v = this._hv();
    const ranges = `<div class="seg" role="group" aria-label="Range">${[["24h", "24 h"], ["7d", "7 d"], ["30d", "30 d"], ["custom", "Custom"]].map(([k, label]) =>
      `<button class="${v.span === k ? "on" : ""}" aria-pressed="${v.span === k}" data-act="hx-span" data-v="${k}">${label}</button>`).join("")}</div>`;
    const custom = v.span === "custom"
      ? `<span class="inpu hx-dates"><input class="inp" type="date" data-hx="from" value="${esc(v.from)}" aria-label="First day"><span class="small">to</span><input class="inp" type="date" data-hx="to" value="${esc(v.to)}" aria-label="Last day"></span>` : "";
    const check = `<label class="check"><input type="checkbox" data-hx="compare"${v.compare ? " checked" : ""}>Compare with</label>`;
    const dd = this._dd("hx-cmp", this._compareOptions(), v.cmp, { aria: "Comparison period", right: true, disabled: !v.compare });
    return this._houseToolbar(`${ranges}${custom}${check}${dd}`);
  }

  _compareOptions() {
    const v = this._hv();
    const word = { "24h": ["Previous 24 h", "Same day last year"], "7d": ["Previous 7 days", "Same week last year"], "30d": ["Previous 30 days", "Same 30 days last year"], custom: ["The days before", "Same days last year"] }[v.span];
    const msg = this._hhMsg();
    const data = msg ? this._answer("house", JSON.stringify(msg))?.data : null;
    if (!data) return [["previous", word[0]], ["last_year", word[1]]];
    const len = data.end - data.start;
    return [["previous", `${word[0]} · ${RoomThermostatPage._period(data.start - len, data.start)}`],
      ["last_year", `${word[1]} · ${RoomThermostatPage._period(data.start - 364 * 86400, data.end - 364 * 86400)}`]];
  }

  historyTab() {
    const toolbar = this._historyToolbar();
    const msg = this._hhMsg();
    if (!msg) return `<main>${toolbar}<div class="band"><div class="empty">Pick a first day on or before the last day.</div></div></main>`;
    const hh = this._answer("house", JSON.stringify(msg));
    if (!hh) return `<main>${toolbar}<div class="empty">Reading the history…</div></main>`;
    if (hh.error) return `<main>${toolbar}<div class="band"><div class="empty">${esc(hh.error)}</div></div></main>`;
    const data = hh.data;
    const period = RoomThermostatPage._period(data.start, data.end);
    const colourOf = (i) => HX_COLOURS[i % HX_COLOURS.length];
    const rooms = data.rooms.map((room, i) => ({ ...room, colour: colourOf(i), off: this._hidden.has(room.id) }));
    const shown = rooms.filter((room) => !room.off);
    const temp = RoomThermostatPage._tempScale(shown.flatMap((room) => room.points), 200);
    const out = RoomThermostatPage._outScale(data.outdoor, 60);
    const anyReading = rooms.some((room) => room.points.some((p) => p !== null));
    const chart = `<section><div class="sl">All rooms · ${esc(period)}<span class="est">click a room to hide it</span></div>
      <div class="band"><div class="chart">
        <div class="plot" style="height:240px">${this._ylabs(temp.ticks)}
          <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
            ${temp.ticks.map((t) => `<line x1="0" x2="1000" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>`).join("")}
            ${shown.map((room) => `<path d="${RoomThermostatPage._path(room.points, temp.y)}" fill="none" stroke="${room.colour}" stroke-width="1.75" vector-effect="non-scaling-stroke"></path>`).join("")}
          </svg>${anyReading ? "" : `<div class="plot-empty small">Nothing recorded over this range yet.</div>`}</div>
        <div class="sl" style="margin:14px 0 6px 34px">Outside</div>
        <div class="plot" style="height:60px">${this._ylabs(out.ticks)}
          <svg viewBox="0 0 1000 60" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" x2="1000" y1="${out.y(0).toFixed(1)}" y2="${out.y(0).toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>
            <path d="${RoomThermostatPage._path(data.outdoor, out.y)}" fill="none" stroke="var(--muted)" stroke-width="1.5" vector-effect="non-scaling-stroke"></path>
          </svg>${data.outdoor.some((p) => p !== null) ? "" : `<div class="plot-empty small">${this._house?.outdoor_sensor ? "Nothing recorded outside over this range." : "No outdoor sensor: choose one on Season."}</div>`}</div>
        ${this._timeAxis(data.start, data.end)}
      </div>
      <div class="legend">${rooms.map((room) =>
        `<button type="button" class="chip${room.off ? " off" : ""}" style="${room.off ? "color:var(--muted);opacity:.7" : ""}" data-act="hx-room" data-v="${esc(room.id)}" aria-pressed="${!room.off}"><i style="background:${room.off ? "var(--disabled)" : room.colour}"></i>${esc(room.name)}</button>`).join("")}</div></div></section>`;
    return `<main>${toolbar}${chart}${this._perRoom(data, rooms, period)}</main>`;
  }

  _perRoom(data, rooms, period) {
    const v = this._hv();
    const cmp = v.compare && data.compare ? data.compare : null;
    const t = (x) => (typeof x === "number" ? `${number(x)} °C` : "—");
    const k = (x) => (typeof x === "number" ? `${number(x)} K` : "—");
    const h = (x) => (typeof x === "number" ? `${Math.round(x)} h` : "—");
    const below = (r) => (!r || typeof r.below !== "number" ? "—" : r.below < 0.5 ? "—" : `${Math.round(r.below)} h · ${Math.round(r.below_kh || 0)} Kh`);
    const was = (text) => (cmp ? `<span class="small was">${esc(text)}</span>` : "");
    const rows = rooms.map((room) => ({ room, r: data.table.rooms[room.id], c: cmp?.rooms?.[room.id] }))
      .filter(({ r }) => r && (typeof r.cold === "number" || typeof r.ran === "number"));
    const label = cmp ? (this._compareOptions().find(([key]) => key === v.cmp)?.[1] || "") : "";
    const partial = [data.table, cmp].filter(Boolean).find((tb) => tb.source === "days" && Object.values(tb.rooms).some((r) => r.days && r.known < r.days));
    const partialNote = partial ? (() => {
      const r = Object.values(partial.rooms).find((x) => x.days && x.known < x.days);
      return ` Below target is known for ${r.known} of ${r.days} days${partial === cmp ? " in the comparison" : ""}: before Room Thermostat kept its own daily summary, only temperatures and heating hours were recorded for the long term, not targets.`;
    })() : "";
    return `<section><div class="sl">Per room · ${esc(period)}${cmp ? `<span class="est">small figures: ${esc(label.replace(/^[^·]*· /, ""))}, ${esc(label.split(" · ")[0].toLowerCase())}</span>` : ""}</div>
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
    if (!room) return `<main>${this._missing()}</main>`;
    const v = this._hv();
    const rh = this._answer("room", `${room.id}|${v.rspan}`);
    const period = rh?.data ? RoomThermostatPage._period(rh.data.start, rh.data.end) : "";
    const toolbar = `<div class="toolbar"><div class="seg" role="group" aria-label="Range">${[["24h", "24 h"], ["7d", "7 d"], ["30d", "30 d"]].map(([k, label]) =>
      `<button class="${v.rspan === k ? "on" : ""}" aria-pressed="${v.rspan === k}" data-act="hx-rspan" data-v="${k}">${label}</button>`).join("")}</div><span class="spacer"></span><span class="small">${esc(period)}</span></div>`;
    if (!rh) return `<main>${toolbar}<div class="empty">Reading the history…</div></main>`;
    if (rh.error) return `<main>${toolbar}<div class="band"><div class="empty">${esc(rh.error)}</div></div></main>`;
    const d = rh.data;
    return `<main>${toolbar}${this._roomKpis(room, d)}${this._roomRates(room, d)}${this._roomChart(room, d)}${this._roomOutside(d)}</main>`;
  }

  _whenText(ts, d) {
    if (typeof ts !== "number") return "";
    const at = new Date(ts * 1000);
    return d.end - d.start <= 86400 ? `at ${hhmm(at)}` : `${DAYS[at.getDay()]} ${at.getDate()} at ${hhmm(at)}`;
  }

  _roomKpis(room, d) {
    const f = d.figures || {};
    const kinds = [...new Set((d.lanes || []).filter((l) => l.kind !== "ac").map((l) => (l.kind === "floor" ? "Floor" : "Radiators")))];
    const fromDays = f.source === "days" ? `over ${f.days} days` : "";
    const cell = (label, value, unit, sub) => `<div class="cell"><span class="lbl">${label}</span><span class="read">${value}${value === "—" ? "" : `<span class="unit">${unit}</span>`}</span><span class="small">${esc(sub)}</span></div>`;
    return `<section><div class="grid g4">
      ${cell("Coldest", number(f.cold), "°C", this._whenText(f.cold_at, d) || fromDays)}
      ${cell("Warmest", number(f.warm), "°C", this._whenText(f.warm_at, d) || fromDays)}
      ${cell("Heating ran", typeof f.ran === "number" ? String(Math.round(f.ran)) : "—", "h", kinds.join(" and ") || "no heater")}
      ${cell("AC boost ran", room.allow_ac_heat && typeof d.ac_ran === "number" ? number(d.ac_ran) : "—", "h", room.allow_ac_heat ? "the air conditioner heating" : "not used for heat")}
    </div></section>`;
  }

  _roomRates(room, d) {
    const r = d.rates || {};
    const sign = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(/0$/, "")}`;
    const kinds = [...new Set((d.lanes || []).filter((l) => l.kind !== "ac").map((l) => (l.kind === "floor" ? "the floor" : "the radiators")))];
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

  _roomChart(room, d) {
    const temp = RoomThermostatPage._tempScale([...d.temp, ...d.target], 200);
    const hasHum = Array.isArray(d.humidity);
    const hy = (h) => 200 - ((h - 20) / 60) * 200;
    const at = (t) => RoomThermostatPage._at(t, d.start, d.end) * 1000;
    const hum = hasHum ? RoomThermostatPage._path(d.humidity.map((h) => (typeof h === "number" ? Math.max(20, Math.min(80, h)) : h)), hy) : "";
    const laneColour = (kind) => (kind === "floor" ? FLOOR : kind === "ac" ? AC : RAD);
    // Forty-eight blocks whatever the range, as the canvas draws them: filled where it ran.
    const cells = (spans, dot) => Array.from({ length: 48 }, (_, b) => {
      const a = d.start + ((d.end - d.start) * b) / 48;
      const z = d.start + ((d.end - d.start) * (b + 1)) / 48;
      return `<div${spans.some(([x, y]) => x < z && y > a) ? ` style="${dot}"` : ""}></div>`;
    }).join("");
    const lanes = (d.lanes || []).map((l) => {
      const short = l.kind === "floor" ? "FLR" : l.kind === "ac" ? "AC" : "RAD";
      const name = l.kind === "floor" ? "Floor" : l.kind === "ac" ? "AC boost" : "Radiators";
      return { short, name, dot: laneColour(l.kind), html: cells(l.spans, laneColour(l.kind)) };
    });
    const humTicks = [80, 60, 40, 20].map((v) => ({ v, top: `${(((80 - v) / 60) * 100).toFixed(2)}%` }));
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
    const nothing = !d.temp.some((x) => x !== null);
    return `<section><div class="sl"><span class="ilbl">Temperature, humidity and heating${hasHum ? this._info("humBand", HX_INFO.humBand[0], HX_INFO.humBand[1]) : ""}</span></div>
      <div class="band"><div class="chart">
        <div class="plot dual">${this._ylabs(temp.ticks)}${hasHum ? this._ylabs(humTicks, "%", true) : ""}
          <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
            ${(d.heating || []).map(([a, b]) => `<rect x="${at(a).toFixed(1)}" y="0" width="${Math.max(1, at(b) - at(a)).toFixed(1)}" height="200" fill="var(--heat-band)"></rect>`).join("")}
            ${hasHum ? `<rect x="0" y="${hy(60).toFixed(1)}" width="1000" height="${(hy(40) - hy(60)).toFixed(1)}" fill="var(--hum-band)"></rect>` : ""}
            ${temp.ticks.map((t) => `<line x1="0" x2="1000" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>`).join("")}
            ${hasHum ? `<path d="${hum}" fill="none" stroke="var(--c-hum)" stroke-width="1.5" vector-effect="non-scaling-stroke"></path>` : ""}
            <path d="${RoomThermostatPage._path(d.target, temp.y)}" fill="none" stroke="var(--c-set)" stroke-width="1.5" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"></path>
            <path d="${RoomThermostatPage._path(d.temp, temp.y)}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"></path>
          </svg>${nothing ? `<div class="plot-empty small">Nothing recorded over this range yet.</div>` : ""}</div>
        ${lanes.length ? `<div class="lanes dual">${lanes.map((l) => `<div class="lane"><span class="ln" title="${esc(l.name)}">${l.short}</span><div class="cells">${l.html}</div></div>`).join("")}</div>` : ""}
        ${this._timeAxis(d.start, d.end).replace('class="xax abs"', 'class="xax abs dual"')}
      </div>
      <div class="legend">
        <span><i class="sw" style="background:var(--accent)"></i>Room °C (left)</span>
        <span><i class="sw" style="background:var(--c-set)"></i>Target</span>
        ${hasHum ? `<span><i class="sw" style="background:var(--c-hum)"></i>Humidity % (right)</span><span><i class="sw box edge" style="background:var(--hum-band)"></i>40–60 % humidity</span>` : ""}
        <span><i class="sw box edge" style="background:var(--heat-band)"></i>Heating on</span>
        ${lanes.map((l) => `<span><i class="sw box" style="${l.dot}"></i>${esc(l.name)} ran</span>`).join("")}
      </div>${notes}</div></section>`;
  }

  _roomOutside(d) {
    const out = RoomThermostatPage._outScale(d.outdoor, 70);
    return `<section><div class="sl">Outside</div><div class="band"><div class="chart">
      <div class="plot" style="height:70px">${this._ylabs(out.ticks)}
        <svg viewBox="0 0 1000 70" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" x2="1000" y1="${out.y(0).toFixed(1)}" y2="${out.y(0).toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>
          <path d="${RoomThermostatPage._path(d.outdoor, out.y)}" fill="none" stroke="var(--muted)" stroke-width="1.5" vector-effect="non-scaling-stroke"></path>
        </svg>${d.outdoor.some((p) => p !== null) ? "" : `<div class="plot-empty small">${this._house?.outdoor_sensor ? "Nothing recorded outside over this range." : "No outdoor sensor: choose one on House · Season."}</div>`}</div>
      ${this._timeAxis(d.start, d.end)}
    </div></div></section>`;
  }

  // ---- House · Weather ----------------------------------------------------------------------------

  weatherTab() {
    const v = this._hv();
    const toolbar = this._houseToolbar();
    const wx = this._answer("weather", v.wspan);
    if (!wx) return `<main>${toolbar}<div class="empty">Reading the weather…</div></main>`;
    if (wx.error) return `<main>${toolbar}<div class="band"><div class="empty">${esc(wx.error)}</div></div></main>`;
    const data = wx.data;
    return `<main>${toolbar}${this._wxChart(data)}${this._wxStats(data)}${this._wxRooms(data)}${this._wxForecast(data)}</main>`;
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

  _wxChart(data) {
    const v = this._hv();
    const D = data.days;
    const N = D.length;
    const hid = v.wxHidden;
    const cx = v.wxCross === null || v.wxCross >= N ? N - 1 : v.wxCross;
    const colX = (i) => ((i + 0.5) / N) * 1000;
    const pctX = (i) => `${(((i + 0.5) / N) * 100).toFixed(2)}%`;
    const f1 = (x) => (typeof x === "number" ? `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}` : "—");
    const lineOf = (vals, y) => {
      const parts = [];
      let open = false;
      vals.forEach((x, i) => {
        if (typeof x !== "number") { open = false; return; }
        parts.push(`${open ? "L" : "M"}${colX(i).toFixed(1)} ${y(x).toFixed(1)}`);
        open = true;
      });
      return parts.join(" ");
    };
    const day = (iso) => { const [y, m, dd] = iso.split("-").map(Number); return new Date(y, m - 1, dd); };
    // Outside
    const mins = D.map((d) => d.out_min).filter((x) => typeof x === "number");
    const maxs = D.map((d) => d.out_max).filter((x) => typeof x === "number");
    const oLo = mins.length ? Math.floor(Math.min(...mins) / 5) * 5 : -5;
    const oHi = maxs.length ? Math.max(oLo + 5, Math.ceil(Math.max(...maxs) / 5) * 5) : 15;
    const oy = (x) => 120 - ((x - oLo) / (oHi - oLo)) * 120;
    const oStep = oHi - oLo > 20 ? 10 : 5;
    const oTicks = [];
    for (let t = oLo; t <= oHi; t += oStep) oTicks.push({ v: t, y: oy(t), top: `${((oy(t) / 120) * 100).toFixed(2)}%` });
    // The coldest-to-warmest band, one closed shape per run of known days.
    const band = [];
    let run = [];
    D.concat([{}]).forEach((d, i) => {
      if (typeof d.out_min === "number" && typeof d.out_max === "number") { run.push(i); return; }
      if (run.length) {
        band.push(`${run.map((k, j) => `${j ? "L" : "M"}${colX(k).toFixed(1)} ${oy(D[k].out_max).toFixed(1)}`).join(" ")} ${run.slice().reverse().map((k) => `L${colX(k).toFixed(1)} ${oy(D[k].out_min).toFixed(1)}`).join(" ")} Z`);
        run = [];
      }
    });
    const lastOut = [...D].reverse().find((d) => typeof d.out === "number");
    // Heating, cooling below the line
    const hv = D.map((d) => (typeof d.heat === "number" ? d.heat : 0));
    const cv = D.map((d) => (typeof d.cool === "number" ? d.cool : 0));
    const hasCool = cv.some((x) => x > 0);
    const HH = 110, CH = hasCool ? 36 : 0, TH = HH + CH;
    const hy = (x) => HH - (x / 24) * HH;
    const bw = Math.max(2, (1000 / N) * 0.68);
    const bars = [];
    D.forEach((d, i) => {
      const x = (colX(i) - bw / 2).toFixed(1);
      if (hv[i] > 0) bars.push(`<rect x="${x}" y="${hy(hv[i]).toFixed(1)}" width="${bw.toFixed(1)}" height="${(HH - hy(hv[i])).toFixed(1)}" fill="${i === cx ? "var(--accent)" : "var(--c-rad)"}"></rect>`);
      if (cv[i] > 0) bars.push(`<rect x="${x}" y="${HH}" width="${bw.toFixed(1)}" height="${((Math.min(12, cv[i]) / 12) * CH).toFixed(1)}" fill="var(--c-ac)"></rect>`);
    });
    const hTicks = [24, 12, 0].map((t) => ({ v: t, top: `${((hy(t) / TH) * 100).toFixed(2)}%` }));
    // Inside
    const targets = (this._rooms || []).map((room) => this.liveOf(room).target).filter((x) => typeof x === "number");
    const comfort = targets.length ? targets.reduce((a, b) => a + b, 0) / targets.length : 21;
    const ins = D.map((d) => d.inside).filter((x) => typeof x === "number");
    const iLo = Math.min(Math.floor(comfort) - 2, ...ins.map(Math.floor));
    const iHi = Math.max(Math.ceil(comfort) + 2, ...ins.map(Math.ceil));
    const iy = (x) => 70 - ((x - iLo) / (iHi - iLo)) * 70;
    const iTicks = [iHi, Math.round((iHi + iLo) / 2), iLo].map((t) => ({ v: t, y: iy(t), top: `${((iy(t) / 70) * 100).toFixed(2)}%` }));
    const lastIn = [...D].reverse().find((d) => typeof d.inside === "number");
    // Glyphs and the picked day
    const glyphs = N <= 30 && !hid.out;
    const c = D[cx];
    const roomName = Object.fromEntries((this._rooms || []).map((r) => [r.id, r.name]));
    const top = Object.entries(c.rooms || {}).filter(([, x]) => typeof x === "number" && x > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const vals = c.known ? [
      ["Outside", typeof c.out === "number" ? `${f1(c.out)} °C (${f1(c.out_min)} to ${f1(c.out_max)})` : "not recorded"],
      ["Wind", typeof c.wind === "number" ? `${c.wind.toFixed(0)} m/s${typeof c.gust === "number" ? `, gusts ${c.gust.toFixed(0)}` : ""}` : "not recorded"],
      ["Cloud", typeof c.cloud === "number" ? `${Math.round(c.cloud)} %${c.cloud < 30 ? " · sunny" : ""}` : "not recorded"],
      ["Heating", typeof c.heat === "number" ? `${c.heat.toFixed(1)} h` : "—"],
      ...(c.cool > 0 ? [["Cooling", `${c.cool.toFixed(1)} h`]] : []),
      ["Inside", typeof c.inside === "number" ? `${c.inside.toFixed(1)} °C` : "—"],
    ] : [];
    const pickedDate = `${dayLabel(day(c.date))}${c.today ? " · today so far" : ""}`;
    const known = D.filter((d) => d.known && !d.today && typeof d.out === "number");
    const coldest = known.length ? known.reduce((a, b) => (b.out < a.out ? b : a)) : null;
    const totH = D.reduce((s, d) => s + (typeof d.heat === "number" ? d.heat : 0), 0);
    const summary = [`${Math.round(totH)} heating hours`,
      coldest ? `coldest day ${DAYS[day(coldest.date).getDay()]} ${day(coldest.date).getDate()} at ${f1(coldest.out)} °C` : null,
      ins.length ? `inside held ${Math.min(...ins).toFixed(1)}–${Math.max(...ins).toFixed(1)} °C` : null].filter(Boolean).join(" · ");
    const every = N === 7 ? 1 : N === 30 ? 5 : 15;
    const xl = D.map((d, k) => ({ d, k })).filter(({ k }) => (N - 1 - k) % every === 0).map(({ d, k }) => {
      const dt = day(d.date);
      return `<span style="left:${pctX(k)}">${N === 7 ? `${DAYS[dt.getDay()]} ${dt.getDate()}` : `${dt.getDate()} ${MONTHS[dt.getMonth()]}`}</span>`;
    }).join("");
    const lg = [["out", "Outside", "sw", "background:var(--c-floor)"], ["heat", hasCool ? "Heating / cooling" : "Heating", "sw box", "background:var(--c-rad)"], ["ins", "Inside", "sw", "background:var(--accent)"]]
      .map(([k, label, swc, sw]) => `<button type="button" class="lg${hid[k] ? " off" : ""}" aria-pressed="${!hid[k]}" data-act="hx-wxs" data-v="${k}"><i class="${swc}" style="${sw}"></i>${label}</button>`).join("");
    const src = this._wxSourceInfo(data);
    return `<section><div class="sl">Weather and heating <span class="est">· last ${N} days</span></div>
      <div class="band">
        <div class="wx-top"><span class="small">${esc(summary)}</span><span class="spacer"></span>
          <div class="seg" role="group" aria-label="Range">${[["7d", "7 d"], ["30d", "30 d"], ["90d", "90 d"]].map(([k, label]) =>
            `<button class="${v.wspan === k ? "on" : ""}" aria-pressed="${v.wspan === k}" data-act="hx-wspan" data-v="${k}">${label}</button>`).join("")}</div></div>
        <div class="wx-read" aria-live="polite"><span class="wx-d">${esc(pickedDate)}</span>
          ${c.known ? vals.map(([k, x]) => `<span class="wx-v"><span class="small">${k}</span> <b>${esc(x)}</b></span>`).join("") : `<span class="wx-v small">Nothing recorded this day.</span>`}
          ${c.known ? `<span class="wx-v small" style="white-space:normal">${esc(top.length ? `Most heating: ${top.map(([id, x]) => `${roomName[id] || id} ${x.toFixed(1)} h`).join(" · ")}` : "No heating this day")}</span>` : ""}</div>
        <div class="wx-stack">
          ${hid.out ? "" : `<div class="wx-pt">Outside · °C <span class="small">· line = daily average, band = coldest to warmest</span></div>
            <div class="wx-p" style="height:120px">${this._ylabs(oTicks, "")}
              ${lastOut ? `<div class="wx-rl" style="top:${((oy(lastOut.out) / 120) * 100).toFixed(1)}%;color:var(--c-floor)">${f1(lastOut.out)}°</div>` : ""}
              <svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
                ${oTicks.map((t) => `<line x1="0" x2="1000" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>`).join("")}
                ${oLo < 0 && oHi > 0 ? `<line x1="0" x2="1000" y1="${oy(0).toFixed(1)}" y2="${oy(0).toFixed(1)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"></line>` : ""}
                ${band.map((p) => `<path d="${p}" fill="var(--c-floor)" fill-opacity=".16" stroke="none"></path>`).join("")}
                <path d="${lineOf(D.map((d) => d.out), oy)}" fill="none" stroke="var(--c-floor)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>
              </svg></div>
            ${glyphs ? `<div class="wx-g" aria-hidden="true">${D.map((d, k) => {
              const sky = typeof d.cloud !== "number" ? "" : d.cloud < 30 ? "wg sun" : d.cloud >= 60 ? "wg cloud" : "";
              const windy = typeof d.wind === "number" && d.wind >= 7;
              return sky || windy ? `<span class="wx-gc" style="left:${pctX(k)}">${sky ? `<i class="${sky}"></i>` : ""}${windy ? `<i class="wg wind">≋</i>` : ""}</span>` : "";
            }).join("")}</div>` : ""}`}
          ${hid.heat ? "" : `<div class="wx-pt">Heating · hours a day <span class="small">· hours, averaged over rooms</span></div>
            <div class="wx-p" style="height:${TH}px">${this._ylabs(hTicks, " h").replace(">0 h<", ">0<")}
              <svg viewBox="0 0 1000 ${TH}" preserveAspectRatio="none" aria-hidden="true">
                ${[24, 12, 0].map((t) => `<line x1="0" x2="1000" y1="${hy(t).toFixed(1)}" y2="${hy(t).toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>`).join("")}
                ${bars.join("")}
                <line x1="0" x2="1000" y1="${HH}" y2="${HH}" stroke="var(--muted)" stroke-width="1" vector-effect="non-scaling-stroke"></line>
              </svg>${hasCool ? `<div class="wx-cl small" style="top:${HH + 4}px">cooling (AC) below the line</div>` : ""}</div>`}
          ${hid.ins ? "" : `<div class="wx-pt">Inside · house average · °C <span class="small">· flat = comfort held</span></div>
            <div class="wx-p" style="height:70px">${this._ylabs(iTicks, "")}
              ${lastIn ? `<div class="wx-rl" style="top:${((iy(lastIn.inside) / 70) * 100).toFixed(1)}%;color:var(--accent-ink)">${lastIn.inside.toFixed(1)}°</div>` : ""}
              <svg viewBox="0 0 1000 70" preserveAspectRatio="none" aria-hidden="true">
                <rect x="0" y="${iy(comfort + 0.5).toFixed(1)}" width="1000" height="${(iy(comfort - 0.5) - iy(comfort + 0.5)).toFixed(1)}" fill="var(--ok)" fill-opacity=".10"></rect>
                ${iTicks.map((t) => `<line x1="0" x2="1000" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>`).join("")}
                <path d="${lineOf(D.map((d) => d.inside), iy)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>
              </svg></div>`}
          <div class="wx-x" style="left:calc(var(--pl) + (100% - var(--pl) - var(--pr)) * ${((cx + 0.5) / N).toFixed(4)})"></div>
          <div class="wx-snap">${D.map((d, k) => `<button type="button" aria-label="Show ${esc(dayLabel(day(d.date)))}" data-act="hx-day" data-v="${k}"></button>`).join("")}</div>
        </div>
        <div class="wx-xax">${xl}</div>
        ${glyphs ? `<div class="wx-gk small"><span><i class="wg sun"></i>sunny (little cloud)</span><span><i class="wg cloud"></i>cloudy</span><span><i class="wg wind">≋</i>windy</span><span class="ilbl">${esc(src.label)}${this._info("wxSource", src.label, src.text)}</span></div>` : ""}
        <div class="legend"><span class="small">Show:</span>${lg}<span class="small">Tap a day to read it.</span></div>
      </div></section>`;
  }

  _wxStats(data) {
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
    return `<section><div class="sl">What the weather does to your house <span class="est">· worked out from the days above</span></div>
      <div class="grid g4">${stats.map((s) => `<div class="cell"><span class="lbl ilbl">${s.label}${this._info(s.key, s.label, s.info)}</span>
        <span class="read">${esc(s.value)}</span><span class="small">${esc(s.sub)}</span>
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

  _wxForecast(data) {
    const f = data.forecast;
    let chart = `<div class="small">No forecast to show: ${data.source?.entity_id ? "the weather entity gave none." : "there is no weather entity."}</div>`;
    if (Array.isArray(f) && f.length > 1) {
      const t0 = f[0].t;
      const t1 = f[f.length - 1].t;
      const temps = f.map((p) => p.temp);
      const lo = Math.min(-10, Math.floor(Math.min(...temps) / 10) * 10);
      const hi = Math.max(10, Math.ceil(Math.max(...temps) / 10) * 10);
      const fy = (x) => 90 - ((x - lo) / (hi - lo)) * 90;
      const fx = (t) => ((t - t0) / Math.max(1, t1 - t0)) * 1000;
      const ticks = [];
      for (let x = hi; x >= lo; x -= 10) ticks.push({ v: x, y: fy(x), top: `${((fy(x) / 90) * 100).toFixed(2)}%` });
      const minP = f.reduce((a, b) => (b.temp < a.temp ? b : a));
      const minAt = new Date(minP.t * 1000);
      const hour = minAt.getHours();
      const part = hour < 6 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
      const xl = [];
      const d = new Date(t0 * 1000);
      d.setMinutes(0, 0, 0);
      d.setHours(d.getHours() < 12 ? 12 : 24);
      for (; d.getTime() / 1000 < t1; d.setHours(d.getHours() + 12)) {
        const left = fx(d.getTime() / 1000) / 10;
        if (left > 8 && left < 92) xl.push(`<span style="left:${left.toFixed(2)}%">${DAYS[d.getDay()]} ${hhmm(d)}</span>`);
      }
      chart = `<div class="wx-pt" style="margin-left:0">Next ${Math.round((t1 - t0) / 3600)} h · outside, as forecast (dashed)</div>
        <div class="wx-p" style="height:90px">${this._ylabs(ticks)}
          <svg viewBox="0 0 1000 90" preserveAspectRatio="none" aria-hidden="true">
            ${ticks.map((t) => `<line x1="0" x2="1000" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"></line>`).join("")}
            <path d="${f.map((p, k) => `${k ? "L" : "M"}${fx(p.t).toFixed(1)} ${fy(p.temp).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--c-floor)" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"></path>
          </svg>
          <div class="wx-fl small" style="left:${(fx(minP.t) / 10).toFixed(1)}%;${fx(minP.t) > 700 ? "transform:translate(-100%,-120%);" : fx(minP.t) < 300 ? "transform:translate(0,-120%);" : ""}top:${((fy(minP.temp) / 90) * 100).toFixed(1)}%">${minP.temp < 0 ? "−" : ""}${Math.abs(minP.temp).toFixed(1)}° ${DAYS[minAt.getDay()]} ${part}</div></div>
        <div class="wx-xax" style="margin-left:34px"><span style="left:0;transform:none">now</span>${xl.join("")}</div>`;
    }
    const recs = [
      ["How much heating tomorrow will need", "Predicted from the forecast and how this house reacted to similar days.", "Room Thermostat"],
      ["When to start warming a heated floor", "A floor needs hours to warm up, so on a cold morning it starts earlier.", "Underfloor heating"],
      ["Boiler flow for a cold, windy night", "So radiators do not warm too slowly when it turns cold.", "Boiler"],
    ];
    return `<section><div class="sl ilbl">Coming later: forecast <span class="status sev offline">Preview</span>${this._info("wxForecast", HX_INFO.wxForecast[0], HX_INFO.wxForecast[1])}</div>
      <div class="band wx-later">
        <div class="row tall"><div class="grow"><div>Needs about one heating season of data</div><div class="sub">Then the next 48 hours are predicted from the Met.no forecast. Suggestions come first; nothing changes automatically unless you turn it on. The same prediction feeds Boiler (flow temperature) and Underfloor heating (when to start warming the floor).</div></div></div>
        <div class="chart">${chart}</div>
        ${recs.map(([title, sub, to]) => `<div class="row tall"><span class="status sev offline">Preview</span><div class="grow"><div>${title}</div><div class="sub">${sub}</div></div><span class="small">${to}</span></div>`).join("")}
      </div></section>`;
  }

}

/*
 * Home Assistant instantiates `ha-panel-<component_name>` for a panel
 * registered from an integration, so that is the name that has to exist. The
 * bare name is defined too, for the preview and anyone embedding it directly.
 */
customElements.get("ha-panel-room-thermostat-page") || customElements.define("ha-panel-room-thermostat-page", RoomThermostatPage);
customElements.get("room-thermostat-page") || customElements.define("room-thermostat-page", class extends RoomThermostatPage {});
