import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

/** public のデータの中身から作る版番号。1つでも変われば変わる */
function dataVersion() {
  const hash = createHash("sha256");
  for (const file of readdirSync("public", { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`).sort()) hash.update(file).update(readFileSync(file));
  return hash.digest("hex").slice(0, 10);
}

export default defineConfig({
  // GitHub Pages では /リポジトリ名/ の下に置かれるので、相対パスで読み込む
  base: "./",
  define: { "import.meta.env.DATA_VERSION": JSON.stringify(dataVersion()) },
  build: { chunkSizeWarningLimit: 1500 },
});
