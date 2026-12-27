import { badge, el } from "./dom";
import { buildEntries, roadEntries, searchEntries, type Entry } from "./search-match";
import { loadRoads } from "./roads";
import { roadBadge } from "./shields";
import type { Area, Line, Road, Station } from "./types";

/** 検索欄。候補を選ぶと onPick を呼ぶ */
export function setupSearch(lines: Line[], stations: Station[], areas: Map<string, Area>, onPick: (entry: Entry) => void) {
  const input = document.querySelector<HTMLInputElement>("#search")!;
  const list = document.querySelector<HTMLUListElement>("#search-results")!;
  const clear = document.querySelector<HTMLButtonElement>("#search-clear")!;
  const entries = buildEntries(lines, stations);
  /** 道路の一覧は、初めて文字を打ったときに読み込む。届いたら候補に足す */
  let roads: Road[] | undefined;
  let roadState: "none" | "loading" | "failed" | "ready" = "none";
  function needRoads() {
    if (roadState === "loading" || roadState === "ready") return;
    roadState = "loading";
    loadRoads().then((data) => { roads = data.list; entries.push(...roadEntries(roads)); roadState = "ready"; }, () => { roadState = "failed"; })
      .then(() => { if (!list.hidden) refresh(); });
  }
  const byId = new Map(lines.map((l) => [l.id, l]));
  let results: Entry[] = [];
  let active = 0;

  function option(entry: Entry, index: number) {
    const li = el("li");
    li.id = `search-option-${index}`;
    li.role = "option";
    if (entry.kind === "line") {
      const line = lines[entry.index];
      const [first, last] = [stations[line.stations[0]], stations[line.stations.at(-1)!]];
      li.append(badge(line), el("span", "", line.name), el("small", "", first === last ? line.company : `${first.name}〜${last.name}`));
    } else if (entry.kind === "road") {
      const road = roads![entry.index];
      li.append(roadBadge(road), el("span", "", road.name), el("small", "", road.kind === "national" ? "国道" : "高速・専用道路"));
    } else {
      const station = stations[entry.index];
      const main = byId.get(station.lines[0])!.name;
      li.append(el("span", "mark"), el("span", "", station.name), el("small", "", [areas.get(station.areas[0])!.name, station.lines.length > 1 ? `${station.lines.length}路線` : main].filter(Boolean).join(" ")));
    }
    li.addEventListener("click", () => pick(index));
    return li;
  }
  function highlight(index: number) {
    active = index;
    [...list.children].forEach((li, i) => (li.ariaSelected = String(i === index)));
    if (results[index]) input.setAttribute("aria-activedescendant", `search-option-${index}`);
    else input.removeAttribute("aria-activedescendant");
    list.children[index]?.scrollIntoView({ block: "nearest" });
  }
  function show(open: boolean) {
    list.hidden = !open;
    input.ariaExpanded = String(open);
  }
  function refresh() {
    // 道路が届いて並びが変わっても、選んでいた候補はそのまま
    const chosen = active > 0 ? results[active] : undefined;
    results = searchEntries(entries, input.value);
    const none = roadState === "loading" ? "探しています…" : roadState === "failed" ? "見つかりません(道路は読み込めませんでした)" : "見つかりません";
    list.replaceChildren(...(results.length ? results.map(option) : [el("li", "empty", none)]));
    highlight(Math.max(0, chosen ? results.indexOf(chosen) : 0));
  }
  function update() {
    if (input.value.trim()) needRoads();
    clear.hidden = !input.value;
    active = 0;
    refresh();
    show(input.value.trim() !== "");
  }
  function pick(index: number) {
    const entry = results[index];
    if (!entry) return;
    input.value = entry.name;
    clear.hidden = false;
    show(false);
    input.blur(); // スマホのキーボードを閉じる
    onPick(entry);
  }
  input.addEventListener("input", update);
  input.addEventListener("focus", () => { input.select(); if (input.value) update(); });
  input.addEventListener("blur", () => show(false));
  // 候補を押したとき、先に入力欄から離れて候補が消えるのを防ぐ
  list.addEventListener("pointerdown", (e) => e.preventDefault());
  list.addEventListener("mousedown", (e) => e.preventDefault());
  clear.addEventListener("click", () => { input.value = ""; update(); input.focus(); });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 日本語の変換中(Safariは確定のEnterを229で届ける)
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden || !results.length) return;
      e.preventDefault();
      highlight((active + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
    } else if (e.key === "Enter") {
      if (list.hidden) update();
      pick(active);
    } else if (e.key === "Escape") {
      e.stopPropagation(); // カードは閉じない
      if (list.hidden) input.blur();
      else show(false);
    }
  });
}
