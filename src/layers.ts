import type { Map as RailMap, StyleSpecification } from "maplibre-gl";

/** 別々に出したり消したりできるまとまり。地図の層がどれに入るかは、style.ts の metadata.group に書いてある。書いていない層(海・陸・湖)はいつも出す */
export const GROUPS = ["place", "rail", "expressway", "national"] as const;
export type Group = (typeof GROUPS)[number];

/** 同じ住所(sha264.github.io)のほかのサイトと混ざらない名前にする */
const KEY = "rail-map:layers";
const DEFAULT: Record<Group, boolean> = { place: true, rail: true, expressway: false, national: false };

function restore(): Record<Group, boolean> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries(GROUPS.map((g) => [g, typeof saved?.[g] === "boolean" ? saved[g] : DEFAULT[g]])) as Record<Group, boolean>;
  } catch {
    return { ...DEFAULT }; // 保存できない設定のブラウザ
  }
}

/** 層の表示・非表示は、必ずここだけで決める。visibility を none にすると、描画・文字の場所取り・押せる範囲・データの読み込みのすべてから外れる */
export function setupLayers(style: StyleSpecification) {
  const on = restore();
  const listeners: ((group: Group, on: boolean) => void)[] = [];
  let map: RailMap | undefined;
  /** 構内図を見ている間は、4つとも隠す(選んだ状態は変えない) */
  let covered = false;
  const groupOf = (layer: StyleSpecification["layers"][number]) => (layer.metadata as { group?: Group } | undefined)?.group;
  const visibility = (group: Group) => (on[group] && !covered ? "visible" : "none");
  const apply = (groups: readonly Group[]) => {
    for (const layer of style.layers) {
      const group = groupOf(layer);
      if (group && groups.includes(group)) map?.setLayoutProperty(layer.id, "visibility", visibility(group));
    }
  };
  return {
    /** 最初の描画から、前に選んだ状態で出すための地図の書式 */
    style: {
      ...style,
      layers: style.layers.map((layer) => { const group = groupOf(layer); return group ? { ...layer, layout: { ...layer.layout, visibility: visibility(group) } } : layer; }),
    } as StyleSpecification,
    /** 地図の準備ができたら渡す */
    attach(ready: RailMap) { map = ready; },
    isOn: (group: Group) => on[group],
    set(group: Group, value: boolean) {
      if (on[group] === value) return;
      on[group] = value;
      try { localStorage.setItem(KEY, JSON.stringify(on)); } catch { /* 覚えられないだけで、切り替えはできる */ }
      apply([group]);
      for (const listener of listeners) listener(group, value);
    },
    cover(value: boolean) {
      if (covered === value) return;
      covered = value;
      apply(GROUPS);
    },
    onChange(listener: (group: Group, on: boolean) => void) { listeners.push(listener); },
  };
}
export type Layers = ReturnType<typeof setupLayers>;
