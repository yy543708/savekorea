#!/usr/bin/env node
// 선언문 데이터 관리 도구 (의존성 없음, Node 18+). 사용법은 UPDATE.md 참고.
import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import "../assets/js/config.js";

const C = globalThis.CONFIG;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = process.env.SK_DATA ? resolve(process.env.SK_DATA) : resolve(ROOT, "data/statements.js");
const PREFIX = "window.SITE_DATA = ";

// ───────── 저장소 ─────────
function load() {
  if (!existsSync(DATA)) return { updated: null, linksChecked: null, records: [] };
  const text = readFileSync(DATA, "utf8");
  const at = text.indexOf(PREFIX);
  if (at < 0) throw new Error(`${DATA}: 형식을 알 수 없습니다.`);
  return JSON.parse(text.slice(at + PREFIX.length).trim().replace(/;$/, ""));
}
function save(db, { touch = true } = {}) {
  if (touch) db.updated = nowKST();
  // 한 줄에 한 건: grep과 diff가 쉽다.
  const rows = db.records.map((r) => JSON.stringify(r)).join(",\n");
  const body =
    "// 자동 생성 파일. 직접 고치지 말고 tools/cli.mjs를 쓴다.\n" +
    `${PREFIX}{"updated":${JSON.stringify(db.updated)},"linksChecked":${JSON.stringify(db.linksChecked)},"records":[\n${rows}\n]};\n`;
  writeFileSync(DATA + ".tmp", body, "utf8");
  renameSync(DATA + ".tmp", DATA);
}
const nowKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16) + "+09:00";

// ───────── 정규화 ─────────
const REGION_ALIAS = { 광주: "전남광주", 전남: "전남광주", 전라남도: "전남광주", 전라북도: "전북", 강원도: "강원", 제주도: "제주" };
for (const [k, v] of Object.entries(C.regionFull)) REGION_ALIAS[v] = k;
const normRegion = (s) => (C.regions.includes(s) ? s : REGION_ALIAS[s]);

const ABBR = [
  [/여대$/, "여자대학교"], [/교대$/, "교육대학교"], [/외대$/, "외국어대학교"], [/대$/, "대학교"],
  [/여고$/, "여자고등학교"], [/외고$/, "외국어고등학교"], [/공고$/, "공업고등학교"], [/고$/, "고등학교"],
  [/여중$/, "여자중학교"], [/중$/, "중학교"], [/초$/, "초등학교"],
];
// "서울대" → 서울대학교 / 대. 이름에 학교급이 없으면 "대:KAIST"처럼 앞에 붙인다.
function parseSchool(raw) {
  let s = raw.trim().replace(/\s+/g, " "), forced = null;
  const m = s.match(/^([대고중초]):(.+)$/);
  if (m) { forced = m[1]; s = m[2].trim(); }
  const paren = s.match(/\s*(\([^)]*\))$/);
  let base = paren ? s.slice(0, paren.index) : s;
  if (!forced) for (const [re, full] of ABBR) if (re.test(base)) { base = base.replace(re, full); break; }
  const level = forced || (/(대학교|대학|대학원)$/.test(base) ? "대" : /고등학교$/.test(base) ? "고" : /중학교$/.test(base) ? "중" : /초등학교$/.test(base) ? "초" : null);
  return { school: base + (paren ? paren[1] : ""), level };
}
// 초·중·고 개인 명의는 기본으로 성만 남긴다 (미성년자 보호). 공개 파일에 실명이 남지 않도록 저장 전에 처리한다.
const maskName = (s) =>
  s.split(/\s*,\s*/).map((p) => {
    if (/익명|[○*]/.test(p)) return p;
    const w = p.split(" ");
    const last = w.pop();
    return [...w, last[0] + "○○"].join(" ");
  }).join(", ");

