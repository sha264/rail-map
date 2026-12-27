import { badge, el } from "./dom";
import type { Area, Line, Station } from "./types";

interface Actions { onClose: () => void; onLine: (line: Line) => void; onStation: (index: number) => void }
interface Data { lines: Map<string, Line>; stations: Station[] }

function show(card: HTMLElement, onClose: () => void, ...children: Node[]) {
  const close = el("button", "card-close", "×");
  close.type = "button";
  close.ariaLabel = "閉じる";
  close.addEventListener("click", onClose);
  card.replaceChildren(...children, close);
  card.hidden = false;
}

function lineList(lines: Line[], { onLine }: Actions) {
  return el("ul", "card-lines", ...lines.map((line) => {
    const button = el("button", "", badge(line), el("span", "", line.name), el("small", "", line.company));
    button.type = "button";
    button.addEventListener("click", () => onLine(line));
    return el("li", "", button);
  }));
}

export function stationCard(card: HTMLElement, station: Station, data: Data, actions: Actions) {
  show(card, actions.onClose,
    el("div", "card-title", el("h1", "", station.name), el("p", "", [station.kana, station.pref].filter(Boolean).join(" ・ "))),
    lineList(station.lines.map((id) => data.lines.get(id)!), actions));
}

export function areaCard(card: HTMLElement, area: Area, actions: Actions) {
  show(card, actions.onClose, el("div", "card-title", el("h1", "", area.name), ...(area.within ? [el("p", "", area.within)] : [])));
}

/** 同じ場所に何本も走っているとき、どの路線かを選んでもらう */
export function chooseCard(card: HTMLElement, lines: Line[], actions: Actions) {
  show(card, actions.onClose, el("div", "card-title", el("h1", "", "ここを通る路線")), lineList(lines, actions));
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
