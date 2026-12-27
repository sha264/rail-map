import type { FilterSpecification, GeoJSONSource, LayerSpecification, Map as RailMap } from "maplibre-gl";
import { el } from "./dom";
import { boldFont, indoorUrl, meters } from "./style";
import { theme } from "./theme";
import type { Indoor } from "./types";

const kind = (...kinds: string[]): FilterSpecification => ["in", ["get", "kind"], ["literal", kinds]];
const fill = (id: string, kinds: string[], color: string, edge = ""): LayerSpecification[] => [
  { id: `in-${id}`, type: "fill", source: "indoor", filter: kind(...kinds), paint: { "fill-color": color } },
  ...(edge ? [{ id: `in-${id}-edge`, type: "line", source: "indoor", filter: kind(...kinds), paint: { "line-color": edge, "line-width": 1 } } as LayerSpecification] : []),
];
const line = (id: string, color: string, width: number, dash?: number[]): LayerSpecification => ({
  id: `in-${id}`, type: "line", source: "indoor", filter: kind(id), layout: dash ? {} : { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": color, "line-width": meters(width), ...(dash && { "line-dasharray": dash }) },
});
const text = (id: string, kinds: string[], size: number, color: string, minzoom: number): LayerSpecification => ({
  id: `in-${id}`, type: "symbol", source: "indoor", minzoom, filter: kind(...kinds),
  layout: { "text-field": ["get", "text"], "text-font": boldFont, "text-size": size, "text-max-width": 7, "text-padding": 3 },
  paint: { "text-color": color, "text-halo-color": theme.halo, "text-halo-width": 1.6 },
});
/** 下から順に。あとの文字ほど、ぶつかったとき優先される */
const layers: LayerSpecification[] = [
  line("track", "#b3b8bd", 0.6),
  ...fill("floor", ["floor"], "#ffffff", "#c6cabf"),
  line("path", "#ffffff", 4),
  ...fill("platform", ["platform"], "#cbdcea", "#7f9fb8"),
  ...fill("room", ["room"], "#f3e6cd", "#cdb58a"),
  ...fill("stairs", ["stairs"], "#dcdfe2"),
  line("steps", "#8d959e", 2.6, [0.16, 0.12]),
  line("escalator", "#4a90b8", 1.8, [0.24, 0.16]),
  line("wall", "#8a8f86", 0.3),
  ...fill("pillar", ["pillar"], "#a3a89e"),
  text("room-name", ["room-name"], 11, "#7a6233", 18.2),
  {
    id: "in-spot", type: "symbol", source: "indoor", minzoom: 16.4, filter: kind("lift", "toilet", "locker"),
    layout: { "text-field": ["get", "text"], "text-font": boldFont, "text-size": 11, "text-padding": 2 },
    paint: { "text-color": ["match", ["get", "kind"], "lift", "#1f6796", "toilet", "#7a3f86", "#5b6470"], "text-halo-color": theme.halo, "text-halo-width": 1.6 },
  },
  text("exit", ["exit"], 12, "#8a5a00", 15.6),
  text("platform-name", ["platform-name"], 13, "#2f5f86", 15),
  text("gate", ["gate"], 14, "#0f7a45", 14),
];
export const indoorNameLayers = ["in-room-name", "in-spot", "in-exit", "in-platform-name", "in-gate"];
/** 構内図を見ている間は隠す、ふだんの駅と路線の表示 */
const HIDDEN = ["rail", "bullet-under", "bullet-dash-under", "stations", "names", "line-names", "muni", "place-city", "place-ward"];

const files = new Map<string, Promise<Indoor>>();
export function loadIndoor(id: string) {
  let file = files.get(id);
  if (!file) {
    file = fetch(indoorUrl(id)).then((res) => {
      if (!res.ok) throw new Error(`${id}: ${res.status}`);
      return res.json() as Promise<Indoor>;
    });
    file.catch(() => files.delete(id));
    files.set(id, file);
  }
  return file;
}

/** 駅の構内図。階を選ぶボタンと、その階の図 */
export function setupIndoor(map: RailMap) {
  const picker = document.querySelector<HTMLElement>("#floors")!;
  let opened = false;
  function show(plan: Indoor, level: number) {
    map.getSource<GeoJSONSource>("indoor")!.setData(plan.floors.find((f) => f.level === level)!.data);
    for (const button of picker.children) button.ariaPressed = String(button.textContent === plan.floors.find((f) => f.level === level)!.label);
  }
  return {
    get opened() { return opened; },
    open(plan: Indoor) {
      if (!map.getSource("indoor")) {
        map.addSource("indoor", { type: "geojson", data: { type: "FeatureCollection", features: [] }, maxzoom: 20, tolerance: 0.1, attribution: "© OpenStreetMap contributors" });
        for (const layer of layers) map.addLayer(layer, "picked");
      }
      opened = true;
      for (const layer of HIDDEN) map.setLayoutProperty(layer, "visibility", "none");
      picker.replaceChildren(...plan.floors.map(({ level, label }) => {
        const button = el("button", "", label);
        button.type = "button";
        button.addEventListener("click", () => show(plan, level));
        return button;
      }));
      picker.hidden = false;
      show(plan, plan.start);
    },
    close() {
      if (!opened) return;
      opened = false;
      picker.hidden = true;
      map.getSource<GeoJSONSource>("indoor")!.setData({ type: "FeatureCollection", features: [] });
      for (const layer of HIDDEN) map.setLayoutProperty(layer, "visibility", "visible");
    },
  };
}
