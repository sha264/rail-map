/**
 * 駅の構内図を作る。 npm run data:indoor
 * 元は OpenStreetMap。階・通路・改札がそろっている駅は全国でもわずかなので、見て使える駅だけを overrides.ts の INDOOR に載せる。
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { contains } from "../src/area-shape";
import type { Station } from "../src/types";
import { INDOOR } from "./overrides";
import { indoorSource } from "./sources";

type Pt = [number, number];
type Ring = Pt[];
interface Feature { type: "Feature"; properties: Record<string, string | number>; geometry: { type: string; coordinates: unknown } }
type Tags = Record<string, string>;
interface Element { type: "node" | "way" | "relation"; tags?: Tags; lat?: number; lon?: number; geometry?: { lat: number; lon: number }[]; members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[] }

/** 「-1;0」「0-2」「-1-6」のような書き方を、階の番号の並びにする。中2階(0.5)は下の階に入れる */
function floorsOf(level = "") {
  const floors = new Set<number>();
  for (const part of level.split(";")) {
    const m = part.trim().match(/^(-?\d+(?:\.\d+)?)(?:-(-?\d+(?:\.\d+)?))?$/);
    if (!m) continue;
    for (let n = Math.floor(Number(m[1])), end = Math.floor(Number(m[2] ?? m[1])); n <= end; n++) floors.add(n);
  }
  return [...floors];
}
const label = (level: number) => (level < 0 ? `B${-level}F` : `${level + 1}F`);
const round = ([x, y]: Pt): Pt => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6];
const points = (g: { lat: number; lon: number }[]): Ring => g.map((p) => round([p.lon, p.lat]));
const same = (a: Pt, b: Pt) => a[0] === b[0] && a[1] === b[1];
const closed = (r: Ring) => r.length > 3 && same(r[0], r.at(-1)!);
const meters = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111_200;
const middle = (r: Ring): Pt => {
  const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
  return round([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]);
};
const area = (r: Ring) => Math.abs(r.slice(1).reduce((sum, [x, y], i) => sum + r[i][0] * y - x * r[i][1], 0));

/** ばらばらの線をつないで輪にする */
function rings(parts: Ring[]) {
  const done: Ring[] = [], rest = parts.map((p) => [...p]);
  while (rest.length) {
    let ring = rest.shift()!;
    for (let i = 0; !closed(ring) && i < rest.length;) {
      const next = same(rest[i][0], ring.at(-1)!) ? rest[i] : same(rest[i].at(-1)!, ring.at(-1)!) ? rest[i].toReversed() : null;
      if (next) { ring = [...ring, ...next.slice(1)]; rest.splice(i, 1); i = 0; } else i++;
    }
    if (closed(ring)) done.push(ring);
  }
  return done;
}

/** 店などの名前。日本語名がなく英語の説明だけのもの(Gate control など)は、店でなければ出さない */
function nameOf(t: Tags) {
  const name = (t["name:ja"] ?? t.name ?? "").normalize("NFKC").trim();
  return /[ぁ-んァ-ヶ一-龠]/.test(name) || t.shop || /cafe|restaurant|fast_food/.test(t.amenity ?? "") ? name : "";
}
function areaKind(t: Tags) {
  if (t.railway === "platform") return "platform";
  if (t.indoor === "column") return "pillar";
  if (t.room === "stairs" || t.indoor === "stairs" || t["building:part"] === "steps") return "stairs";
  if (/vending_machine|photo_booth|bench/.test(t.amenity ?? "") || t.name === "ベンチ") return null;
  if (t.indoor === "room" || t.room || t.shop || t.amenity || t["building:part"] === "elevator" || t.highway === "elevator") return "room";
  if (/^(area|corridor|footway|highway)$/.test(t.indoor ?? "") || (/^(footway|corridor|pedestrian)$/.test(t.highway ?? "") && t.area === "yes")) return "floor";
  return null;
}
function lineKind(t: Tags) {
  if (/^(rail|subway|light_rail)$/.test(t.railway ?? "")) return "track";
  if (t.conveying && t.conveying !== "no") return "escalator";
  if (t.highway === "steps") return "steps";
  if (t.indoor === "wall" || t.barrier === "wall") return "wall";
  if (/^(footway|corridor|pedestrian|path)$/.test(t.highway ?? "") || /^(corridor|footway|highway)$/.test(t.indoor ?? "")) return "path";
  return null;
}
function spotOf(t: Tags): { kind: string; text: string } | null {
  if (t.barrier === "turnstile" || (/^train_station_entrance$/.test(t.railway ?? "") && /改札/.test(nameOf(t)))) {
    const name = nameOf(t).replace(/^JR新宿駅\s*/, "").replace(/口$/, (m, at, s) => (s.includes("改札") ? "" : m));
    return { kind: "gate", text: !name ? "改札" : name.includes("改札") ? name : `${name}改札` };
  }
  if (t.railway === "subway_entrance" || (t.indoor === "yes" && t.access === "yes" && t.ref)) {
    const text = t.ref ?? nameOf(t).match(/([A-Z]?\d+[a-z]?)(?:番?出入?口)?$/)?.[1] ?? "";
    return { kind: "exit", text: text.length <= 4 ? text || "出口" : "出口" };
  }
  if (t.highway === "elevator" || t.room === "elevator" || t["building:part"] === "elevator") return { kind: "lift", text: "EV" };
  if (t.amenity === "toilets" || /^toilets?$/.test(t.room ?? "")) return { kind: "toilet", text: "WC" };
  if (t.amenity === "luggage_locker") return { kind: "locker", text: "ロッカー" };
  return null;
}

