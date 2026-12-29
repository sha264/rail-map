import { addProtocol, AttributionControl, Map as RailMap, setWorkerUrl, type GeoJSONSource, type LngLatBoundsLike, type PointLike } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { areaAt, shapeOf } from "./areas";
import { areaCard, chooseCard, indoorCard, lineCard, roadCard, stationCard } from "./card";
import tileList from "./generated/tiles.json";
import { indoorNameLayers, loadIndoor, setupIndoor } from "./indoor";
import { setupLayerPanel } from "./layer-panel";
import { setupLayers, type Group } from "./layers";
import { loadRoadTile, loadRoads, roadData, setupRoadStatus } from "./roads";
import { setupSearch } from "./search";
import { dataUrl, mapStyle, muniZoom, placeColor, placeHitLayers, railHitLayers, roadHitLayers, roadNameLayers, selectedHitLayers, selection, stationHitLayers, stationNameLayers, tileUrl } from "./style";
import { addShields } from "./shields";
import { mapFonts } from "./theme";
import type { Area, Line, Road, Station } from "./types";

setWorkerUrl(workerUrl);
const tiles = new Set(tileList as string[]);
addProtocol("land", async ({ url }, { signal }) => {
  const id = url.slice("land://".length);
  if (!tiles.has(id)) return { data: new ArrayBuffer(0) };
  const res = await fetch(tileUrl(id), { signal });
  if (!res.ok) throw new Error(`${id}: ${res.status}`);
  return { data: await res.arrayBuffer() };
});
addProtocol("page", async ({ url }, { signal }) => {
  const res = await fetch(dataUrl(url.slice("page://".length)), { signal });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return { data: await res.json() };
});
addProtocol("road", loadRoadTile);

const load = <T>(name: string) => fetch(dataUrl(name)).then((r) => r.json() as Promise<T>);
const loading = Promise.all([load<Line[]>("lines.json"), load<Station[]>("stations.json"), load<Area[]>("areas.json")]);

const container = document.querySelector<HTMLElement>("#map")!;
const card = document.querySelector<HTMLElement>("#card")!;
/** 北海道から九州まで。沖縄はその左下に続く */
const JAPAN: LngLatBoundsLike = [[128.4, 30.6], [146, 45.7]];

const layers = setupLayers(mapStyle);
const map = new RailMap({
  container,
  style: layers.style,
  bounds: JAPAN,
  maxBounds: [[112, 16], [164, 52]],
  minZoom: 3.5,
  maxZoom: 20,
  localIdeographFontFamily: mapFonts.map((f) => `"${f}"`).join(),
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  fadeDuration: 150,
  attributionControl: false,
});
map.addControl(new AttributionControl({ compact: true }), "bottom-right");
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();

// 2本指スクロール(ホイール)は地図を動かす。拡大縮小はピンチ(ブラウザは Ctrl 付きホイールとして届ける)か Ctrl/⌘+ホイール
const scroll = { x: 0, y: 0, frame: 0 };
container.addEventListener("wheel", (e) => {
  if (e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  e.stopPropagation();
  const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
  scroll.x += e.deltaX * unit;
  scroll.y += e.deltaY * unit;
  // 1コマの間に何度届いても、動かすのは1回にまとめる
  scroll.frame ||= requestAnimationFrame(() => {
    map.panBy([scroll.x, scroll.y], { animate: false });
    scroll.x = scroll.y = scroll.frame = 0;
  });
}, { capture: true, passive: false });

const on = (id: string, action: () => void) => document.getElementById(id)!.addEventListener("click", action);
on("zoom-in", () => map.easeTo({ zoom: map.getZoom() + 1, duration: 350 }));
on("zoom-out", () => map.easeTo({ zoom: map.getZoom() - 1, duration: 350 }));

/** 画面の下をふさいでいるカードの高さ。隅にあるだけなら 0 */
const coveredHeight = () => (!card.hidden && card.offsetWidth > container.clientWidth * 0.6 ? card.offsetHeight + 16 : 0);

const ready = new Promise<void>((done) => map.once("style.load", () => { addShields(map); layers.attach(map); done(); }));
const [[lineList, stations, areas]] = await Promise.all([loading, ready]);
const lines = new Map(lineList.map((l) => [l.id, l]));
const areaById = new Map(areas.map((a) => [a.id, a]));
const data = { lines, stations, areas: areaById };

const indoor = setupIndoor(map, layers);
setupRoadStatus(layers);
const panel = setupLayerPanel(layers);
let selectedLine: string | null = null;
let selectedRoad: string | null = null;
/** 路線か道路を1本だけ目立たせる。何も渡さなければ元に戻す */
function highlight({ line = null, road = null }: { line?: string | null; road?: string | null } = {}) {
  if (line === selectedLine && road === selectedRoad) return;
  [selectedLine, selectedRoad] = [line, road];
  const { filters, paints } = selection({ line, road });
  for (const [layer, filter] of Object.entries(filters)) map.setFilter(layer, filter);
  for (const [layer, name, value] of paints) map.setPaintProperty(layer, name as never, value as never);
}
function mark(station: Station | null) {
  map.getSource<GeoJSONSource>("picked")!.setData({
    type: "FeatureCollection",
    features: station ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: station.at } }] : [],
  });
}

