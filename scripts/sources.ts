/** 元データを .data-src に取り寄せる。すでにあれば何もしない。最新にしたいときは .data-src を消してから npm run data */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

const DIR = ".data-src";
const KSJ = "https://nlftp.mlit.go.jp/ksj/gml/data";
/** 国土数値情報の版。新しい版が出たらここを上げる */
export const VERSIONS = { rail: "N02-25", city: "N03-20260101", lake: "W09-05" };

async function get(url: string, range?: [number, number]) {
  const res = await fetch(url, range && { headers: { Range: `bytes=${range[0]}-${range[1]}` } });
  if (!res.ok || (range && res.status !== 206)) throw new Error(`${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** 大きな zip から、要るファイルだけを取り出す(市区町村は全部だと800MBある) */
async function pick(url: string, wanted: (name: string) => boolean, outDir: string) {
  const size = Number((await fetch(url, { method: "HEAD" })).headers.get("content-length"));
  const tail = await get(url, [Math.max(0, size - 70_000), size - 1]);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const listAt = tail.readUInt32LE(end + 16);
  const list = await get(url, [listAt, listAt + tail.readUInt32LE(end + 12) - 1]);
  mkdirSync(outDir, { recursive: true });
  for (let p = 0; p < list.length && list.readUInt32LE(p) === 0x02014b50;) {
    const [nameLength, extra, comment] = [list.readUInt16LE(p + 28), list.readUInt16LE(p + 30), list.readUInt16LE(p + 32)];
    const name = list.toString("utf8", p + 46, p + 46 + nameLength).replaceAll("\\", "/");
    if (wanted(name)) {
      const at = list.readUInt32LE(p + 42);
      const head = await get(url, [at, at + 29]);
      const start = at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      const body = await get(url, [start, start + list.readUInt32LE(p + 20) - 1]);
      writeFileSync(`${outDir}/${name.split("/").at(-1)}`, list.readUInt16LE(p + 10) ? inflateRawSync(body) : body);
    }
    p += 46 + nameLength + extra + comment;
  }
}

export async function railSources() {
  const zip = `${DIR}/N02.zip`;
  mkdirSync(`${DIR}/trainlcd`, { recursive: true });
  if (!existsSync(zip)) writeFileSync(zip, await get(`${KSJ}/N02/${VERSIONS.rail}/${VERSIONS.rail}_GML.zip`));
  const geojson = (kind: string) =>
    JSON.parse(execFileSync("unzip", ["-p", zip, `*UTF-8/${VERSIONS.rail}_${kind}.geojson`], { maxBuffer: 1e9 }).toString()).features as any[];
  const csv = async (name: string, file: string) => {
    const path = `${DIR}/trainlcd/${name}.csv`;
    if (!existsSync(path)) writeFileSync(path, await get(`https://raw.githubusercontent.com/TrainLCD/StationAPI/dev/data/${encodeURIComponent(file)}`));
    return parseCsv(readFileSync(path, "utf8"));
  };
  return {
    sections: geojson("RailroadSection"),
    platforms: geojson("Station"),
    lines: await csv("lines", "2!lines.csv"),
    stations: await csv("stations", "3!stations.csv"),
    companies: await csv("companies", "1!companies.csv"),
  };
}

export async function landSources() {
  const city = `${DIR}/N03`;
  if (!existsSync(`${city}/${VERSIONS.city}.shp`)) {
    await pick(`${KSJ}/N03/N03-${VERSIONS.city.slice(4, 8)}/${VERSIONS.city}_GML.zip`, (n) => new RegExp(`${VERSIONS.city}\\.(shp|dbf|shx|prj|cpg)$`).test(n), city);
  }
  const lake = `${DIR}/W09`;
  if (!existsSync(lake)) await pick(`${KSJ}/W09/${VERSIONS.lake}/${VERSIONS.lake}_GML.zip`, (n) => /\.(shp|dbf|shx)$/.test(n), lake);
  return { city: `${city}/${VERSIONS.city}.shp`, lake };
}

const OVERPASS = { url: "https://overpass-api.de/api/interpreter", headers: { "User-Agent": "rail-map-build/1.0" } };
async function overpass(query: string) {
  const res = await fetch(OVERPASS.url, { method: "POST", headers: OVERPASS.headers, body: new URLSearchParams({ data: query }) });
  if (!res.ok) throw new Error(`Overpass: ${res.status}`);
  const text = await res.text();
  // 時間切れでも 200 で途中までの結果が返るので、注記を必ず見る
  const { remark } = JSON.parse(text);
  if (remark) throw new Error(`Overpass: ${remark}`);
  return text;
}