const squash = (s) => s.toLowerCase().replace(/[\s·.,'"“”‘’()[\]_-]/g, "");
const actorKey = (r) => {
  const a = squash(r.actor || "").replace(squash(r.school), "").replace(/제?\d+대/, "");
  return [r.region, squash(r.school), r.type, a === squash(r.type) ? "" : a].join("|");
};
// 서명·만료 파라미터가 달라도 같은 이미지로 본다.
function urlKey(u) {
  try {
    if (C.igCode(u)) return "ig:" + C.igCode(u);
    const x = new URL(u);
    return /\.(jpe?g|png|webp|gif|avif|svg)$/i.test(x.pathname) ? x.host + x.pathname : x.host + x.pathname + x.search;
  } catch { return u; }
}
function expiry(u) { // 주소 자체에 적힌 만료 시각(ms). 없으면 null
  try {
    const x = new URL(u), q = x.searchParams;
    if (/(cdninstagram\.com|fbcdn\.net)$/.test(x.host) && q.get("oe")) return parseInt(q.get("oe"), 16) * 1000;
    if (/(discordapp\.(com|net))$/.test(x.host) && q.get("ex")) return parseInt(q.get("ex"), 16) * 1000;
    const d = q.get("X-Amz-Date"), e = q.get("X-Amz-Expires");
    if (d && e) return Date.parse(d.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z")) + e * 1000;
  } catch {}
  return null;
}
// 인스타그램 게시물 번호에는 게시 시각이 들어 있다.
const IG64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const igTime = (code) => new Date(Number([...code].reduce((n, c) => n * 64n + BigInt(IG64.indexOf(c)), 0n) >> 23n) + 1314220021721 + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
const isHttp = (u) => /^https?:\/\/[^\s]+$/i.test(u);
const isLocal = (u) => /^(assets|data)\/[\w가-힣./-]+(#\d+)?$/.test(u) && !u.includes("..");

function parseDate(s) {
  const m = s.trim().match(/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d))?$/);
  if (!m) return null;
  const iso = m[1] + "T" + (m[2] || "00:00") + ":00+09:00";
  const t = Date.parse(iso);
  if (Number.isNaN(t) || new Date(t + 9 * 3600e3).toISOString().slice(0, 10) !== m[1]) return null;
  return { value: m[1] + (m[2] ? "T" + m[2] : ""), t };
}
const timeOf = (r) => Date.parse((r.date.length > 10 ? r.date : r.date + "T00:00") + ":00+09:00");

// ───────── 검증 ─────────
function build(f, { keepName } = {}) {
  const err = [], warn = [];
  const ig = f.img.map(C.igCode).find(Boolean);
  if (ig) { // 주소를 짧은 형태로 맞추고, 비어 있는 일시와 출처를 채운다
    f = { ...f, img: f.img.map((u) => (C.igCode(u) ? `https://www.instagram.com/p/${C.igCode(u)}/` : u)) };
    f.date ||= igTime(ig);
    f.src ||= f.img.find(C.igCode);
  }
  const region = normRegion(f.region);
  if (!region) err.push(`지역 "${f.region}"`);
  const { school, level } = parseSchool(f.school || "");
  if (!level) err.push(`학교급을 알 수 없음 "${f.school}" (초·중·고·대학교만 가능, 필요하면 "대:이름")`);
  if (!C.types.includes(f.type)) err.push(`주체 유형 "${f.type}" (${C.types.join("/")})`);
  if (f.type === "개인" && !f.actor) err.push("개인은 이름 필요 (없으면 익명)");
  if (f.type === "기타" && !f.actor) err.push("기타는 단체명 필요");
  const d = parseDate(f.date || "");
  if (!d) err.push(`일시 "${f.date}" (YYYY-MM-DD 또는 YYYY-MM-DD HH:MM)`);
  else if (d.t > Date.now() + 864e5) err.push(`미래 일시 ${f.date}`);
  if (!C.stances[f.stance]) err.push(`성향 "${f.stance}" (${Object.keys(C.stances).join("/")})`);
  if (f.via && !C.vias[f.via]) err.push(`출처 구분 "${f.via}" (원본이면 비움, ${Object.keys(C.vias).join("/")})`);
  if (!f.img.length) err.push(f.via === "보도" ? "기사 주소 없음" : "이미지 링크 없음");
  for (const u of f.img) {
    if (!isHttp(u) && !isLocal(u)) err.push(`이미지 주소 "${u}"`);
    const e = expiry(u);
    if (e) warn.push(`만료되는 링크(${new Date(e).toISOString().slice(0, 10)}): 영구 링크로 교체 권장`);
    if (/^http:/i.test(u)) warn.push("http 이미지는 https 사이트에서 차단될 수 있음");
  }
  if (f.src && !isHttp(f.src)) err.push(`출처 주소 "${f.src}"`);
  let actor = f.actor || "";
  if (f.type === "개인" && level && level !== "대" && !keepName) actor = maskName(actor);
  const rec = { region, level, school, type: f.type, actor, date: d?.value, stance: f.stance, title: f.title || "", img: f.img, src: f.src || (f.via === "보도" ? f.img[0] : ""), ...(f.via && { via: f.via }) };
  return { rec, err, warn };
}

// 중복 판정. dup = 확실, sus = 사람이 확인해야 함(--force로 등록)
function findDup(rec, records, selfId) {
  const keys = new Set(rec.img.map(urlKey));
  let sus = null;
  for (const r of records) {
    if (r.id === selfId) continue;
    if (rec.via !== "보도" && r.img.some((u) => keys.has(urlKey(u)))) { // 기사 하나가 여러 학교를 다룰 수 있다
      if (r.region === rec.region && squash(r.school) === squash(rec.school)) return { kind: "dup", r, why: "같은 이미지" };
      sus ??= { kind: "sus", r, why: "다른 학교와 같은 이미지(공동 선언이면 --force)" };
    }
    if (actorKey(r) === actorKey(rec)) {
      const bothTimed = r.date.length > 10 && rec.date.length > 10;
      const sameDay = r.date.slice(0, 10) === rec.date.slice(0, 10);
      if (bothTimed ? r.date === rec.date : sameDay) return { kind: "dup", r, why: "같은 주체·같은 시각" };
      if (Math.abs(timeOf(r) - timeOf(rec)) <= 3 * 864e5) sus ??= { kind: "sus", r, why: "같은 주체, 3일 이내" };
    } else if (rec.via !== "보도" && rec.src && r.src === rec.src) sus ??= { kind: "sus", r, why: "같은 출처 주소" };
    else if (r.region === rec.region && squash(r.school) === squash(rec.school) && rec.date.length > 10 && r.date === rec.date)
      sus ??= { kind: "sus", r, why: "같은 학교·같은 시각" };
    if (rec.level === "대" && squash(r.school) === squash(rec.school) && r.region !== rec.region)
      sus ??= { kind: "sus", r, why: `같은 대학이 ${r.region}에 등록됨(캠퍼스면 "학교(캠퍼스)"로 표기)` };
  }
  return sus;
}

// ───────── 출력 ─────────
const brief = (r) => `${r.id} ${r.region}/${r.school}/${r.type}${r.actor ? ":" + r.actor : ""} ${r.date} ${r.stance}${r.dead?.length ? ` 만료${r.dead.length}` : ""}${r.test ? " [시험]" : ""}`;
const nextId = (records) => "s" + String(Math.max(0, ...records.map((r) => +r.id.slice(1))) + 1).padStart(4, "0");

// ───────── 명령 ─────────
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith("--")));
const [cmd, ...args] = argv.filter((a) => !a.startsWith("--"));

const commands = {
  add() {
    const text = readFileSync(!args[0] || args[0] === "-" ? 0 : args[0], "utf8").replace(/^\uFEFF/, "");
    const db = load();
    const n = { ok: 0, dup: 0, sus: 0, err: 0 };
    text.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim() || line.startsWith("#")) return;
      const p = line.split("|").map((x) => x.trim());
      const at = `${i + 1}행`;
      if (p.length < 7 || p.length > 10) { n.err++; return console.log(`ERR ${at} 칸 수 ${p.length} (7~10칸)`); }
      const [region, school, type, actor, date, stance, img, src, title, via] = p;
      const { rec, err, warn } = build({ region, school, type, actor, date, stance, img: img.split(/\s+/).filter(Boolean), src, title, via }, { keepName: flags.has("--keep-name") });
      if (err.length) { n.err++; return console.log(`ERR ${at} ${err.join("; ")}`); }
      const d = findDup(rec, db.records);
      if (d?.kind === "dup") { n.dup++; return console.log(`DUP ${at} ${d.why} → ${brief(d.r)}`); }
      if (d && !flags.has("--force")) { n.sus++; return console.log(`SUS ${at} ${d.why} → ${brief(d.r)}`); }
      const out = { id: nextId(db.records), ...rec };
      if (flags.has("--test")) out.test = true;
      db.records.push(out);
      n.ok++;
      console.log(`OK  ${brief(out)}${warn.length ? " ⚠ " + [...new Set(warn)].join("; ") : ""}`);
    });
    if (n.ok && !flags.has("--dry")) save(db);
    console.log(`등록 ${n.ok} / 중복 ${n.dup} / 의심 ${n.sus} / 오류 ${n.err}${flags.has("--dry") ? " (미리보기, 저장 안 함)" : ""}`);
    if (n.err) process.exitCode = 1;
  },

  find() {
    const q = args.map(squash);
    const hit = load().records.filter((r) => { const s = squash([r.id, r.region, r.school, r.type, r.actor, r.date, r.stance, r.title].join(" ")); return q.every((w) => s.includes(w)); });
    hit.slice(0, 40).forEach((r) => console.log(brief(r)));
    console.log(`${hit.length}건${hit.length > 40 ? " (40건만 표시)" : ""}`);
  },

  show() { const r = load().records.find((x) => x.id === args[0]); console.log(r ? JSON.stringify(r) : "없는 id"); },

  edit() {
    const [id, ...sets] = args;
    const db = load(), i = db.records.findIndex((r) => r.id === id);
    if (i < 0) throw new Error(`없는 id: ${id}`);
    if (!sets.length) throw new Error("바꿀 값이 없습니다: edit <id> 키=값");
    const old = db.records[i], f = { ...old, school: `${old.level}:${old.school}` };
    for (const s of sets) {
      const k = s.slice(0, s.indexOf("=")), v = s.slice(s.indexOf("=") + 1).trim();
      if (!["region", "school", "type", "actor", "date", "stance", "title", "img", "src", "via"].includes(k)) throw new Error(`바꿀 수 없는 항목: ${k || s}`);
      f[k] = k === "img" ? v.split(/\s+/).filter(Boolean) : v;
    }
    f.date = f.date.replace("T", " ");
    const { rec, err, warn } = build(f, { keepName: flags.has("--keep-name") || !sets.some((s) => /^(actor|type|school)=/.test(s)) });
    if (err.length) throw new Error(err.join("; "));
    const d = findDup(rec, db.records, id);
    if (d?.kind === "dup" || (d && !flags.has("--force"))) throw new Error(`${d.why} → ${brief(d.r)}`);
    const dead = (old.dead || []).filter((u) => rec.img.includes(u));
    db.records[i] = { id, ...rec, ...(dead.length && { dead }), ...(old.test && { test: true }) };
    save(db);
    console.log(`OK  ${brief(db.records[i])}${warn.length ? " ⚠ " + [...new Set(warn)].join("; ") : ""}`);
  },

  rm() {
    const db = load(), gone = db.records.filter((r) => args.includes(r.id));
    if (!gone.length) throw new Error("지울 id가 없습니다.");
    db.records = db.records.filter((r) => !args.includes(r.id));
    save(db);
    gone.forEach((r) => console.log("삭제 " + brief(r)));
  },

  "clear-test"() {
    const db = load(), before = db.records.length;
    db.records = db.records.filter((r) => !r.test);
    save(db);
    console.log(`시험 데이터 ${before - db.records.length}건 삭제, ${db.records.length}건 남음`);
  },

  check() { // 전체 재검증: 형식 + 상호 중복
    const { records } = load();
    let bad = 0;
    const seen = [], ids = new Set();
    for (const r of records) {
      const { err } = build({ ...r, school: `${r.level}:${r.school}`, date: r.date.replace("T", " ") }, { keepName: true });
      if (ids.has(r.id)) err.push("id 중복");
      ids.add(r.id);
      const d = findDup(r, seen);
      if (d?.kind === "dup") err.push(`중복(${d.why}) ${d.r.id}`);
      if (err.length) { bad++; console.log(`ERR ${brief(r)}: ${err.join("; ")}`); }
      seen.push(r);
    }
    console.log(`${records.length}건 검사, 문제 ${bad}건`);
    if (bad) process.exitCode = 1;
  },

  stats() {
    const { updated, linksChecked, records } = load();
    const by = (k) => Object.entries(records.reduce((a, r) => ((a[r[k]] = (a[r[k]] || 0) + 1), a), {})).map(([a, b]) => `${a} ${b}`).join(", ") || "-";
    console.log(`총 ${records.length}건 (시험 ${records.filter((r) => r.test).length}) | 업데이트 ${updated} | 링크 검사 ${linksChecked}`);
    console.log(`지역: ${by("region")}\n성향: ${by("stance")}\n학교급: ${by("level")}\n출처: ${by("via").replace("undefined", "원본")}\n만료 이미지: ${records.filter((r) => r.dead?.length).map((r) => r.id).join(" ") || "없음"}`);
  },

  async ig() { // 게시물의 계정·시각·본문 요지. 등록 전에 공식 계정인지, 찬반이 무엇인지 본다
    for (const u of args) {
      const code = C.igCode(u) || u;
      const html = await (await fetch(`https://www.instagram.com/p/${code}/embed/captioned/`, { signal: AbortSignal.timeout(20000) })).text();
      const user = html.match(/class="UsernameText">([^<]+)/)?.[1];
      if (!user) { console.log(`${code} 접근 불가`); continue; }
      const cap = plain((html.match(/class="Caption">([\s\S]*?)<div class="CaptionComments"/) || html.match(/class="Caption">([\s\S]*?)<\/div>/))?.[1].replace(/<a class="CaptionUsername"[\s\S]*?<\/a>/, "") ?? "");
      const key = cap.split(/(?<=[.!?])\s+/).filter((x) => /규탄|반대|환영|지지|우려|철회|파면|중단하|결론|찬반/.test(x)).slice(0, 4).map((x) => x.slice(-110));
      console.log(`${code} @${user} ${igTime(code)} | ${cap.slice(0, 90)}${key.length ? "\n   요지: " + key.join(" / ") : "\n   본문 글 없음: 이미지를 직접 볼 것"}`);
      await new Promise((r) => setTimeout(r, 700));
    }
  },

  async links() { // 이미지 링크 만료 검사. 만료는 dead에 기록하고, 되살아나면 지운다.
    const db = load();
    const all = db.records.flatMap((r) => r.img.map((u) => ({ r, u })));
    const jobs = all.filter((j) => !C.igCode(j.u)), posts = all.filter((j) => C.igCode(j.u));
    const result = new Map();
    let next = 0, blocked = 0;
    for (const j of posts) { // 인스타그램은 한 건씩 천천히. 막히면 나머지는 불명으로 둔다
      const s = blocked >= 3 ? { state: "unsure", why: "확인 중단(인스타그램 응답 없음)" } : await probeIg(C.igCode(j.u));
      blocked = s.state === "unsure" ? blocked + 1 : 0;
      result.set(j, s);
      if (blocked < 3) await new Promise((r) => setTimeout(r, 700));
    }
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < jobs.length) { const j = jobs[next++]; result.set(j, await probe(j.u, j.r.via === "보도")); }
    }));
    let dead = 0, unsure = 0;
    for (const [{ r, u }, s] of result) {
      const set = new Set(r.dead || []);
      if (s.state === "ok") set.delete(u);
      else if (s.state === "dead") { set.add(u); dead++; console.log(`만료 ${r.id} ${r.region}/${r.school} ${s.why} ${u.slice(0, 120)}`); }
      else { unsure++; console.log(`불명 ${r.id} ${r.region}/${r.school} ${s.why} ${u.slice(0, 120)}`); }
      if (set.size) r.dead = [...set]; else delete r.dead;
    }
    db.linksChecked = nowKST();
    if (!flags.has("--dry")) save(db, { touch: false });
    console.log(`링크 ${all.length}개(인스타그램 ${posts.length}): 정상 ${all.length - dead - unsure} / 만료 ${dead} / 불명 ${unsure}`);
  },
};

