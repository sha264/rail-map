/**
 * 路線と駅のデータを作る。 npm run data:rail
 *
 * 線路の形は国土数値情報、路線の区切り(京浜東北線、湘南新宿ラインなど普段の呼び名)と駅の並びは TrainLCD から取る。
 * 路線ごとに、駅から駅へ実際の線路の上を最短でたどって形を決める。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { contains, decodeShape } from "../src/area-shape";
import type { Area, Line, Station } from "../src/types";
import { CABLE_COLOR, CHECKED_ON, CLOSED, COMPANY_NAMES, EXTRA, FORMAL_NAME, INDOOR, LINE_NAMES, LOOPS, ONLY, SKIP, SPLIT } from "./overrides";
import { railSources, VERSIONS, type Row } from "./sources";

type Pt = [number, number];
interface Edge { a: number; b: number; km: number; coords: Pt[]; operator: string; line: string; bullet: boolean }
interface Platform { bullet: boolean; name: string; operator: string; line: string; nodes: [number, number]; at: Pt }

const src = await railSources();
const colors: Record<string, { color: string }> = JSON.parse(readFileSync("data/colors.json", "utf8"));
const warnings: string[] = [];

const km = (p: Pt, q: Pt) => Math.hypot((p[0] - q[0]) * Math.cos(((p[1] + q[1]) * Math.PI) / 360), p[1] - q[1]) * 111.2;
const lengthOf = (c: Pt[]) => c.slice(1).reduce((sum, p, i) => sum + km(c[i], p), 0);
/** 表記の違いを吸収する */
const key = (name: string) => name.normalize("NFKC").replace(/[(〔［[<〈＜].*?[)〕］\]>〉＞]/g, "").replace(/[ケヶが]/g, "ケ").replace(/[のノ之]/g, "ノ").replace(/遙/g, "遥").replace(/[麴]/g, "麹").replace(/[・･\s]/g, "").replace(/曾/g, "曽").replace(/祗/g, "祇")
  .replace(/\d+/g, (n) => (Number(n) < 100 ? (Number(n) >= 10 ? (Number(n) >= 20 ? "一二三四五六七八九"[Math.floor(Number(n) / 10) - 1] : "") + "十" : "") + (Number(n) % 10 ? "一二三四五六七八九"[(Number(n) % 10) - 1] : "") : n));

// --- 線路をつながりとして読む ---
const nodes = new Map<string, number>();
const nodeAt: Pt[] = [];
const node = (p: Pt) => {
  const k = p.join();
  if (!nodes.has(k)) { nodes.set(k, nodeAt.length); nodeAt.push(p); }
  return nodes.get(k)!;
};
const edges: Edge[] = src.sections.map(({ properties: p, geometry: { coordinates: c } }) => ({
  a: node(c[0]), b: node(c.at(-1)), km: lengthOf(c), coords: c, operator: p.N02_004, line: p.N02_003, bullet: p.N02_002 === "1",
}));
const around: number[][] = nodeAt.map(() => []);
edges.forEach((e, i) => { around[e.a].push(i); around[e.b].push(i); });
// 端の座標がわずかにずれて途切れている所をつなぐ
for (const [n, at] of nodeAt.entries()) {
  if (around[n].length !== 1) continue;
  const e = edges[around[n][0]];
  let best = -1, gap = 0.25;
  for (const [m, p] of nodeAt.entries()) {
    if (m === n || m === e.a || m === e.b || Math.abs(p[1] - at[1]) > 0.003 || Math.abs(p[0] - at[0]) > 0.003) continue;
    const d = km(p, at);
    if (d < gap && around[m].some((i) => edges[i].operator === e.operator && edges[i].line === e.line)) { gap = d; best = m; }
  }
  if (best < 0) {
    // 相手が線の途中にあるときは、その点で相手の線を2本に切ってつなぐ
    for (const [j, o] of edges.entries()) {
      if (o === e || o.operator !== e.operator || o.line !== e.line) continue;
      const v = o.coords.findIndex((p, k) => k > 0 && k < o.coords.length - 1 && km(p, at) < gap);
      if (v < 0) continue;
      const m = node(o.coords[v]);
      const rest = edges.push({ ...o, a: m, coords: o.coords.slice(v), km: lengthOf(o.coords.slice(v)) }) - 1;
      around[o.b] = around[o.b].map((i) => (i === j ? rest : i));
      Object.assign(o, { b: m, coords: o.coords.slice(0, v + 1), km: lengthOf(o.coords.slice(0, v + 1)) });
      around[m] = [j, rest];
      best = m; gap = km(nodeAt[m], at);
      break;
    }
  }
  if (best < 0) continue;
  const i = edges.push({ a: n, b: best, km: gap, coords: [at, nodeAt[best]], operator: e.operator, line: e.line, bullet: e.bullet }) - 1;
  around[n].push(i); around[best].push(i);
}

