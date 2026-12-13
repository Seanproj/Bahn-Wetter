// Playful views built on observed numbers: train characters (랭킹) and the delay gacha (detail sheet).

import type { Data, Direction, Forecast } from "./data";
import { esc } from "./views";
import { freqText, pct } from "./weather";

type Profile = Data["corridor"]["characters"][string];

// ── Character cards ─────────────────────────────────────────────────────

export interface Persona {
  key: PersonaKey; // character art: site/public/chars/<key>.webp (art/characters.py)
  emoji: string;
  name: string;
  quote: string;
  color: string;
}

type PersonaKey = "ghost" | "sloth" | "rocket" | "dog" | "rabbit" | "turtle" | "commuter";

const DEX_SIZE = 12;

/** Lines in the dex: the busiest lines across all routes (by observed runs). */
export function dexLines(data: Data): string[] {
  return Object.entries(data.corridor.characters)
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, DEX_SIZE)
    .map(([line]) => line);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Natural frequency for a persona quote, never more than 3 points off ("100번 중 45번", "14번 중 1번"). */
const times = (p: number) => freqText(p).replace(/대/g, "번");

function make(key: PersonaKey, s: Profile): Persona {
  switch (key) {
    case "ghost": return { key, emoji: "👻", name: "잠수왕", quote: `${times(s.cancel)}은 홀연히 사라져요`, color: "var(--dex-ghost)" };
    case "sloth": return { key, emoji: "🦥", name: "지각대장", quote: `${times(s.p6)}은 6분 넘게 늦어요. 그래도 결국 와요`, color: "var(--dex-sloth)" };
    case "rocket": return { key, emoji: "🚀", name: "폭주기관차", quote: `30분 넘는 대지각이 ${times(s.p30)}. 한번 늦으면 크게 늦어요`, color: "var(--dex-rocket)" };
    case "dog": return { key, emoji: "🐕", name: "성실한 모범생", quote: `95%는 ${s.p95}분 안에 도착. 믿고 타는 열차`, color: "var(--dex-dog)" };
    case "rabbit": return { key, emoji: "🐇", name: "성격 급한 토끼", quote: `${times(s.early)}은 일찍 와 있어요`, color: "var(--dex-rabbit)" };
    case "turtle": return { key, emoji: "🐢", name: "느긋한 거북이", quote: `평균 ${s.mean}분 늦어요. 서두르지 않는 타입`, color: "var(--dex-turtle)" };
    default: return { key, emoji: "🚆", name: "무난한 통근러", quote: `6분↑ 지연 ${pct(s.p6)}. 크게 튀지 않는 하루`, color: "var(--dex-commuter)" };
  }
}

/**
 * Personas for the dex lines. Each title goes to exactly one line, in this order: most cancellations (if ≥5%),
 * most ≥6-min delays, most ≥30-min delays, fewest delays, then the earliest arriver among the punctual half.
 * The rest are slow (mean delay at or above the dex median) or ordinary. Fixed rules on observed numbers only.
 */
function assign(data: Data): Map<string, PersonaKey> {
  const lines = dexLines(data);
  const st = (l: string) => data.corridor.characters[l];
  const left = new Set(lines);
  const out = new Map<string, PersonaKey>();
  const pick = (key: PersonaKey, score: (l: string) => number, ok: (l: string) => boolean = () => true) => {
    const cand = [...left].filter(ok).sort((a, b) => score(b) - score(a))[0];
    if (cand !== undefined) {
      out.set(cand, key);
      left.delete(cand);
    }
  };
  const p6Median = median(lines.map((l) => st(l).p6));
  pick("ghost", (l) => st(l).cancel, (l) => st(l).cancel >= 0.05);
  pick("sloth", (l) => st(l).p6);
  pick("rocket", (l) => st(l).p30);
  pick("dog", (l) => -st(l).p6);
  pick("rabbit", (l) => st(l).early, (l) => st(l).early >= 0.03 && st(l).p6 <= p6Median);
  const meanMedian = median(lines.map((l) => st(l).mean));
  for (const l of left) out.set(l, st(l).mean >= meanMedian ? "turtle" : "commuter");
  return out;
}

let cache: { data: Data; map: Map<string, PersonaKey> } | null = null;

