/* Natural Earth basemap on canvas, with interactive SVG city markers. */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const D = window.SITE_DATA;
  const CITIES = D.cities;
  const TT = (x) => (window.tt ? window.tt(x) : (x && x.zh) || x);
  const SIZE = 520;
  const CENTER = SIZE / 2;
  const RADIUS = 236;
  const { feature, geoDistance, geoGraticule, geoOrthographic, geoPath } = GlobeGeo;
  const topology = window.GLOBE_TOPOLOGY;
  const land = feature(topology, topology.objects.land);
  const coast = feature(topology, topology.objects.coastline);
  const borders = feature(topology, topology.objects.borders);
  const grid = geoGraticule().step([30, 30])();

  function inFilter(city, filter) {
    return filter === "all" || city.region === filter;
  }

  function el(name, attrs, parent) {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    parent.appendChild(element);
    return element;
  }

  function createGlobe({ root, onSelect, selected, filter }) {
    const state = { center: D.centers.all.slice(), zoom: 1, selected, filter };
    let frame = 0;
    let drag = null;
    let moved = false;
    let basemapView = "";

    const canvas = document.createElement("canvas");
    canvas.className = "globe-basemap";
    canvas.width = canvas.height = SIZE * 2;
    canvas.setAttribute("aria-hidden", "true");
    root.appendChild(canvas);
    const context = canvas.getContext("2d");
    context.scale(2, 2);

    const svg = el("svg", {
      viewBox: `0 0 ${SIZE} ${SIZE}`,
      role: "group",
      "aria-label": TT(D.ui.globeAria),
      class: "globe-svg",
    }, root);
    const continents = el("g", { "aria-hidden": "true", class: "continents" }, svg);
    const pins = el("g", {}, svg);
    const labels = el("g", { "aria-hidden": "true", class: "city-labels" }, svg);
    const label = el("text", { class: "city-label" }, labels);

    const projection = geoOrthographic().translate([CENTER, CENTER]).precision(0.35);
    const path = geoPath(projection, context);
    const ocean = context.createRadialGradient(168, 130, 12, 236, 232, 300);
    ocean.addColorStop(0, "#1c3849");
    ocean.addColorStop(0.65, "#122636");
    ocean.addColorStop(1, "#080f19");
    const terrain = context.createLinearGradient(90, 72, 405, 462);
    terrain.addColorStop(0, "#365451");
    terrain.addColorStop(1, "#1d3335");
    const atmosphere = context.createRadialGradient(CENTER, CENTER, RADIUS * 0.73, CENTER, CENTER, RADIUS);
    atmosphere.addColorStop(0, "rgba(7, 16, 25, 0)");
    atmosphere.addColorStop(1, "rgba(7, 16, 25, 0.34)");

    function stroke(shape, color, width) {
      context.beginPath();
      path(shape);
      context.strokeStyle = color;
      context.lineWidth = width;
      context.stroke();
    }

    function drawBasemap() {
      context.clearRect(0, 0, SIZE, SIZE);
      context.save();
      context.beginPath();
      context.arc(CENTER, CENTER, RADIUS, 0, Math.PI * 2);
      context.clip();
      context.fillStyle = ocean;
      context.fillRect(0, 0, SIZE, SIZE);
      context.beginPath();
      path(land);
      context.fillStyle = terrain;
      context.fill();
      stroke(grid, "rgba(159, 200, 209, 0.10)", 0.65);
      stroke(borders, "#58716e", 0.56);
      stroke(coast, "#6a9290", 0.68);
      context.fillStyle = atmosphere;
      context.fillRect(0, 0, SIZE, SIZE);
      context.restore();
      context.beginPath();
      context.arc(CENTER, CENTER, RADIUS, 0, Math.PI * 2);
      context.strokeStyle = "#527180";
      context.lineWidth = 1;
      context.stroke();
    }

    function visiblePoint(location, inset) {
      if (geoDistance(state.center, location) >= Math.PI / 2) return null;
      const point = projection(location);
      return Math.hypot(point[0] - CENTER, point[1] - CENTER) <= RADIUS - inset ? point : null;
    }

    function showLabel(city, point) {
      if (!city) {
        label.textContent = "";
        return;
      }
      const [x, y] = point;
      label.setAttribute("x", x);
      label.setAttribute("y", y > 45 ? y - 12 : y + 22);
      label.textContent = TT(city.name);
      const box = label.getBBox();
      const adjustment = Math.max(0, 8 - box.x) - Math.max(0, box.x + box.width - SIZE + 8);
      label.setAttribute("x", x + adjustment);
    }

    function draw() {
      const [longitude, latitude] = state.center;
      const view = `${longitude},${latitude},${state.zoom}`;
      if (view !== basemapView) {
        projection.rotate([-longitude, -latitude]).scale(RADIUS * state.zoom);
        drawBasemap();
        basemapView = view;
      }

      continents.replaceChildren();
      if (state.zoom === 1) {
        for (const continent of D.continents) {
          const point = visiblePoint([continent.lon, continent.lat], 29);
          if (!point) continue;
          el("text", { x: point[0], y: point[1], class: "cont-label" }, continents).textContent = TT(continent.name);
        }
      }

      const focused = document.activeElement?.dataset.city;
      const ordered = CITIES.filter((city) => inFilter(city, state.filter));
      const selectedIndex = ordered.findIndex((city) => city.id === state.selected);
      if (selectedIndex >= 0) ordered.push(...ordered.splice(selectedIndex, 1));
      let selectedCity, selectedPoint, focusTarget;
      pins.replaceChildren();
      for (const city of ordered) {
        const point = visiblePoint([city.lng, city.lat], 5);
        if (!point) continue;
        const [x, y] = point;
        const active = city.id === state.selected;
        const marker = el("g", {
          class: `pin k-${city.kind}`,
          tabindex: 0,
          role: "button",
          "aria-label": TT(city.name),
          "aria-pressed": active,
          "data-city": city.id,
        }, pins);
        if (city.id === focused) focusTarget = marker;
        el("circle", { cx: x, cy: y, r: 7.5, class: "pin-hit" }, marker);
        if (active) {
          selectedCity = city;
          selectedPoint = point;
          el("circle", { cx: x, cy: y, r: 8, class: "pin-ring" }, marker);
        }
        el("circle", { cx: x, cy: y, r: active ? 4.5 : 3.2, class: "pin-dot" }, marker);
        marker.addEventListener("pointerenter", () => { if (!drag) showLabel(city, point); });
        marker.addEventListener("pointerleave", () => showLabel(selectedCity, selectedPoint));
        marker.addEventListener("focus", () => showLabel(city, point));
        marker.addEventListener("blur", () => showLabel(selectedCity, selectedPoint));
        marker.addEventListener("click", () => { if (!moved) onSelect(city.id); });
        marker.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onSelect(city.id);
        });
      }
      showLabel(selectedCity, selectedPoint);
      focusTarget?.focus({ preventScroll: true });
    }

    function animateTo(target) {
      cancelAnimationFrame(frame);
      const [longitude, latitude] = state.center;
      const delta = ((target[0] - longitude) % 360 + 540) % 360 - 180;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        state.center = [longitude + delta, target[1]];
        draw();
        return;
      }
      const start = performance.now();
      function step(now) {
        const progress = Math.min(1, (now - start) / 550);
        const eased = progress * progress * (3 - 2 * progress);
        state.center = [longitude + delta * eased, latitude + (target[1] - latitude) * eased];
        draw();
        if (progress < 1) frame = requestAnimationFrame(step);
      }
      frame = requestAnimationFrame(step);
    }

    svg.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      cancelAnimationFrame(frame);
      drag = { x: event.clientX, y: event.clientY, center: state.center, id: event.pointerId };
      moved = false;
    });
    svg.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 4) {
        moved = true;
        svg.setPointerCapture(drag.id);
      }
      if (!moved) return;
      const speed = 0.35 * SIZE / (svg.clientWidth * state.zoom);
      const latitude = Math.max(-85, Math.min(85, drag.center[1] + dy * speed));
      state.center = [drag.center[0] - dx * speed, latitude];
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    const endDrag = (event) => { if (drag?.id === event.pointerId) drag = null; };
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("pointerleave", endDrag);

    return {
      animateTo,
      setSelected(id, fly) {
        state.selected = id;
        const city = CITIES.find((candidate) => candidate.id === id);
        if (fly && city) animateTo([city.lng, city.lat]);
        else draw();
      },
      refresh() { svg.setAttribute("aria-label", TT(D.ui.globeAria)); draw(); },
      setFilter(value) { state.filter = value; animateTo(D.centers[value] || D.centers.all); },
      zoomBy(delta) {
        if (!delta) return state.zoom;
        const zoom = Math.max(1, Math.min(3, state.zoom + delta));
        const city = CITIES.find((candidate) => candidate.id === state.selected);
        if (zoom > state.zoom && city) {
          const location = [city.lng, city.lat];
          const point = visiblePoint(location, 5);
          if (point && Math.hypot(point[0] - CENTER, point[1] - CENTER) * zoom / state.zoom > RADIUS - 18) {
            state.center = location;
          }
        }
        state.zoom = zoom;
        draw();
        return zoom;
      },
    };
  }
  window.createGlobe = createGlobe;
  window.inFilter = inFilter;
})();
