/**
 * 陸地・湖と、都道府県・市区町村の境界を、拡大率ごとの小さなタイルに分けて作る。 npm run data
 * 名前も同じタイルに入れる。全国の境界は細かいので、1つのファイルにするとスマホで重い。見えている所だけを読み込ませる。
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import GeoJSONVT from "geojson-vt";
import vtpbf from "vt-pbf";
import { encodeRing } from "../src/area-shape";
import { landSources } from "./sources";

const { city, lake } = await landSources();
const tmp = ".data-src/land";
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const mapshaper = (...args: string[]) => execFileSync("node", ["--max-old-space-size=8192", "node_modules/mapshaper/bin/mapshaper", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const lakeShp = readdirSync(lake).find((f) => f.endsWith(".shp"))!;
mapshaper(
  "-i", city, "encoding=utf8", "name=city",
  "-simplify", "dp", "interval=12", "keep-shapes",
  // 政令市の区も1つずつ。所属未定の埋立地などは、県の中の1つとしてまとめる
  "-each", "pref=N03_001, code=N03_007 || (N03_001+'?')",
  // 名前: 政令市は「市」と「区」の2段、ほかは市・東京23区・町・村。所属未定の土地には付けない
  "-each", "city=N03_004 || '', ward=N03_005 || '', no=+(N03_007 || '').slice(0, 2)",
  "-dissolve", "code", "copy-fields=pref,city,ward,no",
  "-innerlines", "+", "name=muni", "where=A.pref == B.pref",
  "-innerlines", "+", "name=pref", "target=city", "where=A.pref != B.pref",
  "-dissolve", "+", "name=land", "target=city",
  "-dissolve", "pref", "+", "name=area-pref", "target=city", "calc=no=max(no)", "-each", "name=pref, kind='pref', id='pref-'+no, city=''",
  "-filter", "+", "name=area-city", "target=city", "code.indexOf('?') < 0 && city != '所属未定地'", "-each", "key=ward ? pref+city : code", "-dissolve", "key", "copy-fields=pref,city,code", "-each", "name=city, kind='city', id='city-'+code",
  "-filter", "+", "name=area-ward", "target=city", "code.indexOf('?') < 0 && ward != ''", "-each", "name=ward, kind='ward', id='ward-'+code",
  "-filter-fields", "id,name,kind,pref,city", "target=area-pref,area-city,area-ward",
  "-merge-layers", "force", "name=areas", "target=area-pref,area-city,area-ward",
  // 文字の位置は、いちばん大きなかたまりの内側の真ん中
  "-points", "inner", "+", "name=names", "target=areas", "-filter-fields", "id,name,kind", "target=names",
  "-o", `${tmp}/`, "format=geojson", "precision=0.00001", "target=muni,pref,land,names,areas",
);
mapshaper("-i", `${lake}/${lakeShp}`, "name=lake", "-simplify", "dp", "interval=12", "-dissolve", "-o", `${tmp}/lake.json`, "format=geojson", "precision=0.00001");

// 県は引いて見るものなので、形を少し粗くして軽くする
mapshaper("-i", `${tmp}/areas.json`, "name=pref-areas", "-filter", "kind=='pref'", "-simplify", "dp", "interval=40", "keep-shapes", "-o", `${tmp}/pref-areas.json`, "format=geojson", "precision=0.00001");

/** スマホで日本全体を表示すると拡大率は4を下回る */
const MIN_ZOOM = 3;
const MAX_ZOOM = 10;
const out = "public/tiles";
if (existsSync(out)) rmSync(out, { recursive: true });
const read = (name: string) => {
  const g = JSON.parse(readFileSync(`${tmp}/${name}.json`, "utf8"));
  const features = g.type === "GeometryCollection" ? g.geometries.map((geometry: any) => ({ geometry })) : g.features;
  return { type: "FeatureCollection", features: features.map(({ geometry, properties }: any) => ({ type: "Feature", properties: name === "names" ? properties : {}, geometry })) };
};
const layers = Object.entries({ land: 0, lake: 4, muni: 7, pref: 0, names: 5 }).map(([name, from]) => ({
  name, from, index: new GeoJSONVT(read(name) as any, { maxZoom: MAX_ZOOM, indexMaxZoom: 6, indexMaxPoints: 0, tolerance: 3, buffer: 64 }),
}));
const list: string[] = [];
let count = 0, bytes = 0, biggest = 0;
const build = (z: number, x: number, y: number) => {
  const tiles: Record<string, any> = {};
  for (const { name, from, index } of layers) {
    const t = z >= from && index.getTile(z, x, y);
    if (t && t.features.length) tiles[name] = t;
  }
  if (!Object.keys(tiles).length) return;
  if (z >= MIN_ZOOM) {
    const body = vtpbf.fromGeojsonVt(tiles, { version: 2 });
    mkdirSync(`${out}/${z}/${x}`, { recursive: true });
    writeFileSync(`${out}/${z}/${x}/${y}.pbf`, body);
    list.push(`${z}/${x}/${y}`);
    count++; bytes += body.length; biggest = Math.max(biggest, body.length);
  }
  if (z < MAX_ZOOM) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) build(z + 1, x * 2 + i, y * 2 + j);
};
build(0, 0, 0);
// 海だけの場所にはタイルがない。画面側が無駄に取りに行かないよう、ある番号の一覧を渡す
mkdirSync("src/generated", { recursive: true });
writeFileSync("src/generated/tiles.json", JSON.stringify(list));

