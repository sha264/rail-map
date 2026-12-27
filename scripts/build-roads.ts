/**
 * 高速道路(自動車専用道路)と国道を、拡大率ごとの小さなタイルに分けて作る。 npm run data:roads
 * 鉄道や境界の国のデータとは混ぜず、OpenStreetMap だけから作った別のファイル(public/roads)にする。README の「データの出どころ」を参照。
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import GeoJSONVT from "geojson-vt";
import vtpbf from "vt-pbf";
import type { Road, Roads } from "../src/types";
import { CLOSED_ROADS, ROAD_NAMES } from "./overrides";
import { roadSources, type RoadWay } from "./sources";

type Pt = [number, number];
const { date, relations, ways: allWays } = await roadSources();
const ways = allWays.filter((w) => w.nodes.length > 1 && !CLOSED_ROADS.has(w.tags.name));
const tokens = (text = "") => text.normalize("NFKC").split(";").map((t) => t.trim()).filter(Boolean);
const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };

// ---- 国道 ----
/** 今ある国道の番号(1〜58、101〜507。欠番あり) */
const isNational = (n: number) => (n >= 1 && n <= 58) || (n >= 101 && n <= 507 && ![109, 110, 111, 214, 215, 216].includes(n));
const listed = new Map<number, Set<number>>();
const ends = new Map<number, { from?: string; to?: string; kana?: string }>();
for (const { tags, members } of relations) {
  const numbers = tokens(tags.ref).map(Number).filter(isNational);
  for (const m of members) if (m.type === "way") for (const n of numbers) listed.set(m.ref, (listed.get(m.ref) ?? new Set()).add(n));
  if (numbers.length === 1 && tags.name === `国道${numbers[0]}号`) {
    const old = ends.get(numbers[0]);
    ends.set(numbers[0], { from: old?.from ?? tags.from, to: old?.to ?? tags.to, kana: old?.kana ?? tags["name:ja-Hira"] });
  }
}
/** 番号が書いてある道のうち、国道と決まっているもの: trunk(国道を表す種別)と、国道の一覧に入っているもの */
const written = (w: RoadWay) => [...new Set(tokens(w.tags.ref).map((t) => Number(t.match(/^(\d+)[a-z]?$/)?.[1])).filter(isNational))];
const certain = (w: RoadWay) => written(w).filter((n) => w.tags.highway === "trunk" || listed.get(w.id)?.has(n));
const CITY = /^(首都|阪神|名古屋|広島)高速|都市高速/;
/** 道が何号か。最初は決まっているものだけを入れる */
const numbersOf = new Map(ways.map((w) => [w.id, certain(w)]));
/** 国道ごとに、通っている約11km四方のます目 */
const cells = new Map<number, Set<string>>();
const cell = ({ lon, lat }: { lon: number; lat: number }, dx = 0, dy = 0) => `${Math.floor(lon * 10) + dx},${Math.floor(lat * 10) + dy}`;
const cover = (w: RoadWay, n: number) => { for (const p of w.geometry) cells.set(n, (cells.get(n) ?? new Set()).add(cell(p))); };
for (const w of ways) for (const n of numbersOf.get(w.id)!) cover(w, n);
/**
 * 自動車専用道路の番号には、都市高速の「4」や県道の番号も混じる。国道の一覧にないものは、
 * 同じ番号の国道が隣のます目までにあるとき(国道のバイパス)だけ国道とみなす。その先に続く道もたどれるよう、増えなくなるまで繰り返す
 */
let doubtful = ways.filter((w) => w.tags.highway === "motorway" && !CITY.test(w.tags.name ?? "")).flatMap((w) => written(w).filter((n) => !numbersOf.get(w.id)!.includes(n)).map((n) => ({ w, n })));
for (let before = -1; doubtful.length !== before;) {
  before = doubtful.length;
  doubtful = doubtful.filter(({ w, n }) => {
    const near = [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => cells.get(n)?.has(cell(w.geometry[0], dx, dy))));
    if (near) { numbersOf.get(w.id)!.push(n); cover(w, n); }
    return !near;
  });
}

// ---- 高速道路 ----
const expressways = ways.filter((w) => w.tags.highway === "motorway");
/** 橋・トンネル・出入口の名前は、道の名前ではない */
const isStructure = (name: string) => /(橋|トンネル|高架|JCT|IC|出口|入口)$/.test(name) || /^国道\d+号/.test(name);
/** 「(金沢支線)」「左ルート」などを除いた道の名前と、区間の名前 */
function roadName(tags: Record<string, string>): { name: string; part: string } | null {
  const [name, part = ""] = tokens(tags.name).map((t) => t.replace(/\s*\(.*?\)\s*/g, "").replace(/(左|右)ルート$/, "")).filter((t) => !isStructure(t)).map((t) => ROAD_NAMES[t] ?? t);
  return name ? { name, part: part === name ? "" : part } : null;
}
/** 高速道路の番号(E1、C2、都市高速の 4 など)。国道や県道の番号は入れない */
const symbols = (name: string, ref?: string) => tokens(ref).filter((t) => /^([CE]\d+[A-Z]?|CA|C|[BKSY]\d*)$/.test(t) || (CITY.test(name) && name.includes(`${t}号`)));