let selectedArea: string | null = null;
async function outline(area: Area | null) {
  const id = area?.id ?? null;
  if (id === selectedArea) return;
  selectedArea = id;
  const source = map.getSource<GeoJSONSource>("area")!;
  for (const layer of placeHitLayers) map.setPaintProperty(layer, "text-color", placeColor(id));
  source.setData({ type: "FeatureCollection", features: [] });
  if (!id) return;
  const coordinates = await shapeOf(id);
  // 読み込みを待つ間に、別のものが選ばれているかもしれない
  if (id === selectedArea) source.setData({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates } });
}

/** 開いているカードの中身が、どのまとまりのものか。それを地図から消したら、選んでいるのもやめる */
let shownGroups: Group[] = [];
layers.onChange((group, on) => { if (!on && shownGroups.includes(group)) close(); });
/** これから見せるもののまとまりを、消してあったら出す */
function reveal(...groups: Group[]) {
  shownGroups = groups;
  for (const group of groups) layers.set(group, true);
}
/** 何かを選ぶたびに増える番号。あとから届いた古い結果を捨てるのに使う */
let picks = 0;
const actions = {
  onClose: close,
  onLine: (line: Line) => openLine(line),
  onRoad: (road: Road) => openRoad(road),
  onStation: (index: number) => openStation(index, { fly: true }),
  onArea: (area: Area) => openArea(area, { move: true }),
  onIndoor: (station: Station) => openIndoor(station).catch(console.error),
};
/** 選んでいたものを全部外す。keepLine: 選んだ路線だけは残す */
function clear({ keepLine = false } = {}) {
  picks++;
  indoor.close();
  shownGroups = [];
  if (!keepLine) highlight();
  mark(null);
  outline(null);
}
function close() {
  clear();
  card.hidden = true;
  if (map.getPadding().bottom) map.easeTo({ padding: { bottom: 0 }, duration: 300 });
}
function fit([west, south, east, north]: Line["bounds"], maxZoom = 14, right = 36) {
  map.setPadding({ bottom: 0 }); // 下の余白は、ここから先は fitBounds に任せる
  map.fitBounds([[west, south], [east, north]], { padding: { top: 84, left: 36, right, bottom: 36 + coveredHeight() }, maxZoom, duration: 900 });
}
function openLine(line: Line) {
  clear({ keepLine: true });
  reveal("rail");
  highlight({ line: line.id });
  lineCard(card, line, data, actions);
  fit(line.bounds);
}
function openRoad(road: Road) {
  clear({ keepLine: true });
  reveal(road.kind);
  highlight({ road: road.id });
  roadCard(card, road, roadData()!.date, actions);
  fit(road.bounds);
}
/** 名前を押したときは全体が見える所へ動かす。地面を押したときは、見ている場所のまま目立たせる */
function openArea(area: Area, { move }: { move: boolean }) {
  clear();
  reveal("place");
  outline(area).catch(console.error);
  areaCard(card, area, data, actions);
  if (move) fit(area.main);
}
function openStation(index: number, { fly = false } = {}) {
  const station = stations[index];
  // 選んだ路線の駅なら、その路線を目立たせたままにする
  clear({ keepLine: selectedLine !== null && station.lines.includes(selectedLine) });
  reveal("rail");
  mark(station);
  stationCard(card, station, data, actions);
  const view = { center: station.at, padding: { bottom: coveredHeight() } };
  if (fly) map.flyTo({ ...view, zoom: Math.max(map.getZoom(), 13), duration: 1100 });
  else map.easeTo({ ...view, duration: 500 });
}

async function openIndoor(station: Station) {
  const pick = ++picks;
  const plan = await loadIndoor(station.indoor!);
  if (pick !== picks) return; // 読み込みを待つ間に、別のものが選ばれた
  clear();
  reveal("rail");
  indoor.open(plan);
  indoorCard(card, station, plan, actions);
  fit(plan.view, 18, 84); // 右は階のボタンの分をあける;
}