/** Persona of a line. Lines outside the dex get the slow / ordinary rule against the dex median. */
export function persona(line: string, data: Data): Persona | null {
  const s = data.corridor.characters[line];
  if (!s) return null;
  if (cache?.data !== data) cache = { data, map: assign(data) };
  const key = cache.map.get(line) ?? (s.mean >= median(dexLines(data).map((l) => data.corridor.characters[l].mean)) ? "turtle" : "commuter");
  return make(key, s);
}

/** Character art for a persona; decorative, the name is always next to it. */
export const charImg = (p: Persona, cls = "", eager = false) =>
  `<img class="char ${cls}" src="chars/${p.key}.webp" alt="" width="400" height="400" ${eager ? "" : 'loading="lazy"'} decoding="async">`;

function statBar(label: string, value: number, max: number, text: string): string {
  const w = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return `<div class="stat"><span>${label}</span><span class="sbar"><i style="width:${w}%"></i></span><span>${text}</span></div>`;
}

export function characterCard(line: string, data: Data): string {
  const s = data.corridor.characters[line];
  const p = persona(line, data)!;
  // Bars are relative to the most extreme line in the dex, so the cards compare with each other.
  const all = dexLines(data).map((l) => data.corridor.characters[l]);
  const top = (k: "mean" | "cancel" | "p30") => Math.max(...all.map((x) => x[k]));
  return `<article class="dex-card" style="--c:${p.color}">
    <div class="dex-art">${charImg(p, "", true)}</div>
    <div class="dex-head"><span class="badge">${esc(line)}</span><b>${p.name}</b><i>프랑크푸르트 근교 노선 · ${s.n.toLocaleString("ko-KR")}회 관찰</i></div>
    <div class="stats-rpg">
      ${statBar("성실함", 1 - s.p6, 1, pct(1 - s.p6))}
      ${statBar("느긋함", s.mean, top("mean"), `평균 ${s.mean}분`)}
      ${statBar("잠수력", s.cancel, top("cancel"), `취소 ${pct(s.cancel)}`)}
      ${statBar("폭주력", s.p30, top("p30"), `30분↑ ${pct(s.p30)}`)}
    </div>
    <p class="quote">💬 ${p.quote}</p>
    <p class="dex-foot">최악의 기록 +${s.max}분 · 6분↑ ${pct(s.p6)}</p>
  </article>`;
}

/** Character dex: one large card for the selected line, small tiles for the others. */
export function renderDex(data: Data, selected: string): string {
  const lines = dexLines(data);
  const sel = lines.includes(selected) ? selected : lines[0];
  return `<section class="dex">
    <p class="kicker">CHARACTER DEX</p>
    <h1 class="display">열차 캐릭터 도감</h1>
    <p class="sub">프랑크푸르트 근교 ${data.corridor.routes.length}개 노선을 달리는 열차들의 성격 · 실제 기록 ${esc(data.meta.data_from)} ~ ${esc(data.meta.data_until)}</p>
    <div class="dex-tabs" role="tablist">${lines.map((l) => `<button role="tab" data-line="${esc(l)}" aria-selected="${l === sel}" class="${l === sel ? "on" : ""}">${esc(l)}</button>`).join("")}</div>
    ${characterCard(sel, data)}
    <div class="dex-mini">${lines
      .filter((l) => l !== sel)
      .map((l) => {
        const p = persona(l, data)!;
        return `<button class="m" data-line="${esc(l)}" style="--c:${p.color}">${charImg(p)}<b>${esc(l)}</b><small>${p.name}</small></button>`;
      })
      .join("")}</div>
  </section>`;
}

// ── Delay gacha + "100번 타면" ──────────────────────────────────────────

type Bucket = "on" | "bit" | "late" | "big" | "gone";
const BUCKETS: { key: Bucket; label: string; lo: number; hi: number }[] = [
  { key: "on", label: "정시 (0–1분)", lo: -Infinity, hi: 2 },
  { key: "bit", label: "살짝 (2–5분)", lo: 2, hi: 6 },
  { key: "late", label: "지각 (6–14분)", lo: 6, hi: 15 },
  { key: "big", label: "대지각 (15분↑)", lo: 15, hi: Infinity },
  { key: "gone", label: "취소", lo: NaN, hi: NaN },
];

/**
 * Bucket shares for one cell. The cell's own probabilities fix "≥6", "≥15" and "canceled"; the split
 * below 6 minutes (0–1 vs 2–5) comes from the line's delay quantiles.
 */
