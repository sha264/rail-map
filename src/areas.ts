import { contains, decodeShape } from "./area-shape";
import { areaUrl } from "./style";
import type { Area } from "./types";

export type Shape = ReturnType<typeof decodeShape>;
const shapes = new Map<string, Promise<Shape>>();

/** 形は押されたときに初めて読み込み、2度目からは使い回す */
export function shapeOf(id: string): Promise<Shape> {
  let shape = shapes.get(id);
  if (!shape) {
    shape = fetch(areaUrl(id)).then(async (res) => {
      if (!res.ok) throw new Error(`${id}: ${res.status}`);
      return decodeShape(await res.json());
    });
    shape.catch(() => shapes.delete(id)); // 電波が悪くて失敗しても、もう一度押せば読み直す
    shapes.set(id, shape);
  }
  return shape;
}

/** その地点を含む県・市・区。海なら null */
export async function areaAt(areas: Area[], kind: Area["kind"], at: [number, number]): Promise<Area | null> {
  const near = areas.filter(({ kind: k, box: [w, s, e, n] }) => k === kind && at[0] >= w && at[0] <= e && at[1] >= s && at[1] <= n);
  const hits = await Promise.all(near.map(async (area) => contains(await shapeOf(area.id), at)));
  return near[hits.indexOf(true)] ?? null;
}
