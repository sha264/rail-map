import type { Line } from "./types";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** OpenStreetMap から作ったものを出すときに、必ず添える出典 */
export function osmCredit() {
  const link = el("a", "", "© OpenStreetMap contributors");
  link.href = "https://www.openstreetmap.org/copyright";
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

/** 路線の色の札。路線記号があれば中に書く */
export function badge(line: Line) {
  const node = el("span", "badge", line.symbol ?? "");
  node.style.setProperty("--line", line.color);
  node.ariaHidden = "true";
  return node;
}
