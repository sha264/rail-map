import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import about from "./generated/about.json";
import { mapFonts, theme } from "./theme";

/** 版番号を付け、端末に残った古いデータと新しいプログラムが混ざらないようにする(混ざると、名前を押しても反応しないなどの不具合になる) */
const url = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}?v=${import.meta.env.DATA_VERSION}`, document.baseURI).href;
export const dataUrl = (name: string) => url(`data/${name}`);
export const indoorUrl = (id: string) => url(`indoor/${id}.json`);
export const areaUrl = (id: string) => url(`areas/${id}.json`);
/**
 * 地図に直接渡す GeoJSON。読むのは main.ts の "page://" で、地図の別スレッドには読ませない。
 * iPhone では別スレッドからの通信が端末内の保存(README の「端末への保存」)を通らず、圏外で線や駅が出なくなる
 */
const pageData = (name: string) => `page://${name}`;
/** 境界のタイル。ない場所(海)は取りに行かないよう、main.ts の "land://" が間に入る */
export const tileUrl = (id: string) => url(`tiles/${id}.pbf`);

/** 先頭の名前に含まれる Bold から太さが決まり、実際の書体は後ろの候補から選ばれる */
export const boldFont = ["Label Bold", ...mapFonts, "sans-serif"];

/** 線の太さ(拡大率, px)。同じ線路を走る路線は、この太さずつ横にずらして並べる */
const WIDTHS: [number, number][] = [[4, 0.7], [6, 1.1], [8, 1.7], [10, 2.6], [12, 3.6], [14, 5.5], [16, 8]];
const byZoom = (value: (width: number) => unknown) =>
  ["interpolate", ["linear"], ["zoom"], ...WIDTHS.flatMap(([z, w]) => [z, value(w)])] as unknown as ExpressionSpecification;
const width = (times = 1) => byZoom((w) => w * times);
const offset = byZoom((w) => ["*", ["get", "slot"], w]);

/** 実際の幅(m)で描く線の太さ。拡大率が1上がるごとに2倍になる(日本の真ん中あたりの緯度で計算) */
export const meters = (m: number): ExpressionSpecification => ["interpolate", ["exponential", 2], ["zoom"], 14, (m * 2 ** 14) / 63_500, 21, (m * 2 ** 21) / 63_500];

const isBullet: ExpressionSpecification = ["has", "bullet"];
const nothing: FilterSpecification = ["==", ["get", "id"], ""];
const onLine = (id: string): FilterSpecification => ["==", ["get", "id"], id];
const stationOnLine = (id: string): ExpressionSpecification => ["in", `,${id},`, ["get", "lines"]];

const round = { "line-cap": "round", "line-join": "round" } as const;
const railLayer = (id: string, filter: FilterSpecification, times: number): LayerSpecification => ({
  id, type: "line", source: "rail", layout: round, filter,
  paint: { "line-color": ["get", "color"], "line-width": width(times), "line-offset": offset },
});
/** 新幹線は太い線の中に白い点線を入れて、在来線と見分ける */
const bulletLayers = (suffix: string, filter: FilterSpecification, times: number, range: { minzoom?: number; maxzoom?: number } = {}): LayerSpecification[] => [
  { ...railLayer(`bullet${suffix}`, filter, times), ...range } as LayerSpecification,
  {
    id: `bullet-dash${suffix}`, type: "line", source: "rail", minzoom: 6, ...range, filter,
    paint: { "line-color": "#fff", "line-width": width(times * 0.4), "line-offset": offset, "line-dasharray": [5, 5] },
  },
];
/** 引いた地図では新幹線を上に、街の中では同じ場所を走る在来線を隠さないよう下に描く */
const BULLET_UNDER = 9;

const dotRadius = (scale: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"],
  8, ["case", ["==", ["get", "color"], ""], 1.8 * scale, 1.3 * scale],
  12, ["case", ["==", ["get", "color"], ""], 4.2 * scale, 3 * scale],
  15, ["case", ["==", ["get", "color"], ""], 7.5 * scale, 6 * scale]];
const dots = (id: string, minzoom: number, filter?: FilterSpecification): LayerSpecification => ({
  id, type: "circle", source: "stations", minzoom, ...(filter && { filter }),
  paint: {
    "circle-radius": dotRadius(1),
    "circle-color": "#fff",
    // 1路線だけの駅はその路線の色、乗り換え駅は濃い色で囲む
    "circle-stroke-color": ["case", ["==", ["get", "color"], ""], theme.text, ["get", "color"]],
    "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 12, 1.5, 15, 2.5],
  },
});
const names = (id: string, filter: FilterSpecification): LayerSpecification => ({
  id, type: "symbol", source: "stations", filter,
  layout: {
    "text-field": ["get", "name"],
    "text-font": boldFont,
    "text-size": ["interpolate", ["linear"], ["zoom"], 6, ["case", [">=", ["get", "rank"], 7], 11.5, 10.5], 13, ["case", [">=", ["get", "rank"], 4], 15, 12.5]],
    "text-variable-anchor-offset": ["literal", ["left", [0.75, 0], "right", [-0.75, 0], "top", [0, 0.65], "bottom", [0, -0.65]]],
    "text-justify": "auto",
    "text-max-width": 12,
    "text-padding": 3,
    "symbol-sort-key": ["-", ["get", "rank"]],
  },
  paint: { "text-color": theme.text, "text-halo-color": theme.halo, "text-halo-width": 1.6 },
});
/** 都道府県・市区町村の名前。路線の下に敷き、駅名とぶつかったら駅名を優先する */
const placeNames = (kind: "pref" | "city" | "ward", minzoom: number, maxzoom: number, size: [number, number], spacing: number): LayerSpecification => ({
  id: `place-${kind}`, type: "symbol", source: "land", "source-layer": "names", minzoom, maxzoom,
  filter: ["==", ["get", "kind"], kind],
  layout: {
    "text-field": ["get", "name"], "text-font": boldFont, "text-letter-spacing": spacing, "text-max-width": 20, "text-padding": 6,
    "text-size": ["interpolate", ["linear"], ["zoom"], minzoom, size[0], maxzoom, size[1]],
  },
  paint: { "text-color": theme.place, "text-halo-color": theme.land, "text-halo-width": 1.2 },
});
const named: ExpressionSpecification = ["has", "name"];
const nameInTime: ExpressionSpecification = ["<=", ["get", "zoom"], ["zoom"]];

