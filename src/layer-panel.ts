import { el, osmCredit } from "./dom";
import type { Group, Layers } from "./layers";
import { roadBadge } from "./shields";

const swatch = (kind: string) => { const node = el("span", `swatch swatch-${kind}`); node.ariaHidden = "true"; return node; };
const ROWS: { group: Group; icon: () => Node; name: string; note?: string }[] = [
  { group: "place", icon: () => swatch("place"), name: "都道府県・市区" },
  { group: "rail", icon: () => swatch("rail"), name: "鉄道" },
  { group: "expressway", icon: () => roadBadge({ kind: "expressway", symbols: ["E1"] }), name: "高速道路", note: "自動車専用道路もふくむ" },
  { group: "national", icon: () => roadBadge({ kind: "national", symbols: ["1"] }), name: "国道" },
];

/** 地図に出すものを選ぶ小さな画面 */
export function setupLayerPanel(layers: Layers) {
  const button = document.querySelector<HTMLButtonElement>("#layers")!;
  const panel = document.querySelector<HTMLElement>("#layer-panel")!;
  const switches = ROWS.map(({ group, icon, name, note }) => {
    const row = el("button", "", icon(), el("span", "", name, ...(note ? [el("small", "", note)] : [])), el("i"));
    row.type = "button";
    row.role = "switch";
    row.ariaChecked = String(layers.isOn(group));
    row.addEventListener("click", () => layers.set(group, !layers.isOn(group)));
    layers.onChange((changed, on) => { if (changed === group) row.ariaChecked = String(on); });
    return row;
  });
  panel.append(...switches, el("p", "", "道路: ", osmCredit()));

  /** 外を押して閉じたとき、その1回で地図のものまで選んでしまわないための印 */
  let dismissed = false;
  function show(open: boolean) {
    panel.hidden = !open;
    button.ariaExpanded = String(open);
  }
  button.addEventListener("click", () => show(panel.hidden !== false));
  addEventListener("pointerdown", (e) => {
    const inside = e.target instanceof Node && (panel.contains(e.target) || button.contains(e.target));
    dismissed = !panel.hidden && !inside;
    if (dismissed) show(false);
  }, { capture: true });
  return {
    get dismissed() { return dismissed; },
    /** 開いていたら閉じて true を返す */
    close() {
      if (panel.hidden) return false;
      show(false);
      button.focus();
      return true;
    },
  };
}
