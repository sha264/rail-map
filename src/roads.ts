import { el } from "./dom";
import type { Layers } from "./layers";
import { roadUrl } from "./style";
import type { Road, Roads } from "./types";

type Kind = Road["kind"];
const KINDS: Kind[] = ["expressway", "national"];
interface RoadData { date: string; list: Road[]; byId: Map<string, Road>; tiles: Record<Kind, Set<string>> }

let loaded: RoadData | undefined;
let loading: Promise<RoadData> | undefined;
/** 道の一覧。道路を出したときか、検索で文字を打ったときに初めて読み込む。失敗しても、次に呼べば読み直す */
export function loadRoads() {
  if (!loading) {
    loading = fetch(roadUrl("roads.json")).then(async (res) => {
      if (!res.ok) throw new Error(`roads.json: ${res.status}`);
      const { date, roads, tiles } = (await res.json()) as Roads;
      return (loaded = { date, list: roads, byId: new Map(roads.map((r) => [r.id, r])), tiles: { expressway: new Set(tiles.expressway), national: new Set(tiles.national) } });
    });
    loading.catch(() => (loading = undefined));
  }
  return loading;
}
/** 読み終わった一覧。地図に道が見えているなら、必ずある */
export const roadData = () => loaded;

/** 今、読み込んでいるタイルの数と、失敗して「読み直す」を待っているタイルの数 */
const busy: Record<Kind, number> = { expressway: 0, national: 0 };
const stuck: Record<Kind, number> = { expressway: 0, national: 0 };
let changed = () => {};
const retries = new EventTarget();

/** 「読み直す」が押されるまで待つ。その前に画面の外へ出たら、そこでやめる */
const untilRetry = (signal: AbortSignal) => new Promise<void>((ok, stop) => {
  retries.addEventListener("retry", () => ok(), { once: true, signal });
  signal.addEventListener("abort", () => stop(signal.reason), { once: true });
});
async function counted<T>(count: Record<Kind, number>, kind: Kind, work: Promise<T>) {
  count[kind]++;
  changed();
  try { return await work; } finally { count[kind]--; changed(); }
}
async function fetchTile(kind: Kind, id: string, signal: AbortSignal) {
  const { tiles } = await loadRoads();
  if (!tiles[kind].has(id)) return new ArrayBuffer(0);
  const res = await fetch(roadUrl(`${kind}/${id}.pbf`), { signal });
  if (!res.ok) throw new Error(`${kind}/${id}: ${res.status}`);
  return res.arrayBuffer();
}
/**
 * 地図の "road://" を受け持つ。地図の別スレッドには読ませない(理由は style.ts の pageData)。
 * 失敗を地図に伝えると、地図はそのタイルを二度と読み直さない。だから伝えずに、読み直せるまでここで待つ
 */
export async function loadRoadTile({ url }: { url: string }, { signal }: AbortController) {
  const [, kind, id] = url.match(/^road:\/\/(expressway|national)\/(.+)$/) as unknown as [string, Kind, string];
  for (;;) {
    try {
      return { data: await counted(busy, kind, fetchTile(kind, id, signal)) };
    } catch (error) {
      if (signal.aborted) throw error;
      await counted(stuck, kind, untilRetry(signal));
    }
  }
}

/** 道路の読み込み中と失敗を知らせる小さな表示 */
export function setupRoadStatus(layers: Layers) {
  const box = document.querySelector<HTMLElement>("#status")!;
  let shown = "", timer = 0;
  const retry = () => retries.dispatchEvent(new Event("retry"));
  function show(state: "" | "loading" | "failed") {
    if (state === shown) return;
    shown = state;
    if (!state) return box.replaceChildren();
    if (state === "loading") return box.replaceChildren(el("p", "", "道路を読み込んでいます…"));
    const button = el("button", "", "読み直す");
    button.type = "button";
    button.addEventListener("click", retry);
    box.replaceChildren(el("p", "", "道路を読み込めませんでした", button));
  }
  function update() {
    const has = (count: Record<Kind, number>) => KINDS.some((kind) => layers.isOn(kind) && count[kind]);
    if (has(stuck)) show("failed");
    else if (!has(busy)) show("");
    // すぐ終わる読み込みでは、ちらつくだけなので出さない
    else timer ||= window.setTimeout(() => { timer = 0; if (has(busy) && !has(stuck)) show("loading"); }, 400);
  }
  changed = update;
  layers.onChange(update);
  addEventListener("online", retry); // 電波が戻ったら、押さなくても読み直す
  update();
}
