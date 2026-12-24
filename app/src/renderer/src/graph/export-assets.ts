// The style and the script of an exported trace (S3-19). Both are fixed: nothing of the APK is
// ever inside them, and the document's policy allows them by their hashes (export.test.ts says
// the new ones after a change). No `//` in either: the document holds no address at all.

/** The app's dark tokens (tokens.json), and a light set for light screens and for paper. */
export const STYLE = `
:root {
  color-scheme: dark;
  --page: #16191D;
  --bg: #1B1F24;
  --box: #262C33;
  --fg-strong: #EDF0F3;
  --fg: #C9D0D7;
  --muted: #A0A9B3;
  --rule: #3A424C;
  --control: #626D78;
  --edge: #848F9A;
  --focus: #B4C5D7;
  --accent: #CC5E4F;
  --accent-text: #DB7563;
  --warning: #D9B86E;
  --method: #86ACDB;
  --field: #B89CDB;
}
@media (prefers-color-scheme: light), print {
  :root {
    color-scheme: light;
    --page: #FFFFFF;
    --bg: #FFFFFF;
    --box: #F3F5F7;
    --fg-strong: #111417;
    --fg: #262C33;
    --muted: #4B545F;
    --rule: #C9D0D7;
    --control: #626D78;
    --edge: #59636F;
    --focus: #2F3E4D;
    --accent: #A8463B;
    --accent-text: #933D33;
    --warning: #6E520F;
    --method: #1F4E80;
    --field: #5B3A8C;
  }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body {
  margin: 0;
  padding: 24px;
  background: var(--page);
  color: var(--fg);
  font: 13px / 1.5 "IBM Plex Sans", system-ui, sans-serif;
}
code, .code, svg .title, svg .owner, svg .field {
  font-family: "JetBrains Mono", ui-monospace, "DejaVu Sans Mono", monospace;
}
h1 { margin: 0 0 12px; color: var(--fg-strong); font-size: 21px; font-weight: 500; }
h2 { margin: 24px 0 8px; color: var(--fg-strong); font-size: 16px; font-weight: 500; }
h1, dd, td { overflow-wrap: anywhere; }
h1 code, dd, td { unicode-bidi: isolate; }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 2px 16px; margin: 0; }
dt { color: var(--muted); }
dd { margin: 0; }
p { margin: 8px 0; }
.note { color: var(--muted); font-size: 12px; }
.controls { display: flex; gap: 8px; margin: 16px 0 8px; }
button {
  padding: 4px 12px;
  border: 1px solid var(--control);
  border-radius: 4px;
  background: var(--box);
  color: var(--fg-strong);
  font: inherit;
  cursor: pointer;
}
button:focus-visible, .graph:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
.graph {
  max-height: 70vh;
  margin-top: 8px;
  overflow: auto;
  border: 1px solid var(--rule);
  border-radius: 4px;
  background: var(--bg);
}
.graph > svg { display: block; }
.graph.live {
  height: 70vh;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.graph.live:active { cursor: grabbing; }
svg text { fill: var(--fg); font-size: 12px; }
.edge { fill: none; stroke: var(--edge); stroke-width: 1.5; }
.possible { stroke-dasharray: 6 5; }
.head { fill: var(--edge); }
.label-bg, .tag-bg { fill: var(--bg); }
svg .label { fill: var(--muted); }
svg .field { fill: var(--field); }
.box { fill: var(--box); stroke: var(--control); }
.box.library { fill: var(--bg); }
.box.start { stroke: var(--accent); }
.accent { fill: var(--accent); }
svg .title { fill: var(--method); font-size: 13px; }
svg .library-title { fill: var(--fg); }
svg .owner { fill: var(--muted); }
svg .cut { fill: var(--warning); }
.separator { stroke: var(--rule); stroke-dasharray: 3 3; }
svg .tag { fill: var(--muted); font-weight: 500; }
svg .start-tag { fill: var(--accent-text); }
.legend { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 0; list-style: none; }
.legend { color: var(--muted); font-size: 12px; }
.legend li { display: flex; align-items: center; gap: 8px; }
.table { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th, td {
  padding: 4px 12px 4px 0;
  border-bottom: 1px solid var(--rule);
  text-align: left;
  vertical-align: top;
}
th { color: var(--muted); font-size: 12px; font-weight: 500; white-space: nowrap; }
.narrow { width: 1%; white-space: nowrap; }
@media print {
  body { padding: 0; }
  .controls, .hint { display: none !important; }
  .graph:focus-visible { outline: none; }
  .graph, .graph.live { height: auto; max-height: none; overflow: visible; border: none; }
  .graph > svg { width: 100%; height: auto; max-height: 90vh; }
  tr { break-inside: avoid; }
}
`;