export interface RoadWay { id: number; nodes: number[]; geometry: { lon: number; lat: number }[]; tags: Record<string, string> }
export interface RoadRelation { tags: Record<string, string>; members: { type: string; ref: number }[] }
/** 道路。OpenStreetMap の自動車専用道路・国道と、国道の一覧(route relation)。公共のサーバーに負担をかけないよう、南北に分けて間を空けて取る */
export async function roadSources() {
  const dir = `${DIR}/roads`;
  mkdirSync(dir, { recursive: true });
  const japan = 'area["ISO3166-1"="JP"][admin_level=2]->.jp;';
  const national = 'rel["route"="road"]["network"="JP:national"](area.jp)';
  const cuts = [20, 32.8, 33.7, 34.4, 34.9, 35.4, 35.9, 36.7, 38, 40.5, 46];
  const queries = [
    ["relations", `${national};out body;`],
    // 登山道や階段の国道など、国道の一覧に入っているその他の道
    ["others", `${national};way(r)["highway"]["ref"]["highway"!~"^(trunk|motorway|construction|proposed|planned)$|_link$"];out body geom;`],
    ...cuts.slice(1).map((north, i) => [`ways-${i}`, `way["highway"~"^(motorway|trunk)$"](area.jp)(${cuts[i]},122,${north},154);out body geom;`]),
  ];
  const files = [];
  for (const [name, query] of queries) {
    const path = `${dir}/${name}.json`;
    if (!existsSync(path)) {
      const text = await overpass(`[out:json][timeout:300];${japan}${query}`);
      writeFileSync(path, text);
      await new Promise((done) => setTimeout(done, 20_000));
    }
    files.push(JSON.parse(readFileSync(path, "utf8")));
  }
  const [relations, ...ways] = files;
  return {
    date: (relations.osm3s.timestamp_osm_base as string).slice(0, 10),
    relations: relations.elements as RoadRelation[],
    // 境目をまたぐ道は両方に入っている
    ways: [...new Map<number, RoadWay>(ways.flatMap((f) => f.elements as RoadWay[]).map((w) => [w.id, w])).values()],
  };
}

/** 駅の構内。OpenStreetMap から範囲を区切って取る */
export async function indoorSource(id: string, box: [number, number, number, number]) {
  const path = `${DIR}/osm/${id}.json`;
  mkdirSync(`${DIR}/osm`, { recursive: true });
  if (!existsSync(path)) {
    const wanted = [
      'nwr["indoor"]', 'nwr["railway"~"^(platform|subway_entrance|train_station_entrance)$"]', 'way["highway"~"^(steps|corridor|elevator)$"]', 'node["highway"="elevator"]',
      'way["highway"~"^(footway|pedestrian|path)$"]["level"]', 'way["conveying"]', 'nwr["amenity"~"^(toilets|luggage_locker|cafe|restaurant|fast_food)$"]["level"]',
      'nwr["barrier"="turnstile"]', 'nwr["shop"]["level"]', 'way["railway"~"^(rail|subway|light_rail)$"]["level"]', 'nwr["building:part"]["level"]',
    ].map((q) => `${q}(${box.join()});`).join("");
    writeFileSync(path, await overpass(`[out:json][timeout:60];(${wanted});out body geom;`));
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

/** 丸ゴシック体(Zen Maru Gothic、OFL)。太さは画面で使う2つだけ */
export async function fontSources() {
  const files: Record<string, string> = {};
  mkdirSync(`${DIR}/font`, { recursive: true });
  for (const weight of ["Medium", "Bold"]) {
    files[weight] = `${DIR}/font/ZenMaruGothic-${weight}.ttf`;
    if (!existsSync(files[weight])) writeFileSync(files[weight], await get(`https://raw.githubusercontent.com/google/fonts/main/ofl/zenmarugothic/ZenMaruGothic-${weight}.ttf`));
  }
  return files;
}

export type Row = Record<string, string>;
function parseCsv(text: string): Row[] {
  const rows: string[][] = [[]];
  for (const m of text.replace(/^\uFEFF/, "").matchAll(/("(?:[^"]|"")*"|[^,\r\n]*)(,|\r?\n|$)/g)) {
    rows.at(-1)!.push(m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1]);
    if (m[2] !== ",") { if (!m[2]) break; rows.push([]); }
  }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
