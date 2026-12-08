/* 地球渲染：几何计算见 globe-geo.js（Natural Earth 110m 陆地/国界）。纯 SVG + 原生 JS，无外部依赖。 */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const D = window.SITE_DATA;
  const CITIES = D.cities;
  const TT = (x) => (window.tt ? window.tt(x) : (x && x.zh) || x);

  function inFilter(c, f) {
    if (f === "all") return true;
    return c.region === f;
  }
  function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function createGlobe(opts) {
    const root = opts.root; // container div
    const onSelect = opts.onSelect;
    const state = {
      rot: D.centers.all.slice(),
      zoom: 1,
      selected: opts.selected,
      filter: opts.filter,
    };
    const rotRef = { current: state.rot };
    let raf = 0;
    let drag = null;
    let moved = false;

    const svg = el("svg", {
      viewBox: "0 0 " + SIZE + " " + SIZE,
      width: "100%",
      role: "img",
      "aria-label": TT(D.ui.globeAria),
      class: "globe-svg",
      "data-grok-keep-colors": "",
    }, root);
    const defs = el("defs", {}, svg);
    const rg = el("radialGradient", { id: "oceanGrad", cx: "42%", cy: "38%", r: "75%" }, defs);
    el("stop", { offset: "0%", "stop-color": "#07121a" }, rg);
    el("stop", { offset: "100%", "stop-color": "#010305" }, rg);
    const cp = el("clipPath", { id: "globeDisk" }, defs);
    el("circle", { cx: C, cy: C, r: R + 0.5 }, cp);
    const rim = el("circle", { cx: C, cy: C, r: R + 3, fill: "none", class: "rim", "stroke-width": 1.2 }, svg);
    const oceanEl = el("circle", { cx: C, cy: C, r: R, class: "ocean", "stroke-width": 1 }, svg);
    const disk = el("g", { "clip-path": "url(#globeDisk)" }, svg);
    const gridEl = el("path", { fill: "none", "stroke-width": 0.6, class: "grat" }, disk);
    const landEl = el("path", { class: "land" }, disk);
    const bordEl = el("path", { fill: "none", "stroke-width": 0.5, class: "bord" }, disk);
    const coastGlowEl = el("path", { fill: "none", "stroke-width": 3, class: "coast-glow" }, disk);
    const coastEl = el("path", { fill: "none", "stroke-width": 0.8, class: "coast" }, disk);
    const contG = el("g", {}, disk);
    const pinsG = el("g", {}, svg);

    // 经纬网（与视角无关的三维点）
    const grid = [];
    for (let lon = -180; lon < 180; lon += 30) {
      const pts = [];
      for (let lat = -90; lat <= 90; lat += 3) pts.push(toXYZ(lon, lat));
      grid.push(pts);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 3) pts.push(toXYZ(lon, lat));
      grid.push(pts);
    }

    function animateTo(to) {
      cancelAnimationFrame(raf);
      const from = rotRef.current;
      const dl = ((((to[0] - from[0]) % 360) + 540) % 360) - 180;
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const set = (r) => { state.rot = r; rotRef.current = r; draw(); };
      if (reduce) { set([from[0] + dl, to[1]]); return; }
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 700);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        set([from[0] + dl * e, from[1] + (to[1] - from[1]) * e]);
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }

    function draw() {
      const zoom = state.zoom;
      const Rz = R * zoom;
      const view = makeView(state.rot[0], state.rot[1], C, C, Rz);
      landEl.setAttribute("d", GEO.tris.map((t) => triPath(t.map(view.rot), view)).join(""));
      const coastD = GEO.coast.map((l) => linePath3(l, view)).join("");
      coastEl.setAttribute("d", coastD);
      coastGlowEl.setAttribute("d", coastD);
      bordEl.setAttribute("d", GEO.bord.map((l) => linePath3(l, view)).join(""));
      gridEl.setAttribute("d", grid.map((l) => linePath3(l, view)).join(""));

      contG.textContent = "";
      (D.continents || CONTINENTS).map((c) => ({ ...c, p: view.rot(toXYZ(c.lon, c.lat)) }))
        .filter((c) => c.p[0] > 0.35)
        .forEach((c) => {
          const t = el("text", {
            x: C + Rz * c.p[1], y: C - Rz * c.p[2], "text-anchor": "middle", opacity: 0.85, class: "cont-label",
          }, contG);
          t.textContent = TT(c.name);
        });

      const pins = CITIES.map((c) => ({ c, p: view.rot(toXYZ(c.lng, c.lat)) }))
        .filter((o) => o.p[0] > 0.02)
        .map((o) => ({ c: o.c, x: C + Rz * o.p[1], y: C - Rz * o.p[2] }))
        .filter((o) => zoom <= 1 || Math.hypot(o.x - C, o.y - C) <= R)
        .sort((a, b) => (a.c.id === state.selected ? -1 : b.c.id === state.selected ? 1 : 0));
      const placed = pins.map((o) => ({ x: o.x - 7, y: o.y - 7, w: 14, h: 14 }));
      const cityLabels = [];
      const FS = 12;
      for (const o of pins) {
        const w = textWidth(TT(o.c.name), FS) + 4;
        const h = FS + 3;
        const cands = [
          { x: o.x + 9, y: o.y + 4, anchor: "start", box: { x: o.x + 9, y: o.y + 4 - FS, w, h } },
          { x: o.x - 9, y: o.y + 4, anchor: "end", box: { x: o.x - 9 - w, y: o.y + 4 - FS, w, h } },
          { x: o.x, y: o.y - 11, anchor: "middle", box: { x: o.x - w / 2, y: o.y - 11 - FS, w, h } },
          { x: o.x, y: o.y + 13 + FS - 3, anchor: "middle", box: { x: o.x - w / 2, y: o.y + 10, w, h } },
          { x: o.x + 9, y: o.y - 8, anchor: "start", box: { x: o.x + 9, y: o.y - 8 - FS, w, h } },
          { x: o.x - 9, y: o.y - 8, anchor: "end", box: { x: o.x - 9 - w, y: o.y - 8 - FS, w, h } },
          { x: o.x + 9, y: o.y + 16, anchor: "start", box: { x: o.x + 9, y: o.y + 16 - FS, w, h } },
          { x: o.x - 9, y: o.y + 16, anchor: "end", box: { x: o.x - 9 - w, y: o.y + 16 - FS, w, h } },
        ];
        const sel = o.c.id === state.selected;
        const insideDisk = (b) =>
          [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].every(
            (q) => Math.hypot(q[0] - C, q[1] - C) <= R - 2
          );
        const inFrame = (b) => b.x >= 2 && b.y >= 2 && b.x + b.w <= SIZE - 2 && b.y + b.h <= SIZE - 2;
        const ok = cands.filter((cd) => inFrame(cd.box) && (zoom > 1 || insideDisk(cd.box)));
        let pick = ok.find((cd) => !placed.some((b) => overlaps(b, cd.box)));
        if (!pick) {
          if (!sel) continue;
          pick = ok.length ? ok[0] : cands[0];
        }
        placed.push(pick.box);
        cityLabels.push({ id: o.c.id, x: pick.x, y: pick.y, anchor: pick.anchor });
      }
      const labelById = {};
      for (const l of cityLabels) labelById[l.id] = l;

      pinsG.textContent = "";
      pins.slice().reverse().forEach((o) => {
        const sel = o.c.id === state.selected;
        const on = inFilter(o.c, state.filter);
        const lab = labelById[o.c.id];
        const g = el("g", { class: "pin k-" + o.c.kind, opacity: on ? 1 : 0.3, tabindex: 0, role: "button", "aria-label": TT(o.c.name) }, pinsG);
        el("circle", { cx: o.x, cy: o.y, r: 12, fill: "transparent" }, g);
        el("circle", { cx: o.x, cy: o.y, r: 11, class: "pin-glow" }, g);
        if (sel) el("circle", { cx: o.x, cy: o.y, r: 13, fill: "none", "stroke-width": 1.6, class: "pin-ring" }, g);
        el("circle", { cx: o.x, cy: o.y, r: sel ? 6.5 : 5, "stroke-width": 1.2, class: "pin-dot" }, g);
        if (lab) {
          const t = el("text", {
            x: lab.x, y: lab.y, "text-anchor": lab.anchor, "stroke-width": 3.5, "paint-order": "stroke",
            class: "city-label" + (sel ? " sel" : ""),
          }, g);
          t.textContent = TT(o.c.name);
        }
        g.addEventListener("click", () => { if (!moved) onSelect(o.c.id); });
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(o.c.id); } });
      });
    }

    svg.addEventListener("pointerdown", (e) => {
      cancelAnimationFrame(raf);
      // 注意：不在 pointerdown 时捕获指针。鼠标操作下 setPointerCapture 会把之后的 click 事件
      // 改派到 svg，导致城市点上的 click 监听收不到（桌面点击无效）。改为真正开始拖动时再捕获。
      drag = { x: e.clientX, y: e.clientY, r: rotRef.current.slice(), id: e.pointerId };
      moved = false;
    });
    svg.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 4) {
        moved = true;
        try { svg.setPointerCapture(drag.id); } catch (_) {}
      }
      if (!moved) return; // 阈值内的微小抖动：不旋转、不重绘，避免点击时圆点被重建
      const k = 0.35 / state.zoom;
      const r = [drag.r[0] - dx * k, Math.max(-80, Math.min(80, drag.r[1] + dy * k))];
      state.rot = r; rotRef.current = r; draw();
    });
    const endDrag = () => { drag = null; };
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("pointerleave", endDrag);

    return {
      draw,
      animateTo,
      setSelected(id, fly) {
        state.selected = id;
        const c = CITIES.find((x) => x.id === id);
        if (fly && c) animateTo([c.lng, Math.max(-60, Math.min(60, c.lat - 8))]);
        else draw();
      },
      refresh() { svg.setAttribute("aria-label", TT(D.ui.globeAria)); draw(); },
      setFilter(f) { state.filter = f; animateTo(D.centers[f] || D.centers.all); },
      zoomBy(dz) {
        state.zoom = Math.max(1, Math.min(3, Math.round((state.zoom + dz) * 10) / 10));
        draw();
        return state.zoom;
      },
    };
  }
  window.createGlobe = createGlobe;
  window.inFilter = inFilter;
})();