const platforms = new Map<string, Platform[]>();
for (const { properties: p, geometry: { coordinates: c } } of src.platforms) {
  const k = key(p.N02_005);
  const mid = c[Math.floor(c.length / 2)] as Pt;
  const at: Pt = c.length === 2 ? [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2] : mid;
  platforms.set(k, [...(platforms.get(k) ?? []), { bullet: p.N02_002 === "1", name: p.N02_005, operator: p.N02_004, line: p.N02_003, nodes: [node(c[0]), node(c.at(-1))], at }]);
}

/** from のどれかから各点までの最短。cost は線路ごとの通りにくさ */
function shortest(from: number[], targets: Set<number>, limit: number, cost: (e: Edge) => number) {
  const best = new Map<number, { d: number; via: number }>();
  const heap: [number, number, number][] = [];
  const push = (x: [number, number, number]) => {
    let i = heap.push(x) - 1;
    while (i && heap[(i - 1) >> 1][0] > x[0]) { heap[i] = heap[(i - 1) >> 1]; i = (i - 1) >> 1; }
    heap[i] = x;
  };
  const pop = () => {
    const top = heap[0], x = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= x[0]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = x;
    }
    return top;
  };
  for (const n of from) push([0, n, -1]);
  let left = targets.size;
  while (heap.length && left) {
    const [d, n, via] = pop();
    if (best.has(n)) continue;
    if (d > limit) break;
    best.set(n, { d, via });
    if (targets.has(n)) left--;
    for (const i of around[n]) {
      const e = edges[i], to = e.a === n ? e.b : e.a;
      if (!best.has(to)) push([d + e.km * cost(e), to, i]);
    }
  }
  const pathTo = (n: number) => {
    const path: number[] = [];
    for (let at = best.get(n); at && at.via >= 0; at = best.get(n)) { path.push(at.via); n = edges[at.via].a === n ? edges[at.via].b : edges[at.via].a; }
    return path;
  };
  return { best, pathTo };
}

// --- 路線ごとに線路をたどる ---
interface Stop { row: Row; at: Pt; options: Platform[] }
interface Built { line: Omit<Line, "stations" | "bounds">; edges: Set<number>; stops: { row: Row; at: Pt }[] }
const companyOf = new Map(src.companies.map((c) => [c.company_cd, c]));
const built: Built[] = [];

const byOrder = (a: Row, b: Row) => Number(a.e_sort) - Number(b.e_sort) || Number(a.station_cd) - Number(b.station_cd);
const stationsOf = Map.groupBy(src.stations.filter((s) => s.e_status === "0" && !/信号場$/.test(s.station_name)), (s) => s.line_cd);

const allPlatforms = [...platforms.values()].flat();
/** 会社ごとに、国のデータでの会社名を駅の多数決で決める */
const operatorOf = new Map([...Map.groupBy(src.lines.filter((l) => l.e_status === "0"), (l) => l.company_cd)].map(([cd, ls]) => {
  const votes = new Map<string, number>();
  for (const s of ls.flatMap((l) => stationsOf.get(l.line_cd) ?? [])) {
    const near = (platforms.get(key(s.station_name)) ?? []).filter((o) => km(o.at, [Number(s.lon), Number(s.lat)]) < 1.5);
    for (const o of new Set(near.map((o) => o.operator))) votes.set(o, (votes.get(o) ?? 0) + 1);
  }
  return [cd, [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]];
}));

