import { badge, el, osmCredit } from "./dom";
import { roadBadge } from "./shields";
import type { Area, Indoor, Line, Road, Station } from "./types";

interface Actions { onClose: () => void; onLine: (line: Line) => void; onRoad: (road: Road) => void; onStation: (index: number) => void; onArea: (area: Area) => void; onIndoor: (station: Station) => void }
interface Data { lines: Map<string, Line>; stations: Station[]; areas: Map<string, Area> }

function show(card: HTMLElement, onClose: () => void, ...children: Node[]) {
  const close = el("button", "card-close", "×");
  close.type = "button";
  close.ariaLabel = "閉じる";
  close.addEventListener("click", onClose);
  card.replaceChildren(...children, close);
  card.hidden = false;
}

/** 県・市・区を大きい順に並べたボタン。押すとその範囲へ移る */
function placeList(ids: string[], data: Data, { onArea }: Actions) {
  return el("ul", "card-places", ...ids.map((id) => {
    const area = data.areas.get(id)!;
    const button = el("button", "", area.name);
    button.type = "button";
    button.addEventListener("click", () => onArea(area));
    return el("li", "", button);
  }));
}

function lineList(lines: Line[], roads: Road[], { onLine, onRoad }: Actions) {
  const row = (icon: Node, name: string, note: string, action: () => void) => {
    const button = el("button", "", icon, el("span", "", name), el("small", "", note));
    button.type = "button";
    button.addEventListener("click", action);
    return el("li", "", button);
  };
  return el("ul", "card-lines",
    ...lines.map((line) => row(badge(line), line.name, line.company, () => onLine(line))),
    ...roads.map((road) => row(roadBadge(road), road.name, road.kind === "expressway" ? "高速・専用道路" : "", () => onRoad(road))));
}

export function stationCard(card: HTMLElement, station: Station, data: Data, actions: Actions) {
  const indoor = el("button", "card-indoor", "構内図を見る");
  indoor.type = "button";
  indoor.addEventListener("click", () => actions.onIndoor(station));
  show(card, actions.onClose,
    el("div", "card-title", el("h1", "", station.name), el("p", "", station.kana)),
    placeList(station.areas, data, actions),
    ...(station.indoor ? [indoor] : []),
    lineList(station.lines.map((id) => data.lines.get(id)!), [], actions));
}

export function areaCard(card: HTMLElement, area: Area, data: Data, actions: Actions) {
  show(card, actions.onClose, el("div", "card-title", el("h1", "", area.name)), ...(area.parents.length ? [placeList(area.parents, data, actions)] : []));
}

export function indoorCard(card: HTMLElement, station: Station, plan: Indoor, actions: Actions) {
  show(card, actions.onClose, el("div", "card-title", el("h1", "", `${station.name}駅の構内図`), el("p", "", `有志の地図から作成(${plan.date.replaceAll("-", "/")}時点)。実際と違う所があります `, osmCredit())));
}

/** 道路のカードには、必ず出典を出す(スマホでは、カードが地図の出典を隠すため) */
const roadCredit = (date: string) => el("p", "card-credit", `有志の地図から作成(${date.replaceAll("-", "/")}時点) `, osmCredit());

/** 同じ場所に何本も走っているとき、どの路線・道路かを選んでもらう */
export function chooseCard(card: HTMLElement, lines: Line[], roads: Road[], roadDate: string, actions: Actions) {
  const title = !roads.length ? "ここを通る路線" : !lines.length ? "ここを通る道路" : "ここを通る路線と道路";
  show(card, actions.onClose, el("div", "card-title", el("h1", "", title)), lineList(lines, roads, actions), ...(roads.length ? [roadCredit(roadDate)] : []));
}

export function roadCard(card: HTMLElement, road: Road, date: string, actions: Actions) {
  const national = road.kind === "national";
  show(card, actions.onClose,
    el("div", "card-title card-line", roadBadge(road), el("div", "", el("h1", "", road.name), ...(national ? [] : [el("p", "", ["高速道路・自動車専用道路", road.symbols.join("、")].filter(Boolean).join(" / "))]))),
    ...(road.from && road.to ? [el("dl", "card-ends", el("dt", "", "起点"), el("dd", "", road.from), el("dt", "", "終点"), el("dd", "", road.to))] : []),
    roadCredit(date));
}

export function lineCard(card: HTMLElement, line: Line, data: Data, actions: Actions) {
  const list = el("ol", "card-stations", ...line.stations.map((index) => {
    const button = el("button", "", data.stations[index].name);
    button.type = "button";
    button.addEventListener("click", () => actions.onStation(index));
    return el("li", "", button);
  }));
  list.style.setProperty("--line", line.color);
  list.tabIndex = 0;
  list.ariaLabel = `${line.name}の駅`;
  show(card, actions.onClose,
    el("div", "card-title card-line", badge(line), el("div", "", el("h1", "", line.name), el("p", "", `${line.company} ・ ${new Set(line.stations).size}駅`))),
    list);
}
