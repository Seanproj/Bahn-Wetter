// 📸 Share card: today's fortune ticket (1080×1350 when captured at 2× from 540×675). Route: #/card?date=YYYY-MM-DD

import type { Data, Forecast } from "./data";
import { charImg, persona } from "./fun";
import { DAYTYPE_LABEL, formatDate } from "./time";
import { bestTrain, directionOverall, dirText, DISCLAIMER, esc, fortuneTitle, luckyHours, routeEnds, ticketRow, type Ctx } from "./views";
import { pct, weatherOf } from "./weather";

/** One fun line from the weekly ranking: the biggest single delay in the last 7 days of data. */
function weekly(data: Data): string {
  const big = data.ranking.hub.biggest;
  const h = Math.floor(big.delay / 60);
  const text = h ? `${h}시간 ${big.delay % 60}분` : `${big.delay}분`;
  const md = (iso: string) => iso.split("-").slice(1).map(Number).join("/");
  const w = data.ranking.window;
  return `<p class="weekly">💀 ${md(w.from)}–${md(w.to)} 최대 지연 <b>${esc(big.label)} +${text}</b></p>`;
}

export function renderCard(data: Data, ctx: Ctx): string {
  const { meta, hub } = data;
  const day = hub.daytypes[ctx.dayType];
  const main_route = data.corridor.routes[0]; // the card's commute: first route in config
  const am = bestTrain(data, main_route.out, ctx.dayType, [6, 7, 8, 9]);
  const pm = bestTrain(data, main_route.in, ctx.dayType, [16, 17, 18, 19]);
  const luck = luckyHours(data, main_route.out, ctx.dayType, [6, 7, 8, 9]);
  const grade = (f: Forecast) => weatherOf(f, meta);
  const [t1, t2] = fortuneTitle(ctx, "오늘 아침");
  const ends = routeEnds(data, main_route.out);
  const no = `${String(ctx.now.month).padStart(2, "0")}${String(ctx.now.day).padStart(2, "0")}`;
  const w = am ? grade(am.f) : null;
  const p = am ? persona(am.line, data) : null;

  return `<article class="share-card">
    <header><p class="kicker">BAHN-WETTER · No. ${no}</p><p class="when">${formatDate(ctx.now, meta)} · ${DAYTYPE_LABEL[ctx.dayType]}</p></header>
    <h1 class="display">${t1}<br><em>${t2}</em> 🔮</h1>
    <div class="ticket-wrap">
    ${p ? charImg(p, "peek", true) : ""}
    <div class="ticket c-ticket">
      <div class="route-line"><span class="end"><small>FROM</small><b>${esc(ends.from)}</b></span><span class="arrow">→</span>
        <span class="end to"><small>TO</small><b>${esc(ends.to)}</b></span></div>
      ${am && w ? `<div class="t-main"><div class="stamp g-${w.name}">${esc(w.fortune ?? w.label)}</div>
        <div class="who"><b>${am.hour}시대 ${esc(am.line)} 타는 당신</b><span>늦을 확률 ${pct(am.f.p6)}</span>
        ${p ? `<span class="persona-chip">${p.emoji} ${esc(p.name)}</span>` : ""}</div></div>
      <p class="t-msg">${esc(w.fortune_text ?? w.text)}</p>` : `<p class="t-msg">오늘 아침은 운세를 볼 만큼 기록이 없어요.</p>`}
      <div class="tear"></div>
      <div class="t-row">${ticketRow(data, luck, day.overall)}</div>
    </div>
    </div>
    <p class="c-routes-title">노선별 운세 <small>Frankfurt 출발 · 하루 평균</small></p>
    <div class="c-routes">${data.corridor.routes
      .map((r) => ({ r, f: directionOverall(data, r.out, ctx.dayType) }))
      .filter((o): o is { r: typeof o.r; f: Forecast } => !!o.f)
      .map(({ r, f }) => `<div><span>${esc(r.label)}</span><b class="display g-${grade(f).name}">${esc(grade(f).fortune ?? "")}</b></div>`)
      .join("")}</div>
    ${pm ? `<p class="c-pm">🌙 퇴근길 ${esc(dirText(data, main_route.in))} · <b>${pm.hour}시대 ${esc(pm.line)}</b> ${esc(grade(pm.f).fortune ?? "")} · 늦을 확률 ${pct(pm.f.p6)}</p>` : ""}
    ${weekly(data)}
    <p class="c-url">🔮 내 노선 운세 보기 · <b>seanproj.github.io/Bahn-Wetter</b></p>
    <footer>
      <p>${esc(DISCLAIMER)}. 6분 이상 지연 기준.</p>
      <p>${esc(meta.attribution.text)} · 확률로 가공됨 · 비공식 서비스</p>
    </footer>
  </article>`;
}