function trace(row: Row, rows: Row[], loop: boolean) {
  const bullet = Number(row.line_cd) < 1100;
  const stops: Stop[] = rows.map((s) => {
    const p: Pt = [Number(s.lon), Number(s.lat)];
    return { row: s, at: p, options: (platforms.get(key(s.station_name)) ?? []).filter((o) => km(o.at, p) < 1.5) };
  });
  // その路線を運営する会社と、国のデータでの線名を、駅の多数決で決める
  const count = (pick: (o: Platform) => string) => {
    const n = new Map<string, number>();
    for (const s of stops) for (const v of new Set(s.options.map(pick))) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  };
  const operators = count((o) => o.operator);
  const likely = operators.filter(([, n]) => n >= (operators[0]?.[1] ?? 0) * 0.95).map(([o]) => o);
  const main = operatorOf.get(row.company_cd)!;
  const own = new Set(likely.includes(main) ? [main] : likely);
  const lineCount = count((o) => (own.has(o.operator) ? `${o.operator}|${o.line}` : ""));
  const usual = new Set(lineCount.filter(([k, n]) => k && n >= Math.min(4, stops.length * 0.4)).map(([k]) => k));
  const cost = (e: Edge) => (own.has(e.operator) ? (usual.has(`${e.operator}|${e.line}`) ? 1 : 1.3) : 6) * (e.bullet === bullet ? 1 : 3);
  for (const s of stops) {
    // 新幹線だけになった駅(福井など)で、在来線が新幹線のホームを選ばないようにする
    const mine = s.options.filter((o) => own.has(o.operator) && (bullet || !o.bullet));
    s.options = mine.length ? mine : s.options;
    // 表記がまったく違う駅(なんば=難波)は、すぐ近くにある同じ会社のホームとみなす
    if (!s.options.length) s.options = allPlatforms.filter((o) => own.has(o.operator) && km(o.at, s.at) < 0.25);
    if (!s.options.length) warnings.push(`${row.line_name}: ${s.row.station_name} が国のデータにない(前後の駅を直接つなぐ)`);
  }
  const chain = stops.filter((s) => s.options.length);
  if (loop && chain.length) chain.push(chain[0]);
  // 駅ごとの候補(同じ駅に複数の線路がある)から、全体が最も短くなる組を選ぶ
  let states = chain[0]?.options.map((o) => ({ o, d: 0, path: [] as number[][], at: [o] })) ?? [];
  for (let i = 1; i < chain.length; i++) {
    const limit = (km(chain[i - 1].at, chain[i].at) * 4 + 8) * 6;
    const next = new Map<Platform, (typeof states)[number]>();
    // 同じ駅の別のホームから出直す路線(南北に分かれた今津線など)もあるので、駅の中の乗り換えを許す
    for (const o of chain[i - 1].options) {
      const from = states.reduce((x, y) => (x.d <= y.d ? x : y));
      const d = from.d + 1.5;
      const now = states.find((s) => s.o === o);
      if (!now) states.push({ ...from, o, d });
      else if (d < now.d) Object.assign(now, from, { o, d });
    }
    const targets = new Set(chain[i].options.flatMap((o) => o.nodes));
    for (const s of states) {
      const found = shortest(s.o.nodes, targets, limit, cost);
      for (const o of chain[i].options) {
        const n = o.nodes.reduce((x, y) => ((found.best.get(x)?.d ?? Infinity) <= (found.best.get(y)?.d ?? Infinity) ? x : y));
        const step = found.best.get(n)?.d ?? Infinity;
        const foreign = usual.has(`${o.operator}|${o.line}`) ? 0 : 0.2;
        if (step + s.d + foreign < (next.get(o)?.d ?? Infinity)) next.set(o, { o, d: s.d + step + foreign, path: [...s.path, found.pathTo(n)], at: [...s.at, o] });
      }
    }
    if (!next.size) {
      warnings.push(`${row.line_name}: ${chain[i - 1].row.station_name}〜${chain[i].row.station_name} がつながらない`);
      states = states.length ? chain[i].options.map((o) => ({ o, d: states[0].d, path: [...states[0].path, []], at: [...states[0].at, o] })) : [];
    } else states = [...next.values()];
  }
  const best = states.sort((a, b) => a.d - b.d)[0];
  // ホームの部分の線路も含める
  const onPlatform = (o: Platform) => { const f = shortest([o.nodes[0]], new Set([o.nodes[1]]), 3, cost); return f.pathTo(o.nodes[1]); };
  const legs = best.path.map((p, i) => ({ from: chain[i], to: chain[i + 1], edges: [...onPlatform(best.at[i]), ...p, ...onPlatform(best.at[i + 1])], km: p.reduce((s, e) => s + edges[e].km, 0) }));
  for (const l of legs) {
    const direct = km(l.from.at, l.to.at);
    if (l.km > direct * 2.2 + 2) warnings.push(`${row.line_name}: ${l.from.row.station_name}〜${l.to.row.station_name} が遠回り(直線${direct.toFixed(1)}km → ${l.km.toFixed(1)}km)`);
  }
  // 国のデータより新しい駅は、線路のいちばん近い所に置く
  const snap = (p: Pt) => legs.flatMap((l) => l.edges).flatMap((e) => edges[e].coords).reduce((x, y) => (km(x, p) <= km(y, p) ? x : y));
  const placed = new Map(chain.map((s, i) => [s.row, best.at[i].at] as const).toReversed());
  return { legs, stops: stops.map((s) => ({ row: s.row, at: placed.get(s.row) ?? snap(s.at) })) };
}

