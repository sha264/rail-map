import type { Map as RailMap } from "maplibre-gl";
import { el } from "./dom";
import { theme } from "./theme";
import type { Road } from "./types";

/** 国道の標識の形(おにぎり)。幅28・高さ25 */
const ONIGIRI = "M7 1.6Q14 .4 21 1.6Q27.4 2.9 26.4 8.6Q24.6 17.2 17.3 22.6Q14 25 10.7 22.6Q3.4 17.2 1.6 8.6Q.6 2.9 7 1.6Z";

function draw(width: number, height: number, path: Path2D, color: string) {
  const ratio = 3;
  const canvas = document.createElement("canvas");
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = color;
  ctx.fill(path);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.stroke(path);
  return { image: ctx.getImageData(0, 0, canvas.width, canvas.height), ratio };
}
/** 地図に置く標識の絵。番号は地図の文字として上に重ねる */
export function addShields(map: RailMap) {
  const national = draw(28, 25, new Path2D(ONIGIRI), theme.national);
  map.addImage("national", national.image, { pixelRatio: national.ratio });
  const plate = new Path2D();
  plate.roundRect(1, 1, 22, 16, 4);
  const { image, ratio } = draw(24, 18, plate, theme.expressway);
  const px = (...values: number[]) => values.map((v) => v * ratio);
  // 番号の長さに合わせて、角を保ったまま横に伸ばす
  map.addImage("expressway", image, { pixelRatio: ratio, stretchX: [px(7, 17) as [number, number]], stretchY: [px(7, 11) as [number, number]], content: px(4, 2, 20, 16) as [number, number, number, number] });
}

/** カードと検索に出す標識 */
export function roadBadge(road: Pick<Road, "kind" | "symbols">) {
  const node = el("span", `shield shield-${road.kind}`, road.symbols[0] ?? "");
  if (road.kind === "national") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 28 25");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", ONIGIRI);
    svg.append(path);
    node.prepend(svg);
  }
  node.ariaHidden = "true";
  return node;
}
