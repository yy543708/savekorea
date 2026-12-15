(function () {
  "use strict";
  const C = window.CONFIG, M = window.MAP;
  const DB = window.SITE_DATA || { updated: null, linksChecked: null, records: [] };
  const ALL = DB.records;
  const SITE_TITLE = document.title;
  const $ = (id) => document.getElementById(id);
  const STANCES = Object.keys(C.stances), LEVELS = Object.keys(C.levels);
  const byId = new Map(ALL.map((r) => [r.id, r]));
  const sheet = window.matchMedia("(max-width: 999px)"); // 열람이 아래에서 올라오는 시트로 뜨고 지도가 탭이 되는 폭 (style.css와 같은 값)

  // view: time(시간순) | tree(학교별). level: 대 | 기타(초·중·고), null이면 전체. type: 대학 작성 주체
  const state = { region: null, id: null, stance: "", type: "", q: "", view: "time", map: false, order: "asc", level: null };
  const opened = new Set();     // 펼쳐 둔 가지
  let cameFromList = false;     // 목록에서 선언문을 열었으면 닫기를 뒤로 가기로 처리한다
  let pickedOnMap = false;      // 모바일에서 지도로 지역을 골랐으면 뒤로 갈 때 지도로 돌아간다

  // ───────── 도우미 ─────────
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat().filter((k) => k != null && k !== false));
    return el;
  }
  const svg = (tag, props, ...kids) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(props || {})) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const num = (n) => n.toLocaleString("ko-KR");
  const count = (rs, k) => rs.reduce((m, r) => m.set(r[k], (m.get(r[k]) || 0) + 1), new Map());
  const group = (rs, k) => rs.reduce((m, r) => (m.has(r[k]) ? m.get(r[k]).push(r) : m.set(r[k], [r]), m), new Map());
  const schoolKey = (r) => r.region + "/" + r.school; // 같은 이름의 학교가 다른 지역에 있을 수 있다
  const schoolCount = (rs) => new Set(rs.map(schoolKey)).size;
  const inLevel = (r, l) => !l || (l === "대") === (r.level === "대");
  const levelName = (l) => (l ? (l === "대" ? C.levels[l] : "초·중·고") : "학교");
  const typeName = (t) => C.typeNames[t] || t;
  const scopeName = () => (state.type ? "대학 " + typeName(state.type) : state.level ? levelName(state.level) : "");
  const who = (r) => r.actor || r.type;
  const fmt = (s, full) => {
    const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d:\d\d))?/.exec(s || "");
    if (!m) return "기록 없음";
    const day = full ? `${m[1]}년 ${+m[2]}월 ${+m[3]}일` : `${+m[2]}월 ${+m[3]}일`;
    return m[4] ? `${day} ${m[4]}` : day;
  };
  const timeKey = (r) => (r.date.length > 10 ? r.date : r.date + "T99"); // 시각을 모르면 그날의 맨 뒤
  const oldest = (a, b) => (timeKey(a) < timeKey(b) ? -1 : timeKey(a) > timeKey(b) ? 1 : a.id < b.id ? -1 : 1);
  const safeUrl = (u) => (/^https?:\/\//i.test(u) || /^(assets|data)\//.test(u) ? u : null);
  const dot = (s) => h("i", { class: "dot", "data-s": s, "aria-hidden": "true" });
  const stanceBar = (rs) => {
    const c = count(rs, "stance");
    return STANCES.filter((s) => c.get(s)).map((s) => { const i = h("i", { "data-s": s }); i.style.flexGrow = c.get(s); return i; });
  };

  // ───────── 거르기 ─────────
  const norm = (s) => s.toLowerCase().replace(/\s+/g, "");
  const hay = new Map(ALL.map((r) => [r, norm([r.region, C.regionFull[r.region], r.school, r.type, r.actor, r.title].join(" "))]));
  function filtered(ignore) {
    const words = state.q.split(/\s+/).filter(Boolean).map(norm);
    return ALL.filter((r) =>
      (ignore === "region" || !state.region || r.region === state.region) &&
      (ignore === "stance" || !state.stance || r.stance === state.stance) &&
      inLevel(r, state.level) && (ignore === "type" || !state.type || r.type === state.type) &&
      words.every((w) => hay.get(r).includes(w)));
  }
  const hasFilter = () => !!(state.stance || state.type || state.q.trim() || state.level);

  // ───────── 머리글과 현황 ─────────
  function renderFacts() {
    const univ = ALL.filter((r) => r.level === "대");
    $("f-total").textContent = num(ALL.length);
    $("f-univ").textContent = num(schoolCount(univ));
    $("f-k12").textContent = num(schoolCount(ALL) - schoolCount(univ));
    for (const [id, v] of [["f-updated", DB.updated], ["f-links", DB.linksChecked]]) {
      $(id).textContent = fmt(v, true);
      if (v) $(id).dateTime = v;
    }
    $("testbar").hidden = !ALL.some((r) => r.test);
  }
  function renderStance() {
    const rs = filtered("stance"), c = count(rs, "stance");
    const scope = [state.region && C.regionFull[state.region], scopeName(), state.q.trim() && "검색 적용"].filter(Boolean).join(", ");
    $("stance-h").replaceChildren("선언문 성향", scope ? h("small", {}, scope) : "");
    $("stance-bar").replaceChildren(...stanceBar(rs));
    $("stance-keys").replaceChildren(...STANCES.map((s) => {
      const n = c.get(s) || 0;
      return h("div", {}, h("dt", {}, dot(s), C.stances[s]), h("dd", {}, h("b", {}, num(n) + "건"), h("span", {}, (rs.length ? Math.round((n / rs.length) * 100) : 0) + "%")));
    }));
  }

  // ───────── 지도 ─────────
  const regionEls = {};
  let mapGroups = new Map();
  const pickLine = svg("path", { class: "pick" }); // 선택 테두리. 이웃 지역에 가리지 않게 맨 위에 그린다
  function buildMap() {
    const root = svg("svg", { viewBox: M.viewBox, role: "group", "aria-label": "시·도별 선언문 수 지도" });
    const shapes = svg("g"), labels = svg("g", { class: "labels", "aria-hidden": "true" }); // 이름표는 늘 도형 위에 둔다
    for (const r of C.regions) {
      const { at: [x, y], anchor } = M.labels[r], outside = anchor !== "middle";
      const n = svg("text", { class: "n", x, y: y + 11, "text-anchor": anchor });
      const name = svg("text", { class: "name", x, y: y - 3, "text-anchor": anchor });
      name.textContent = r;
      const g = svg("g", { class: "region", tabindex: "0", role: "button" }, svg("path", { d: M.paths[r], "fill-rule": "evenodd" }));
      if (outside) g.append(svg("rect", { class: "hit", x: anchor === "end" ? x - 34 : x - 8, y: y - 20, width: 42, height: 40 }));
      const pick = () => { pickedOnMap = true; go(state.region === r ? "" : r); };
      g.addEventListener("click", pick);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      g.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") showTip(e, r); });
      g.addEventListener("pointerleave", () => { $("tip").hidden = true; });
      regionEls[r] = { g, n };
      shapes.append(g);
      labels.append(name, n);
    }
    const [ux, uy] = M.east.ulleung, [dx, dy] = M.east.dokdo;
    const islesText = svg("text", { x: (ux + dx) / 2, y: uy - 12, "text-anchor": "middle" });
    islesText.textContent = "울릉·독도";
    const isles = svg("g", { class: "isles", "aria-hidden": "true" }, svg("circle", { cx: ux, cy: uy, r: 4 }), svg("circle", { cx: dx, cy: dy, r: 2 }), islesText);
    isles.addEventListener("click", () => go("경북"));
    root.append(shapes, pickLine, labels, isles);
    $("map").append(root);
  }
  function renderMap() {
    mapGroups = group(filtered("region"), "region");
    const max = Math.max(0, ...[...mapGroups.values()].map((v) => v.length));
    // 네 단계까지 나눈다. 건수가 많으면 서울에 몰려도 나머지 지역이 구분되도록 비율로 나눈다
    const cuts = max <= 4 ? [1, 2, 3, 4].slice(0, Math.max(max, 1)) : max <= 16 ? [1, ...[0.25, 0.5, 0.75].map((f) => Math.floor(max * f) + 1)] : [1, ...[0.4, 0.6, 0.8].map((f) => Math.ceil(max ** f))];
    for (const r of C.regions) {
      const n = (mapGroups.get(r) || []).length, { g, n: text } = regionEls[r];
      text.textContent = num(n);
      g.dataset.bin = cuts.filter((c) => n >= c).length;
      g.setAttribute("aria-pressed", String(state.region === r));
      g.setAttribute("aria-label", `${C.regionFull[r]} 선언문 ${num(n)}건`);
    }
    $("legend").replaceChildren(h("span", { "data-bin": "0" }, "0건"), ...cuts.map((c, i) => {
      const to = i + 1 < cuts.length ? cuts[i + 1] - 1 : Math.max(max, c);
      return h("span", { "data-bin": i + 1 }, (to > c ? `${num(c)}–${num(to)}` : num(c)) + "건");
    }));
    pickLine.setAttribute("d", state.region ? M.paths[state.region] : "");
    $("all-regions").hidden = !state.region;
    $("map-h").replaceChildren("지역별 선언문 수", scopeName() ? h("small", {}, scopeName()) : "");
  }
  function showTip(e, r) {
    const rs = mapGroups.get(r) || [], c = count(rs, "stance"), tip = $("tip");
    tip.replaceChildren(h("b", {}, C.regionFull[r]), h("span", {}, `선언문 ${num(rs.length)}건, 학교 ${num(schoolCount(rs))}곳`),
      ...STANCES.filter((s) => c.get(s)).map((s) => h("span", {}, dot(s), `${C.stances[s]} ${num(c.get(s))}`)));
    tip.hidden = false;
    tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8) + "px";
    tip.style.top = Math.min(e.clientY + 14, innerHeight - tip.offsetHeight - 8) + "px";
  }

  // ───────── 목록 공통 ─────────
  function branch(key, cls, open, summary, makeKids) {
    const body = h("div", { class: "kids" });
    const d = h("details", { class: cls, "data-key": key }, h("summary", {}, summary), body);
    let filled = false;
    d.fill = () => { if (!filled) { filled = true; body.append(...makeKids()); } }; // 펼칠 때만 그려서 자료가 많아도 가볍다
    d.addEventListener("toggle", () => { if (d.open) { d.fill(); opened.add(key); } else opened.delete(key); });
    if (open || opened.has(key)) { d.fill(); d.open = true; }
    return d;
  }
  const typeRank = (r) => C.types.indexOf(r.type);
  const viaTag = (r) => (r.via ? h("em", { class: "via" }, C.vias[r.via]) : null); // 원본이 아닌 자료 표시
  function leaf(r) {
    return h("a", { class: "leaf", href: "#/" + r.id, "data-id": r.id },
      dot(r.stance),
      h("span", { class: "who" }, h("b", {}, typeName(r.type)), r.actor && r.actor !== r.type ? h("span", {}, r.actor) : null, viaTag(r)),
      h("span", { class: "when" }, r.dead && r.dead.length === r.img.length ? "이미지 만료" : fmt(r.date)),
      h("span", { class: "sr" }, C.stances[r.stance]));
  }

  // ───────── 학교별: 지역 › 학교 › 작성 주체 ─────────
  function treeItems(rs) {
    const regions = group(rs, "region"), openAll = rs.length <= 25 && (hasFilter() || !!state.region);
    return C.regions.filter((r) => regions.has(r)).map((r) => {
      const inR = regions.get(r), schools = group(inR, "school");
      return branch(r, "b-region", openAll || state.region === r,
        [h("span", { class: "nm" }, C.regionFull[r]), h("span", { class: "mini", "aria-hidden": "true" }, stanceBar(inR)), h("span", { class: "ct" }, num(inR.length) + "건")],
        () => [...schools]
          .sort((a, b) => LEVELS.indexOf(a[1][0].level) - LEVELS.indexOf(b[1][0].level) || a[0].localeCompare(b[0], "ko"))
          .map(([s, inS]) => branch(r + "/" + s, "b-school", openAll || schools.size === 1,
            [h("span", { class: "nm" }, s), h("span", { class: "ct" }, num(inS.length) + "건")],
            () => [...inS].sort((a, b) => typeRank(a) - typeRank(b) || who(a).localeCompare(who(b), "ko") || oldest(a, b)).map(leaf))));
    });
  }

  // ───────── 시간순: 학교마다 첫 선언문이 나온 때를 기준으로 한 줄씩 ─────────
  const joined = (rs) => { // [{ first, rest }] 먼저 참여한 순
    const m = new Map();
    for (const r of [...rs].sort(oldest)) m.has(schoolKey(r)) ? m.get(schoolKey(r)).rest.push(r) : m.set(schoolKey(r), { first: r, rest: [] });
    return [...m.values()];
  };
  const ranks = {}; // 분류별 전국 참여 순번
  const rankOf = (r) => {
    const l = (state.level || "all") + state.type;
    ranks[l] ??= new Map(joined(ALL.filter((x) => inLevel(x, state.level) && (!state.type || x.type === state.type))).map((e, i) => [schoolKey(e.first), i + 1]));
    return ranks[l].get(schoolKey(r));
  };
  const dayOf = (r) => r.date.slice(0, 10);
  const utc = (d) => new Date(d + "T00:00Z");
  function timeItems(entries) {
    // 성향·검색으로 거르면 '첫 선언문'이 달라질 수 있어 전국 순번을 붙이지 않는다
    const ranked = !(state.stance || state.q.trim());
    const list = state.order === "asc" ? entries : [...entries].reverse();
    const days = list.reduce((m, e) => { const d = dayOf(e.first); m.has(d) ? m.get(d).push(e) : m.set(d, [e]); return m; }, new Map());
    return [...days].map(([d, es]) => h("section", { class: "day", id: "day-" + d },
      h("h3", {}, h("time", { datetime: d }, fmt(d)), h("span", {}, "일월화수목금토"[utc(d).getUTCDay()] + "요일"), h("em", {}, `${num(es.length)}곳 참여`)),
      h("ol", {}, es.map(({ first: r, rest }) => h("li", {},
        h("a", { class: "join", href: "#/" + r.id, "data-id": r.id },
          ranked ? h("span", { class: "no" }, h("span", { class: "sr" }, "전국 순번 "), num(rankOf(r))) : null,
          h("span", { class: "at" }, r.date.slice(11) || "시각 미상"),
          h("b", {}, r.school),
          h("span", { class: "by" }, h("span", {}, r.region), h("span", {}, who(r)), viaTag(r)),
          h("span", { class: "st" }, dot(r.stance), C.stances[r.stance])),
        rest.length ? branch("t:" + schoolKey(r), "b-rest", false, [`이후 선언문 ${num(rest.length)}건`], () => rest.map(leaf)) : null)))));
  }
  function renderStrip(entries) { // 날짜별 새 참여 학교 수. 누르면 그 날짜로 이동한다
    const n = new Map();
    for (const e of entries) n.set(dayOf(e.first), (n.get(dayOf(e.first)) || 0) + 1);
    let days = [...n.keys()];
    if (days.length < 2) return $("strip").replaceChildren();
    const a = +utc(days[0]), b = +utc(days[days.length - 1]), span = (b - a) / 864e5 + 1;
    if (span <= 31) days = Array.from({ length: span }, (_, i) => new Date(a + i * 864e5).toISOString().slice(0, 10)); // 참여가 없던 날도 빈칸으로 보인다
    const max = Math.max(...n.values());
    $("strip").replaceChildren(h("h3", {}, `날짜별 새로 참여한 ${levelName(state.level)}`), h("div", { class: "cols" }, days.map((d, i) => {
      const v = n.get(d) || 0, bar = h("i", {});
      bar.style.height = (v / max) * 44 + "px";
      const label = i === 0 || d.endsWith("-01") ? fmt(d) : +d.slice(8) + "일";
      return h("button", { type: "button", disabled: !v, "aria-label": `${fmt(d)} ${num(v)}곳`, onclick: () => $("day-" + d).scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) },
        h("b", {}, num(v)), bar, h("span", {}, label));
    })));
  }

  function renderList() {
    const rs = filtered(), time = state.view === "time", entries = time ? joined(rs) : [];
    const items = time ? timeItems(entries) : treeItems(rs);
    $("items").className = time ? "timeline" : "tree";
    $("items").replaceChildren(...(items.length ? items : [h("p", { class: "empty" }, hasFilter() || state.region ? "조건에 맞는 선언문이 없습니다. 조건을 지우거나 다른 지역을 골라 보세요." : "아직 등록된 선언문이 없습니다.")]));
    const place = state.region ? C.regionFull[state.region] : "전국";
    $("list-h").textContent = time ? `${place} ${levelName(state.level)} ${num(entries.length)}곳의 ${state.type ? typeName(state.type) + " " : ""}참여 순서` : `${place} 선언문 ${num(rs.length)}건`;
    $("list-sub").textContent = time ? `학교마다 ${state.stance || state.q.trim() ? "조건에 맞는 " : ""}첫 ${state.type ? typeName(state.type) + " " : ""}선언문이 나온 때를 기준으로 합니다.` : "지역과 학교를 펼치면 작성 주체별 선언문이 나옵니다.";
    $("reset").hidden = !(hasFilter() || state.region);
    $("order").hidden = !time;
    $("strip").hidden = !time;
    if (time) renderStrip(entries);
    reveal();
  }
  const linkTo = (id) => document.querySelector(`#items [data-id="${id}"]`);
  function reveal() { // 열람 중인 선언문의 가지를 펼치고 표시한다
    document.querySelectorAll("#items [aria-current]").forEach((a) => a.removeAttribute("aria-current"));
    const r = byId.get(state.id);
    if (!r) return;
    if (!linkTo(r.id) || state.view === "tree")
      for (const key of state.view === "tree" ? [r.region, schoolKey(r)] : ["t:" + schoolKey(r)]) {
        const d = document.querySelector(`details[data-key="${CSS.escape(key)}"]`);
        if (!d) return;
        d.fill();
        d.open = true;
      }
    linkTo(r.id)?.setAttribute("aria-current", "true");
  }

  // ───────── 열람 ─────────
  const expired = (u) => h("div", { class: "gone" }, h("b", {}, "이미지 링크가 만료되었습니다"), h("span", {}, "출처에서 원문을 확인해 주세요."), h("code", {}, u));
  // 인스타그램 게시물은 공식 임베드로 띄운다. 높이는 임베드가 알려 주는 값을 쓴다.
  function post(r, code) {
    const frame = h("iframe", { src: `https://www.instagram.com/p/${code}/embed/`, title: `${r.school} ${who(r)} 선언문 (인스타그램)`, loading: "lazy", scrolling: "no", allowfullscreen: "" });
    return h("figure", { class: "ig" }, frame,
      h("figcaption", {}, h("span", {}, "사진이 여러 장이면 옆으로 넘겨 보세요"),
        h("a", { href: `https://www.instagram.com/p/${code}/`, target: "_blank", rel: "noopener noreferrer" }, "인스타그램에서 크게 보기")));
  }
  addEventListener("message", (e) => {
    if (e.origin !== "https://www.instagram.com") return;
    const frame = [...document.querySelectorAll(".ig iframe")].find((f) => f.contentWindow === e.source);
    let m; try { m = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    const height = Number(m?.details?.height);
    if (frame && m.type === "MEASURE" && height > 200 && height < 5000) frame.style.height = height + "px";
  });
  // 원문을 찾지 못한 자료는 관련 보도를 건다
  const press = (urls) => h("div", { class: "press" }, h("h3", {}, "관련 보도"), h("ul", {}, urls.map(safeUrl).filter(Boolean).map((u) => {
    const host = new URL(u).hostname;
    return h("li", {}, h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, h("b", {}, C.press[host] || host.replace(/^www\./, "")), h("span", {}, "기사 열기")));
  })));
  const VIA_NOTE = {
    재게시: "작성자가 올린 원본 게시물이 아니라, 다른 곳에 다시 올라온 선언문 이미지입니다.",
    보도: "선언문 원본을 찾지 못해 관련 보도를 연결했습니다. 성향과 발표일은 보도를 따랐습니다.",
  };
  function figure(r, u, i) {
    const url = safeUrl(u), many = r.img.length > 1;
    if (!url || (r.dead || []).includes(u)) return h("figure", {}, expired(u));
    if (C.igCode(u)) return post(r, C.igCode(u));
    const img = h("img", { src: url, alt: `${r.school} ${who(r)} 선언문 이미지${many ? ` ${i + 1}/${r.img.length}` : ""}`, loading: i ? "lazy" : "eager", referrerpolicy: "no-referrer", decoding: "async" });
    const fig = h("figure", {},
      h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, img),
      h("figcaption", {}, h("span", {}, many ? `${i + 1} / ${r.img.length}` : ""), h("span", {}, "이미지를 누르면 원본이 새 탭에서 열립니다")));
    img.addEventListener("error", () => fig.replaceChildren(expired(u)));
    return fig;
  }
  let shown = null, clearing; // 지금 그려 둔 선언문. 목록 조건만 바뀌면 본문을 다시 불러오지 않는다
  function renderView() {
    const view = $("view"), r = byId.get(state.id);
    clearTimeout(clearing);
    document.body.classList.toggle("viewing", !!r);
    for (const id of ["top", "tabs", "overview", "list", "foot"]) $(id).inert = !!r && sheet.matches;
    if (!r) { // 시트가 내려가는 동안에는 내용을 남겨 둔다
      document.title = SITE_TITLE;
      clearing = setTimeout(() => { shown = null; view.replaceChildren(); }, 320);
      return;
    }
    const src = r.src && safeUrl(r.src);
    document.title = `${r.school} ${who(r)} 시국선언`;
    const inList = filtered(), seq = (inList.includes(r) ? inList : [...ALL]).sort(oldest), at = seq.indexOf(r);
    const step = (x, t) => (x ? h("a", { class: "btn", href: "#/" + x.id, "aria-label": `${t}: ${x.school} ${who(x)}` }, t) : h("span", { class: "btn off" }, t));
    const bar = h("div", { class: "view-bar" }, step(seq[at - 1], "이전"), step(seq[at + 1], "다음"),
      h("span", { class: "pos" }, `시간순 ${num(at + 1)} / ${num(seq.length)}`),
      h("button", { type: "button", class: "btn", onclick: closeView }, sheet.matches ? "닫기" : "지도 보기"));
    if (shown === r.id) return view.firstChild.replaceWith(bar);
    shown = r.id;
    view.scrollTop = 0;
    const copy = h("button", { type: "button", class: "btn", onclick: async () => {
      try { await navigator.clipboard.writeText(location.href); copy.textContent = "복사했습니다"; } catch { copy.textContent = "복사하지 못했습니다"; }
      setTimeout(() => { copy.textContent = "링크 복사"; }, 1800);
    } }, "링크 복사");
    view.replaceChildren(
      bar,
      h("article", {},
        h("header", { class: "view-head" },
          h("p", { class: "path" }, C.regionFull[r.region]),
          h("h2", { id: "view-h" }, r.school, " ", h("span", {}, who(r))),
          r.title ? h("p", { class: "ttl" }, r.title) : null,
          h("dl", {},
            h("div", {}, h("dt", {}, "발표"), h("dd", {}, fmt(r.date, true))),
            h("div", {}, h("dt", {}, "성향"), h("dd", {}, dot(r.stance), C.stances[r.stance])),
            h("div", {}, h("dt", {}, "작성 주체"), h("dd", {}, typeName(r.type)))),
          r.via ? h("p", { class: "via-note" }, h("b", {}, C.vias[r.via]), VIA_NOTE[r.via]) : null,
          h("div", { class: "acts" }, src && r.via !== "보도" ? h("a", { class: "btn", href: src, target: "_blank", rel: "noopener noreferrer" }, r.via ? "재게시한 곳 열기" : "출처 열기") : null, copy)),
        h("div", { class: "sheets" }, r.via === "보도" ? press(r.img) : r.img.map((u, i) => figure(r, u, i)))));
  }
  function closeView() {
    if (cameFromList) history.back(); else go(state.region || "");
  }

  // ───────── 주소(#/지역, #/선언문id)와 상태 ─────────
  const go = (path) => { location.hash = "#/" + encodeURI(path); };
  const keepInSight = (a) => { // 조금이라도 보이는 줄이면 목록을 움직이지 않는다
    const b = a?.getBoundingClientRect();
    if (b && (b.bottom < 0 || b.top > innerHeight)) a.scrollIntoView({ block: "center" });
  };
  function route(first) {
    let p = "";
    try { p = decodeURIComponent(location.hash.replace(/^#\/?/, "")); } catch { /* 잘못된 주소는 첫 화면으로 */ }
    const was = { id: state.id, region: state.region };
    state.id = byId.has(p) ? p : null;
    if (!state.id) state.region = C.regions.includes(p) ? p : null;
    else if (state.region && byId.get(p).region !== state.region) state.region = null;
    if (state.id && !was.id) cameFromList = first !== true;

    const moved = state.region !== was.region;
    if (moved) {
      $("tip").hidden = true;
      if (!state.id) { state.map = !state.region && pickedOnMap; if (!state.region) pickedOnMap = false; }
      renderMap(); renderStance(); renderTypes(); renderList(); renderTabs();
    } else reveal();
    renderView();
    if (first === true) return;

    if (state.id) {
      if (sheet.matches) $("view").focus({ preventScroll: true });
      else keepInSight(linkTo(state.id));
    } else if (was.id) {
      linkTo(was.id)?.focus({ preventScroll: true });
      keepInSight(linkTo(was.id));
    } else if (moved && $("list").getBoundingClientRect().top < 0) $("list").scrollIntoView({ block: "start" });
  }
  function set(patch, refocus) {
    Object.assign(state, patch);
    renderAll();
    if (refocus) document.querySelector(refocus)?.focus();
  }
  function renderTabs() {
    const now = state.map && sheet.matches ? "map" : state.view;
    document.body.toggleAttribute("data-map", state.map);
    document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === now)));
  }
  function seg(id, items, value, pick) {
    $(id).replaceChildren(...items.map(([k, t]) =>
      h("button", { type: "button", "aria-pressed": String(value === k), "data-v": k || "all", onclick: () => pick(k, `#${id} [data-v="${k || "all"}"]`) }, t)));
  }
  function renderTypes() { // 대학 선언문을 작성 주체로 나눈다. 다시 누르면 대학 전체로 돌아간다
    const c = count(filtered("type").filter((r) => r.level === "대"), "type");
    $("types").hidden = state.level === "기타";
    $("types").replaceChildren(h("span", { "aria-hidden": "true" }, "대학"), ...C.types.filter((t) => ALL.some((r) => r.type === t && r.level === "대")).map((t) => {
      const on = state.type === t, n = c.get(t) || 0;
      return h("button", { type: "button", "aria-pressed": String(on), "data-v": t, disabled: !n && !on, onclick: () => set({ level: "대", type: on ? "" : t }, `#types [data-v="${t}"]`) }, typeName(t), h("b", {}, num(n)));
    }));
  }
  function renderAll() {
    seg("levels", [[null, "전체"], ...Object.entries(C.groups)], state.level, (k, f) => set({ level: k, type: "" }, f));
    renderTypes();
    seg("order", [["asc", "먼저 참여한 순"], ["desc", "최근 참여한 순"]], state.order, (k, f) => set({ order: k }, f));
    renderStance(); renderMap(); renderList(); renderTabs(); renderView();
  }

  // ───────── 시작 ─────────
  $("stance").append(h("option", { value: "" }, "전체 성향"), ...STANCES.map((s) => h("option", { value: s }, C.stances[s])));
  $("stance").addEventListener("change", (e) => set({ stance: e.target.value }));
  $("scrim").addEventListener("click", () => closeView());
  history.scrollRestoration = "manual"; // 닫을 때 목록이 예전 위치로 튀지 않게 한다
  let timer;
  $("q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => set({ q: e.target.value }), 120); });
  $("reset").addEventListener("click", () => {
    for (const id of ["q", "stance"]) $(id).value = "";
    if (!state.id) history.replaceState(null, "", "#/");
    set({ region: null, stance: "", type: "", q: "", level: null }, "#list");
  });
  $("all-regions").addEventListener("click", () => { pickedOnMap = true; go(""); });
  document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.tab === "map") { state.map = true; renderTabs(); } else set({ view: b.dataset.tab, map: false });
  }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.id) closeView(); });
  document.addEventListener("click", (e) => { // 열람 중 다른 선언문으로 옮길 때는 방문 기록을 쌓지 않아 닫기가 목록으로 돌아간다
    const a = e.target.closest('a[href^="#/s"]');
    if (!a || !state.id || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    location.replace(a.getAttribute("href"));
  });
  document.querySelector(".skip").addEventListener("click", (e) => { e.preventDefault(); state.map = false; renderTabs(); $("list").focus(); });
  window.addEventListener("hashchange", route);
  sheet.addEventListener("change", () => { state.map = false; renderTabs(); renderView(); });

  renderFacts();
  buildMap();
  renderAll();
  route(true);
})();