setupSearch(lineList, stations, areaById, (entry) => {
  if (entry.kind === "line") openLine(lineList[entry.index]);
  else if (entry.kind === "road") openRoad(roadData()!.list[entry.index]);
  else openStation(entry.index, { fly: true });
});
on("home", () => { close(); map.fitBounds(JAPAN, { duration: 900 }); });

type Hit = { station: number } | { lines: Line[]; roads: Road[] } | { area: Area } | null;
/** 指先にあるものを探す。文字の上では、路線や駅の点が横切っていても必ず文字が勝つ。文字がなければ近くの駅、路線と道路の順。消してあるものは queryRenderedFeatures に出てこない */
function hitAt({ x, y }: { x: number; y: number }): Hit {
  const find = (r: number, layers: string[]) => map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]] as [PointLike, PointLike], { layers });
  const stationIn = (r: number, layers: string[]): Hit => {
    const nearest = find(r, layers)
      .map((f) => {
        const p = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
        return { station: f.properties.station as number, d: Math.hypot(p.x - x, p.y - y) };
      })
      .sort((a, b) => a.d - b.d)[0];
    return nearest ? { station: nearest.station } : null;
  };
  const linesIn = (r: number, layers: string[]): Hit => {
    const found = new Map(find(r, layers).map((f) => [f.properties.id as string, f.source]));
    const ids = (road: boolean) => [...found].flatMap(([id, source]) => ((source !== "rail") === road ? [id] : []));
    return found.size ? { lines: ids(false).map((id) => lines.get(id)!), roads: ids(true).map((id) => roadData()!.byId.get(id)!) } : null;
  };
  const placeIn = (r: number): Hit => {
    const place = find(r, placeHitLayers)[0];
    return place ? { area: areaById.get(place.properties.id as string)! } : null;
  };
  const ways = [...selectedHitLayers, ...railHitLayers, ...roadHitLayers];
  return stationIn(2, stationNameLayers)
    // 路線か道路を選んでいる間、路線の名前は消えている
    ?? (selectedLine || selectedRoad ? null : linesIn(2, ["line-names"]))
    ?? placeIn(4)
    ?? linesIn(2, roadNameLayers)
    ?? stationIn(6, stationHitLayers)
    ?? linesIn(3, ways)
    ?? stationIn(12, stationHitLayers)
    ?? linesIn(8, ways);
}
/** 何もない地面を押したとき、その拡大率で描かれている境の単位(灰色の線が出ていれば市区町村・区、出ていなければ都道府県)を目立たせる */
async function openGround(at: [number, number]) {
  const pick = ++picks;
  const area = map.getZoom() > muniZoom
    ? (await areaAt(areas, "ward", at)) ?? (await areaAt(areas, "city", at))
    : await areaAt(areas, "pref", at);
  if (pick !== picks) return;
  if (area && area.id !== selectedArea) openArea(area, { move: false });
  else close(); // 海か、選んである所をもう一度押した
}
map.on("click", (e) => {
  if (panel.dismissed) return;
  if (indoor.opened) {
    const { x, y } = e.point;
    const name = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: indoorNameLayers })[0];
    if (name) map.easeTo({ center: (name.geometry as GeoJSON.Point).coordinates as [number, number], zoom: Math.max(map.getZoom(), 18.5), duration: 500 });
    return;
  }
  const hit = hitAt(e.point);
  if (!hit) {
    // 路線や駅を選んでいるときは、まず選ぶのをやめる
    if ((!card.hidden && !selectedArea) || !layers.isOn("place")) close();
    else openGround([e.lngLat.lng, e.lngLat.lat]).catch(console.error);
  } else if ("station" in hit) openStation(hit.station);
  else if ("area" in hit) openArea(hit.area, { move: true });
  else if (hit.lines.length + hit.roads.length === 1) hit.lines[0] ? openLine(hit.lines[0]) : openRoad(hit.roads[0]);
  else {
    clear();
    reveal(...new Set<Group>([...(hit.lines.length ? ["rail" as const] : []), ...hit.roads.map((r) => r.kind)]));
    chooseCard(card, hit.lines, hit.roads, roadData()?.date ?? "", actions);
  }
});
if (matchMedia("(hover: hover)").matches) {
  map.on("mousemove", (e) => { if (!map.isMoving() && !indoor.opened) map.getCanvas().style.cursor = hitAt(e.point) ? "pointer" : ""; });
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.close()) close(); });

if (import.meta.env.DEV) Object.assign(window, { map, hitAt, layers, loadRoads, openRoad, openStation, stations });
