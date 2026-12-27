/** 画面に出る字だけを抜き出した丸ゴシックを作る。地図に新しい字が増えるので、データを作り直したら最後に走らせる。 npm run data:font */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import subsetFont from "subset-font";
import { fontSources } from "./sources";

const read = (path: string) => readFileSync(path, "utf8");
const range = (from: number, to: number) => String.fromCodePoint(...Array.from({ length: to - from + 1 }, (_, i) => from + i));
const text = [
  ...["lines", "stations", "areas"].map((name) => read(`public/data/${name}.json`)),
  ...readdirSync("public/indoor").map((name) => read(`public/indoor/${name}`)),
  read("public/roads/roads.json"),
  read("index.html"),
  ...readdirSync("src").filter((name) => name.endsWith(".ts")).map((name) => read(`src/${name}`)),
  range(0x20, 0x7e), range(0x3041, 0x30ff), "　、。・〜「」()ー",
].join("");
const chars = [...new Set(text)].filter((c) => c >= " ").sort().join("");
mkdirSync("src/fonts", { recursive: true });
const fonts = Object.entries(await fontSources()).map(([weight, path]) => ({ weight, body: readFileSync(path) }));

/** 書体が持っている字(cmap 表の形式4: 文字番号の範囲の並び) */
function charsIn(font: Buffer) {
  const tables = Array.from({ length: font.readUInt16BE(4) }, (_, i) => 12 + i * 16);
  const cmap = font.readUInt32BE(tables.find((at) => font.toString("latin1", at, at + 4) === "cmap")! + 8);
  const starts = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, i) => cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4));
  const at = starts.find((p) => font.readUInt16BE(p) === 4)!;
  const size = font.readUInt16BE(at + 6);
  const found = new Set<string>();
  for (let i = 0; i < size; i += 2) {
    const [end, start, delta, offset] = [14, 16 + size, 16 + size * 2, 16 + size * 3].map((shift) => font.readUInt16BE(at + shift + i));
    for (let c = start; c <= end && c < 0xffff; c++) {
      const glyph = offset ? font.readUInt16BE(at + 16 + size * 3 + i + offset + (c - start) * 2) : (c + delta) & 0xffff;
      if (glyph) found.add(String.fromCodePoint(c));
    }
  }
  return found;
}
// 実際に入る字の一覧。足りない字は check-data.ts が見つける
const owned = fonts.map(({ body }) => charsIn(body));
writeFileSync("src/generated/font-chars.json", JSON.stringify([...chars].filter((c) => owned.every((set) => set.has(c)))));
for (const { weight, body } of fonts) {
  const font = await subsetFont(body, chars, { targetFormat: "woff2" });
  writeFileSync(`src/fonts/maru-${weight.toLowerCase()}.woff2`, font);
  console.log(`丸ゴシック ${weight}: ${[...chars].length}字 / ${Math.round(font.length / 1000)}KB`);
}