const text = (s: string) => s.normalize("NFKC").replace("~", "〜");
for (const row of src.lines) {
  const id = row.line_cd;
  if (row.e_status !== "0" || SKIP.has(id)) continue;
  let rows = (stationsOf.get(id) ?? []).toSorted(byOrder);
  if (ONLY[id]) rows = rows.filter((s) => ONLY[id].includes(s.station_name));
  if (rows.length < 2) { warnings.push(`${row.line_name}(${id}): 駅が足りない`); continue; }
  const { legs, stops } = trace(row, rows, LOOPS.has(id));
  const company = companyOf.get(row.company_cd)!.company_name;
  const nickname = text(row.line_name), formal = text(row.line_name_h);
  if (!colors[id]) warnings.push(`${row.line_name}(${id}): data/colors.json に色がない(TrainLCD の色を使う)`);
  const base = {
    id,
    name: LINE_NAMES[id] ?? (FORMAL_NAME.has(id) ? formal : nickname),
    words: [...new Set([nickname, formal, row.line_name_k, row.line_name_r].filter(Boolean))],
    company: COMPANY_NAMES[company] ?? company,
    color: colors[id]?.color ?? row.line_color_c,
    symbol: row.line_symbol1 || undefined,
  };
  const add = (patch: object, ls: typeof legs, st: typeof stops) => {
    const line = { ...base, ...patch };
    built.push({ line: { ...line, symbol: line.symbol || undefined }, edges: new Set(ls.flatMap((l) => l.edges)), stops: st });
  };
  const split = SPLIT[id];
  if (split) {
    const at = rows.findIndex((r) => r.station_name === split.at);
    const cut = legs.findIndex((l) => l.from.row === rows[at]);
    add(split.first, legs.slice(0, cut), stops.slice(0, at + 1));
    add({ ...split.second, id: `${id}b` }, legs.slice(cut), stops.slice(at));
  } else add({}, legs, stops);
}

