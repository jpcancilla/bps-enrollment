/* Boston Public Schools Enrollment Trends
 * District history is bundled in data/district.json.
 * School records come from data/schools.json if present (see scripts/refresh_data.py),
 * otherwise live from the Massachusetts Education-to-Career open data API.
 */
(function () {
  "use strict";

  const API = "https://educationtocareer.data.mass.gov/resource/t8td-gens.json";
  const DISTRICT_CODE = "00350000";
  const SCHOOL_START = 2021;
  const GRADE_KEYS = ["pk", "k", "g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8", "g9", "g10", "g11", "g12"];
  const GRADE_LABELS = ["PK", "K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
  // BPS grade names: K0 and K1 are the two pre-K years (reported together by the state as PK); K2 is kindergarten.
  const BANDS = [
    { label: "K0–K1", keys: ["pk"] },
    { label: "K2–6", keys: ["k", "g1", "g2", "g3", "g4", "g5", "g6"] },
    { label: "Grades 7–8", keys: ["g7", "g8"] },
    { label: "Grades 9–12", keys: ["g9", "g10", "g11", "g12"] },
  ];

  const fmt = new Intl.NumberFormat("en-US");
  const pct = (v, d = 1) => (v * 100).toFixed(d) + "%";
  const signedPct = (v, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%";
  const signedNum = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt.format(Math.abs(v));
  const num = (r, k) => (r && r[k] != null && r[k] !== "" ? Number(r[k]) : null);
  const schoolYear = (y) => `${y - 1}–${String(y).slice(2)}`;
  const $ = (id) => document.getElementById(id);

  const charts = {};
  let district = [];
  let schools = [];
  let trendRange = "all";
  let sortKey = "chg";
  let sortDir = 1;
  let selectedCode = null;
  let levelFilter = "all";
  let typeFilter = "all";
  let TYPES = { types: { open: { label: "Open enrollment", adj: "open-enrollment" } }, charter_districts: {}, schools: {} };
  const TYPE_ORDER = ["open", "special", "charter", "day"];
  const typeLabel = (id) => (TYPES.types[id] || {}).label || id;
  let schoolLatestYear = null;

  // School grade bands: the same bands as the grade-level chart. A school belongs to every band
  // it enrolls students in (latest reported year), so a PK–8 school counts under K0–K1, K2–6 and 7–8.
  const LEVELS = BANDS.map((b, i) => ({
    id: "b" + i,
    label: b.label,
    keys: b.keys,
    plural: `schools serving ${/^Grades/.test(b.label) ? b.label.toLowerCase() : b.label}`,
    one: `school serving ${/^Grades/.test(b.label) ? b.label.toLowerCase() : b.label}`,
  }));
  const shortBand = (label) => label.replace(/^Grades /, "");

  // ---------- theme ----------
  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function theme() {
    return {
      text: css("--text-primary"),
      text2: css("--text-secondary"),
      grid: css("--grid"),
      surface: css("--surface-1"),
      s: [css("--series-1"), css("--series-2"), css("--series-3"), css("--series-4")],
    };
  }
  function baseOptions(t, { yTitle, yFmt, yMin, yMax, legend } = {}) {
    if (legend === "direct" && window.innerWidth < 600) legend = true;
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      layout: { padding: { right: legend === "direct" ? 122 : 8 } },
      plugins: {
        legend: legend === false ? { display: false } : {
          display: true, position: "top", align: "start",
          labels: { color: t.text2, boxWidth: 14, boxHeight: 2, usePointStyle: false, font: { size: 12 } },
        },
        tooltip: {
          backgroundColor: t.surface, titleColor: t.text, bodyColor: t.text, borderColor: t.grid, borderWidth: 1,
          padding: 10, boxWidth: 10, boxHeight: 10,
          callbacks: { label: (c) => ` ${c.dataset.label}: ${yFmt ? yFmt(c.parsed.y) : fmt.format(c.parsed.y)}` },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: t.text2, maxRotation: 0, autoSkipPadding: 12 }, border: { color: t.grid } },
        y: {
          min: yMin, max: yMax,
          grid: { color: t.grid }, border: { display: false },
          ticks: { color: t.text2, callback: (v) => (yFmt ? yFmt(v) : fmt.format(v)) },
          title: yTitle ? { display: true, text: yTitle, color: t.text2 } : undefined,
        },
      },
      elements: { line: { borderWidth: 2, tension: 0 }, point: { radius: 0, hoverRadius: 5, hitRadius: 10 } },
    };
  }
  // Writes each series' name at the end of its line (direct labels, text in text color).
  const directLabels = {
    id: "directLabels",
    afterDatasetsDraw(chart, _a, opts) {
      if (!opts || !opts.enabled || window.innerWidth < 600) return;
      const { ctx } = chart;
      const placed = [];
      chart.data.datasets.forEach((ds, i) => {
        const meta = chart.getDatasetMeta(i);
        if (meta.hidden) return;
        const pts = meta.data.filter((p, j) => ds.data[j] != null);
        const last = pts[pts.length - 1];
        if (!last) return;
        let y = last.y;
        placed.forEach((py) => { if (Math.abs(py - y) < 14) y = py + (y >= py ? 14 : -14); });
        placed.push(y);
        ctx.save();
        ctx.fillStyle = ds.borderColor;
        ctx.fillRect(last.x + 6, y - 1, 8, 2);
        ctx.fillStyle = opts.color;
        ctx.font = "12px -apple-system, Segoe UI, Roboto, sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText(ds.label, last.x + 18, y);
        ctx.restore();
      });
    },
  };
  Chart.register(directLabels);

  function draw(id, config) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($(id), config);
  }
  function line(label, data, color, extra = {}) {
    return Object.assign({ label, data, borderColor: color, backgroundColor: color, spanGaps: false, pointBackgroundColor: color }, extra);
  }

  // ---------- district ----------
  function prepDistrict(rows) {
    return rows.map((r) => {
      const o = { year: Number(r.sy), total: num(r, "total_cnt") };
      GRADE_KEYS.forEach((g) => (o[g] = num(r, g + "_cnt") || 0));
      o.swd = num(r, "swd_cnt"); o.el = num(r, "el_cnt"); o.hn = num(r, "hn_cnt");
      return o;
    }).filter((r) => r.total).sort((a, b) => a.year - b.year);
  }

  function renderHeadline() {
    const latest = district[district.length - 1];
    const prev = district[district.length - 2];
    const base = district.find((r) => r.year === latest.year - 10);
    const peak = district.reduce((m, r) => (r.total > m.total ? r : m));
    const sincePeak = latest.total / peak.total - 1;
    const tenYr = latest.total / base.total - 1;
    const oneYr = latest.total / prev.total - 1;
    const swdNow = latest.swd / latest.total, swdThen = base.swd / base.total;

    $("headline").textContent = `Boston Public Schools has ${Math.round(Math.abs(sincePeak) * 100)}% fewer students than in ${peak.year}`;
    $("lede").textContent =
      `Enrollment fell from ${fmt.format(peak.total)} in ${schoolYear(peak.year)}, the highest count in state data going back to ${district[0].year}, to ${fmt.format(latest.total)} in ${schoolYear(latest.year)}. ` +
      `Elementary grades are shrinking fastest. The share of students with disabilities has risen, from ${pct(swdThen)} to ${pct(swdNow)} over the last decade, ` +
      `which matters for staffing, space and budgets.`;

    const kpi = (label, value, ctx, cls = "") =>
      `<div class="kpi"><p class="label">${label}</p><p class="value ${cls}">${value}</p><p class="ctx">${ctx}</p></div>`;
    $("kpis").innerHTML =
      kpi(`Students, ${schoolYear(latest.year)}`, fmt.format(latest.total), `October 1 count`) +
      kpi("Change in one year", signedPct(oneYr), `${signedNum(latest.total - prev.total)} students`, oneYr < 0 ? "down" : "up") +
      kpi("Change in 10 years", signedPct(tenYr), `since ${schoolYear(base.year)}`, tenYr < 0 ? "down" : "up") +
      kpi("Students with disabilities", pct(swdNow), `up from ${pct(swdThen)} in ${schoolYear(base.year)}`);
  }

  function renderTrend() {
    const t = theme();
    const latest = district[district.length - 1].year;
    const rows = trendRange === "all" ? district : district.filter((r) => r.year >= latest - 10);
    const opts = baseOptions(t, { legend: false });
    opts.plugins.tooltip.callbacks.title = (items) => `${schoolYear(Number(items[0].label))} school year`;
    const full = trendRange === "all";
    opts.scales.y.beginAtZero = full;
    draw("c-trend", {
      type: "line",
      data: {
        labels: rows.map((r) => r.year),
        datasets: [line("Total enrollment", rows.map((r) => r.total), t.s[0],
          full ? { fill: { target: "origin" }, backgroundColor: t.s[0] + "1f" } : { pointRadius: 3 })],
      },
      options: opts,
    });
    document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.range === trendRange)));
  }

  function renderDistrictTable() {
    const head = `<thead><tr><th scope="col">School year</th><th scope="col" class="num">Total</th>${GRADE_LABELS.map((g) => `<th scope="col" class="num">${g}</th>`).join("")}<th scope="col" class="num">With disabilities</th><th scope="col" class="num">English learners</th></tr></thead>`;
    const body = district.slice().reverse().map((r) =>
      `<tr><td>${schoolYear(r.year)}</td><td class="num">${fmt.format(r.total)}</td>${GRADE_KEYS.map((g) => `<td class="num">${fmt.format(r[g])}</td>`).join("")}<td class="num">${r.swd != null ? fmt.format(r.swd) : "—"}</td><td class="num">${r.el != null ? fmt.format(r.el) : "—"}</td></tr>`
    ).join("");
    $("t-district").innerHTML = head + `<tbody>${body}</tbody>`;
  }

  function renderGrades() {
    const t = theme();
    const start = district[district.length - 1].year - 10;
    const rows = district.filter((r) => r.year >= start);
    const sum = (r, keys) => keys.reduce((s, k) => s + r[k], 0);
    const series = BANDS.map((b) => {
      const base = sum(rows[0], b.keys);
      return { label: b.label, idx: rows.map((r) => (sum(r, b.keys) / base) * 100), base, last: sum(rows[rows.length - 1], b.keys) };
    });
    const worst = series.reduce((m, s) => (s.last / s.base < m.last / m.base ? s : m));
    $("grade-callout").textContent =
      `Since ${schoolYear(start)}, ${/^Grades/.test(worst.label) ? worst.label.toLowerCase() : worst.label} lost the most ground (${signedPct(worst.last / worst.base - 1)}, ` +
      `${fmt.format(worst.base)} → ${fmt.format(worst.last)} students). Smaller elementary classes today mean smaller middle and high school classes later.`;
    const opts = baseOptions(t, { legend: "direct", yFmt: (v) => Math.round(v) });
    opts.plugins.directLabels = { enabled: true, color: t.text };
    opts.plugins.tooltip.callbacks.label = (c) => ` ${c.dataset.label}: ${c.parsed.y.toFixed(1)} (${fmt.format(Math.round(series[c.datasetIndex].base * c.parsed.y / 100))} students)`;
    opts.scales.y.title = { display: true, text: `Index (${start} = 100)`, color: t.text2 };
    draw("c-grades", {
      type: "line",
      data: { labels: rows.map((r) => r.year), datasets: series.map((s, i) => line(s.label, s.idx, t.s[i])) },
      options: opts,
    });
  }

  function renderGroups() {
    const t = theme();
    const rows = district.filter((r) => r.year >= 2011);
    const first = rows.find((r) => r.year === district[district.length - 1].year - 10);
    const last = rows[rows.length - 1];
    const swdChg = last.swd / first.swd - 1, totChg = last.total / first.total - 1;
    const genEd = (r) => r.total - r.el - r.swd;
    $("group-callout").textContent =
      `Total enrollment changed ${signedPct(totChg)} since ${schoolYear(first.year)}, while the number of students with disabilities changed ${signedPct(swdChg)} ` +
      `(${fmt.format(first.swd)} → ${fmt.format(last.swd)}). Fewer students overall does not mean proportionally less special education demand. ` +
      `The minimum count of general education students fell from ${fmt.format(genEd(first))} to ${fmt.format(genEd(last))} (${signedPct(genEd(last) / genEd(first) - 1)}), well beyond the drop in total enrollment.`;
    const opts = baseOptions(t, { legend: "direct", yFmt: (v) => pct(v, 0), yMin: 0 });
    opts.plugins.directLabels = { enabled: true, color: t.text };
    opts.plugins.tooltip.callbacks.label = (c) => ` ${c.dataset.label}: ${pct(c.parsed.y)}`;
    draw("c-groups", {
      type: "line",
      data: {
        labels: rows.map((r) => r.year),
        datasets: [
          line("High needs", rows.map((r) => (r.hn ? r.hn / r.total : null)), t.s[0]),
          line("English learners", rows.map((r) => r.el / r.total), t.s[1]),
          line("With disabilities", rows.map((r) => r.swd / r.total), t.s[2]),
          line("General ed. (min.)", rows.map((r) => (r.total - r.el - r.swd) / r.total), t.s[3], { borderDash: [6, 4] }),
        ],
      },
      options: opts,
    });
  }

  // ---------- schools ----------
  async function loadSchools() {
    try {
      const local = await fetch("data/schools.json", { cache: "no-cache" });
      if (local.ok) return { rows: await local.json(), source: "local" };
    } catch (_) { /* fall through to API */ }
    const fields = ["sy", "dist_code", "org_code", "org_name", "total_cnt", "el_cnt", "swd_cnt", "hn_cnt", ...GRADE_KEYS.map((g) => g + "_cnt")];
    const params = new URLSearchParams({
      $select: fields.join(","),
      $where: `dist_code in(${[DISTRICT_CODE, ...Object.keys(TYPES.charter_districts)].map((c) => `'${c}'`).join(",")}) AND org_type='School' AND sy>='${SCHOOL_START}'`,
      $order: "sy,org_code",
      $limit: "10000",
    });
    const res = await fetch(`${API}?${params}`);
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    return { rows: await res.json(), source: "api" };
  }

  function gradeRange(r) {
    const present = GRADE_KEYS.map((g, i) => (num(r, g + "_cnt") > 0 ? i - 1 : null)).filter((i) => i !== null);
    return present.length ? [present[0], present[present.length - 1]] : null;
  }
  function schoolBands(r) {
    return LEVELS.filter((l) => l.keys.some((k) => num(r, k + "_cnt") > 0)).map((l) => l.id);
  }

  function schoolType(code, r) {
    const entry = TYPES.schools[code];
    const type = entry ? entry.type : TYPES.charter_districts[r.dist_code] ? "charter" : "open";
    const name = entry && entry.name ? entry.name : TYPES.charter_districts[r.dist_code] || null;
    return { type, typeSort: TYPE_ORDER.indexOf(type), typeNote: entry && entry.note ? entry.note : "", displayName: name };
  }

  function gradeSpan(r) {
    const present = GRADE_KEYS.map((g, i) => (num(r, g + "_cnt") > 0 ? i : -1)).filter((i) => i >= 0);
    if (!present.length) return "—";
    const a = GRADE_LABELS[present[0]], b = GRADE_LABELS[present[present.length - 1]];
    return a === b ? a : `${a}–${b}`;
  }

  function prepSchools(rows) {
    const latestYear = Math.max(...rows.map((r) => Number(r.sy)));
    const byCode = new Map();
    rows.forEach((r) => {
      const y = Number(r.sy);
      if (!byCode.has(r.org_code)) byCode.set(r.org_code, { code: r.org_code, years: new Map() });
      byCode.get(r.org_code).years.set(y, r);
    });
    const out = [];
    byCode.forEach((s) => {
      const ys = [...s.years.keys()].sort((a, b) => a - b);
      const lastY = ys[ys.length - 1], firstY = ys[0];
      const lastR = s.years.get(lastY), firstR = s.years.get(firstY);
      const latest = num(lastR, "total_cnt"), base = num(firstR, "total_cnt");
      const typeInfo = schoolType(s.code, lastR);
      out.push({
        code: s.code, name: lastR.org_name.replace(/\s*\(District\)$/, ""), years: s.years, firstY, lastY,
        open: lastY === latestYear,
        isNew: firstY > SCHOOL_START,
        base, latest,
        chg: base ? latest / base - 1 : null,
        swd: latest ? num(lastR, "swd_cnt") / latest : null,
        el: latest ? num(lastR, "el_cnt") / latest : null,
        grades: gradeSpan(lastR),
        gradeSort: (() => { const g = gradeRange(lastR); return g ? (g[0] + 1) * 100 + g[1] + 1 : 9999; })(),
        bands: schoolBands(lastR),
        levelSort: (() => { const b = schoolBands(lastR); return b.length ? LEVELS.findIndex((l) => l.id === b[0]) * 10 + b.length : 99; })(),
        ...typeInfo,
      });
      if (typeInfo.displayName) out[out.length - 1].name = typeInfo.displayName;
    });
    return { list: out, latestYear };
  }

  function renderSchoolSummary() {
    const latestYear = schoolLatestYear;
    const pool = schools.filter((s) => (levelFilter === "all" || s.bands.includes(levelFilter)) && (typeFilter === "all" || s.type === typeFilter));
    const lvl = LEVELS.find((l) => l.id === levelFilter);
    const adj = typeFilter === "all" ? "" : TYPES.types[typeFilter].adj + " ";
    const noun = adj + (lvl ? lvl.plural : "schools");
    const nounOne = adj + (lvl ? lvl.one : "school");
    const both = pool.filter((s) => s.open && !s.isNew);
    const lost = both.filter((s) => s.chg < 0).length;
    const lost25 = both.filter((s) => s.chg <= -0.25).length;
    const closed = pool.filter((s) => !s.open).length;
    const sumOf = (arr, k) => arr.reduce((t, x) => t + (x[k] || 0), 0);
    const baseSum = sumOf(both, "base"), latestSum = sumOf(both, "latest");
    const bandSum = (s, y) => (lvl ? lvl.keys.reduce((t, k) => t + (num(s.years.get(y), k + "_cnt") || 0), 0) : 0);
    const bandBase = both.reduce((t, x) => t + bandSum(x, x.firstY), 0);
    const bandLatest = both.reduce((t, x) => t + bandSum(x, x.lastY), 0);
    const bandName = lvl ? (/^Grades/.test(lvl.label) ? lvl.label.toLowerCase() : lvl.label) : "";
    $("th-base").textContent = `${SCHOOL_START}*`;
    $("th-latest").textContent = String(latestYear);
    $("school-sub").innerHTML =
      `Every BPS school reported to the state since ${schoolYear(SCHOOL_START)}, including in-district charters. Select a school to see its trend. ` +
      `<span class="note">*For schools that opened later, the first year they reported.</span>`;
    if (!both.length) {
      $("school-callout").textContent = `No ${noun} reported in both ${schoolYear(SCHOOL_START)} and ${schoolYear(latestYear)}.`;
      return;
    }
    $("school-callout").textContent =
      (both.length === 1
        ? `The one ${nounOne} open in both ${schoolYear(SCHOOL_START)} and ${schoolYear(latestYear)} ${lost ? "enrolls fewer students now" : "has not lost students"}. `
        : `Of ${both.length} ${noun} open in both ${schoolYear(SCHOOL_START)} and ${schoolYear(latestYear)}, ${lost} enroll fewer students now, ` +
          `and ${lost25 === 0 ? "none have" : lost25 === 1 ? "1 has" : lost25 + " have"} lost a quarter or more. `) +
      (lvl && bandBase
        ? `${both.length === 1 ? "Its" : "Their"} ${bandName} enrollment went from ${fmt.format(bandBase)} to ${fmt.format(bandLatest)} (${signedPct(bandLatest / bandBase - 1)}); counting all grades, ${fmt.format(baseSum)} to ${fmt.format(latestSum)} (${signedPct(latestSum / baseSum - 1)}). `
        : `${both.length === 1 ? "It went" : "Together they went"} from ${fmt.format(baseSum)} to ${fmt.format(latestSum)} students (${signedPct(latestSum / baseSum - 1)}). `) +
      (closed ? `${closed} ${closed === 1 ? "record" : "records"} from that period no longer ${closed === 1 ? "appears" : "appear"}, through closures, mergers or new state codes.` : "");
  }

  function renderLevelChips(openOnly) {
    const base = schools.filter((s) => (!openOnly || s.open) && (typeFilter === "all" || s.type === typeFilter));
    const count = (id) => (id === "all" ? base.length : base.filter((s) => s.bands.includes(id)).length);
    const opts = [{ id: "all", label: "All" }, ...LEVELS].filter((l) => l.id === "all" || count(l.id) > 0);
    if (!opts.some((o) => o.id === levelFilter)) levelFilter = "all";
    $("level-chips").innerHTML = opts.map((l) =>
      `<button type="button" data-level="${l.id}" aria-pressed="${l.id === levelFilter}">${l.label} <span class="count">${count(l.id)}</span></button>`
    ).join("");
  }

  function renderTypeChips(openOnly) {
    const base = schools.filter((s) => (!openOnly || s.open) && (levelFilter === "all" || s.bands.includes(levelFilter)));
    const count = (id) => (id === "all" ? base.length : base.filter((s) => s.type === id).length);
    const ids = ["all", ...TYPE_ORDER.filter((id) => TYPES.types[id])];
    $("type-chips").innerHTML = ids.map((id) =>
      `<button type="button" data-type="${id}" aria-pressed="${id === typeFilter}"${id !== typeFilter && count(id) === 0 ? " disabled" : ""}>${id === "all" ? "All" : typeLabel(id)} <span class="count">${count(id)}</span></button>`
    ).join("");
  }

  function renderSchoolTable() {
    const q = $("school-search").value.trim().toLowerCase();
    const openOnly = $("open-only").checked;
    renderLevelChips(openOnly);
    renderTypeChips(openOnly);
    renderSchoolSummary();
    const rows = schools
      .filter((s) => (!openOnly || s.open) && (levelFilter === "all" || s.bands.includes(levelFilter)) && (typeFilter === "all" || s.type === typeFilter) && (!q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        const va = a[sortKey], vb = b[sortKey];
        if (va == null) return 1;
        if (vb == null) return -1;
        return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * sortDir;
      });
    const tbody = document.querySelector("#t-schools-table tbody");
    tbody.innerHTML = rows.map((s) => {
      const tag = !s.open ? `<span class="tag">last reported ${s.lastY}</span>` : s.isNew ? `<span class="tag">since ${s.firstY}</span>` : "";
      const cls = s.chg == null ? "" : s.chg < 0 ? "down" : "up";
      return `<tr tabindex="0" data-code="${s.code}" class="${s.code === selectedCode ? "selected" : ""}">
        <td class="name">${escapeHtml(s.name)}${tag}</td>
        <td>${s.grades}</td>
        <td>${s.bands.length ? s.bands.map((id) => shortBand(LEVELS.find((l) => l.id === id).label)).join(" · ") : "—"}</td>
        <td>${typeLabel(s.type)}${s.typeNote ? `<div class="subnote">${escapeHtml(s.typeNote)}</div>` : ""}</td>
        <td class="num">${s.base != null ? fmt.format(s.base) : "—"}</td>
        <td class="num">${s.latest != null ? fmt.format(s.latest) : "—"}</td>
        <td class="num ${cls}">${s.chg != null ? signedPct(s.chg, 0) : "—"}</td>
        <td class="num">${s.swd != null ? pct(s.swd, 0) : "—"}</td>
        <td class="num">${s.el != null ? pct(s.el, 0) : "—"}</td>
      </tr>`;
    }).join("");
    if (!rows.length) tbody.innerHTML = `<tr><td colspan="9">No schools match.</td></tr>`;
    document.querySelectorAll("#t-schools-table th").forEach((th) => {
      th.removeAttribute("aria-sort");
      if (th.dataset.sort === sortKey) th.setAttribute("aria-sort", sortDir === 1 ? "ascending" : "descending");
    });
  }

  function renderSchoolDetail() {
    const s = schools.find((x) => x.code === selectedCode);
    const box = $("school-detail");
    if (!s) { box.hidden = true; return; }
    box.hidden = false;
    const t = theme();
    const years = [...s.years.keys()].sort((a, b) => a - b);
    const recs = years.map((y) => s.years.get(y));
    $("detail-name").textContent = s.name;
    $("detail-sub").textContent =
      `Grades ${s.grades} · ${fmt.format(s.latest)} students in ${schoolYear(s.lastY)}` +
      (s.chg != null ? ` · ${signedPct(s.chg)} since ${schoolYear(s.firstY)}` : "") +
      (s.open ? "" : " · no longer reported");
    const o1 = baseOptions(t, { legend: false });
    o1.scales.y.beginAtZero = true;
    draw("c-school", {
      type: "line",
      data: { labels: years, datasets: [line("Students", recs.map((r) => num(r, "total_cnt")), t.s[0], { pointRadius: 3 })] },
      options: o1,
    });
    const o2 = baseOptions(t, { yFmt: (v) => pct(v, 0), yMin: 0 });
    o2.plugins.tooltip.callbacks.label = (c) => ` ${c.dataset.label}: ${pct(c.parsed.y)}`;
    const share = (k) => recs.map((r) => (num(r, "total_cnt") ? num(r, k) / num(r, "total_cnt") : null));
    draw("c-school-groups", {
      type: "line",
      data: {
        labels: years,
        datasets: [
          line("English learners", share("el_cnt"), t.s[1], { pointRadius: 3 }),
          line("With disabilities", share("swd_cnt"), t.s[2], { pointRadius: 3 }),
        ],
      },
      options: o2,
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function selectSchool(code) {
    selectedCode = code;
    renderSchoolTable();
    renderSchoolDetail();
    $("school-detail").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // ---------- wiring ----------
  function renderAll() {
    renderTrend();
    renderGrades();
    renderGroups();
    if (selectedCode) renderSchoolDetail();
  }

  async function init() {
    try {
      const t = await fetch("data/school_types.json");
      if (t.ok) TYPES = await t.json();
    } catch (_) { /* every school stays "open enrollment" */ }
    const res = await fetch("data/district.json");
    district = prepDistrict(await res.json());
    renderHeadline();
    renderDistrictTable();
    renderAll();

    document.querySelectorAll(".seg button").forEach((b) =>
      b.addEventListener("click", () => { trendRange = b.dataset.range; renderTrend(); }));
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", renderAll);
    window.matchMedia("(max-width: 599px)").addEventListener("change", renderAll);

    try {
      const { rows, source } = await loadSchools();
      const { list, latestYear } = prepSchools(rows);
      schools = list;
      schoolLatestYear = latestYear;
      $("school-status").textContent = "";
      $("t-schools-table").hidden = false;
      renderSchoolTable();
    } catch (err) {
      console.error(err);
      $("school-status").innerHTML =
        `School data couldn’t be loaded from the state’s open data portal right now. ` +
        `<a href="https://educationtocareer.data.mass.gov/" rel="noopener">The source is here</a>; try refreshing in a moment.`;
    }

    $("school-search").addEventListener("input", renderSchoolTable);
    $("open-only").addEventListener("change", renderSchoolTable);
    $("type-chips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-type]");
      if (!b || b.disabled) return;
      typeFilter = b.dataset.type;
      renderSchoolTable();
    });
    $("level-chips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-level]");
      if (!b) return;
      levelFilter = b.dataset.level;
      renderSchoolTable();
    });
    document.querySelectorAll("#t-schools-table th").forEach((th) =>
      th.addEventListener("click", () => {
        const k = th.dataset.sort;
        if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = ["name", "gradeSort", "levelSort", "typeSort", "chg"].includes(k) ? 1 : -1; }
        renderSchoolTable();
      }));
    const tbody = document.querySelector("#t-schools-table tbody");
    tbody.addEventListener("click", (e) => { const tr = e.target.closest("tr[data-code]"); if (tr) selectSchool(tr.dataset.code); });
    tbody.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const tr = e.target.closest("tr[data-code]");
      if (tr) { e.preventDefault(); selectSchool(tr.dataset.code); }
    });
    $("detail-close").addEventListener("click", () => { selectedCode = null; renderSchoolTable(); renderSchoolDetail(); });
  }

  init();
})();
