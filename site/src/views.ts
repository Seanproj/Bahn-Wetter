// Page renderers. Each returns an HTML string; main.ts wires up events after rendering.

import type { Data, DayType, Direction, Forecast, LiveTrain } from "./data";
import { DAYTYPES } from "./data";
import { DAYTYPE_LABEL, formatDate, type BerlinNow } from "./time";
import { charImg, persona } from "./fun";
import { freqText, pct, sampleNote, weatherOf } from "./weather";

export interface Ctx {
  now: BerlinNow;
  today: DayType;
  dayType: DayType; // selected
  direction: Direction;
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const DISCLAIMER = "과거 패턴 기반 예보이며 파업·사고 등 돌발 상황은 반영되지 않습니다";

function dayChips(ctx: Ctx): string {
  return `<div class="chips" role="group" aria-label="요일 구분">${DAYTYPES.map(
    (d) => `<button class="chip${d === ctx.dayType ? " on" : ""}" data-daytype="${d}" aria-pressed="${d === ctx.dayType}">
      ${DAYTYPE_LABEL[d]}${d === ctx.today ? " · 오늘" : ""}</button>`,
  ).join("")}</div>`;
}

function icon(f: Forecast | null | undefined, data: Data, cls = ""): string {
  const w = weatherOf(f, data.meta);
  return `<span class="wx ${cls}" role="img" aria-label="${esc(w.label)}">${w.icon}</span>`;
}

/** Data attributes so a tap can open the detail sheet. Corridor cells also pass line + direction. */
function detailAttrs(title: string, f: Forecast, trip?: { line: string; direction: Direction }): string {
  // No role=button: these are list items / table cells, and a role would break that structure for screen readers.
  return `data-detail='${esc(JSON.stringify({ title, f, trip }))}' aria-haspopup="dialog"`;
}

// ── Home: today's fortune (운세) ─────────────────────────────────────────


/** The fortune grade as a coloured word; colour follows the level name. */
export function gradeTag(f: Forecast | null | undefined, data: Data, cls = "grade"): string {
  const w = weatherOf(f, data.meta);
  return `<span class="${cls} g-${w.name}">${esc(w.fortune ?? w.label)}</span>`;
}

// ── Routes ──────────────────────────────────────────────────────────────

export const routeOf = (data: Data, dir: Direction) =>
  data.corridor.routes.find((r) => r.out === dir || r.in === dir) ?? data.corridor.routes[0];

export const linesOf = (data: Data, dir: Direction): string[] => data.corridor.directions[dir]?.lines ?? [];

/** Short destination label: the route label outbound ("공항"), "Frankfurt" inbound. */
export function toLabel(data: Data, dir: Direction): string {
  const r = routeOf(data, dir);
  return dir === r.out ? r.label : "Frankfurt";
}

/** "Frankfurt → 공항" / "공항 → Frankfurt". */
export function dirText(data: Data, dir: Direction): string {
  const r = routeOf(data, dir);
  return dir === r.out ? `Frankfurt → ${r.label}` : `${r.label} → Frankfurt`;
}

/** Run-weighted average over the direction's lines: the whole day, or one departure hour. */
export function directionOverall(data: Data, dir: Direction, dayType: DayType, hour?: number): Forecast | null {
  const cells = data.corridor.cells[dir]?.[dayType] ?? {};
  const fs = linesOf(data, dir)
    .map((l) => (hour === undefined ? cells[l]?.overall : cells[l]?.hours[String(hour)]))
    .filter((f): f is Forecast => !!f && f.p6 !== null);
  const n = fs.reduce((a, f) => a + f.n, 0);
  if (!n) return null;
  const avg = (k: "p6" | "p15" | "p30" | "pc") => fs.reduce((a, f) => a + (f[k] ?? 0) * f.n, 0) / n;
  return { n, p6: avg("p6"), p15: avg("p15"), p30: avg("p30"), pc: avg("pc") };
}

/** Route chips (Darmstadt / 공항 / …) and a from/to toggle for the selected route. */
function routePicker(data: Data, ctx: Ctx): string {
  const cur = routeOf(data, ctx.direction);
  const chips = data.corridor.routes
    .map((r) => `<button class="chip${r.code === cur.code ? " on" : ""}" data-route="${esc(r.code)}" aria-pressed="${r.code === cur.code}">${esc(r.label)}</button>`)
    .join("");
  const b = (d: Direction) =>
    `<button data-direction="${esc(d)}" class="${ctx.direction === d ? "on" : ""}" aria-pressed="${ctx.direction === d}">${esc(dirText(data, d))}</button>`;
  return `<div class="route-picker">
    <div class="chips routes" role="group" aria-label="노선">${chips}</div>
    <div class="toggle" role="group" aria-label="방향">${b(cur.out)}${b(cur.in)}</div>
  </div>`;
}

/**
 * Best and worst departure hour within `window`. Each hour counts as its best train (the one bestTrain would
 * pick for that hour alone), so the lucky hour always agrees with the recommended train.
 */
export function luckyHours(data: Data, dir: Direction, dayType: DayType, window: number[]) {
  const hours = window
    .map((h) => ({ h, f: bestTrain(data, dir, dayType, [h])?.f }))
    .filter((x): x is { h: number; f: Forecast } => !!x.f);
  if (hours.length < 2) return null;
  const by = (sign: number) => hours.reduce((m, x) => (sign * (pickScore(x.f) - pickScore(m.f)) < 0 ? x : m));
  return { lucky: by(1), careful: by(-1) };
}

/** Origin and destination labels of a direction, e.g. { from: "Frankfurt", to: "공항" }. */
export function routeEnds(data: Data, dir: Direction): { from: string; to: string } {
  const [from, to] = dirText(data, dir).split(" → ");
  return { from, to };
}

/** Title of the day's fortune: 출근 / 퇴근 on weekday rush windows, 열차 otherwise (weekends, holidays, nights). */
export function fortuneTitle(ctx: Ctx, windowLabel: string): [string, string] {
  const isToday = ctx.dayType === ctx.today;
  const kind = ctx.dayType !== "weekday" ? "열차" : !isToday || windowLabel === "오늘 아침" ? "출근" : windowLabel === "오늘 저녁" ? "퇴근" : "열차";
  return [isToday ? "오늘의" : DAYTYPE_LABEL[ctx.dayType], `${kind} 운세`];
}

/** Ticket row cells: lucky / careful hour and the hub's grade. A "careful" hour that is still good says so. */
export function ticketRow(data: Data, luck: ReturnType<typeof luckyHours>, hub: Forecast): string {
  const cell = (label: string, value: string) => `<div><small>${label}</small><b>${value}</b></div>`;
  const good = (f: Forecast) => ["sunny", "partly"].includes(weatherOf(f, data.meta).name);
  return [
    luck ? cell("🍀 행운의 시간", `${luck.lucky.h}시 ${gradeTag(luck.lucky.f, data, "plain")}`) : "",
    luck ? (good(luck.careful.f) ? cell("😌 조심할 시간", "없음") : cell("⚠️ 조심할 시간", `${luck.careful.h}시 ${gradeTag(luck.careful.f, data, "plain")}`)) : "",
    cell("🚉 중앙역 총운", gradeTag(hub, data, "plain")),
  ].join("");
}

export function renderHome(data: Data, ctx: Ctx): string {
  const { meta, hub, corridor } = data;
  const day = hub.daytypes[ctx.dayType];
  const isToday = ctx.dayType === ctx.today;
  const window = bestWindow(ctx);
  const best = bestTrain(data, ctx.direction, ctx.dayType, window.hours);
  // same hours as the train pick; a window too short to compare widens to the rest of the day
  const rest = Array.from({ length: 24 - (window.hours[0] ?? 6) }, (_, i) => (window.hours[0] ?? 6) + i);
  const luck = luckyHours(data, ctx.direction, ctx.dayType, window.hours) ?? luckyHours(data, ctx.direction, ctx.dayType, rest);
  const [t1, t2] = fortuneTitle(ctx, window.label);
  const ends = routeEnds(data, ctx.direction);
  const no = `${String(ctx.now.month).padStart(2, "0")}${String(ctx.now.day).padStart(2, "0")}`;

  const main = best
    ? (() => {
        const w = weatherOf(best.f, meta);
        const p = persona(best.line, data);
        return `<div class="t-main"><div class="stamp g-${w.name}">${esc(w.fortune ?? w.label)}</div>
            <div class="who"><b>${best.hour}시대 ${esc(best.line)} 타는 당신</b>
            <span>늦을 확률 ${pct(best.f.p6)} · ${freqText(best.f.p6!)} 늦음</span>
            ${p ? `<span class="persona-chip">${p.emoji} ${esc(p.name)}</span>` : ""}</div></div>
          <p class="t-msg">${esc(w.fortune_text ?? w.text)} <em>${best.hour}시대 ${esc(best.line)}</em>${
            ["storm", "rain"].includes(w.name) ? "이 그나마 가장 나은 선택." : "이 오늘의 행운 열차."}</p>`;
      })()
    : `<p class="t-msg">이 시간대에는 운세를 볼 만큼 기록이 없어요.</p>`;

  const others = best
    ? linesOf(data, ctx.direction)
        .filter((l) => l !== best.line)
        .map((l) => ({ l, f: corridor.cells[ctx.direction][ctx.dayType][l]?.hours[String(best.hour)] }))
        .filter((o): o is { l: string; f: Forecast } => !!o.f && o.f.p6 !== null)
        .sort((a, b) => a.f.p6! - b.f.p6!)
    : [];

  const total = day.overall;
  const nowF = isToday ? day.hours[String(ctx.now.hour)] : undefined;
  const hours = Array.from({ length: 18 }, (_, i) => i + 6);
  const strip = hours
    .map((h) => {
      const hf = day.hours[String(h)];
      const current = isToday && h === ctx.now.hour;
      return `<li class="hour${current ? " now" : ""}" ${hf ? detailAttrs(`${h}시 · 전체 노선`, hf) : ""} tabindex="0">
        <span class="h">${current ? "지금" : `${h}시`}</span>${gradeTag(hf, data, "hg")}<span class="p">${pct(hf?.p6)}</span></li>`;
    })
    .join("");
  const lines = day.lines
    .slice(0, 12)
    .map(
      (l) => `<li class="line-row" ${detailAttrs(`${l.line} · ${DAYTYPE_LABEL[ctx.dayType]} 전체`, l)} tabindex="0">
        <span class="badge">${esc(l.line)}</span>
        <span class="bar"><span style="width:${Math.round((l.p6 ?? 0) * 100)}%"></span></span>
        <span class="p">${pct(l.p6)}</span>${gradeTag(l, data, "plain")}</li>`,
    )
    .join("");

  return `
  <div class="home-grid">
  <section class="fortune">
    <p class="kicker"><span>BAHN-WETTER</span><span>No. ${no}</span></p>
    <h1 class="display">${t1}<br><em>${t2}</em> 🔮</h1>
    <p class="f-sub">${isToday ? formatDate(ctx.now, meta) : DAYTYPE_LABEL[ctx.dayType]}</p>
    <div class="ticket-wrap">
    ${best && persona(best.line, data) ? charImg(persona(best.line, data)!, "peek", true) : ""}
    <article class="ticket">
      <details class="route-switch">
        <summary><span class="end"><small>FROM</small><b>${esc(ends.from)}</b></span><span class="arrow" aria-hidden="true">→</span>
          <span class="end to"><small>TO</small><b>${esc(ends.to)}</b></span><span class="chg">노선 바꾸기</span></summary>
        ${routePicker(data, ctx)}
      </details>
      ${main}
      <div class="tear" aria-hidden="true"></div>
      <div class="t-row">${ticketRow(data, luck, total)}</div>
      <div class="barcode" aria-hidden="true"></div>
    </article>
    </div>
    ${best ? `<div class="share-row">
      <button type="button" class="share-btn" data-share="${esc(shareText(data, ctx, best, weatherOf(best.f, meta)))}">📤 내 운세 공유하기</button>
      <button type="button" class="share-btn ghost" data-card>🖼️ 오늘의 카드</button>
    </div>` : ""}
  </section>

  <div class="home-side">
  ${weeklyTeaser(data)}

  ${others.length ? `<section class="others-wrap"><p class="others-title">같은 ${best!.hour}시대 다른 열차</p>
    <ol class="others">${others
      .map(({ l, f }) => {
        const ow = weatherOf(f, meta);
        return `<li ${detailAttrs(`${l} · ${best!.hour}시 출발`, f, { line: l, direction: ctx.direction })} tabindex="0">
          <span class="badge">${esc(l)}</span><span class="t"><b>${pct(f.p6)}</b> · ${esc((ow.fortune_text ?? ow.text).split(".")[0])}.</span>${gradeTag(f, data)}</li>`;
      })
      .join("")}</ol></section>` : ""}

  <section class="card total">
    <h2>${esc(meta.stations[hub.station])} ${isToday ? "오늘의" : DAYTYPE_LABEL[ctx.dayType]} 총운</h2>
    <p class="total-main">${gradeTag(total, data, "grade big")}<span>열차 <b>${freqText(total.p6 ?? 0)}</b>가<br>6분 넘게 늦어요</span></p>
    ${nowF ? `<p class="total-now">지금 ${ctx.now.hour}시대 ${gradeTag(nowF, data, "plain")} · ${pct(nowF.p6)}</p>` : ""}
    ${isToday && nowF ? liveHub(data, nowF) : ""}
  </section>

  ${dayChips(ctx)}

  <details class="card more">
    <summary>자세히 보기 <small>시간대별 · 노선별 숫자</small></summary>
    <dl class="stats left">
      <div><dt>6분↑</dt><dd>${pct(total.p6)}</dd></div>
      <div><dt>15분↑</dt><dd>${pct(total.p15)}</dd></div>
      <div><dt>30분↑</dt><dd>${pct(total.p30)}</dd></div>
      <div><dt>취소</dt><dd>${pct(total.pc, 1)}</dd></div>
    </dl>
    <p class="note">${esc(meta.stations[hub.station])} · ${DAYTYPE_LABEL[ctx.dayType]} · ${sampleNote(total)}</p>
    <h3>시간대별</h3>
    <ol class="strip" aria-label="시간대별 지연 확률">${strip}</ol>
    <h3>노선별 <small>하루 전체</small></h3>
    <ol class="lines">${lines}</ol>
  </details>
  </div>
  </div>`;
}

/** Text for the share sheet: grade, train and odds, so the post reads well without the link preview. */
function shareText(data: Data, ctx: Ctx, best: { line: string; hour: number; f: Forecast }, w: { fortune?: string; label: string }): string {
  return `🔮 ${dirText(data, ctx.direction)} 운세: ${w.fortune ?? w.label}\n${best.hour}시대 ${best.line} · 늦을 확률 ${pct(best.f.p6)}\n당신의 열차 운세는?`;
}

/** Hook into the ranking tab: the biggest single delay in the last 7 days of data (not the calendar week). */
function weeklyTeaser(data: Data): string {
  const big = data.ranking.hub.biggest;
  const md = (iso: string) => iso.slice(5).replace("-", "/").replace(/^0/, "").replace("/0", "/");
  const w = data.ranking.window;
  const h = Math.floor(big.delay / 60);
  const text = h ? `${h}시간 ${big.delay % 60}분` : `${big.delay}분`;
  return `<a class="card teaser" href="#/ranking">
    <span class="t-emoji" aria-hidden="true">💀</span>
    <span><small>${md(w.from)}–${md(w.to)} 최대 지연 · ${md(big.date)} ${big.time}</small><b>${esc(big.label)} +${text}</b></span>
    <span class="t-go">랭킹 보기 ›</span>
  </a>`;
}

// ── Commute: Frankfurt ↔ route endpoints ────────────────────────────────

/** Chance the trip goes badly: canceled, or runs and arrives ≥6 min late. */
const badTrip = (f: Forecast) => (f.pc ?? 0) + (1 - (f.pc ?? 0)) * f.p6!;

/**
 * Ranking score: badTrip plus a penalty for small samples (≈ upper 75% bound of a binomial
 * estimate), so a rarely-run train cannot win on a lucky handful of trips.
 */
const pickScore = (f: Forecast) => {
  const b = badTrip(f);
  return b + 0.67 * Math.sqrt((b * (1 - b)) / Math.max(f.n, 1));
};

export function bestTrain(data: Data, direction: Direction, dayType: DayType, hours: number[]) {
  const cells = data.corridor.cells[direction][dayType];
  let best: { line: string; hour: number; f: Forecast } | null = null;
  for (const line of linesOf(data, direction)) {
    for (const h of hours) {
      const f = cells[line]?.hours[String(h)];
      if (!f || f.p6 === null) continue;
      if (weatherOf(f, data.meta).name === data.meta.weather.tornado.name) continue; // never recommend 🌪️
      if (!best || pickScore(f) < pickScore(best.f)) best = { line, hour: h, f };
    }
  }
  return best;
}

/** Which hours the recommendation covers: morning or evening rush, skipping hours already past today. */
function bestWindow(ctx: Ctx): { label: string; hours: number[] } {
  const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  if (ctx.dayType !== ctx.today) return { label: `${DAYTYPE_LABEL[ctx.dayType]} 아침`, hours: range(6, 9) };
  const h = ctx.now.hour;
  if (h < 10) return { label: "오늘 아침", hours: range(Math.max(6, h), 9) };
  if (h < 20) return { label: "오늘 저녁", hours: range(Math.max(16, h), 19) };
  return { label: "지금부터", hours: range(h, 23) };
}

export function renderCommute(data: Data, ctx: Ctx): string {
  const { corridor } = data;
  const lines = linesOf(data, ctx.direction);
  const to = toLabel(data, ctx.direction);
  const from = dirText(data, ctx.direction).split(" → ")[0];
  const cells = corridor.cells[ctx.direction][ctx.dayType];
  const isToday = ctx.dayType === ctx.today;

  const window = bestWindow(ctx);
  const best = bestTrain(data, ctx.direction, ctx.dayType, window.hours);

  const hours = [...new Set(lines.flatMap((l) => Object.keys(cells[l]?.hours ?? {}).map(Number)))].sort((a, b) => a - b);
  const head = lines.map((l) => `<th scope="col"><span class="badge">${esc(l)}</span></th>`).join("");
  const rows = hours
    .map((h) => {
      const current = isToday && h === ctx.now.hour;
      const tds = lines
        .map((l) => {
          const f = cells[l]?.hours[String(h)];
          if (!f) return `<td class="empty" aria-label="운행 없음"></td>`;
          const trip = { line: l, direction: ctx.direction };
          if (f.p6 === null) return `<td class="thin" ${detailAttrs(`${l} · ${h}시 출발`, f, trip)} tabindex="0"><span>부족</span></td>`;
          return `<td ${detailAttrs(`${l} · ${h}시 출발`, f, trip)} tabindex="0">${icon(f, data)}<span>${pct(f.p6)}</span></td>`;
        })
        .join("");
      return `<tr class="${current ? "now" : ""}"><th scope="row">${String(h).padStart(2, "0")}시</th>${tds}</tr>`;
    })
    .join("");

  return `
  <section class="page-head">
    <p class="kicker"><span>COMMUTE</span><span>${isToday ? formatDate(ctx.now, data.meta) : `${DAYTYPE_LABEL[ctx.dayType]} 예보`}</span></p>
    <h1 class="display">출퇴근 예보</h1>
    ${routePicker(data, ctx)}
  </section>

  ${dayChips(ctx)}

  <section class="card best paper">
    <h2>${window.label} 가장 맑은 열차</h2>
    ${best ? `<p class="best-line" ${detailAttrs(`${best.line} · ${best.hour}시 출발`, best.f, { line: best.line, direction: ctx.direction })} tabindex="0">
        ${icon(best.f, data, "md")}
        <span><strong>${best.hour}시대 ${esc(best.line)}</strong><br>
        <small>${esc(to)} 도착 지연 ${pct(best.f.p6)} · 취소 ${pct(best.f.pc, 1)} · ${sampleNote(best.f)}</small></span>
      </p>` : `<p>이 시간대에는 예보할 데이터가 부족해요.</p>`}
  </section>

  ${isToday ? liveCorridor(data, ctx) : ""}

  <section class="card">
    <h2>시간대 × 노선 <small>${esc(from)} 출발 시각 기준</small></h2>
    <p class="note">${esc(to)} <b>도착</b>이 6분 이상 늦을 확률. 칸을 누르면 자세히 볼 수 있어요.</p>
    <div class="grid-wrap">
      <table class="grid">
        <thead><tr><th scope="col"><span class="sr">출발</span></th>${head}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;
}

// ── Live (Phase 5) ──────────────────────────────────────────────────────

/** "실황": what is happening at Frankfurt Hbf right now, next to the forecast for this hour. */
function liveHub(data: Data, forecast: Forecast): string {
  const live = data.live;
  if (!live || live.hub.p6 === null) return "";
  const h = live.hub;
  const obs = { n: h.n, p6: h.p6, p15: null, p30: null, pc: h.n ? h.canceled / h.n : null };
  const diff = h.p6! - (forecast.p6 ?? 0);
  const verdict = Math.abs(diff) < 0.05 ? "예보와 비슷해요" : diff > 0 ? "예보보다 흐려요" : "예보보다 맑아요";
  return `<p class="live-row"><span class="live-dot" aria-hidden="true"></span><b>실황 ${live.snapshot.slice(11)}</b>
    ${icon(obs, data)} <strong>${pct(h.p6)}</strong> · ${verdict}
    <small>앞뒤 ${h.window_min}분 열차 ${h.n}대 중 ${h.delayed6}대 6분↑${h.canceled ? ` · 취소 ${h.canceled}` : ""}</small></p>`;
}

function liveStatus(t: LiveTrain): string {
  if (t.canceled) return `<span class="st bad">취소</span>`;
  const d = t.delay_now;
  const label = d <= 0 ? "정시" : `+${d}분`;
  return `<span class="st ${d >= 6 ? "bad" : d >= 2 ? "warn" : "ok"}">${label}${t.departed ? " · 출발" : ""}</span>`;
}

/** Upcoming departures with their current delay and the resulting arrival-delay probability. */
function liveCorridor(data: Data, ctx: Ctx): string {
  const live = data.live;
  if (!live) return "";
  const trains = (live.corridor[ctx.direction] ?? []).filter((t) => !t.departed || t.canceled).slice(0, 6);
  if (!trains.length) return "";
  const rows = trains
    .map((t) => {
      const f: Forecast = { n: t.n ?? 0, p6: t.p6, p15: t.p15, p30: null, pc: t.canceled ? 1 : 0 };
      return `<li class="live-train">
        <span class="t">${t.delay_now > 0 && !t.canceled ? `<s>${t.dep_planned}</s> ${t.dep_expected}` : t.dep_planned}</span>
        <span class="badge">${esc(t.line)}</span>
        ${liveStatus(t)}
        <span class="risk">${t.canceled ? "🌪️" : `${icon(f, data)} ${pct(t.p6)}`}</span>
      </li>`;
    })
    .join("");
  return `<section class="card live board">
    <h2><span class="live-dot" aria-hidden="true"></span>곧 출발 <small>실시간 ${live.snapshot.slice(11)} · ${esc(toLabel(data, ctx.direction))} 도착 6분↑ 확률</small></h2>
    <ol class="live-list">${rows}</ol>
    <p class="note">지금 지연을 반영한 확률이에요. 출발이 늦을수록 도착 지연 확률이 크게 올라가요.</p>
  </section>`;
}

/** Detail-sheet table: arrival-delay probability by how late this line leaves. */
export function conditionalTable(data: Data, trip: { line: string; direction: Direction }): string {
  const c = data.corridor.conditional;
  const cells = c?.cells[trip.direction]?.[trip.line];
  if (!cells) return "";
  const rows = cells
    .map((cell, i) => (cell ? `<tr><th scope="row">${c.bins[i]}</th><td>${icon({ n: cell.n, p6: cell.p6, p15: cell.p15, p30: null, pc: null }, data)} ${pct(cell.p6)}</td><td>${pct(cell.p15)}</td></tr>` : ""))
    .join("");
  return `<div class="cond"><p class="cond-title">출발이 늦으면? <small>${esc(toLabel(data, trip.direction))} 도착 지연 확률</small></p>
    <table><thead><tr><th scope="col">출발 지연</th><th scope="col">6분↑</th><th scope="col">15분↑</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ── About ───────────────────────────────────────────────────────────────

export function renderAbout(data: Data): string {
  const { meta } = data;
  const levels = [...meta.weather.levels]
    .reverse()
    .map((l, i, arr) => {
      const hi = arr[i + 1]?.min_p;
      const range = hi === undefined ? `${pct(l.min_p)} 이상` : `${pct(l.min_p)}–${pct(hi)}`;
      return `<li><b>${esc(l.fortune ?? "")}</b> · <span class="wx">${l.icon}</span> ${esc(l.label)} — 늦을 확률 ${range}</li>`;
    })
    .join("");
  return `
  <section class="page-head"><p class="kicker"><span>ABOUT</span></p><h1 class="display">Bahn-Wetter 소개</h1></section>
  <section class="card prose">
    <h2>이게 뭔가요?</h2>
    <p>Frankfurt (Main) Hbf와 프랑크푸르트 근교 노선(${data.corridor.routes.map((r) => esc(r.label)).join(" · ")})의 열차 지연 확률을 운세·캐릭터·뽑기로 보여주는 비공식 재미용 서비스예요.
       재미있게 보여줄 뿐, 숫자는 모두 실제 운행 기록에서 계산해요.</p>
    <p><b>${esc(DISCLAIMER)}.</b></p>

    <h2>운세 읽는 법</h2>
    <p>지연 확률을 운세 등급으로 보여줘요. 자세한 화면에서는 같은 등급을 날씨 아이콘으로 표시해요.</p>
    <ul class="legend">${levels}
      <li><b>${esc(meta.weather.tornado.fortune ?? "")}</b> · <span class="wx">${meta.weather.tornado.icon}</span> ${esc(meta.weather.tornado.label)} — 취소율 ${pct(meta.weather.tornado_cancel_rate)} 이상</li>
    </ul>
    <p>지연은 Deutsche Bahn 공식 기준과 같이 <b>6분 이상</b>이에요. 정차역은 도착 기준, 출발역은 출발 기준이고, 출퇴근 예보는 목적지 도착 기준이에요.</p>

    <h2>어떻게 계산하나요?</h2>
    <p>${meta.data_from} ~ ${meta.data_until} 실제 운행 기록을 역 × 노선 × 요일(평일/토/일·공휴일) × 시간대별로 모아 지연 비율을 구했어요.
       표본이 적은 칸은 상위 묶음(노선 전체, 역 전체)의 비율 쪽으로 당겨 보정하고(Beta-Binomial 축소), 최근 기록에 조금 더 무게를 줘요.
       표본이 ${meta.weather.min_samples}회 미만인 칸은 "데이터 부족"으로 표시해요.</p>
    <p>정확도는 시간 순서대로 나눈 백테스트로 확인했어요. 지난 달까지의 데이터로 다음 한 달을 예측했을 때, 역 평균이나 노선 평균만 쓰는 것보다 지연 예보가 더 잘 맞았어요. 취소는 파업·공사 영향이 커서 예측력이 거의 없어요.</p>

    <h2>실시간 반영</h2>
    <p>Deutsche Bahn Timetables API에서 15분마다 현재 운행 상황을 받아 와요. "곧 출발" 목록과 "실황"은 그때의 지연을 보여주고,
       도착 지연 확률은 과거 기록에서 <b>출발이 그만큼 늦었던 열차가 실제로 얼마나 늦게 도착했는지</b>로 계산해요.
       출퇴근 표의 칸을 누르면 "출발이 늦으면?" 표에서 노선별로 볼 수 있어요. 실시간 데이터가 없거나 30분 넘게 지나면 표시하지 않아요.</p>

    <h2>이렇게 쓰면 편해요</h2>
    <p>앱 설치 없이 웹사이트로 바로 써요. 로그인도 필요 없어요.</p>
    <ul class="legend">
      <li><b>📲 홈 화면에 추가</b> — iPhone은 Safari 아래 공유 버튼 → "홈 화면에 추가", Android는 Chrome 메뉴 → "홈 화면에 추가". 앱처럼 바로 열리고, 인터넷이 끊겨도 마지막 예보를 볼 수 있어요.</li>
      <li><b>🧵 Threads·인스타·카톡에서 열었다면</b> — 앱 안 브라우저에서는 홈 화면 추가가 안 돼요. 오른쪽 위 메뉴에서 "외부 브라우저로 열기"를 눌러 주세요.</li>
      <li><b>📤 공유</b> — 운세 카드의 "내 운세 공유하기"로 친구에게 보내거나, 매일 아침 만들어지는 카드 이미지를 그대로 공유해도 돼요. 카드에 출처가 들어 있어요.</li>
    </ul>
    <p>개인정보는 모으지 않아요. 고른 노선만 이 기기(브라우저)에 저장해요.</p>

    <h2>데이터 출처</h2>
    <p>${esc(meta.attribution.text.split(",")[0])}, via <a href="${meta.attribution.source_url}" rel="noopener">piebro/deutsche-bahn-data</a>.
       라이선스: <a href="${meta.attribution.license_url}" rel="noopener">CC BY 4.0</a>.
       원본 운행 기록을 이 서비스에서 확률로 집계·가공했어요.
       실시간 정보: Deutsche Bahn Timetables API (DB API Marketplace).</p>
    <p>제목 글꼴: Black Han Sans (SIL Open Font License) · 열차 캐릭터: 이 서비스에서 Blender로 직접 만든 그림이에요.</p>
    <p>이 사이트는 Deutsche Bahn과 관련 없는 비공식 서비스이며, Deutsche Bahn이 내용을 보증하지 않아요.</p>
    <h2>공유 카드</h2>
    <p>매일 아침 그날의 예보 카드(1080×1350)가 자동으로 만들어져요: <button type="button" class="link-btn" data-card>오늘의 카드 보기</button></p>
    <p class="note">데이터 기준일 ${meta.data_until} · 생성 ${meta.generated_at.slice(0, 10)} · 예보 표는 매달 3일에 갱신돼요</p>
  </section>`;
}

export function renderFooter(data: Data): string {
  const a = data.meta.attribution;
  return `<p>${esc(DISCLAIMER)}.</p>
    <p><a href="${a.source_url}" rel="noopener">${esc(a.text)}</a> · 확률로 가공됨 · <a href="${a.license_url}" rel="noopener">라이선스</a></p>
    <p>비공식 서비스 — Deutsche Bahn과 관련 없음 · 데이터 기준일 ${data.meta.data_until}</p>`;
}
