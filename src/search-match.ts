import type { Line, Road, Station } from "./types";

export interface Entry { kind: "line" | "station" | "road"; index: number; name: string; weight: number; words: string[] }

/** 全角半角、ひらがなカタカナ、ヶとケ、空白の違いを無視する */
export const fold = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/ヶ/g, "ケ").replace(/[\s・()]/g, "");

/** 「東急東横線」を「東横線」でも探せるように、会社名と重なる頭を取る */
function shortName({ name, company }: Line) {
  let n = 0;
  while (n < name.length - 1 && name[n] === company[n]) n++;
  return name.slice(n);
}

export function buildEntries(lines: Line[], stations: Station[]): Entry[] {
  return [
    ...lines.map((l, index): Entry => ({ kind: "line", index, name: l.name, weight: 3 + l.stations.length / 20, words: [l.name, shortName(l), ...l.words, `${l.company}${l.name}`].map(fold) })),
    ...stations.map((s, index): Entry => ({ kind: "station", index, name: s.name, weight: s.lines.length, words: [s.name, s.kana, `${s.name}駅`].map(fold) })),
  ];
}

/** 国道は「1号」「R1」でも、高速道路は「E1」「中央道」「首都高」でも探せるようにする */
export const roadEntries = (roads: Road[]): Entry[] => roads.map((r, index) => ({
  kind: "road", index, name: r.name, weight: 2 + r.symbols.length / 10,
  words: [r.name, ...r.words, ...r.symbols, ...(r.kind === "national" ? [`${r.symbols[0]}号線`, `R${r.symbols[0]}`, `${r.name}線`] : [r.name.replace("自動車道", "道"), r.name.replace("首都高速", "首都高")])].map(fold),
}));

export function searchEntries(entries: Entry[], input: string, limit = 12): Entry[] {
  const q = fold(input);
  if (!q) return [];
  return entries
    .flatMap((entry) => {
      const score = Math.max(...entry.words.map((w) => (w === q ? 3 : w.startsWith(q) ? 2 : w.includes(q) ? 1 : 0)));
      return score ? [{ entry, score }] : [];
    })
    .sort((a, b) => b.score - a.score || b.entry.weight - a.entry.weight || a.entry.name.length - b.entry.name.length)
    .slice(0, limit)
    .map((r) => r.entry);
}
