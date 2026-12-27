/** 生成データの抜け・食い違いを見つける。npm run check / npm run build で走る */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { buildEntries, roadEntries, searchEntries } from "../src/search-match";
import { contains, decodeShape } from "../src/area-shape";
import type { Area, Indoor, Line, Roads, Station } from "../src/types";

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const lines: Line[] = json("public/data/lines.json");
const stations: Station[] = json("public/data/stations.json");
const rails: any[] = json("public/data/rail.geojson").features;
const dots: any[] = json("public/data/stations.geojson").features;
const errors: string[] = [];
const expect = (ok: unknown, message: string) => { if (!ok) errors.push(message); };

type Pt = [number, number];
/** 点から線分までの距離(km) */
function distance(p: Pt, a: Pt, b: Pt) {
  const kx = 111.32 * Math.cos((p[1] * Math.PI) / 180), ky = 110.95;
  const [ax, ay, bx, by] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky, (b[0] - p[0]) * kx, (b[1] - p[1]) * ky];
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}
const partsOf = new Map<string, Pt[][]>();
for (const { geometry: g, properties: p } of rails) {
  const parts: Pt[][] = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  partsOf.set(p.id, [...(partsOf.get(p.id) ?? []), ...parts]);
}

const byId = new Map(lines.map((l) => [l.id, l]));
expect(byId.size === lines.length, "路線の番号が重複している");
expect(lines.length > 600 && stations.length > 9000, `路線か駅が少なすぎる(${lines.length} / ${stations.length})`);
for (const l of lines) {
  const label = `${l.company} ${l.name}`;
  expect(/^#[0-9A-F]{6}$/i.test(l.color), `${label}: 色がおかしい(${l.color})`);
  expect(l.stations.length > 1, `${label}: 駅が足りない`);
  const parts = partsOf.get(l.id);
  if (!parts) { errors.push(`${label}: 地図の線がない`); continue; }
  for (const i of l.stations) {
    const s = stations[i];
    expect(s?.lines.includes(l.id), `${label}: ${s?.name ?? i} の側にこの路線がない`);
    // 乗り換え駅の座標は代表の1点なので、その路線の点のうち近いものを使う
    const at = dots.filter((d) => d.properties.station === i && d.properties.lines.includes(`,${l.id},`)).map((d) => d.geometry.coordinates as Pt);
    const far = Math.min(...at.flatMap((p) => parts.flatMap((c) => c.slice(1).map((b, k) => distance(p, c[k], b)))));
    expect(far < 0.3, `${label}: ${s.name} が線路から${far.toFixed(2)}km 離れている`);
  }
}
for (const s of stations) {
  expect(s.at[0] > 122 && s.at[0] < 149 && s.at[1] > 24 && s.at[1] < 46, `${s.name}: 日本の外にある`);
  for (const id of s.lines) expect(byId.has(id), `${s.name}: 路線 ${id} がない`);
}
expect(dots.filter((d) => d.properties.name).length === stations.length, "駅名の数が駅の数と合わない");

// 代表的な路線の色(公式の路線記号の色)と、つながり
const line = (company: string, name: string) => lines.find((l) => l.company === company && l.name === name);
const colorNear = (a: string, b: string) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) < 40);
for (const [company, name, color] of [
  ["JR東日本", "山手線", "#80C241"], ["JR東日本", "京浜東北線", "#00B2E5"], ["JR東日本", "京葉線", "#C9242F"], ["JR西日本", "大阪環状線", "#E80000"],
  ["東京メトロ", "東京メトロ銀座線", "#FF9500"], ["東京メトロ", "東京メトロ丸ノ内線", "#F62E36"], ["東急電鉄", "東急東横線", "#DA0442"],
]) {
  const l = line(company, name);
  expect(l, `${company} ${name}がない`);
  if (l) expect(colorNear(l.color, color), `${name}: 色が違う(${l.color}、期待は ${color})`);
}
for (const name of ["留萌本線"]) expect(!lines.some((l) => l.name === name), `${name}: 廃止されたのに載っている`);