// 名前がない短い区間や橋は、つながっている道の名前を受け継ぐ
const named = new Map<number, { name: string; part: string }>();
const at = new Map<number, RoadWay[]>();
for (const w of expressways) {
  const name = roadName(w.tags);
  if (name) named.set(w.id, name);
  for (const node of [w.nodes[0], w.nodes.at(-1)!]) push(at, node, w);
}
let waiting = expressways.filter((w) => !named.has(w.id));
for (let before = -1; waiting.length !== before;) {
  before = waiting.length;
  const found = waiting.flatMap((w) => {
    const near = [w.nodes[0], w.nodes.at(-1)!].flatMap((n) => at.get(n)!).filter((o) => named.has(o.id));
    const best = near.find((o) => o.tags.ref === w.tags.ref) ?? near[0];
    return best ? [[w.id, named.get(best.id)!] as const] : [];
  });
  for (const [id, name] of found) named.set(id, name);
  waiting = waiting.filter((w) => !named.has(w.id));
}
// ほかの高速道路につながらない橋やトンネル(若戸トンネル)は、それ自体の名前で出す
for (const w of waiting) if (/(橋|トンネル)$/.test(w.tags.name ?? "")) named.set(w.id, { name: w.tags.name, part: "" });
waiting = waiting.filter((w) => !named.has(w.id));

// ---- 線をつなぐ ----
/** 位置のずれが約2m に収まる範囲で点を減らす(Douglas-Peucker) */
function simplify(points: Pt[], tolerance = 2 / 111_000) {
  const kx = Math.cos((points[0][1] * Math.PI) / 180);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a], [dx, dy] = [(points[b][0] - ax) * kx, points[b][1] - ay];
    let far = tolerance, index = 0;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [(points[i][0] - ax) * kx, points[i][1] - ay];
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > far) [far, index] = [d, i];
    }
    if (index) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => keep[i]);
}
/** 端どうしがつながる道を1本の長い線にする。分かれ道では、いちばんまっすぐな先へ続ける */
function join(list: RoadWay[]): Pt[][] {
  const ends = new Map<number, RoadWay[]>();
  for (const w of list) { push(ends, w.nodes[0], w); push(ends, w.nodes.at(-1)!, w); }
  const used = new Set<RoadWay>();
  const pointsOf = (w: RoadWay, from: number) => {
    const p = w.geometry.map(({ lon, lat }): Pt => [lon, lat]);
    return w.nodes[0] === from ? p : p.reverse();
  };
  const extend = (line: Pt[], node: number) => {
    for (;;) {
      const [a, b] = [line.at(-2)!, line.at(-1)!];
      const turn = (p: Pt[]) => {
        const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], p[1][0] - p[0][0], p[1][1] - p[0][1]];
        return (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
      };
      const next = (ends.get(node) ?? []).filter((w) => !used.has(w)).map((w) => ({ w, p: pointsOf(w, node) })).map((x) => ({ ...x, t: turn(x.p) })).filter((x) => x.t > 0).sort((x, y) => y.t - x.t)[0];
      if (!next) return;
      used.add(next.w);
      line.push(...next.p.slice(1));
      node = next.w.nodes[0] === node ? next.w.nodes.at(-1)! : next.w.nodes[0];
    }
  };
  return list.flatMap((w) => {
    if (used.has(w)) return [];
    used.add(w);
    const line = pointsOf(w, w.nodes[0]);
    extend(line, w.nodes.at(-1)!);
    line.reverse();
    extend(line, w.nodes[0]);
    return [simplify(line)];
  });
}

interface Group { props: Record<string, string>; road: string; ways: RoadWay[] }
const groups = { national: new Map<string, Group>(), expressway: new Map<string, Group>() };
const add = (kind: Road["kind"], props: Record<string, string>, way: RoadWay) => {
  const key = JSON.stringify(props);
  const group = groups[kind].get(key);
  if (group) group.ways.push(way); else groups[kind].set(key, { props, road: props.id, ways: [way] });
};
for (const w of ways) for (const n of numbersOf.get(w.id)!) add("national", { id: `n${n}`, no: String(n) }, w);
const expresswayNames = [...new Set(expressways.flatMap((w) => named.get(w.id)?.name ?? []))].sort();
const expresswayId = new Map(expresswayNames.map((name, i) => [name, `x${i}`]));
for (const w of expressways) {
  const name = named.get(w.id);
  if (name) add("expressway", { id: expresswayId.get(name.name)!, name: name.name, no: symbols(name.name, w.tags.ref).join(" "), part: name.part }, w);
}

