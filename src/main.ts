import { addProtocol, AttributionControl, Map as RailMap, setWorkerUrl, type GeoJSONSource, type LngLatBoundsLike, type PointLike } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { chooseCard, lineCard, stationCard } from "./card";
import tileList from "./generated/tiles.json";
import { setupSearch } from "./search";
import { dataUrl, lineSelection, mapStyle, railHitLayers, selectedHitLayers, stationHitLayers, tileUrl } from "./style";
import { mapFont } from "./theme";
import type { Line, Station } from "./types";

setWorkerUrl(workerUrl);
const tiles = new Set(tileList as string[]);
addProtocol("land", async ({ url }, { signal }) => {
  const id = url.slice("land://".length);
  if (!tiles.has(id)) return { data: new ArrayBuffer(0) };
  const res = await fetch(tileUrl(id), { signal });
  if (!res.ok) throw new Error(`${id}: ${res.status}`);
  return { data: await res.arrayBuffer() };
});

const load = <T>(name: string) => fetch(dataUrl(name)).then((r) => r.json() as Promise<T>);
const loading = Promise.all([load<Line[]>("lines.json"), load<Station[]>("stations.json")]);

const container = document.querySelector<HTMLElement>("#map")!;
const card = document.querySelector<HTMLElement>("#card")!;
/** 北海道から九州まで。沖縄はその左下に続く */
const JAPAN: LngLatBoundsLike = [[128.4, 30.6], [146, 45.7]];

const map = new RailMap({
  container,
  style: mapStyle,
  bounds: JAPAN,
  maxBounds: [[112, 16], [164, 52]],
  minZoom: 3.5,
  maxZoom: 16,
  localIdeographFontFamily: mapFont,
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

const ready = new Promise<void>((done) => map.once("style.load", () => done()));
const [[lineList, stations]] = await Promise.all([loading, ready]);
const lines = new Map(lineList.map((l) => [l.id, l]));
const data = { lines, stations };

let selectedLine: string | null = null;
function highlight(id: string | null) {
  if (id === selectedLine) return;
  selectedLine = id;
  const { filters, paints } = lineSelection(id);
  for (const [layer, filter] of Object.entries(filters)) map.setFilter(layer, filter);
  for (const [layer, name, value] of paints) map.setPaintProperty(layer, name as never, value as never);
}
function mark(station: Station | null) {
  map.getSource<GeoJSONSource>("picked")!.setData({
    type: "FeatureCollection",
    features: station ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: station.at } }] : [],
  });
}

const actions = {
  onClose: close,
  onLine: (line: Line) => openLine(line),
  onStation: (index: number) => openStation(index, { fly: true }),
};
function close() {
  highlight(null);
  mark(null);
  card.hidden = true;
  if (map.getPadding().bottom) map.easeTo({ padding: { bottom: 0 }, duration: 300 });
}
function openLine(line: Line) {
  highlight(line.id);
  mark(null);
  lineCard(card, line, data, actions);
  const [west, south, east, north] = line.bounds;
  map.setPadding({ bottom: 0 }); // 下の余白は、ここから先は fitBounds に任せる
  map.fitBounds([[west, south], [east, north]], { padding: { top: 84, left: 36, right: 36, bottom: 36 + coveredHeight() }, maxZoom: 14, duration: 900 });
}
function openStation(index: number, { fly = false } = {}) {
  const station = stations[index];
  // 選んだ路線の駅なら、その路線を目立たせたままにする
  if (selectedLine && !station.lines.includes(selectedLine)) highlight(null);
  mark(station);
  stationCard(card, station, data, actions);
  const view = { center: station.at, padding: { bottom: coveredHeight() } };
  if (fly) map.flyTo({ ...view, zoom: Math.max(map.getZoom(), 13), duration: 1100 });
  else map.easeTo({ ...view, duration: 500 });
}

setupSearch(lineList, stations, (entry) => (entry.kind === "line" ? openLine(lineList[entry.index]) : openStation(entry.index, { fly: true })));
on("home", () => { close(); map.fitBounds(JAPAN, { duration: 900 }); });

type Hit = { station: number } | { lines: Line[] } | null;
/** 指先の近くの駅、なければ路線を探す */
function hitAt({ x, y }: { x: number; y: number }): Hit {
  const around = (r: number): [PointLike, PointLike] => [[x - r, y - r], [x + r, y + r]];
  const nearest = map.queryRenderedFeatures(around(12), { layers: stationHitLayers })
    .map((f) => {
      const p = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
      // 名前を押したときは点が遠くても当たりにする
      return { station: f.properties.station as number, d: Math.hypot(p.x - x, p.y - y) };
    })
    .sort((a, b) => a.d - b.d)[0];
  if (nearest) return nearest;
  for (const r of [3, 8]) {
    const ids = new Set(map.queryRenderedFeatures(around(r), { layers: selectedLine ? [...selectedHitLayers, ...railHitLayers] : railHitLayers }).map((f) => f.properties.id as string));
    if (ids.size) return { lines: [...ids].map((id) => lines.get(id)!) };
  }
  return null;
}
map.on("click", (e) => {
  const hit = hitAt(e.point);
  if (!hit) close();
  else if ("station" in hit) openStation(hit.station);
  else if (hit.lines.length === 1) openLine(hit.lines[0]);
  else {
    highlight(null);
    mark(null);
    chooseCard(card, hit.lines, actions);
  }
});
if (matchMedia("(hover: hover)").matches) {
  map.on("mousemove", (e) => { if (!map.isMoving()) map.getCanvas().style.cursor = hitAt(e.point) ? "pointer" : ""; });
}
addEventListener("keydown", (e) => e.key === "Escape" && close());

if (import.meta.env.DEV) Object.assign(window, { map });
