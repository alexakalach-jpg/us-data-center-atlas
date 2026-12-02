"use strict";

const { states, facilities, policies, trend, treemap } = window.ATLAS;
const topology = window.BOUNDARIES;
const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const typeClass = { Ban: "ban", Moratorium: "mor", Zoning: "zone", Other: "other", Total: "chart-total" };
const types = Object.keys(typeClass).slice(0, 4);
const stateName = new Map(states.map(([, code, name]) => [code, name]));
const stateCode = new Map(states.map(([, code, name]) => [name, code]));
const eligible = new Set(states.map(([id]) => id));
const countyGeometry = topology.objects.counties.geometries.filter((shape) => eligible.has(shape.id.slice(0, 2)));
const stateGeometry = topology.objects.states.geometries.filter((shape) => eligible.has(shape.id));
const arcs = topology.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    const { scale, translate } = topology.transform;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]].map((value) => value.toFixed(1)).join(",");
  });
});
const project = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function shape(tag, attributes) {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}
function geometryPath(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.arcs] : geometry.arcs;
  return polygons.flatMap((polygon) => polygon.map((ring) => {
    const coordinates = ring.flatMap((id, index) => {
      const arc = id >= 0 ? arcs[id] : [...arcs[~id]].reverse();
      return index ? arc.slice(1) : arc;
    });
    return "M" + coordinates.join("L") + "Z";
  })).join("");
}
function groupBy(rows, getKey) {
  const groups = new Map();
  for (const row of rows) {
    const key = getKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}
function listButton(label, action) {
  const button = node("button", label, "list-btn");
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}
function externalLinks(urls, label) {
  return urls.map((url, index) => {
    const link = node("a", urls.length === 1 ? label : `${label} ${index + 1}`);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return node("li").appendChild(link).parentElement;
  });
}
function activate(element, action) {
  element.setAttribute("role", "button");
  element.setAttribute("tabindex", "0");
  element.addEventListener("click", action);
  element.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  });
}
function mapViewport(id, label) {
  const root = $(id);
  const svg = shape("svg", { viewBox: "0 0 975 610", "aria-label": label, role: "group" });
  const layer = shape("g", {});
  const controls = node("div", undefined, "zoom");
  const hint = node("div", "Alaska and Hawaii shown as insets", "map-label");
  const tooltip = node("div", undefined, "map-tooltip");
  tooltip.hidden = true;
  let scale = 1;
  let center = [487.5, 305];
  function update() {
    const width = 975 / scale;
    const height = 610 / scale;
    center = [Math.max(width / 2, Math.min(975 - width / 2, center[0])), Math.max(height / 2, Math.min(610 - height / 2, center[1]))];
    svg.setAttribute("viewBox", [center[0] - width / 2, center[1] - height / 2, width, height].join(" "));
  }
  for (const [text, name, action] of [
    ["+", "Zoom in", () => { scale = Math.min(8, scale * 1.45); }],
    ["−", "Zoom out", () => { scale = Math.max(1, scale / 1.45); }],
    ["↺", "Reset map view", () => { scale = 1; center = [487.5, 305]; }]
  ]) {
    const button = node("button", text);
    button.type = "button";
    button.setAttribute("aria-label", name);
    button.addEventListener("click", () => { action(); update(); });
    controls.append(button);
  }
  let drag;
  svg.addEventListener("pointerdown", (event) => {
    if (scale <= 1 || event.target.closest("[role=button]")) return;
    drag = { x: event.clientX, y: event.clientY, center: [...center] };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const factor = 975 / scale / svg.getBoundingClientRect().width;
    center = [drag.center[0] - (event.clientX - drag.x) * factor, drag.center[1] - (event.clientY - drag.y) * factor];
    update();
  });
  for (const event of ["pointerup", "pointercancel"]) svg.addEventListener(event, () => { drag = null; });
  svg.append(layer);
  root.append(svg, controls, hint, tooltip);
  return {
    layer,
    focus(x, y) { scale = Math.max(scale, 3); center = [x, y]; update(); },
    reset() { scale = 1; center = [487.5, 305]; tooltip.hidden = true; update(); },
    tip(element, getLabel) {
      element.addEventListener("pointermove", (event) => {
        const label = getLabel();
        tooltip.hidden = !label;
        if (!label) return;
        const bounds = root.getBoundingClientRect();
        tooltip.textContent = label;
        tooltip.style.left = Math.max(4, Math.min(event.clientX - bounds.left + 12, bounds.width - tooltip.offsetWidth - 4)) + "px";
        tooltip.style.top = Math.max(4, event.clientY - bounds.top - 34) + "px";
      });
      element.addEventListener("pointerleave", () => { tooltip.hidden = true; });
    }
  };
}
function showStats(element, items) {
  element.replaceChildren(...items.map(([value, label]) => {
    const card = node("div", undefined, "stat");
    card.append(node("strong", fmt.format(value)), node("span", label));
    return card;
  }));
}
function tableRows(element, groups, makeRow) {
  const sorted = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  element.replaceChildren(...sorted.map(([key, rows]) => {
    const [title, action, counts] = makeRow(key, rows);
    const tr = node("tr");
    const state = node("td");
    state.append(listButton(title, action));
    tr.append(state, ...counts.map((value) => node("td", value === null ? "—" : fmt.format(value))));
    return tr;
  }));
}
function addOptions(select, options) {
  for (const [value, label] of options) select.add(new Option(label, value));
}
function fillDetail(panel, heading, description) {
  panel.replaceChildren(node("h3", heading), node("p", description));
}
function addInfo(panel, pairs) {
  const data = node("dl");
  for (const [label, value] of pairs) {
    const entry = node("div");
    entry.append(node("dt", label), node("dd", value || "Unreported"));
    data.append(entry);
  }
  panel.append(data);
}
function facilityMap() {
  const view = mapViewport("facility-map", "Map of operating U.S. data centers");
  const detail = $("facility-detail");
  const state = $("facility-state");
  const size = $("facility-size");
  const search = $("facility-search");
  const pushback = $("pushback-only");
  const isPush = (f) => /^yes$/i.test(f.pushback || "");
  const isLarge = (f) => /hyperscale|mega/i.test(f.size || "");
  const radius = (f) => ({ Mega: 10, Hyperscale: 8, Large: 6.5, Medium: 5.4, Small: 4.4 }[(f.size || "").split(" ")[0]] || 3.4);
  const names = [...stateName].sort((a, b) => a[1].localeCompare(b[1]));
  addOptions(state, names);
  const sizes = [...new Set(facilities.map((f) => f.size || "Unknown"))].sort();
  addOptions(size, sizes.map((value) => [value, value]));
  for (const item of stateGeometry) view.layer.append(shape("path", { d: geometryPath(item), class: "state-shape" }));
  const pointsLayer = shape("g", {});
  view.layer.append(pointsLayer);
  const markers = new Map();
  let selected;
  function select(f, focus = false) {
    markers.get(selected)?.classList.remove("selected");
    selected = f;
    const marker = markers.get(f);
    marker?.classList.add("selected");
    if (focus && marker) view.focus(Number(marker.getAttribute("cx")), Number(marker.getAttribute("cy")));
    fillDetail(detail, f.name || "Operating facility", [f.city, stateName.get(f.state)].filter(Boolean).join(", "));
    addInfo(detail, [["Address", f.street], ["County", f.county], ["Operator", f.operator], ["Size class", f.size], ["Reported MW", f.mw_label], ["Location confidence", f.confidence], ["Community pushback", f.pushback]]);
    const links = [...externalLinks(f.sources, "Facility source"), ...externalLinks(f.groups, "Community or petition link")];
    if (links.length) {
      const list = node("ul");
      list.append(...links);
      detail.append(list);
    }
  }
  for (const f of [...facilities].sort((a, b) => radius(b) - radius(a))) {
    const point = f.lat === null || f.lon === null ? null : project([f.lon, f.lat]);
    if (!point) continue;
    const marker = shape("circle", {
      cx: point[0], cy: point[1], r: radius(f),
      class: `point ${isPush(f) ? "push" : ""} ${/^high$/i.test(f.confidence || "") ? "" : "low"}`,
      "aria-label": [f.name, f.city, f.state].filter(Boolean).join(", ")
    });
    activate(marker, () => select(f));
    view.tip(marker, () => [f.name, f.city].filter(Boolean).join(" · "));
    markers.set(f, marker);
    pointsLayer.append(marker);
  }
  function render() {
    const query = search.value.trim().toLowerCase();
    const visible = facilities.filter((f) =>
      (!state.value || f.state === state.value) &&
      (!size.value || (f.size || "Unknown") === size.value) &&
      (!pushback.checked || isPush(f)) &&
      (!query || [f.name, f.operator, f.city, f.county, f.state].join(" ").toLowerCase().includes(query))
    );
    const visibleSet = new Set(visible);
    for (const [facility, marker] of markers) marker.style.display = visibleSet.has(facility) ? "" : "none";
    showStats($("facility-stats"), [[visible.length, "Operating facilities"], [new Set(visible.map((f) => f.state)).size, "States represented"], [visible.filter(isPush).length, "Sites with reported pushback"]]);
    tableRows($("facility-table"), groupBy(visible, (f) => f.state), (code, rows) => {
      const logged = rows.filter((f) => f.mw !== null);
      return [stateName.get(code) || code, () => { state.value = state.value === code ? "" : code; view.reset(); render(); }, [rows.length, rows.filter(isLarge).length, logged.length, logged.length ? logged.reduce((total, f) => total + f.mw, 0) : null]];
    });
    if (visibleSet.has(selected)) return;
    markers.get(selected)?.classList.remove("selected");
    selected = undefined;
    fillDetail(detail, visible.length ? "Explore facilities" : "No matching facilities", visible.length ? "Select a marker, or use the filters to list facilities." : "Change or clear the filters to see more sites.");
    if (visible.length && (query || state.value || size.value || pushback.checked)) {
      const list = node("ul");
      for (const f of visible) {
        const item = node("li");
        item.append(listButton([f.name, f.city].filter(Boolean).join(" · "), () => select(f, true)));
        list.append(item);
      }
      detail.append(list);
    }
  }
  for (const input of [state, size, pushback]) input.addEventListener("change", render);
  search.addEventListener("input", render);
  $("facility-reset").addEventListener("click", () => {
    state.value = size.value = search.value = "";
    pushback.checked = false;
    selected = undefined;
    for (const marker of markers.values()) marker.classList.remove("selected");
    view.reset();
    render();
  });
  render();
}
function policyMap() {
  const view = mapViewport("policy-map", "Map of recorded local data center actions by county");
  const state = $("policy-state");
  const type = $("policy-type");
  const hide = $("hide-expired");
  const detail = $("policy-detail");
  const countyNames = new Map(countyGeometry.map((geo) => [geo.id, geo.properties.name]));
  const countyElements = new Map();
  const priority = ["ban", "mor", "exp", "zone", "other"];
  let byCounty = new Map();
  let selected;
  addOptions(type, types.map((value) => [value, value]));
  addOptions(state, [...stateCode].sort((a, b) => a[0].localeCompare(b[0])).map(([name, code]) => [code, name]));
  for (const geometry of countyGeometry) {
    const { id } = geometry;
    const path = shape("path", { d: geometryPath(geometry), class: "county-shape" });
    path.addEventListener("click", () => { if (byCounty.has(id)) select(id); });
    path.addEventListener("keydown", (event) => {
      if (byCounty.has(id) && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        select(id);
      }
    });
    view.tip(path, () => byCounty.has(id) ? `${countyNames.get(id)} · ${byCounty.get(id).length} actions` : "");
    countyElements.set(id, path);
    view.layer.append(path);
  }
  for (const item of stateGeometry) view.layer.append(shape("path", { d: geometryPath(item), class: "state-outline" }));
  function showActions(heading, rows) {
    fillDetail(detail, heading, `${rows.length} recorded ${rows.length === 1 ? "action" : "actions"} in the current selection.`);
    const list = node("ul");
    for (const policy of [...rows].sort((a, b) => (b.date || "").localeCompare(a.date || ""))) {
      const li = node("li");
      li.append(node("strong", policy.name), node("p", [policy.locality, policy.type + (policy.expired ? " (expired)" : ""), policy.date || "Date unreported"].join(" · ")));
      if (policy.end) li.append(node("p", "Recorded end date " + policy.end));
      const links = externalLinks(policy.sources, "View source");
      if (links.length) {
        const sources = node("ul");
        sources.append(...links);
        li.append(sources);
      }
      list.append(li);
    }
    detail.append(list);
  }
  function select(id) {
    countyElements.get(selected)?.classList.remove("selected");
    selected = id;
    countyElements.get(id).classList.add("selected");
    showActions(countyNames.get(id), byCounty.get(id));
  }
  function render() {
    const visible = policies.filter((p) =>
      (!state.value || stateCode.get(p.state) === state.value) && (!type.value || p.type === type.value) && (!hide.checked || !p.expired)
    );
    byCounty = new Map();
    for (const record of visible) {
      for (const county of record.fips) {
        if (!byCounty.has(county)) byCounty.set(county, []);
        byCounty.get(county).push(record);
      }
    }
    for (const [id, path] of countyElements) {
      const rows = byCounty.get(id);
      path.setAttribute("class", "county-shape");
      if (!rows) {
        for (const attr of ["data-active", "tabindex", "role", "aria-label"]) path.removeAttribute(attr);
        continue;
      }
      const categories = new Set(rows.map((p) => p.expired ? "exp" : typeClass[p.type]));
      path.classList.add(priority.find((value) => categories.has(value)));
      path.setAttribute("data-active", "");
      path.setAttribute("tabindex", "0");
      path.setAttribute("role", "button");
      path.setAttribute("aria-label", `${countyNames.get(id)}, ${rows[0].state}, ${rows.length} actions`);
    }
    showStats($("policy-stats"), [[visible.length, "Local actions"], [byCounty.size, "Counties represented"], [visible.filter((p) => p.type === "Moratorium").length, "Moratoria"]]);
    tableRows($("policy-table"), groupBy(visible, (p) => p.state), (name, rows) => [
      name, () => { state.value = state.value === stateCode.get(name) ? "" : stateCode.get(name); selected = undefined; view.reset(); render(); },
      [rows.length, ...types.map((t) => rows.filter((p) => p.type === t).length)]
    ]);
    if (byCounty.has(selected)) select(selected);
    else {
      selected = undefined;
      if (visible.length && (state.value || type.value || hide.checked)) showActions("Matching local actions", visible);
      else fillDetail(detail, visible.length ? "Explore local actions" : "No matching actions", visible.length ? "Select a colored county to see the policy records and check their sources." : "Change or clear the filters to see more records.");
    }
  }
  for (const element of [state, type, hide]) element.addEventListener("change", () => { selected = undefined; render(); });
  const legend = $("policy-legend");
  for (const [label, cls, value] of [["Ban", "ban", "Ban"], ["Moratorium", "mor", "Moratorium"], ["Expired moratorium", "exp", null], ["Zoning / land use", "zone", "Zoning"], ["Other", "other", "Other"]]) {
    const item = value ? node("button", label) : node("span", label);
    if (value) {
      item.type = "button";
      item.addEventListener("click", () => { type.value = type.value === value ? "" : value; selected = undefined; render(); });
    }
    item.prepend(node("i", undefined, cls));
    legend.append(item);
  }
  $("policy-reset").addEventListener("click", () => {
    state.value = type.value = "";
    hide.checked = false;
    selected = undefined;
    view.reset();
    render();
  });
  render();
}
function annualChart() {
  const svg = shape("svg", { viewBox: "0 0 480 250", role: "img", "aria-label": "Annual local actions rose from 67 in 2025 to 372 recorded so far in 2026, driven mainly by moratoria." });
  const legend = $("annual-legend");
  const x = (i) => 38 + i * 61;
  const y = (n) => 222 - n * .5;
  function text(label, xpos, ypos, anchor = "end") {
    const item = shape("text", { x: xpos, y: ypos, class: "chart-text", "text-anchor": anchor });
    item.textContent = label;
    svg.append(item);
  }
  for (const value of [0, 100, 200, 300, 400]) {
    svg.append(shape("line", { x1: 38, x2: 465, y1: y(value), y2: y(value), class: "chart-axis" }));
    text(value, 33, y(value) + 3);
  }
  trend.forEach(([year], index) => text(year, x(index), 242, "middle"));
  [...types, "Total"].forEach((name, index) => {
    const cls = typeClass[name];
    const coordinates = trend.map((row, i) => [x(i), y(row[index + 1])]);
    svg.append(shape("polyline", { points: coordinates.map((point) => point.join(",")).join(" "), fill: "none", stroke: "var(--swatch)", class: cls, "stroke-width": name === "Total" ? 3 : 1.7 }));
    coordinates.forEach(([cx, cy], i) => {
      const dot = shape("circle", { cx, cy, r: 2.5, class: cls, fill: "var(--swatch)" });
      const title = shape("title", {});
      title.textContent = `${trend[i][0]} · ${name} · ${trend[i][index + 1]}`;
      dot.append(title);
      svg.append(dot);
    });
    const key = node("span", name);
    key.prepend(node("i", undefined, cls));
    legend.append(key);
  });
  $("annual-chart").append(svg);
}
function partition(items, rect, draw) {
  if (items.length === 1) return draw(items[0], rect);
  const total = items.reduce((sum, item) => sum + item.count, 0);
  let split = 1;
  let subtotal = items[0].count;
  while (split < items.length - 1 && subtotal + items[split].count / 2 < total / 2) {
    subtotal += items[split++].count;
  }
  const [x, y, width, height] = rect;
  const ratio = subtotal / total;
  if (width >= height) {
    partition(items.slice(0, split), [x, y, width * ratio, height], draw);
    partition(items.slice(split), [x + width * ratio, y, width * (1 - ratio), height], draw);
  } else {
    partition(items.slice(0, split), [x, y, width, height * ratio], draw);
    partition(items.slice(split), [x, y + height * ratio, width, height * (1 - ratio)], draw);
  }
}
function stateTreemap() {
  const svg = shape("svg", { viewBox: "0 0 480 250", role: "group", "aria-label": "Treemap of local actions by state and type" });
  const groups = [...groupBy(treemap, (row) => row[0])].map(([state, rows]) => ({
    state, count: rows.reduce((total, row) => total + row[2], 0),
    rows: rows.map(([, type, count]) => ({ type, count })).sort((a, b) => b.count - a.count)
  })).sort((a, b) => b.count - a.count);
  partition(groups, [0, 8, 480, 234], (group, area) => {
    partition(group.rows, area, (item, [x, y, width, height]) => {
      const label = `${group.state} · ${item.type} · ${item.count} ${item.count === 1 ? "action" : "actions"}`;
      const tile = shape("rect", { x, y, width, height, class: "tile " + typeClass[item.type], "aria-label": label });
      const title = shape("title", {});
      title.textContent = label;
      tile.append(title);
      activate(tile, () => { $("treemap-selection").textContent = label; });
      svg.append(tile);
      if (item === group.rows[0] && width > 30 && height > 18) {
        const caption = shape("text", { x: x + 5, y: y + 15, class: "tile-label" });
        caption.textContent = stateCode.get(group.state) || group.state;
        svg.append(caption);
      }
    });
  });
  $("treemap-chart").append(svg);
}
function showPage() {
  const routes = ["operating", "restrictions", "howto"];
  const id = location.hash.slice(1);
  const active = routes.includes(id) ? id : "operating";
  for (const route of routes) $(route).hidden = route !== active;
  for (const link of document.querySelectorAll(".nav a")) {
    if (link.hash === "#" + active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", showPage);
showPage();
facilityMap();
policyMap();
annualChart();
stateTreemap();