// 境界のタイルと、画面に渡す一覧が合っているか
const tiles: string[] = json("src/generated/tiles.json");
const files = readdirSync("public/tiles", { recursive: true }).filter((f) => String(f).endsWith(".pbf")).length;
expect(files === tiles.length, `境界のタイルが ${files}枚、一覧が ${tiles.length}枚`);
for (const id of ["3/7/3", "4/14/6", "10/909/403"]) expect(existsSync(`public/tiles/${id}.pbf`), `境界のタイル ${id} がない`);

const tileNames = tiles.filter((id) => id.startsWith("10/")).map((id) => readFileSync(`public/tiles/${id}.pbf`));
for (const name of ["東京都", "千代田区", "横浜市", "鶴見区", "当別町", "那覇市"]) expect(tileNames.some((t) => t.includes(name)), `地名: ${name}がない`);
expect(!tileNames.some((t) => t.includes("所属未定地")), "地名: 所属未定地が名前として入っている");

// 県・市・区の形: 一覧と合っているか、押した場所から正しい所が選ばれるか
const areas: Area[] = json("public/data/areas.json");
expect(readdirSync("public/areas").length === areas.length && new Set(areas.map((a) => a.id)).size === areas.length, "県・市・区の一覧と形のファイルの数が合わない");
const areaNames = new Map(areas.map((a) => [a.id, a.name]));
const nameOfArea = (id: string) => areaNames.get(id) ?? `(不明 ${id})`;
for (const s of stations) expect(s.areas.length > 1 && s.areas.every((id) => areaNames.has(id)), `${s.name}: 県・市・区がおかしい(${s.areas})`);
for (const [name, place] of [["川崎", "神奈川県 川崎市 川崎区"], ["東京", "東京都 千代田区"], ["当別", "北海道 当別町"], ["梅田", "大阪府 大阪市 北区"]]) expect(stations.some((s) => s.name === name && s.areas.map(nameOfArea).join(" ") === place), `${name}: 場所が ${place} になっていない`);
for (const [kind, count] of [["pref", 47], ["city", 1700], ["ward", 170]] as const) expect(areas.filter((a) => a.kind === kind).length >= count, `${kind}: 範囲が少なすぎる`);
for (const [kind, name, within, station, pref] of [["pref", "東京都", "", "東京", "東京都"], ["city", "千代田区", "東京都", "東京", "東京都"], ["city", "横浜市", "神奈川県", "鶴見", "神奈川県"], ["ward", "鶴見区", "神奈川県 横浜市", "鶴見", "神奈川県"], ["city", "那覇市", "沖縄県", "県庁前", "沖縄県"]]) {
  const area = areas.find((a) => a.kind === kind && a.name === name && a.parents.map(nameOfArea).join(" ") === within);
  const at = stations.find((s) => s.name === station && nameOfArea(s.areas[0]) === pref)?.at;
  expect(area && at && contains(decodeShape(json(`public/areas/${area.id}.json`)), at), `${name}: ${station}駅が範囲に入っていない`);
}
for (const [i, t] of tileNames.entries()) for (const [id] of t.toString("latin1").matchAll(/(?:pref|city|ward)-\d+/g)) expect(existsSync(`public/areas/${id}.json`), `境界のタイル ${i}: ${id} の形がない`);

// 構内図: 開ける駅と図が対になっているか、改札・ホームが消えていないか
const plans = new Map(readdirSync("public/indoor").map((f) => [f.replace(".json", ""), json(`public/indoor/${f}`) as Indoor]));
const withPlan = new Set(stations.flatMap((s) => s.indoor ?? []));
expect(plans.size > 0 && plans.size === withPlan.size && [...withPlan].every((id) => plans.has(id)), "構内図のファイルと、構内図のある駅が合わない");
const plan = (id: string, floor: string) => plans.get(id)?.floors.find((f) => f.label === floor)?.data.features.map((f) => f.properties!.text) ?? [];
for (const [id, floor, name] of [["shinjuku", "B1F", "西改札"], ["shinjuku", "B1F", "東改札"], ["shinjuku", "2F", "南口改札"], ["shinjuku", "1F", "15・16番線"], ["kabe", "2F", "改札"], ["kabe", "1F", "3番線"]]) expect(plan(id, floor).includes(name), `構内図 ${id} ${floor}: ${name}がない`);