// --- 国のデータにだけある路線を足し、使われなかった線路を確かめる ---
for (const [id, x] of Object.entries(EXTRA)) {
  const own = edges.flatMap((e, i) => (e.operator === x.operator && e.line === x.line ? [i] : []));
  if (!own.length) { warnings.push(`${x.name}: 国のデータにない`); continue; }
  const stops = [...platforms.values()].flat().filter((p) => p.operator === x.operator && p.line === x.line)
    .map((p) => ({ at: p.at, row: { station_name: p.name, station_name_k: "", station_g_cd: `${id}-${p.name}`, pref_cd: "" } as Row }));
  built.push({ line: { id, name: x.name, words: [x.line], company: x.company ?? x.operator, color: x.color ?? CABLE_COLOR }, edges: new Set(own), stops });
}
const used = new Set(built.flatMap((b) => [...b.edges]));
// 上下線が離れている所などの細かい残りは気にせず、描いた線路から300m以上離れた残りだけを知らせる
const grid = new Set([...used].flatMap((e) => edges[e].coords.flatMap(([x, y]) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${Math.round(x * 300) + i},${Math.round(y * 300) + j}`)))));
const missing = new Map<string, { km: number; at: Pt }>();
edges.forEach((e, i) => {
  if (used.has(i) || e.coords.some(([x, y]) => grid.has(`${Math.round(x * 300)},${Math.round(y * 300)}`))) return;
  const k = `${e.operator}|${e.line}`;
  missing.set(k, { km: (missing.get(k)?.km ?? 0) + e.km, at: e.coords[0] });
});
for (const [k, m] of missing) if (!CLOSED[k] && m.km > 0.5) warnings.push(`描いていない線路: ${k} ${m.km.toFixed(1)}km (${m.at.join()} 付近)`);

// --- 同じ線路を走る路線を束ね、横に並べて描けるようにする ---
const users = new Map<number, string[]>();
const order = new Map(built.map((b, i) => [b.line.id, i]));
for (const b of built) for (const e of b.edges) users.set(e, [...(users.get(e) ?? []), b.line.id]);
const bundleOf = (e: number) => users.get(e)!.toSorted((a, b) => order.get(a)! - order.get(b)!).join();
const bundle = new Map([...users.keys()].map((e) => [e, bundleOf(e)]));

interface Chain { key: string; coords: Pt[]; from: number; to: number }
const chains: Chain[] = [];
const done = new Set<number>();
for (const start of bundle.keys()) {
  if (done.has(start)) continue;
  done.add(start);
  const k = bundle.get(start)!;
  const c: Chain = { key: k, coords: [...edges[start].coords], from: edges[start].a, to: edges[start].b };
  for (const forward of [true, false]) {
    for (;;) {
      const end = forward ? c.to : c.from;
      const same = around[end].filter((e) => bundle.get(e) === k);
      const next = same.find((e) => !done.has(e));
      if (same.length !== 2 || next === undefined) break;
      done.add(next);
      const e = edges[next];
      const outward = e.a === end ? e.coords : e.coords.toReversed();
      if (forward) { c.coords.push(...outward.slice(1)); c.to = e.a === end ? e.b : e.a; }
      else { c.coords.unshift(...outward.slice(1).toReversed()); c.from = e.a === end ? e.b : e.a; }
    }
  }
  chains.push(c);
}
// 並べる向き(左右)がつなぎ目で入れ替わらないよう、つながる束の向きをそろえる
const chainsAt = new Map<number, Chain[]>();
for (const c of chains) for (const n of new Set([c.from, c.to])) chainsAt.set(n, [...(chainsAt.get(n) ?? []), c]);
const idsIn = (k: string) => k.split(",");
const settled = new Set<Chain>();
for (const seed of chains.toSorted((a, b) => idsIn(b.key).length - idsIn(a.key).length)) {
  if (settled.has(seed)) continue;
  settled.add(seed);
  const queue = [seed];
  for (let c = queue.shift(); c; c = queue.shift()) {
    for (const [n, leaving] of [[c.to, true], [c.from, false]] as const) {
      for (const other of chainsAt.get(n)!) {
        if (settled.has(other) || !idsIn(other.key).some((id) => idsIn(c!.key).includes(id))) continue;
        settled.add(other);
        if ((leaving ? other.from : other.to) !== n) { other.coords.reverse(); [other.from, other.to] = [other.to, other.from]; }
        queue.push(other);
      }
    }
  }
}

// --- 駅をまとめる: 乗り換え駅として同じ組で、同じ名前のもの ---
interface Hub { name: string; kana: string; address: string; lines: Set<string>; dots: { at: Pt; lines: Set<string> }[] }
const hubs = new Map<string, Hub>();
const stopKeys = new Map<string, string[]>();
for (const b of built) {
  for (const { row, at } of b.stops) {
    const k = `${row.station_g_cd}|${key(row.station_name)}`;
    if (!hubs.has(k)) hubs.set(k, { name: text(row.station_name), kana: row.station_name_k, address: row.address ?? "", lines: new Set(), dots: [] });
    const hub = hubs.get(k)!;
    hub.lines.add(b.line.id);
    // 線路の位置が離れているホームは、別の点にする
    const near = hub.dots.find((d) => km(d.at, at) < 0.12);
    if (near) near.lines.add(b.line.id);
    else hub.dots.push({ at, lines: new Set([b.line.id]) });
    const keys = stopKeys.get(b.line.id) ?? [];
    if (keys.at(-1) !== k) stopKeys.set(b.line.id, [...keys, k]);
  }
}
const hubKeys = [...hubs.keys()];
const hubIndex = new Map(hubKeys.map((k, i) => [k, i]));
/** 見た目が変わらない範囲(約3m)で点を間引く */
function simplify(c: Pt[], tolerance = 0.003): Pt[] {
  if (c.length < 3) return c;
  const [a, b] = [c[0], c.at(-1)!];
  const sx = Math.cos((a[1] * Math.PI) / 180) * 111.2, sy = 111.2;
  const [dx, dy] = [(b[0] - a[0]) * sx, (b[1] - a[1]) * sy];
  const len = Math.hypot(dx, dy);
  let far = 0, at = 0;
  for (let i = 1; i < c.length - 1; i++) {
    const [x, y] = [(c[i][0] - a[0]) * sx, (c[i][1] - a[1]) * sy];
    const t = len ? Math.max(0, Math.min(1, (x * dx + y * dy) / (len * len))) : 0;
    const d = Math.hypot(x - t * dx, y - t * dy);
    if (d > far) { far = d; at = i; }
  }
  return far <= tolerance ? [a, b] : [...simplify(c.slice(0, at + 1), tolerance), ...simplify(c.slice(at), tolerance).slice(1)];
}
const round = (p: Pt): Pt => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
/** 点が多い駅では、いちばん路線の多い点を代表にする */
const mainDot = (h: Hub) => h.dots.toSorted((a, b) => b.lines.size - a.lines.size)[0];
/** 県・市・区は、駅の位置がどの範囲に入るかで決める(形は build-land.ts が作る) */
const areaList: (Area & { shape?: ReturnType<typeof decodeShape> })[] = JSON.parse(readFileSync("public/data/areas.json", "utf8"));
const shapeOf = (a: (typeof areaList)[number]) => (a.shape ??= decodeShape(JSON.parse(readFileSync(`public/areas/${a.id}.json`, "utf8"))));
const inKind = new Map(["city", "ward"].map((kind) => [kind, areaList.filter((a) => a.kind === kind)]));
function areasAt({ name, address }: Hub, at: Pt): string[] {
  const find = (kind: string, gap = 0) => inKind.get(kind)!.filter(({ box: [w, s, e, n] }) => at[0] >= w - gap && at[0] <= e + gap && at[1] >= s - gap && at[1] <= n + gap);
  // 川崎駅のように境をまたぐ駅は、線路の位置だけでは決まらない。1km以内に駅の住所と同じ区・市があれば、そちらにする
  const plain = address.normalize("NFKC").replace(/[ケヶ]/g, "ケ").replace(/\s/g, "");
  const nameOf = (id: string) => areaList.find((a) => a.id === id)!.name;
  const registered = [...find("ward", 0.012), ...find("city", 0.012)].find((a) => {
    const [pref, ...rest] = [...a.parents.map(nameOf), a.name].map((n) => n.replace(/[ケヶ]/g, "ケ"));
    if (!plain.startsWith(pref)) return false;
    const local = plain.slice(pref.length);
    return local.startsWith(rest.join("")) || local.replace(/^.{1,5}?郡/, "").startsWith(rest.join(""));
  });
  if (registered && (contains(shapeOf(registered), at) || Math.min(...shapeOf(registered).flat(2).map((p) => km(p, at))) < 1)) return [...registered.parents, registered.id];
  const ward = find("ward").find((a) => contains(shapeOf(a), at));
  const place = ward ?? find("city").find((a) => contains(shapeOf(a), at));
  if (place) return [...place.parents, place.id];
  // 海の上の駅や所属未定の埋立地: いちばん近い市区町村にする
  const near = find("city", 0.02).map((a) => ({ a, d: Math.min(...shapeOf(a).flat(2).map((p) => km(p, at))) })).sort((p, q) => p.d - q.d)[0];
  if (!near) throw new Error(`${name}: どの市区町村にも入らない`);
  warnings.push(`${name}: 市区町村の範囲の外なので、${(near.d * 1000).toFixed(0)}m 先の${near.a.name}にした`);
  return [...near.a.parents, near.a.id];
}
const stations: Station[] = hubKeys.map((k) => {
  const h = hubs.get(k)!;
  const at = round(mainDot(h).at);
  const areas = areasAt(h, at);
  const pref = areaList.find((a) => a.id === areas[0])!.name;
  const indoor = INDOOR.find((i) => i.pref === pref && i.stations.includes(h.name))?.id;
  return { name: h.name, kana: h.kana, areas, at, lines: [...h.lines], ...(indoor && { indoor }) };
});

const lines: Line[] = built.map((b) => {
  const at = [...b.edges].flatMap((e) => edges[e].coords);
  const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
  const min = (v: number[]) => v.reduce((a, c) => Math.min(a, c)), max = (v: number[]) => v.reduce((a, c) => Math.max(a, c));
  return { ...b.line, stations: stopKeys.get(b.line.id)!.map((k) => hubIndex.get(k)!), bounds: [...round([min(xs), min(ys)]), ...round([max(xs), max(ys)])] as Line["bounds"] };
});

// --- 書き出し ---
const isBullet = (id: string) => /^10\d\d$/.test(id);
const colorOf = new Map(lines.map((l) => [l.id, l.color]));
const nameOf = new Map(lines.map((l) => [l.id, l.name]));
const railFeatures = chains.flatMap((c) => {
  const ids = idsIn(c.key);
  // 同じ色の路線(東北・上越・北陸新幹線など)は横に並べず、1本に重ねる
  const tones = [...new Set(ids.map((id) => colorOf.get(id)))];
  return ids.map((id) => {
    return {
      type: "Feature",
      properties: { id, name: nameOf.get(id), color: colorOf.get(id), slot: tones.indexOf(colorOf.get(id)) - (tones.length - 1) / 2, ...(isBullet(id) && { bullet: 1 }) },
      geometry: { type: "LineString", coordinates: simplify(c.coords).map(round) },
    };
  });
});
/** 乗り換えの多い駅ほど、引いた地図でも名前を出す */
const rank = (h: Hub) => {
  const ids = [...h.lines];
  const bullet = ids.some(isBullet);
  return ids.length + (bullet ? 6 : 0);
};
/**
 * 名前を出し始める拡大率。大きな駅から順に、画面で近くに名前がなければ早めに出す。
 * 都会では大きな駅だけ、地方では小さな駅も早くから見える。
 */
const ALL_NAMES = 12;
const zoomOf = new Map<string, number>();
const shownAt: Pt[] = [];
const byRank = hubKeys.toSorted((a, b) => rank(hubs.get(b)!) - rank(hubs.get(a)!));
for (const z of [6, 7, 8, 9, 10, 11]) {
  const gap = (70 * 40075 * Math.cos((36 * Math.PI) / 180)) / 512 / 2 ** z;
  const cell = gap / 90;
  const placed = new Map<string, Pt[]>();
  const put = (p: Pt) => { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`; placed.set(k, [...(placed.get(k) ?? []), p]); };
  shownAt.forEach(put);
  for (const k of byRank) {
    if (zoomOf.has(k) || (z === 6 && rank(hubs.get(k)!) < 7)) continue;
    const p = mainDot(hubs.get(k)!).at;
    const [cx, cy] = [Math.floor(p[0] / cell), Math.floor(p[1] / cell)];
    const free = [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => (placed.get(`${cx + i},${cy + j}`) ?? []).every((q) => km(p, q) >= gap)));
    if (free) { zoomOf.set(k, z); put(p); shownAt.push(p); }
  }
}
const stationFeatures = hubKeys.flatMap((k, station) => {
  const h = hubs.get(k)!;
  const main = mainDot(h);
  return h.dots.map((d) => ({
    type: "Feature",
    properties: { station, color: h.lines.size === 1 ? colorOf.get([...h.lines][0]) : "", ...(d === main && { name: h.name.replace(/[(〈].*/, "") }), rank: rank(h), zoom: zoomOf.get(k) ?? ALL_NAMES, lines: `,${[...d.lines].join()},` },
    geometry: { type: "Point", coordinates: round(d.at) },
  }));
});
const collection = (features: unknown[]) => JSON.stringify({ type: "FeatureCollection", features });
for (const dir of ["public/data", "src/generated"]) if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
writeFileSync("public/data/rail.geojson", collection(railFeatures));
writeFileSync("public/data/stations.geojson", collection(stationFeatures));
writeFileSync("public/data/lines.json", JSON.stringify(lines));
writeFileSync("public/data/stations.json", JSON.stringify(stations));
writeFileSync("src/generated/about.json", JSON.stringify({ checkedOn: CHECKED_ON, versions: VERSIONS }));
writeFileSync("data/report.txt", `${warnings.join("\n")}\n`);
console.log(`路線 ${lines.length} / 駅 ${stations.length} / 線 ${railFeatures.length} / 要確認 ${warnings.length}件(data/report.txt)`);