const plain = (s) => s.replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
async function probeIg(code) {
  try {
    const res = await fetch(`https://www.instagram.com/p/${code}/embed/`, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return res.status === 404 ? { state: "dead", why: "게시물 없음" } : { state: "unsure", why: `HTTP ${res.status}` };
    return /class="UsernameText"/.test(await res.text()) ? { state: "ok" } : { state: "dead", why: "삭제·비공개·임베드 차단" };
  } catch (e) { return { state: "unsure", why: e.name }; }
}

async function probe(u, page) { // page: 이미지가 아니라 기사 쪽
  if (!isHttp(u)) {
    const p = resolve(ROOT, u.replace(/#.*$/, ""));
    return p.startsWith(ROOT + sep) && existsSync(p) ? { state: "ok" } : { state: "dead", why: "파일 없음" };
  }
  const e = expiry(u);
  if (e && e < Date.now()) return { state: "dead", why: "서명 만료" };
  for (const method of ["HEAD", "GET"]) {
    try {
      const res = await fetch(u, { method, redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "Mozilla/5.0 (link-check)", Accept: "image/*,*/*;q=0.5" } });
      const type = res.headers.get("content-type") || "";
      await res.body?.cancel();
      if (res.ok && (page ? /html/ : /^image\//).test(type)) return { state: "ok" };
      if (method === "HEAD") continue; // HEAD를 막는 서버가 있어 GET으로 다시 확인
      if (res.status === 404 || res.status === 410) return { state: "dead", why: `HTTP ${res.status}` };
      if (res.ok && /^text\/html/.test(type)) return { state: "dead", why: "이미지 대신 웹페이지" };
      return { state: "unsure", why: `HTTP ${res.status} ${type}` };
    } catch (err) {
      if (method === "GET") return { state: "unsure", why: err.name === "TimeoutError" ? "시간 초과" : err.cause?.code || err.message };
    }
  }
}

try {
  if (!commands[cmd]) { console.log("명령: " + Object.keys(commands).join(" | ") + "  (UPDATE.md 참고)"); process.exitCode = cmd ? 1 : 0; }
  else await commands[cmd]();
} catch (e) { console.error("실패: " + e.message); process.exitCode = 1; }