/** Zoom and pan, by moving the drawing's viewBox. It only reads the markup. */
export const SCRIPT = `
(function () {
  'use strict';
  var graph = document.getElementById('graph');
  var svg = graph.querySelector('svg');
  var whole = svg.getAttribute('viewBox');
  var all = whole.split(' ').map(Number);
  var start = svg.getAttribute('data-start').split(' ').map(Number);
  var scale = 1;
  var x = 0;
  var y = 0;
  var drag = null;

  function apply() {
    var w = graph.clientWidth / scale;
    var h = graph.clientHeight / scale;
    svg.setAttribute('viewBox', x + ' ' + y + ' ' + w + ' ' + h);
  }
  function fitted() {
    return Math.min(1, graph.clientWidth / all[2], graph.clientHeight / all[3]);
  }
  function centre(cx, cy) {
    x = cx - graph.clientWidth / scale / 2;
    y = cy - graph.clientHeight / scale / 2;
    apply();
  }
  /* A centre that shows no emptiness past an end of the drawing, which the start is often at. */
  function inside(at, axis, size) {
    var half = size / scale / 2;
    var from = all[axis] + half;
    var to = all[axis] + all[axis + 2] - half;
    return from > to ? (from + to) / 2 : Math.max(from, Math.min(to, at));
  }
  function fit() {
    scale = fitted();
    centre(all[0] + all[2] / 2, all[1] + all[3] / 2);
  }
  function zoom(by, px, py) {
    var next = Math.max(Math.min(0.2, fitted()), Math.min(4, scale * by));
    if (px === undefined) {
      px = graph.clientWidth / 2;
      py = graph.clientHeight / 2;
    }
    x += px / scale - px / next;
    y += py / scale - py / next;
    scale = next;
    apply();
  }
  function move(dx, dy) {
    x += dx / scale;
    y += dy / scale;
    apply();
  }
  var acts = {
    in: function () { zoom(1.25); },
    out: function () { zoom(0.8); },
    fit: fit
  };

  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  graph.classList.add('live');
  Array.prototype.forEach.call(document.querySelectorAll('[hidden]'), function (el) {
    el.removeAttribute('hidden');
  });
  fit();
  if (scale < 0.6) {
    scale = 0.6;
    centre(inside(start[0], 0, graph.clientWidth), inside(start[1], 1, graph.clientHeight));
  }

  document.getElementById('controls').addEventListener('click', function (e) {
    var button = e.target.closest('button');
    if (button) acts[button.getAttribute('data-act')]();
  });
  graph.addEventListener('wheel', function (e) {
    var unit = e.deltaMode === 1 ? 16 : 1;
    var box = graph.getBoundingClientRect();
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      zoom(Math.exp(-e.deltaY * unit * 0.002), e.clientX - box.left, e.clientY - box.top);
    } else if (e.shiftKey) {
      move((e.deltaY || e.deltaX) * unit, 0);
    } else {
      move(e.deltaX * unit, e.deltaY * unit);
    }
  }, { passive: false });
  graph.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY };
    graph.setPointerCapture(e.pointerId);
  });
  graph.addEventListener('pointermove', function (e) {
    if (!drag) return;
    move(drag.x - e.clientX, drag.y - e.clientY);
    drag = { x: e.clientX, y: e.clientY };
  });
  function drop() { drag = null; }
  graph.addEventListener('pointerup', drop);
  graph.addEventListener('pointercancel', drop);
  graph.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === '+' || e.key === '=') zoom(1.25);
    else if (e.key === '-') zoom(0.8);
    else if (e.key === '0') fit();
    else if (e.key === 'ArrowLeft') move(-60, 0);
    else if (e.key === 'ArrowRight') move(60, 0);
    else if (e.key === 'ArrowUp') move(0, -60);
    else if (e.key === 'ArrowDown') move(0, 60);
    else return;
    e.preventDefault();
  });
  window.addEventListener('resize', apply);
  window.addEventListener('beforeprint', function () { svg.setAttribute('viewBox', whole); });
  window.addEventListener('afterprint', apply);
}());
`;

export const STYLE_HASH = 'sha256-mkIIT4jkeD9Ze2mTftdMcEthRb/qOywSdukqE1ew0Oo=';
export const SCRIPT_HASH = 'sha256-TFNOZHvkTFP9k+fBaLlG+mMIcF5b/nH0sAaNxkxGMS8=';