export const railHitLayers = ["rail", "bullet", "bullet-under"];
export const selectedHitLayers = ["rail-on", "bullet-on"];
export const stationHitLayers = ["stations", "stations-on", "names", "names-on"];
export const stationNameLayers = ["names", "names-on"];
export const placeHitLayers = ["place-pref", "place-city", "place-ward"];

/** 選んだ県・市・区の名前だけを濃くする */
export const placeColor = (id: string | null): ExpressionSpecification | string => (id ? ["case", ["==", ["get", "id"], id], theme.text, theme.place] : theme.place);

/** 路線を選んだとき・外したときに変える所。選んだ路線だけを濃く、ほかは薄くする */
export function lineSelection(id: string | null) {
  const dim = id ? 0.16 : 1;
  return {
    filters: {
      "rail-on": id ? ["all", onLine(id), ["!", isBullet]] : nothing,
      "bullet-on": id ? ["all", onLine(id), isBullet] : nothing,
      "bullet-dash-on": id ? ["all", onLine(id), isBullet] : nothing,
      "stations-on": id ? stationOnLine(id) : nothing,
      "names-on": id ? ["all", named, stationOnLine(id)] : nothing,
      names: id ? nothing : ["all", named, nameInTime],
    } as Record<string, FilterSpecification>,
    paints: [
      ...["rail", "bullet", "bullet-dash", "bullet-under", "bullet-dash-under"].map((layer) => [layer, "line-opacity", dim]),
      ["stations", "circle-opacity", dim], ["stations", "circle-stroke-opacity", dim], ["line-names", "text-opacity", id ? 0 : 1],
    ] as [string, string, number][],
  };
}

export const mapStyle: StyleSpecification = {
  version: 8,
  sources: {
    land: {
      type: "vector", tiles: ["land://{z}/{x}/{y}"], minzoom: 3, maxzoom: 10,
      attribution: `国土数値情報(国土交通省)を加工 / 駅の並び: TrainLCD / ${about.checkedOn} 確認`,
    },
    rail: { type: "geojson", data: pageData("rail.geojson"), tolerance: 0.3 },
    stations: { type: "geojson", data: pageData("stations.geojson"), tolerance: 0 },
    area: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    picked: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  layers: [
    { id: "sea", type: "background", paint: { "background-color": theme.sea } },
    { id: "land", type: "fill", source: "land", "source-layer": "land", paint: { "fill-color": theme.land } },
    {
      id: "muni", type: "line", source: "land", "source-layer": "muni", minzoom: 7,
      paint: { "line-color": theme.muni, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.4, 10, 0.8, 14, 1.4], "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0, 8, 1] },
    },
    { id: "pref", type: "line", source: "land", "source-layer": "pref", layout: round, paint: { "line-color": theme.pref, "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.8, 7, 1.8, 10, 3, 14, 5] } },
    { id: "lake", type: "fill", source: "land", "source-layer": "lake", paint: { "fill-color": theme.sea } },
    { id: "area", type: "fill", source: "area", paint: { "fill-color": theme.area } },
    { id: "area-edge", type: "line", source: "area", layout: round, paint: { "line-color": theme.text, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.4, 10, 2.4, 14, 3.5] } },
    // 引くと都道府県、寄ると市、さらに寄ると政令市の区(下の層ほど、ぶつかったとき譲る)
    placeNames("ward", 11, 17, [12, 20], 0.1),
    placeNames("city", 9, 17, [11.5, 22], 0.12),
    placeNames("pref", 5.5, 10, [11, 21], 0.2),
    ...bulletLayers("-under", isBullet, 1.5, { minzoom: BULLET_UNDER }),
    railLayer("rail", ["!", isBullet], 1),
    ...bulletLayers("", isBullet, 1.5, { maxzoom: BULLET_UNDER }),
    dots("stations", 9),
    railLayer("rail-on", nothing, 1.7),
    ...bulletLayers("-on", nothing, 2.1),
    dots("stations-on", 0, nothing),
    {
      id: "line-names", type: "symbol", source: "rail", minzoom: 10,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 420,
        "text-field": ["get", "name"], "text-font": boldFont, "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 13],
        "text-offset": [0, 1], "text-max-angle": 30, "text-padding": 12,
      },
      paint: { "text-color": ["get", "color"], "text-halo-color": theme.halo, "text-halo-width": 1.6 },
    },
    names("names", ["all", named, nameInTime]),
    names("names-on", nothing),
    {
      id: "picked", type: "circle", source: "picked",
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 7, 14, 12], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": theme.text, "circle-stroke-width": 3 },
    },
  ],
};
