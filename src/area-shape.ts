/** 県・市・区の形。ファイルを小さくするため、0.00001度単位の整数で、1つ前の点からの差を並べて持つ */
type Pt = [number, number];
type Shape = Pt[][][];
const UNIT = 1e5;

export function encodeRing(ring: Pt[]) {
  let px = 0, py = 0;
  return ring.flatMap(([lng, lat]) => {
    const x = Math.round(lng * UNIT), y = Math.round(lat * UNIT);
    const step = [x - px, y - py];
    px = x; py = y;
    return step;
  });
}
function decodeRing(steps: number[]) {
  const ring: Pt[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < steps.length; i += 2) ring.push([(x += steps[i]) / UNIT, (y += steps[i + 1]) / UNIT]);
  return ring;
}
export const decodeShape = (parts: number[][][]): Shape => parts.map((rings) => rings.map(decodeRing));

/** 点が形の内側にあるか。穴も外周も、線をまたいだ回数の合計で決まる */
export function contains(shape: Shape, [x, y]: Pt) {
  let inside = false;
  for (const ring of shape.flat()) {
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
    }
  }
  return inside;
}