// 押された県・市・区を目立たせるための形。1つずつ別のファイルにして、押されたときだけ読み込む
type Pt = [number, number];
const areaDir = "public/areas";
rmSync(areaDir, { recursive: true, force: true });
mkdirSync(areaDir, { recursive: true });
const boxOf = (ring: Pt[]) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
const sizeOf = (ring: Pt[]) => Math.abs(ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i][0] * y - x * ring[i][1], 0));
let areaBytes = 0, areaBiggest = 0;
const featuresOf = (name: string): any[] => JSON.parse(readFileSync(`${tmp}/${name}.json`, "utf8")).features;
/** 名前から id。市は、区から親をたどる政令市だけが要る(町村は同じ県に同じ名前がある) */
const idOf = new Map<string, string>(featuresOf("areas").filter((f) => f.properties.kind !== "ward").map(({ properties: p }) => [p.kind === "pref" ? p.name : p.pref + p.name, p.id]));
const areas = [...featuresOf("pref-areas"), ...featuresOf("areas").filter((f) => f.properties.kind !== "pref")].map(({ geometry, properties: { id, name, kind, pref, city } }: any) => {
  const parts: Pt[][][] = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const body = JSON.stringify(parts.map((p) => p.map(encodeRing)));
  writeFileSync(`${areaDir}/${id}.json`, body);
  areaBytes += body.length; areaBiggest = Math.max(areaBiggest, body.length);
  const main = parts.map((p) => p[0]).sort((a, b) => sizeOf(b) - sizeOf(a))[0];
  // main: 移動先。離島まで入れると引きすぎるので、いちばん大きなかたまりだけ / box: 全体の範囲
  return { id, name, kind, parents: kind === "pref" ? [] : [idOf.get(pref), ...(kind === "ward" ? [idOf.get(pref + city)] : [])], main: boxOf(main), box: boxOf(parts.flatMap((p) => p[0])) };
});
writeFileSync("public/data/areas.json", JSON.stringify(areas));
console.log(`範囲 ${areas.length}件 / ${(areaBytes / 1e6).toFixed(1)}MB / 最大 ${Math.round(areaBiggest / 1000)}KB`);
console.log(`タイル ${count}枚 / ${(bytes / 1e6).toFixed(1)}MB / 最大 ${Math.round(biggest / 1000)}KB`);