// 高速道路・国道
const { roads, tiles: roadTiles }: Roads = json("public/roads/roads.json");
const nationals = roads.filter((r) => r.kind === "national"), expressways = roads.filter((r) => r.kind === "expressway");
expect(nationals.length === 459 && expressways.length > 330, `道路の数がおかしい(国道 ${nationals.length} / 高速道路 ${expressways.length})`);
expect(new Set(roads.map((r) => r.id)).size === roads.length, "道路の番号が重複している");
for (const [name, no] of [["東名高速道路", "E1"], ["新東名高速道路", "E1A"], ["東北自動車道", "E4"], ["首都圏中央連絡自動車道", "C4"], ["東京湾アクアライン", "CA"], ["瀬戸中央自動車道", "E30"], ["首都高速都心環状線", "C1"], ["国道1号", "1"], ["国道507号", "507"]]) expect(roads.some((r) => r.name === name && r.symbols.includes(no)), `道路: ${name}(${no})がない`);
for (const kind of ["expressway", "national"] as const) {
  const count = readdirSync(`public/roads/${kind}`, { recursive: true }).filter((f) => String(f).endsWith(".pbf")).length;
  expect(count === roadTiles[kind].length && roadTiles[kind].every((id) => existsSync(`public/roads/${kind}/${id}.pbf`)), `${kind}: タイルが ${count}枚、一覧が ${roadTiles[kind].length}枚で、合わない`);
}

// 丸ゴシックに入っていない字があると、そこだけ違う書体になる。「麴」(麴町駅)は元の書体になく、端末の書体で出す
const fontChars = new Set<string>(json("src/generated/font-chars.json"));
const missing = [...new Set([...[...lines, ...stations, ...areas, ...roads].map((x) => x.name), ...roads.flatMap((r) => [...r.words, r.from ?? "", r.to ?? ""]), ...[...plans.values()].flatMap((p) => p.floors.flatMap((f) => f.data.features.map((x) => x.properties!.text ?? "")))].join(""))].filter((c) => c !== "麴" && !fontChars.has(c));
expect(!missing.length, `書体に入っていない字: ${missing.join("")}(npm run data:font で作り直す)`);

// 検索: 代表的な入力で、期待する候補が先頭に来るか
const entries = [...buildEntries(lines, stations), ...roadEntries(roads)];
for (const [input, expected] of [
  ["東京", "東京"], ["しんじゅく", "新宿"], ["梅田", "梅田"], ["やまのてせん", "山手線"], ["東横", "東急東横線"], ["四ツ谷", "四ツ谷"], ["市ヶ谷", "市ケ谷"], ["銀座線", "東京メトロ銀座線"], ["博多駅", "博多"],
  ["国道16号", "国道16号"], ["r246", "国道246号"], ["圏央道", "首都圏中央連絡自動車道"], ["中央道", "中央自動車道"], ["E1A", "新東名高速道路"], ["首都高速湾岸", "首都高速湾岸線"], ["宮古田老道路", "三陸沿岸道路"],
]) {
  const first = searchEntries(entries, input)[0]?.name;
  expect(first === expected, `検索「${input}」: 先頭が ${first ?? "なし"}(期待は ${expected})`);
}

if (errors.length) {
  console.error(errors.slice(0, 60).map((e) => `- ${e}`).join("\n") + `\n計 ${errors.length}件`);
  process.exit(1);
}
console.log(`データ確認OK: 路線 ${lines.length} / 駅 ${stations.length} / 境界タイル ${tiles.length} / 高速道路 ${expressways.length} / 国道 ${nationals.length}`);
