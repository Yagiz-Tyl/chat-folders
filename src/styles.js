SK.css = `
:host { all: initial; }
* { box-sizing: border-box; }
.root {
  --bg: #ffffff; --raised: #f2f5f5; --line: #d9e0e0; --ink: #1b2626; --soft: #586666;
  --main: #17706f; --main-ink: #ffffff; --main-soft: #e1f0ef; --danger: #b3352b;
  color-scheme: light;
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink);
}
.root.dark {
  --bg: #1d2424; --raised: #283131; --line: #3b4747; --ink: #e9efee; --soft: #a3b2b1;
  --main: #6cc7c4; --main-ink: #0f2626; --main-soft: #24403f; --danger: #f08d84;
  color-scheme: dark;
}
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; background: none; border: 0; padding: 0; text-align: left; }
h1, h2, h3, p, ul { margin: 0; padding: 0; }
ul { list-style: none; }
:focus-visible { outline: 2px solid var(--main); outline-offset: 2px; }
[hidden] { display: none !important; }
svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; flex: none; }
svg.folder { stroke: none; fill: currentColor; }
.soft { color: var(--soft); }

/* Edge button */
.edge { position: fixed; right: 0; top: 42%; z-index: 2147483000; }
.edge-open {
  width: 40px; height: 44px; display: grid; place-items: center; color: var(--main);
  background: var(--bg); border: 1px solid var(--line); border-right: 0; border-radius: 10px 0 0 10px;
}
.edge-open:hover { background: var(--main-soft); }
.edge-close {
  position: absolute; left: -10px; top: -10px; width: 24px; height: 24px; display: grid; place-items: center;
  background: var(--bg); color: var(--soft); border: 1px solid var(--line); border-radius: 50%;
}
.edge-close svg { width: 12px; height: 12px; }
.edge-close:hover { color: var(--ink); background: var(--raised); }

.panel {
  position: fixed; right: 0; top: 0; bottom: 0; width: min(348px, 100vw); z-index: 2147483000;
  display: flex; flex-direction: column; background: var(--bg); border-left: 1px solid var(--line);
}
header { display: flex; align-items: center; gap: 2px; padding: 12px 10px 10px 16px; }
header h1 { font-size: 16px; font-weight: 650; flex: 1; }
.icon { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 8px; color: var(--soft); flex: none; }
.icon:hover { background: var(--raised); color: var(--ink); }
.body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 16px 24px; }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 36px; padding: 6px 14px;
  border: 1px solid var(--line); border-radius: 8px; font-weight: 550; flex: none;
}
.btn:hover { background: var(--raised); }
.btn.main { background: var(--main); border-color: var(--main); color: var(--main-ink); }
.btn.main:hover { filter: brightness(1.08); }
.btn:disabled { opacity: .45; cursor: default; }
.btn.small { min-height: 30px; padding: 3px 10px; font-size: 13px; }
.btn.wide { width: 100%; }
.btn.danger { color: var(--danger); }
.field { flex: 1; width: 100%; min-width: 0; height: 36px; padding: 0 11px; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; }
.field::placeholder { color: var(--soft); opacity: 1; }
.form { display: flex; gap: 8px; }

/* Open chat */
.now-slot { padding: 0 16px 14px; }
.now { background: var(--main-soft); border-radius: 10px; padding: 12px; display: grid; gap: 8px; }
.now .title { font-weight: 600; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.now .line { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.place { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.tabs { display: flex; gap: 20px; border-bottom: 1px solid var(--line); margin: 14px 0 8px; }
.tabs button { padding: 6px 0 8px; color: var(--soft); font-weight: 550; border-bottom: 2px solid transparent; margin-bottom: -1px; }
.tabs button[aria-selected=true] { color: var(--ink); border-color: var(--main); }
.count { color: var(--soft); font-weight: 400; font-variant-numeric: tabular-nums; }

.tools { display: flex; justify-content: flex-end; gap: 14px; margin-bottom: 2px; }
.link { color: var(--main); font-weight: 550; font-size: 13px; min-height: 28px; }
.link:hover { text-decoration: underline; }

.group { border-radius: 8px; }
.group .group { margin-left: 26px; }
.group.over { background: var(--main-soft); outline: 2px dashed var(--main); }
.head { display: flex; align-items: center; }
.fold { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; min-height: 40px; font-weight: 600; }
.fold .chevron { width: 14px; height: 14px; color: var(--soft); margin-left: auto; transition: transform .12s; }
.fold[aria-expanded=true] .chevron { transform: rotate(90deg); }
.group ul { padding: 0 0 8px 26px; }
.none { color: var(--soft); padding: 0 0 10px 26px; font-size: 13px; }
.part { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; margin-top: 8px; }
.part h3 { font-size: 13px; font-weight: 600; }
.top { margin: 4px 0 8px; }
.rest { margin: 0 0 8px 26px; }
.row label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 36px; cursor: pointer; }
.row input { width: 17px; height: 17px; margin: 0; flex: none; accent-color: var(--main); cursor: pointer; }
.row { display: flex; align-items: center; gap: 6px; min-height: 36px; }
.row .text { flex: 1; min-width: 0; }
.row a { display: block; color: inherit; text-decoration: none; }
.row a:hover { text-decoration: underline; }
.row a[aria-current] { font-weight: 600; }
.meta { display: flex; gap: 8px; color: var(--soft); font-size: 12px; }
.meta .place { gap: 4px; }
.meta svg { width: 13px; height: 13px; }

.guide { display: grid; gap: 12px; padding: 12px 0; }
.guide h2 { font-size: 15px; font-weight: 600; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px 10px; border: 1px solid var(--line); border-radius: 14px; font-size: 13px; overflow-wrap: anywhere; }
button.chip:hover { background: var(--raised); }
.chip[aria-pressed=true] { background: var(--main); border-color: var(--main); color: var(--main-ink); }
.chip svg { width: 12px; height: 12px; }
.search { display: grid; gap: 8px; }
.add { margin-top: 10px; }

/* Selecting several */
.bar { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--line); background: var(--bg); }
.bar span { flex: 1; font-weight: 600; font-variant-numeric: tabular-nums; }

/* Sheet */
.shade { position: absolute; inset: 0; background: rgb(10 20 20 / .45); }
.sheet {
  position: absolute; left: 0; right: 0; bottom: 0; max-height: 88%; overflow-y: auto; background: var(--bg);
  border-radius: 14px 14px 0 0; padding: 16px; display: grid; gap: 14px;
}
.sheet-head { display: flex; align-items: start; gap: 8px; }
.sheet-head h2 { flex: 1; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; padding-top: 4px; }
.sheet h3 { font-size: 13px; font-weight: 600; margin-bottom: 6px; }
.options { max-height: 220px; overflow-y: auto; margin: 0 -8px; }
.option { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 38px; padding: 4px 8px; border-radius: 8px; }
.option:hover { background: var(--raised); }
.option:focus-visible { outline-offset: -2px; }
.option.sub { padding-left: 34px; }
.option .hint { margin-left: auto; color: var(--main); font-size: 12px; flex: none; }
.copies { max-height: 190px; overflow-y: auto; margin: 0 -8px; }
.copies button { justify-content: space-between; }
.option .check { margin-left: auto; color: var(--main); }
.stack { display: grid; gap: 8px; }
.review { max-height: 46vh; overflow-y: auto; margin: 0 -8px; padding: 0 8px; }
.review section + section { margin-top: 12px; }
.review .option { padding-left: 26px; cursor: pointer; }
.review input { width: 17px; height: 17px; margin: 0; flex: none; accent-color: var(--main); cursor: pointer; }
.hinted { margin: 4px 0 8px; color: var(--main); }
.swatches { display: flex; gap: 6px; }
.swatch { width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; }
.swatch[aria-pressed=true] { box-shadow: inset 0 0 0 2px var(--ink); }

.steps { display: grid; gap: 10px; }
.steps li { display: grid; grid-template-columns: 24px 1fr; }
.steps b { color: var(--main); }
.toast {
  display: flex; gap: 12px; align-items: center; background: var(--ink); color: var(--bg); border-radius: 10px; padding: 10px 14px;
}
.panel .toast { position: absolute; left: 12px; right: 12px; bottom: 12px; }
.panel.selecting .toast { bottom: 68px; }
.note { position: fixed; right: 16px; top: 42%; width: 300px; z-index: 2147483000; }
.toast span { flex: 1; overflow-wrap: anywhere; }
.toast button { font-weight: 600; text-decoration: underline; flex: none; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;