function shares(f: Forecast, q: number[] | undefined): Record<Bucket, number> {
  const pc = f.pc ?? 0;
  const p6 = f.p6 ?? 0;
  const p15 = f.p15 ?? 0;
  const below6 = q ? q.filter((x) => x < 6) : [];
  const onShare = below6.length ? below6.filter((x) => x < 2).length / below6.length : 0.55;
  const ran = 1 - pc;
  return { on: ran * (1 - p6) * onShare, bit: ran * (1 - p6) * (1 - onShare), late: ran * (p6 - p15), big: ran * p15, gone: pc };
}

/** 100 cells by largest remainder, so the grid always adds up to exactly 100 rides. */
function hundred(sh: Record<Bucket, number>): Bucket[] {
  const keys = BUCKETS.map((b) => b.key);
  const raw = keys.map((k) => sh[k] * 100);
  const n = raw.map(Math.floor);
  let left = 100 - n.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => left-- > 0 && n[i]++);
  return keys.flatMap((k, i) => Array<Bucket>(n[i]).fill(k));
}

export function gachaBlock(data: Data, f: Forecast, trip?: { line: string; direction: Direction }): string {
  if (f.p6 === null) return "";
  const q = trip ? data.corridor.dist[trip.direction]?.[trip.line] : undefined;
  const sh = shares(f, q);
  const cells = hundred(sh);
  const count = (k: Bucket) => cells.filter((c) => c === k).length;
  const lateN = count("late") + count("big");
  const spin = trip && q
    ? `<div class="gacha" data-shares='${esc(JSON.stringify(sh))}' data-q='${esc(JSON.stringify(q))}'>
        <p class="g-result" aria-live="polite"><span class="g-num">?</span><span class="g-verdict">오늘 이 열차, 몇 분 늦을까?</span></p>
        <button type="button" class="g-btn" data-spin>🎲 한 번 타보기</button>
      </div>`
    : "";
  return `${spin}
    <div class="hund">
      <p><b>100번 타면?</b> ${lateN}번은 6분 넘게 늦고${count("gone") ? `, ${count("gone")}번은 사라져요` : "요"}</p>
      <div class="hgrid" role="img" aria-label="100번 중 정시 ${count("on")}, 살짝 ${count("bit")}, 지각 ${count("late")}, 대지각 ${count("big")}, 취소 ${count("gone")}">${cells.map((c) => `<i class="${c}"></i>`).join("")}</div>
      <p class="hlegend">${BUCKETS.map((b) => `<span><i class="${b.key}"></i>${b.label}</span>`).join("")}</p>
    </div>`;
}

const VERDICT: Record<Bucket, string> = {
  on: "🎉 정시 도착!",
  bit: "😌 살짝 늦었어요",
  late: "🐌 지각 확정",
  big: "💀 대형 지각",
  gone: "👻 열차가 사라졌어요",
};

/** One random ride: pick a bucket by the cell's shares, then a real minute value from the quantiles inside it. */
export function spin(el: HTMLElement): void {
  const sh = JSON.parse(el.dataset.shares!) as Record<Bucket, number>;
  const q = JSON.parse(el.dataset.q!) as number[];
  let u = Math.random();
  const bucket = BUCKETS.find((b) => (u -= sh[b.key]) < 0)?.key ?? "on";
  const num = el.querySelector<HTMLElement>(".g-num")!;
  const verdict = el.querySelector<HTMLElement>(".g-verdict")!;
  if (bucket === "gone") {
    num.textContent = "취소";
  } else {
    const b = BUCKETS.find((x) => x.key === bucket)!;
    const inside = q.filter((x) => x >= b.lo && x < b.hi);
    const minutes = inside.length ? inside[Math.floor(Math.random() * inside.length)] : Math.max(0, b.lo);
    num.textContent = minutes < 0 ? `${minutes}분` : minutes === 0 ? "딱 정시" : `+${minutes}분`;
    if (minutes < 0) {
      verdict.textContent = "🐇 일찍 도착!";
      el.dataset.bucket = bucket;
      return pop(el);
    }
  }
  verdict.textContent = VERDICT[bucket];
  el.dataset.bucket = bucket;
  pop(el);
}

function pop(el: HTMLElement): void {
  el.classList.remove("pop");
  void el.offsetWidth; // restart the pop animation
  el.classList.add("pop");
}
