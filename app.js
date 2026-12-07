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
  // Open schools the Boston School Committee has voted to close (state school codes).
  const CLOSING = {
    "00350001": { when: "June 2027", vote: "December 2025" }, // Lee Academy Pilot School
    "00350541": { when: "June 2027", vote: "December 2025" }, // Another Course to College
    "00350581": { when: "June 2027", vote: "December 2025" }, // Community Academy of Science and Health
    "00350515": { when: "June 2028", vote: "December 2026" }, // Charlestown High School
    "00350009": { when: "June 2028", vote: "December 2026" }, // East Boston Early Education Center
    "00350543": { when: "June 2028", vote: "December 2026" }, // Greater Egleston High School
  };
  let sortKey = "now";
  let sortDir = 1;
  let selectedCode = null;
  // Multi-select filters: an empty set means "All". Within a filter, any selected option matches;
  // across the two filters, a school must match both.
  const levelSel = new Set();
  // Day schools are hidden by default; the other three types start selected.
  const typeSel = new Set(["open", "special", "charter"]);
  const matchBands = (s) => levelSel.size === 0 || s.bands.some((b) => levelSel.has(b));
  const matchType = (s) => typeSel.size === 0 || typeSel.has(s.type);
  const utilSel = new Set();
  let FAC = { schools: {} };
  const PROJ_YEARS = 3;
  // "Current utilization" = this year's state enrollment ÷ BPS building capacity.
  const UTIL_BINS = [
    { id: "u60", label: "Under 60%", test: (u) => u != null && u < 0.6 },
    { id: "u85", label: "60–85%", test: (u) => u != null && u >= 0.6 && u < 0.85 },
    { id: "u100", label: "85–100%", test: (u) => u != null && u >= 0.85 && u <= 1 },
    { id: "over", label: "Over 100%", test: (u) => u != null && u > 1 },
    { id: "none", label: "No building data", test: (u) => u == null },
  ];
  const utilBin = (s) => UTIL_BINS.find((b) => b.test(s.now)).id;
  // Color groups for utilization: orange under 60%, blue 60–100%, purple over 100%.
  const utilClass = (u) => (u == null ? "none" : u < 0.6 ? "under" : u <= 1 ? "mid" : "over");
  const utilText = (u) => (u == null ? "No building data" : u < 0.6 ? "Under 60%" : u <= 1 ? "60–100%" : "Over 100%");
  let DIST_AVG = { swd: null, el: null };
  const matchUtil = (s) => utilSel.size === 0 || utilSel.has(utilBin(s));
  // Straight-line trend: least-squares slope over the school's reported years, added to its latest count.
  // Yearly trend (students per year) from the state's counts since 2020–21.
  function trendSlope(years) {
    const pts = [...years.entries()].map(([y, r]) => [y, num(r, "total_cnt")]).filter(([, v]) => v != null).sort((a, b) => a[0] - b[0]);
    if (pts.length < 3) return null;
    const n = pts.length, mx = pts.reduce((t, p) => t + p[0], 0) / n, my = pts.reduce((t, p) => t + p[1], 0) / n;
    return pts.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((t, p) => t + (p[0] - mx) ** 2, 0);
  }
  const bandText = (l) => (/^Grades/.test(l.label) ? l.label.toLowerCase() : l.label);
  const orList = (arr) => (arr.length <= 2 ? arr.join(" or ") : arr.slice(0, -1).join(", ") + " or " + arr[arr.length - 1]);
  const andList = (arr) => (arr.length <= 2 ? arr.join(" and ") : arr.slice(0, -1).join(", ") + " and " + arr[arr.length - 1]);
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
      layout: { padding: { right: legend === "direct" ? 140 : 8 } },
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
      const { ctx, chartArea } = chart;
      const gap = 15;
      // Collect each visible series' last point, then spread the labels so none overlap.
      const items = [];
      chart.data.datasets.forEach((ds, i) => {
        const meta = chart.getDatasetMeta(i);
        if (meta.hidden) return;
        const pts = meta.data.filter((p, j) => ds.data[j] != null);
        const last = pts[pts.length - 1];
        if (last) items.push({ ds, x: last.x, y: last.y, ly: last.y });
      });
      items.sort((a, b) => a.y - b.y);
      for (let k = 1; k < items.length; k++) items[k].ly = Math.max(items[k].ly, items[k - 1].ly + gap);
      const overflow = items.length ? items[items.length - 1].ly - (chartArea.bottom + 6) : 0;
      if (overflow > 0) items.forEach((it) => (it.ly -= overflow));
      for (let k = items.length - 2; k >= 0; k--) items[k].ly = Math.min(items[k].ly, items[k + 1].ly - gap);
      ctx.save();
      ctx.font = "12px -apple-system, Segoe UI, Roboto, sans-serif";
      ctx.textBaseline = "middle";
      items.forEach((it) => {
        ctx.strokeStyle = it.ds.borderColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(it.x + 4, it.y);
        ctx.lineTo(it.x + 10, it.ly);
        ctx.lineTo(it.x + 14, it.ly);
        ctx.stroke();
        ctx.fillStyle = opts.color;
        ctx.fillText(it.ds.label, it.x + 18, it.ly);
      });
      ctx.restore();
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
    if (!$("kpis")) return;
    const latest = district[district.length - 1];
    const peak = district.reduce((m, r) => (r.total > m.total ? r : m));
    const sincePeak = latest.total / peak.total - 1;
    // Building figures: BPS facilities file, students in buildings with a listed capacity.
    const rated = Object.values(FAC.schools || {}).filter((v) => v.capacity && v.enrollment_rated != null);
    const seats = rated.reduce((t, v) => t + v.capacity, 0);
    const kids = rated.reduce((t, v) => t + v.enrollment_rated, 0);
    const over = rated.filter((v) => v.enrollment_rated / v.capacity > 1).length;
    const under = rated.filter((v) => v.enrollment_rated / v.capacity < 0.6).length;
    const round = (n) => fmt.format(Math.round(n / 100) * 100);
    const kpi = (label, value, ctx, cls = "") =>
      `<div class="kpi"><p class="label">${label}</p><p class="value ${cls}">${value}</p><p class="ctx">${ctx}</p></div>`;
    if (rated.length) {
      $("headline").textContent = `Boston has about ${round(seats - kids)} empty school seats, yet ${over} schools are over capacity`;
      $("lede").innerHTML =
        `Enrollment has fallen ${Math.round(Math.abs(sincePeak) * 100)}% since ${schoolYear(peak.year)}, but not evenly. Some buildings are packed while ${under} are less than 60% utilized. ` +
        `Using <a href="https://www.bostonpublicschools.org/about-bps/capital-planning/ltfp/data" rel="noopener">BPS facilities planning data</a> and three decades of state enrollment records, this site shows which school buildings fit their students, which don’t, and why.`;
      $("kpis").innerHTML =
        kpi("Empty seats", fmt.format(seats - kids), `across ${rated.length} schools, fall 2026`) +
        kpi("Over capacity", fmt.format(over), `schools with more students than seats`) +
        kpi("Under 60% utilized", fmt.format(under), `schools with large amounts of unused space`) +
        kpi(`Enrollment since ${schoolYear(peak.year)}`, signedPct(sincePeak, 0), `${fmt.format(peak.total)} → ${fmt.format(latest.total)} (state count, ${schoolYear(latest.year)})`, "down");
    } else {
      $("lede").textContent = `Enrollment has fallen ${Math.round(Math.abs(sincePeak) * 100)}% since ${schoolYear(peak.year)}, from ${fmt.format(peak.total)} to ${fmt.format(latest.total)} in ${schoolYear(latest.year)}.`;
    }
  }


  function renderTrend() {
    if (!$("c-trend")) return;
    const t = theme();
    const latest = district[district.length - 1].year;
    const full = trendRange === "all";
    const rows = full ? district : district.filter((r) => r.year >= latest - 10);
    const EL_BREAK = 2011; // the state changed its English learner definition in 2010–11
    const first = rows[0], last = rows[rows.length - 1];
    const elFirst = rows.find((r) => r.year >= EL_BREAK) || first;
    const moved = (c) => (c < 0 ? `fell ${pct(-c)}` : c > 0 ? `rose ${pct(c)}` : "held steady");
    const share = (r) => pct(r.swd / r.total);
    $("group-callout").textContent =
      `Since ${schoolYear(first.year)}, total enrollment ${moved(last.total / first.total - 1)} (${fmt.format(first.total)} → ${fmt.format(last.total)}), ` +
      `while students with disabilities ${moved(last.swd / first.swd - 1)} (${fmt.format(first.swd)} → ${fmt.format(last.swd)}), ` +
      `so their share of students went from ${share(first)} to ${share(last)}. ` +
      `English learners ${moved(last.el / elFirst.el - 1)} since ${schoolYear(elFirst.year)} (${fmt.format(elFirst.el)} → ${fmt.format(last.el)})` +
      (elFirst !== first ? `, the first year under the state’s current definition.` : `.`);
    const opts = baseOptions(t, { legend: "direct", yMin: 0 });
    opts.plugins.directLabels = { enabled: true, color: t.text };
    opts.plugins.tooltip.callbacks.title = (items) => `${schoolYear(Number(items[0].label))} school year`;
    opts.plugins.tooltip.callbacks.label = (c) => ` ${c.dataset.label}: ${fmt.format(c.parsed.y)}` +
      (c.dataset.label === "English learners" && Number(c.label) < EL_BREAK ? " (earlier definition)" : "");
    opts.scales.y.title = { display: true, text: "Students", color: t.text2 };
    const years = rows.map((r) => r.year);
    const dashBefore = { segment: { borderDash: (ctx) => (years[ctx.p1DataIndex] <= EL_BREAK ? [5, 4] : undefined) } };
    const pts = full ? { pointRadius: 0, pointHoverRadius: 4 } : { pointRadius: 3 };
    draw("c-trend", {
      type: "line",
      data: {
        labels: years,
        datasets: [
          line("Total enrollment", rows.map((r) => r.total), t.s[0],
            Object.assign({}, pts, full ? { fill: { target: "origin" }, backgroundColor: t.s[0] + "1a" } : {})),
          line("With disabilities", rows.map((r) => r.swd), t.s[2], pts),
          line("English learners", rows.map((r) => r.el), t.s[1], Object.assign({}, pts, dashBefore)),
        ],
      },
      options: opts,
    });
    document.querySelectorAll(".seg button[data-range]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.range === trendRange)));
  }

  function renderDistrictTable() {
    if (!$("t-district")) return;
    const head = `<thead><tr><th scope="col">School year</th><th scope="col" class="num">Total</th>${GRADE_LABELS.map((g) => `<th scope="col" class="num">${g}</th>`).join("")}<th scope="col" class="num">With disabilities</th><th scope="col" class="num">English learners</th></tr></thead>`;
    const body = district.slice().reverse().map((r) =>
      `<tr><td>${schoolYear(r.year)}</td><td class="num">${fmt.format(r.total)}</td>${GRADE_KEYS.map((g) => `<td class="num">${fmt.format(r[g])}</td>`).join("")}<td class="num">${r.swd != null ? fmt.format(r.swd) : "—"}</td><td class="num">${r.el != null ? fmt.format(r.el) : "—"}</td></tr>`
    ).join("");
    $("t-district").innerHTML = head + `<tbody>${body}</tbody>`;
  }


  function renderGrades() {
    if (!$("c-grades")) return;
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
    if (!$("c-groups")) return;
    const t = theme();
    const rows = district.filter((r) => r.year >= 2011);
    const first = rows.find((r) => r.year === district[district.length - 1].year - 10);
    const last = rows[rows.length - 1];
    const swdChg = last.swd / first.swd - 1, elChg = last.el / first.el - 1, totChg = last.total / first.total - 1;
    const moved = (c) => (c < 0 ? `fell ${pct(-c)}` : c > 0 ? `rose ${pct(c)}` : "held steady");
    $("group-callout").textContent =
      `Since ${schoolYear(first.year)}, total enrollment ${moved(totChg)} (${fmt.format(first.total)} → ${fmt.format(last.total)}), ` +
      `while students with disabilities ${moved(swdChg)} (${fmt.format(first.swd)} → ${fmt.format(last.swd)}) ` +
      `and English learners ${moved(elChg)} (${fmt.format(first.el)} → ${fmt.format(last.el)}). ` +
      `Fewer students overall does not mean proportionally fewer students who need specialized services.`;
    const opts = baseOptions(t, { legend: "direct", yMin: 0 });
    opts.plugins.directLabels = { enabled: true, color: t.text };
    opts.plugins.tooltip.callbacks.label = (c) => ` ${c.dataset.label}: ${fmt.format(c.parsed.y)}`;
    opts.scales.y.title = { display: true, text: "Students", color: t.text2 };
    draw("c-groups", {
      type: "line",
      data: {
        labels: rows.map((r) => r.year),
        datasets: [
          line("Total enrollment", rows.map((r) => r.total), t.s[0]),
          line("With disabilities", rows.map((r) => r.swd), t.s[2]),
          line("English learners", rows.map((r) => r.el), t.s[1]),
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
      const fac = FAC.schools[s.code] || null;
      const slope = lastY === latestYear ? trendSlope(s.years) : null;
      // Explorer enrollment: BPS's own count from the facilities file; the state's count only where BPS has no building record.
      const stateLatest = num(lastR, "total_cnt");
      const bpsCount = fac && fac.enrollment != null ? fac.enrollment : null;
      const students = bpsCount != null ? bpsCount : stateLatest;
      const proj = slope != null && students != null ? Math.max(0, Math.round(students + slope * PROJ_YEARS)) : null;
      // Utilization counts only students in buildings with a listed capacity (Kennedy Academy's grade 12 building has none).
      const rated = fac && fac.enrollment_rated != null ? fac.enrollment_rated : bpsCount;
      const ratedShare = rated != null && bpsCount ? rated / bpsCount : 1;
      out.push({
        code: s.code, name: lastR.org_name.replace(/\s*\(District\)$/, ""), years: s.years, firstY, lastY,
        open: lastY === latestYear,
        isNew: firstY > SCHOOL_START,
        base, latest: students, stateLatest, bpsCount,
        chg: base ? stateLatest / base - 1 : null,
        fac,
        capacity: fac && fac.capacity ? fac.capacity : null,
        util5: fac && fac.util5 != null ? fac.util5 : null,
        proj,
        projUtil: fac && fac.capacity && proj != null ? (proj * ratedShare) / fac.capacity : null,
        now: fac && fac.capacity && rated != null ? rated / fac.capacity : null,
        rated, ratedShare,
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

  // The explorer lists schools in BPS's facilities file. Schools without a building record there have closed.
  const openSchools = () => schools.filter((x) => x.open && x.fac);
  const closingSchools = () => schools.filter((x) => x.open && !x.fac);

  function utilBar(u, projected) {
    if (u == null) return `<span class="muted">—</span>`;
    const w = (Math.min(u, 1.5) / 1.5) * 100;
    return `<div class="ubar"><div class="ubar-track"><div class="ubar-fill u-${utilClass(u)}${projected ? " proj" : ""}" style="width:${w.toFixed(1)}%"></div><div class="ubar-tick"></div></div><span class="ubar-val">${pct(u, 0)}</span></div>`;
  }

  function renderExplorerSummary() {
    const pool = openSchools().filter((s) => matchBands(s) && matchType(s) && matchUtil(s));
    const withCap = pool.filter((x) => x.capacity && x.latest != null);
    const seats = withCap.reduce((t, x) => t + x.capacity, 0);
    const kids = withCap.reduce((t, x) => t + x.rated, 0);
    const projKids = withCap.reduce((t, x) => t + (x.proj != null ? x.proj * x.ratedShare : x.rated), 0);
    const nowU = seats ? kids / seats : null, projU = seats ? projKids / seats : null;
    const projYear = schoolYear(schoolLatestYear + PROJ_YEARS);
    const tile = (label, value, extra = "", cls = "") => `<div class="kpi ${cls}"><p class="label">${label}</p><p class="value">${value}</p>${extra}</div>`;
    $("exp-kpis").innerHTML =
      tile("Seats", seats ? fmt.format(seats) : "—") +
      tile("Students", seats ? fmt.format(kids) : "—") +
      tile(seats - kids >= 0 ? "Empty seats" : "Students over capacity", seats ? fmt.format(Math.abs(seats - kids)) : "—") +
      tile(`Full, now → ${projYear}`,
        nowU != null ? `${pct(nowU, 0)} <span class="kpi-arrow">→ ${pct(projU, 0)}</span>` : "—",
        nowU != null ? `<div class="ubar-track mini"><div class="ubar-fill u-${utilClass(nowU)}" style="width:${((Math.min(nowU, 1.5) / 1.5) * 100).toFixed(1)}%"></div><div class="ubar-tick"></div></div>
          <p class="ctx tone-${utilClass(nowU)}"><i class="dot u-${utilClass(nowU)}"></i>${utilText(nowU)} now · ${utilText(projU)} projected</p>` : "",
        nowU != null ? `tint-${utilClass(nowU)}` : "");
    const under = withCap.filter((x) => x.now < 0.6).length, over = withCap.filter((x) => x.now > 1).length;
    $("exp-line").textContent = withCap.length
      ? `Of ${withCap.length} ${withCap.length === 1 ? "school" : "schools"} with building data, ${under} ${under === 1 ? "is" : "are"} under 60% full and ${over} ${over === 1 ? "is" : "are"} over 100%. ` +
        `If each school’s recent trend continues, ${withCap.filter((x) => x.projUtil != null && x.projUtil < 0.6).length} would be under 60% by ${projYear}.`
      : "No schools with building data match these filters.";
    const noCap = pool.filter((x) => !(x.capacity > 0)).map((x) => x.name).sort();
    $("exp-foot").innerHTML = `Students and seats come from <a href="https://www.bostonpublicschools.org/about-bps/capital-planning/ltfp/data" rel="noopener">BPS’s Long-Term Facilities Planning data</a> (October enrollment snapshot). ` +
      `Recently closed schools, including Clap, Community Academy, Dever, Excel, Lyon and Winthrop, are not listed.` +
      (noCap.length ? ` BPS has not provided the capacity of ${escapeHtml(andList(noCap))}, so ${noCap.length === 1 ? "it is" : "they are"} left out of the totals.` : "");
  }

  function chip(attr, id, label, pressed, n) {
    return `<button type="button" data-${attr}="${id}" aria-pressed="${pressed}"${!pressed && n === 0 ? " disabled" : ""}>${label} <span class="count">${n}</span></button>`;
  }

  function renderLevelChips() {
    const base = openSchools().filter((s) => matchType(s) && matchUtil(s));
    $("level-chips").innerHTML =
      chip("level", "all", "All", levelSel.size === 0, base.length) +
      LEVELS.map((l) => chip("level", l.id, l.label, levelSel.has(l.id), base.filter((s) => s.bands.includes(l.id)).length)).join("");
  }

  function renderTypeChips() {
    const base = openSchools().filter((s) => matchBands(s) && matchUtil(s));
    $("type-chips").innerHTML =
      chip("type", "all", "All", typeSel.size === 0, base.length) +
      TYPE_ORDER.filter((id) => TYPES.types[id]).map((id) => chip("type", id, typeLabel(id), typeSel.has(id), base.filter((s) => s.type === id).length)).join("");
  }

  function renderUtilChips() {
    const base = openSchools().filter((s) => matchBands(s) && matchType(s));
    $("util-chips").innerHTML =
      chip("util", "all", "All", utilSel.size === 0, base.length) +
      UTIL_BINS.filter((b) => b.id !== "none").map((b) => chip("util", b.id, b.label, utilSel.has(b.id), base.filter((s) => utilBin(s) === b.id).length)).join("");
  }

  function renderSchoolTable() {
    const q = $("school-search").value.trim().toLowerCase();
    renderLevelChips();
    renderTypeChips();
    renderUtilChips();
    renderExplorerSummary();
    const rows = openSchools()
      .filter((s) => matchBands(s) && matchType(s) && matchUtil(s) && (!q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => {
        const va = a[sortKey], vb = b[sortKey];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * sortDir;
      });
    const tbody = document.querySelector("#t-schools-table tbody");
    tbody.innerHTML = rows.map((s) => `<tr tabindex="0" data-code="${s.code}" class="${s.code === selectedCode ? "selected" : ""}">
        <td class="name">${escapeHtml(s.name)}${CLOSING[s.code] ? `<span class="tag tag-closing" title="The School Committee voted in ${CLOSING[s.code].vote} to close this school">Closing ${CLOSING[s.code].when}</span>` : ""}</td>
        <td>${s.grades}</td>
        <td class="num">${s.latest != null ? fmt.format(s.latest) : "—"}</td>
        <td class="num">${s.capacity != null ? fmt.format(s.capacity) : "—"}</td>
        <td>${utilBar(s.now)}</td>
      </tr>`).join("");
    if (!rows.length) tbody.innerHTML = `<tr><td colspan="5">No schools match.</td></tr>`;
    document.querySelectorAll("#t-schools-table th").forEach((th) => {
      th.removeAttribute("aria-sort");
      if (th.dataset.sort === sortKey) th.setAttribute("aria-sort", sortDir === 1 ? "ascending" : "descending");
    });
  }

  // ----- detail tiles -----
  function utilTile(label, u, note) {
    const c = utilClass(u);
    return `<div class="tile tint-${c}"${note ? ` title="${escapeHtml(note)}"` : ""}><p class="t-label">${label}</p><p class="t-value">${u != null ? pct(u, 0) : "—"}</p>` +
      (u != null ? `<div class="ubar-track mini"><div class="ubar-fill u-${c}" style="width:${((Math.min(u, 1.5) / 1.5) * 100).toFixed(1)}%"></div><div class="ubar-tick"></div></div>` : "") +
      `<p class="t-note tone-${c}">${u != null ? `<i class="dot u-${c}"></i>` : ""}${utilText(u)}</p></div>`;
  }
  function besTile(bes) {
    if (bes == null) return `<div class="tile"><p class="t-label">Building Experience</p><p class="t-value">—</p><p class="t-note">No score</p></div>`;
    const filled = Math.round(bes);
    const segs = [0, 1, 2, 3].map((i) => `<span class="${i < filled ? "on" : ""}"></span>`).join("");
    const shown = Number.isInteger(bes) ? bes : bes.toFixed(1);
    return `<div class="tile tint-bes" title="BPS Building Experience Score, 0–4: how well the building’s spaces support learning, wellness, staff and families, and its facility condition. It does not rate teaching or the school community."><p class="t-label">Building Experience</p><p class="t-value">${shown} / 4</p><div class="segs" role="img" aria-label="${shown} of 4">${segs}</div><p class="t-note">Scale 0–4</p></div>`;
  }
  function continuumTile(c) {
    const title = "BPS’s continuum-of-services rating: the building has at least 2 classrooms per grade band and the space for inclusion, small-group and substantially separate settings.";
    if (c == null) return `<div class="tile" title="${title}"><p class="t-label">Building can serve all students?</p><p class="t-value">—</p><p class="t-note">Not rated</p></div>`;
    return c
      ? `<div class="tile tint-yes" title="${title}"><p class="t-label">Building can serve all students?</p><p class="t-value tone-yes"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"></path></svg>Yes</p></div>`
      : `<div class="tile tint-no" title="${title}"><p class="t-label">Building can serve all students?</p><p class="t-value"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>No</p></div>`;
  }
  function compareTile(label, v, avg, avgLabel, title) {
    if (v == null || avg == null) return `<div class="tile"><p class="t-label">${label}</p><p class="t-value">—</p></div>`;
    const d = (v - avg) * 100;
    const cls = Math.abs(d) < 3 ? "near" : d > 0 ? (d > 10 ? "above2" : "above1") : (d < -10 ? "below2" : "below1");
    const txt = Math.abs(d) < 3 ? `Near ${avgLabel} (${pct(avg, 0)})` : `${d > 0 ? "+" : "−"}${Math.round(Math.abs(d))} pts ${d > 0 ? "above" : "below"} ${avgLabel} (${pct(avg, 0)})`;
    const pos = (x) => Math.max(0, Math.min(100, x * 100)).toFixed(1);
    return `<div class="tile cmp-${cls}" title="${escapeHtml(title)}"><p class="t-label">${label}</p><p class="t-value">${pct(v, 0)}</p>` +
      `<div class="cmp-line" role="img" aria-label="School ${pct(v, 0)}, ${avgLabel} ${pct(avg, 0)}"><span class="cmp-axis"></span><span class="cmp-avg" style="left:${pos(avg)}%"></span><span class="cmp-dot" style="left:calc(${pos(v)}% - 5px)"></span></div>` +
      `<p class="t-note cmp-text">${txt}</p></div>`;
  }

  function renderSchoolDetail() {
    const s = schools.find((x) => x.code === selectedCode);
    const box = $("school-detail");
    if (!s) { box.hidden = true; return; }
    box.hidden = false;
    const t = theme();
    const f = s.fac;
    const years = [...s.years.keys()].sort((a, b) => a - b);
    $("detail-name").textContent = s.name;
    const cl = CLOSING[s.code];
    $("detail-closing").hidden = !cl;
    if (cl) $("detail-closing").textContent = `Scheduled to close in ${cl.when} (Boston School Committee vote, ${cl.vote}).`;
    $("detail-sub").textContent = [`Grades ${s.grades}`, f && f.neighborhood, typeLabel(s.type) + (s.typeNote ? ` (${s.typeNote.toLowerCase()})` : ""),
      `${fmt.format(s.latest)} students (${s.bpsCount != null ? "BPS count" : "state count"})`, f && f.capacity ? `${fmt.format(f.capacity)} seats` : "no building record",
      f && f.buildings.length > 1 ? `${f.buildings.length} buildings` + (f.buildings.some((b) => !b.capacity) ? `, capacity listed for ${f.buildings.filter((b) => b.capacity).length}` : "") : null].filter(Boolean).join(" · ");
    const lvlName = f && f.level === "Secondary" ? "secondary avg" : f && f.level === "Elementary" ? "elementary avg" : "K–12 avg";
    $("detail-tiles").innerHTML =
      utilTile("Current utilization", s.now, "BPS’s October enrollment count ÷ building capacity") +
      utilTile("5-year average", s.util5, "BPS’s 5-year average utilization") +
      utilTile(`${schoolYear(schoolLatestYear + PROJ_YEARS)} (proj.)`, s.projUtil, "Projected enrollment ÷ capacity, if the recent trend continues") +
      besTile(f ? f.bes : null) +
      continuumTile(f ? f.continuum : null) +
      compareTile("Students with disabilities", s.swd, DIST_AVG.swd, "district", "Share of students with disabilities (state count), compared with the district-wide share") +
      compareTile("Multilingual learners", s.el, DIST_AVG.el, "district", "Share of English learners (state count), compared with the district-wide share") +
      compareTile("Students living nearby", f ? f.nearby : null, f && FAC.nearby_avg ? FAC.nearby_avg[f.level] : null, lvlName,
        "Share of students living within 1 mile of the school (2 miles for secondary schools), from BPS’s facilities planning metrics, compared with the average for this school level");
    // Last 5 years of the state's counts: total, students with disabilities, English learners.
    const yrs = years.filter((y) => y > s.lastY - 5);
    const series = (k) => yrs.map((y) => num(s.years.get(y), k));
    const o1 = baseOptions(t, {});
    o1.scales.y.beginAtZero = true;
    o1.plugins.tooltip.callbacks.title = (items) => `${schoolYear(Number(items[0].label))} school year`;
    draw("c-school", {
      type: "line",
      data: {
        labels: yrs,
        datasets: [
          line("Total enrollment", series("total_cnt"), t.s[0], { pointRadius: 3 }),
          line("With disabilities", series("swd_cnt"), t.s[2], { pointRadius: 3 }),
          line("English learners", series("el_cnt"), t.s[1], { pointRadius: 3 }),
        ],
      },
      options: o1,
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


  // ---------- students with disabilities: one dot per school ----------
  const SWD_TYPES = [
    { id: "open", name: "Open enrollment", color: "--type-open", fallback: "#1b64be" },
    { id: "charter", name: "In-district charter", color: "--type-charter", fallback: "#0f8a7e" },
    { id: "special", name: "Special application", color: "--type-special", fallback: "#c46a0a" },
  ];
  const EXAM_CODES = ["00350560", "00350545", "00350575"];
  function renderSwarm(cfg) {
    const box = $(cfg.id + "-swarm");
    if (!box || !schools.length) return;
    const pool = schools.filter((x) => x.open && x.fac && x[cfg.key] != null && SWD_TYPES.some((t) => t.id === x.type));
    if (!pool.length) return;
    $(cfg.id).hidden = false;
    const year = schoolYear(schoolLatestYear);
    const share = (list) => {
      const tot = list.reduce((t, x) => t + x.stateLatest, 0);
      return tot ? list.reduce((t, x) => t + x[cfg.key] * x.stateLatest, 0) / tot : null;
    };
    const avg = {}, count = {};
    SWD_TYPES.forEach((t) => { const l = pool.filter((x) => x.type === t.id); avg[t.id] = share(l); count[t.id] = l.length; });
    const all = share(pool);
    const pct = (v, d = 1) => (v * 100).toFixed(d) + "%";
    $(cfg.id + "-legend").innerHTML = SWD_TYPES.filter((t) => count[t.id]).map((t) =>
      `<span><span class="dot" style="background:${(css(t.color) || t.fallback)}"></span><strong>${t.name}</strong> · ${count[t.id]} ${count[t.id] === 1 ? "school" : "schools"} · avg ${pct(avg[t.id])}</span>`).join("");
    $(cfg.id + "-all").textContent = `All schools shown: ${pct(all)}`;
    const days = schools.filter((x) => x.open && x.fac && x.type === "day");
    $(cfg.id + "-note").textContent = `State enrollment counts, ${year}. Special application includes the three exam schools, Boston Arts Academy and Madison Park. ` +
      (days.length ? cfg.dayNote(andList(days.map((x) => x.name).sort())) : "") +
      `Closed schools are not shown.`;

    // Layout: a beeswarm along one axis.
    const W = box.clientWidth || 800, narrow = W < 560;
    const r = narrow ? 3.8 : 5.5, gap = narrow ? 0.8 : 1.2;
    const maxV = Math.max(...pool.map((x) => x[cfg.key]));
    const MAX = Math.ceil((maxV * 100 + 3) / 5) * 5 / 100;
    const padL = 8, padR = 8, plotW = W - padL - padR;
    const X = (v) => padL + (v / MAX) * plotW;
    const order = pool.slice().sort((a, b) => (a.type === "open") - (b.type === "open") || a[cfg.key] - b[cfg.key]);
    const placed = [];
    order.forEach((x) => {
      const cx = X(x[cfg.key]);
      let cy = 0;
      for (let i = 0; i < 400; i++) {
        const dy = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * 2;
        if (placed.every((p) => (cx - p.cx) ** 2 + (dy - p.cy) ** 2 >= (2 * r + gap) ** 2)) { cy = dy; break; }
      }
      placed.push({ x, cx, cy });
    });
    const top = Math.min(...placed.map((p) => p.cy)) - r, bot = Math.max(...placed.map((p) => p.cy)) + r;
    const labelH = narrow ? 6 : 22;
    const off = -top + labelH + 6, swarmH = bot - top + 2 * labelH + 12;
    const axisY = swarmH + 2, H = axisY + 34;
    const t = theme();
    const color = (id) => { const k = SWD_TYPES.find((v) => v.id === id); return css(k.color) || k.fallback; };

    // Labels for the extremes (desktop only).
    const labels = [];
    if (!narrow) {
      const exam = placed.filter((p) => EXAM_CODES.includes(p.x.code));
      if (exam.length) {
        const lo = Math.min(...exam.map((p) => p.x[cfg.key])), hi = Math.max(...exam.map((p) => p.x[cfg.key]));
        labels.push({ x: Math.min(...exam.map((p) => p.cx)) - r, y: swarmH - 4, anchor: "start", text: `Exam schools ${lo < 0.005 ? "<1" : Math.round(lo * 100)}–${Math.round(hi * 100)}%` });
      }
      const top1 = placed.reduce((a, b) => (b.x[cfg.key] > a.x[cfg.key] ? b : a));
      labels.push({ x: top1.cx + r, y: 14, anchor: "end", text: `${top1.x.name} ${Math.round(top1.x[cfg.key] * 100)}%` });
      const second = placed.filter((p) => p !== top1).reduce((a, b) => (b.x[cfg.key] > a.x[cfg.key] ? b : a));
      labels.push({ x: second.cx + r, y: swarmH - 4, anchor: "end", text: `${second.x.name.replace(/ Elementary School$| School$/, "")} ${Math.round(second.x[cfg.key] * 100)}%` });
      const mp = cfg.label537 ? placed.find((p) => p.x.code === "00350537") : null;
      if (mp) labels.push({ x: mp.cx, y: swarmH - 4, anchor: "middle", text: `Madison Park ${Math.round(mp.x[cfg.key] * 100)}%` });
    }
    const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const ticks = [];
    const step = plotW / (MAX / 0.1) < 42 ? 0.2 : 0.1;
    for (let v = 0; v <= MAX + 1e-9; v += step) ticks.push(v);
    const typeName = (id) => SWD_TYPES.find((k) => k.id === id).name;
    box.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Dot plot of ${pool.length} schools by share of ${cfg.noun}. ` +
      SWD_TYPES.filter((k) => count[k.id]).map((k) => `${k.name} average ${pct(avg[k.id])}`).join("; ") + `.">` +
      `<line x1="${X(all)}" x2="${X(all)}" y1="0" y2="${axisY}" stroke="${t.text2}" stroke-width="1.5" stroke-dasharray="5 4" opacity=".7"/>` +
      placed.map((p) => `<circle tabindex="0" data-code="${p.x.code}" cx="${p.cx.toFixed(1)}" cy="${(p.cy + off).toFixed(1)}" r="${r}" fill="${color(p.x.type)}" stroke="${t.surface}" stroke-width="1.5"><title>${esc(p.x.name)}: ${pct(p.x[cfg.key])}</title></circle>`).join("") +
      labels.map((l) => `<text x="${l.x.toFixed(1)}" y="${l.y}" text-anchor="${l.anchor}" font-size="12" fill="${t.text2}">${esc(l.text)}</text>`).join("") +
      `<line x1="${padL}" x2="${W - padR}" y1="${axisY}" y2="${axisY}" stroke="${t.grid}" stroke-width="1"/>` +
      SWD_TYPES.filter((k) => avg[k.id] != null).map((k) => { const ax = X(avg[k.id]); return `<path d="M${ax - 7},${axisY + 12} L${ax + 7},${axisY + 12} L${ax},${axisY + 2} Z" fill="${color(k.id)}"><title>${k.name} average: ${pct(avg[k.id])}</title></path>`; }).join("") +
      ticks.map((v, i) => `<text x="${X(v).toFixed(1)}" y="${axisY + 28}" text-anchor="${i === 0 ? "start" : "middle"}" font-size="12" fill="${t.text2}">${Math.round(v * 100)}%</text>`).join("") +
      `</svg><div class="swarm-tip" hidden></div>`;

    const tip = box.querySelector(".swarm-tip");
    const show = (c) => {
      const x = schools.find((k) => k.code === c.dataset.code);
      if (!x) return;
      const n = num(x.years.get(x.lastY), cfg.cnt);
      tip.innerHTML = `<strong>${esc(x.name)}</strong>${pct(x[cfg.key])} ${cfg.short}<br><span>${fmt.format(n)} of ${fmt.format(x.stateLatest)} students · ${typeName(x.type)}</span>`;
      tip.style.left = Math.min(Math.max(+c.getAttribute("cx"), 110), W - 110) + "px";
      tip.style.top = c.getAttribute("cy") + "px";
      tip.hidden = false;
    };
    box.querySelectorAll("circle").forEach((c) => {
      c.addEventListener("pointerenter", () => show(c));
      c.addEventListener("focus", () => show(c));
      c.addEventListener("pointerleave", () => { tip.hidden = true; });
      c.addEventListener("blur", () => { tip.hidden = true; });
      c.addEventListener("click", () => selectSchool(c.dataset.code));
      c.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectSchool(c.dataset.code); } });
    });
  }

  const SWARMS = [
    { id: "swd", key: "swd", cnt: "swd_cnt", noun: "students with disabilities", short: "with disabilities", label537: true,
      title: "Who serves students with disabilities?",
      sub: "Each dot is a school, placed by its share of students with disabilities and colored by type. Select a dot to open the school’s profile.",
      dayNote: (names) => `Day schools (${names}), where nearly every student has a disability, are left out so the scale stays readable. ` },
    { id: "swd", key: "el", cnt: "el_cnt", noun: "English language learners", short: "English language learners", label537: false,
      title: "Who serves English language learners?",
      sub: "Each dot is a school, placed by its share of English language learners (the state’s English learner count) and colored by type. Select a dot to open the school’s profile.",
      dayNote: () => `Day schools are left out to match the students with disabilities view. ` },
  ];
  let swarmGroup = "swd";
  const renderSwarms = () => {
    if (!$("swd")) return;
    const cfg = SWARMS.find((c) => c.key === swarmGroup);
    $("t-swd").textContent = cfg.title;
    $("swd-sub").textContent = cfg.sub;
    document.querySelectorAll("#swd-toggle button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.group === swarmGroup)));
    renderSwarm(cfg);
  };

  // ---------- wiring ----------
  function renderAll() {
    renderTrend();
    renderGrades();
    renderGroups();
    if (selectedCode) renderSchoolDetail();
    renderSwarms();
  }

  async function init() {
    try {
      const t = await fetch("data/school_types.json");
      if (t.ok) TYPES = await t.json();
      const f = await fetch("data/facilities.json");
      if (f.ok) FAC = await f.json();
    } catch (_) { /* every school stays "open enrollment" */ }
    const res = await fetch("data/district.json");
    district = prepDistrict(await res.json());
    renderHeadline();
    renderDistrictTable();
    renderAll();

    document.querySelectorAll(".seg button[data-range]").forEach((b) =>
      b.addEventListener("click", () => { trendRange = b.dataset.range; renderTrend(); }));
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", renderAll);
    window.matchMedia("(max-width: 599px)").addEventListener("change", renderAll);
    if (!$("explorer")) return; // the trends page has no explorer

    try {
      const { rows, source } = await loadSchools();
      const { list, latestYear } = prepSchools(rows);
      schools = list;
      schoolLatestYear = latestYear;
      // District averages count only schools in BPS's facilities file; schools without a building record have closed.
      const cur = schools.filter((x) => x.open && x.fac);
      const latestRec = (x) => x.years.get(x.lastY);
      const tot = cur.reduce((t, x) => t + (x.stateLatest || 0), 0);
      DIST_AVG = {
        swd: tot ? cur.reduce((t, x) => t + (num(latestRec(x), "swd_cnt") || 0), 0) / tot : null,
        el: tot ? cur.reduce((t, x) => t + (num(latestRec(x), "el_cnt") || 0), 0) / tot : null,
      };
      $("school-status").textContent = "";
      $("exp-body").hidden = false;
      renderSchoolTable();
      // Open the first school's profile so its tiles show on arrival.
      const first = document.querySelector("#t-schools-table tbody tr[data-code]");
      if (first && !selectedCode) { selectedCode = first.dataset.code; renderSchoolTable(); renderSchoolDetail(); }
      renderSwarms();
      document.querySelectorAll("#swd-toggle button").forEach((b) => b.addEventListener("click", () => { swarmGroup = b.dataset.group; renderSwarms(); }));
      let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(renderSwarms, 150); });
    } catch (err) {
      console.error(err);
      $("school-status").innerHTML =
        `School data couldn’t be loaded from the state’s open data portal right now. ` +
        `<a href="https://educationtocareer.data.mass.gov/" rel="noopener">The source is here</a>; try refreshing in a moment.`;
    }

    $("school-search").addEventListener("input", renderSchoolTable);
    const toggle = (set, id) => {
      if (id === "all") set.clear();
      else if (set.has(id)) set.delete(id);
      else set.add(id);
      renderSchoolTable();
    };
    $("util-chips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-util]");
      if (!b || b.disabled) return;
      toggle(utilSel, b.dataset.util);
    });
    $("type-chips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-type]");
      if (!b || b.disabled) return;
      toggle(typeSel, b.dataset.type);
    });
    $("level-chips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-level]");
      if (!b || b.disabled) return;
      toggle(levelSel, b.dataset.level);
    });
    document.querySelectorAll("#t-schools-table th").forEach((th) =>
      th.addEventListener("click", () => {
        const k = th.dataset.sort;
        if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = ["name", "gradeSort"].includes(k) ? 1 : -1; }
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