const stations: Station[] = JSON.parse(readFileSync("public/data/stations.json", "utf8"));
rmSync("public/indoor", { recursive: true, force: true });
mkdirSync("public/indoor", { recursive: true });
for (const { id, box: [south, west, north, east], floors: wanted, start } of INDOOR) {
  if (!stations.some((s) => s.indoor === id)) throw new Error(`${id}: 構内図を開く駅がない(先に npm run data:rail)`);
  const { elements, osm3s } = await indoorSource(id, [south, west, north, east]) as { elements: Element[]; osm3s: { timestamp_osm_base: string } };
  const floors = new Map<number, Feature[]>(wanted.map((level) => [level, []]));
  const add = (levels: number[], properties: Feature["properties"], type: string, coordinates: unknown) => {
    for (const level of levels) floors.get(level)?.push({ type: "Feature", properties, geometry: { type, coordinates } });
  };
  const inside = ([x, y]: Pt) => x >= west && x <= east && y >= south && y <= north;
  const spots: { kind: string; text: string; at: Pt; levels: number[] }[] = [];
  const titles: { text: string; at: Pt; level: number; size: number }[] = [];

  for (const e of elements) {
    const t = e.tags ?? {};
    if (t.indoor === "no" || t["building:part"] === "roof") continue;
    const levels = floorsOf(t.level);
    const spot = spotOf(t);
    if (e.type === "node") {
      const at = round([e.lon!, e.lat!]);
      if (spot && inside(at)) spots.push({ ...spot, at, levels });
      continue;
    }
    const outer = e.type === "way" ? [points(e.geometry!)] : rings(e.members!.filter((m) => m.type === "way" && m.role !== "inner" && m.geometry).map((m) => points(m.geometry!)));
    if (!outer.length || !inside(middle(outer.flat()))) continue;
    if (spot) spots.push({ ...spot, at: middle(outer[0]), levels });
    const kind = outer.every(closed) ? areaKind(t) : null;
    if (kind) {
      const holes = e.type === "way" ? [] : rings(e.members!.filter((m) => m.type === "way" && m.role === "inner" && m.geometry).map((m) => points(m.geometry!)));
      add(levels, { kind }, "MultiPolygon", outer.map((ring) => [ring, ...holes.filter((h) => contains([[ring]], h[0]))]));
      const text = kind === "platform" ? (t.ref ? `${t.ref.replaceAll(";", "・")}番線` : "") : kind === "room" && !spot ? nameOf(t) : "";
      if (text) for (const level of levels) titles.push({ text, at: middle(outer[0]), level, size: area(outer[0]) });
    } else {
      const line = lineKind(t);
      if (line) for (const part of outer) add(levels, { kind: line }, "LineString", part);
    }
  }

  // 階の書かれていない改札などは、その場所に床かホームがある階が1つだけのときに限り、そこへ置く。出口は地上
  const floorAt = (at: Pt) => [...floors].filter(([, fs]) => fs.some((f) => /floor|platform/.test(String(f.properties.kind)) && contains(f.geometry.coordinates as Pt[][][], at))).map(([level]) => level);
  const kept: typeof spots = [];
  // 名前の分かる改札を先に置き、名なしはその近くでは省く
  for (const s of spots.sort((a, b) => Number(a.text === "改札") - Number(b.text === "改札"))) {
    const found = s.levels.length ? s.levels : s.kind === "exit" ? [0] : floorAt(s.at);
    if (!s.levels.length && found.length !== 1) continue;
    // 並んだ改札機は1つの「改札」に、同じ場所に重ねて登録されたものも1つにまとめる
    const gap = s.kind === "gate" ? 25 : 8;
    const levels = found.filter((level) => !kept.some((k) => k.kind === s.kind && k.levels.includes(level) && meters(k.at, s.at) < gap && (s.kind !== "gate" || s.text === "改札" || k.text === s.text)));
    kept.push({ ...s, levels });
    add(levels, { kind: s.kind, text: s.text }, "Point", s.at);
  }
  // 細かく分けて登録されたホームは、いちばん大きな部分にだけ番線を書く
  const seen: typeof titles = [];
  for (const n of titles.sort((a, b) => b.size - a.size)) {
    if (seen.some((s) => s.level === n.level && s.text === n.text && meters(s.at, n.at) < 150)) continue;
    seen.push(n);
    add([n.level], { kind: n.text.endsWith("番線") ? "platform-name" : "room-name", text: n.text }, "Point", n.at);
  }

  const list = [...floors].sort((a, b) => b[0] - a[0]).map(([level, features]) => ({ level, label: label(level), data: { type: "FeatureCollection", features } }));
  const ends = floors.get(start)!.filter((f) => /^(gate|platform-name)$/.test(String(f.properties.kind))).map((f) => f.geometry.coordinates as Pt);
  if (!ends.length) throw new Error(`${id}: 最初の階に改札もホームもない`);
  const view = [Math.min(...ends.map((p) => p[0])), Math.min(...ends.map((p) => p[1])), Math.max(...ends.map((p) => p[0])), Math.max(...ends.map((p) => p[1]))];
  const body = JSON.stringify({ view, start, date: osm3s.timestamp_osm_base.slice(0, 10), floors: list });
  writeFileSync(`public/indoor/${id}.json`, body);
  console.log(`構内図 ${id}: ${list.map((f) => `${f.label} ${f.data.features.length}`).join(" / ")} / ${Math.round(body.length / 1000)}KB`);
}