const kana = new Map(expressways.flatMap((w) => { const k = w.tags["name:ja-Hira"] ?? w.tags["name:ja_kana"]; return k && !k.startsWith("こくど") && !w.tags.name?.includes(";") ? [[named.get(w.id)?.name ?? "", k]] : []; }));
/** 「圏央道」などの略称。検索に使う */
const shorts = new Map<string, Set<string>>();
for (const w of expressways) {
  const name = named.get(w.id)?.name;
  if (name) for (const short of tokens(w.tags.short_name)) if (short !== name) shorts.set(name, (shorts.get(name) ?? new Set()).add(short));
}
const roads: Road[] = [];
const out = "public/roads";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const tiles: Roads["tiles"] = { expressway: [], national: [] };
const MIN_ZOOM = 3, MAX_ZOOM = 11;
/** 全国を見る大きさでは、国道は2桁まで。3桁も出すと地図が埋まる(src/style.ts の線と合わせる) */
const ALL_NATIONAL_FROM = 7;
for (const kind of ["expressway", "national"] as const) {
  const features = [...groups[kind].values()].map((g) => ({ type: "Feature", properties: g.props, road: g.road, geometry: { type: "MultiLineString", coordinates: join(g.ways) } }));
  for (const id of new Set(features.map((f) => f.road))) {
    const own = features.filter((f) => f.road === id);
    const box = own.flatMap((f) => f.geometry.coordinates).reduce((b, line) => line.reduce((c, [x, y]) => [Math.min(c[0], x), Math.min(c[1], y), Math.max(c[2], x), Math.max(c[3], y)], b), [180, 90, -180, -90]) as Road["bounds"];
    const bounds = box.map((v) => Math.round(v * 1e5) / 1e5) as Road["bounds"];
    if (kind === "expressway") {
      const { name } = own[0].properties;
      const numbers = [...new Set(own.flatMap((f) => f.properties.no.split(" ").filter(Boolean)))].sort((a, b) => a.localeCompare(b, "ja", { numeric: true }));
      roads.push({ id, kind, name, words: [...(kana.has(name) ? [kana.get(name)!] : []), ...(shorts.get(name) ?? []), ...new Set(own.map((f) => f.properties.part).filter(Boolean))], symbols: numbers, bounds });
    } else {
      const no = Number(id.slice(1));
      const { from, to, kana: k } = ends.get(no) ?? {};
      roads.push({ id, kind, name: `国道${no}号`, words: k ? [k] : [], symbols: [String(no)], bounds, ...(from && to && { from, to }) });
    }
  }
  const index = (list: typeof features) => new GeoJSONVT({ type: "FeatureCollection", features: list.map(({ road: _, ...f }) => f) } as any, { maxZoom: MAX_ZOOM, indexMaxZoom: 6, indexMaxPoints: 0, tolerance: 6, extent: 8192, buffer: 128 });
  const all = index(features);
  const main = kind === "national" ? index(features.filter((f) => Number(f.properties.no) <= 58)) : all;
  const sizes: Record<number, [number, number, number]> = {};
  const build = (z: number, x: number, y: number) => {
    const tile = (z < ALL_NATIONAL_FROM ? main : all).getTile(z, x, y) as any;
    if (!tile?.features.length) return;
    if (z >= MIN_ZOOM) {
      const body = vtpbf.fromGeojsonVt({ [kind]: tile }, { version: 2, extent: 8192 } as { version: number });
      mkdirSync(`${out}/${kind}/${z}/${x}`, { recursive: true });
      writeFileSync(`${out}/${kind}/${z}/${x}/${y}.pbf`, body);
      tiles[kind].push(`${z}/${x}/${y}`);
      const s = (sizes[z] ??= [0, 0, 0]);
      s[0]++; s[1] += body.length; s[2] = Math.max(s[2], body.length);
    }
    if (z < MAX_ZOOM) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) build(z + 1, x * 2 + i, y * 2 + j);
  };
  build(0, 0, 0);
  console.log(`${kind}: 道 ${roads.filter((r) => r.kind === kind).length}本 / 線 ${features.reduce((n, f) => n + f.geometry.coordinates.length, 0)}本 / タイル ${tiles[kind].length}枚 ${(Object.values(sizes).reduce((n, s) => n + s[1], 0) / 1e6).toFixed(1)}MB`);
  for (const [z, [count, bytes, biggest]] of Object.entries(sizes)) console.log(`  拡大率${z}: ${count}枚 ${Math.round(bytes / 1000)}KB / 最大 ${Math.round(biggest / 1000)}KB`);
}
roads.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "ja", { numeric: true }));
writeFileSync(`${out}/roads.json`, JSON.stringify({ date, roads, tiles } satisfies Roads));

// 見直しが要るもの
for (const n of Array.from({ length: 507 }, (_, i) => i + 1).filter(isNational)) if (!roads.some((r) => r.id === `n${n}`)) console.log(`要確認: 国道${n}号がない`);
if (waiting.length) console.log(`要確認: 名前が分からず描いていない高速道路 ${waiting.length}本 ${waiting.map((w) => w.id).join()}`);
console.log(`国道ではない(県道など)とみなした番号: ${[...new Set(doubtful.map(({ w, n }) => `${w.tags.name} ${n}`))].join("、")}`);
