/**
 * スマホ相当の画面で実際に動かし、押したものが正しく選ばれるかを確かめる。 npm run check:taps(Chrome が必要、約20秒)
 * 画面なしの Chrome を別に立ち上げるので、開いているブラウザには影響しない。
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
const expect = (ok: unknown, message: string) => { if (!ok) errors.push(message); };

const server = await createServer({ server: { port: 0, open: false, watch: null }, logLevel: "error" });
await server.listen();
const { port } = server.httpServer!.address() as { port: number };
const profile = mkdtempSync(join(tmpdir(), "rail-map-taps-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
try {
  const devtools = await new Promise<string>((ok, fail) => {
    let log = "";
    chrome.on("error", fail);
    chrome.stderr.on("data", (d) => { log += d; const m = log.match(/ws:\/\/[^/]+/); if (m) ok(m[0].replace("ws", "http")); });
  });
  const targets = (await (await fetch(`${devtools}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const ws = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const waiting = new Map<number, (m: any) => void>();
  ws.addEventListener("message", ({ data }) => {
    const m = JSON.parse(String(data));
    if (m.method === "Runtime.exceptionThrown") errors.push(`画面のエラー: ${m.params.exceptionDetails.exception?.description?.split("\n")[0]}`);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  });
  const send = (method: string, params = {}) => new Promise<any>((ok, fail) => { waiting.set(++id, (m) => (m.error ? fail(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  /** 画面の中で実行する。expression は文字か数だけを返すこと */
  const run = async (expression: string) => {
    const r = await send("Runtime.evaluate", { expression: `(async()=>{${expression}})()`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const card = () => run(`const c=document.querySelector('#card');return c.hidden?'':c.innerText.replace(/\\s+/g,' ')`);
  const station = (name: string) => run(`openStation(stations.findIndex(s=>s.name==='${name}'),{fly:true})`);

  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Page.navigate", { url: `http://localhost:${port}/` });
  for (let i = 0; i < 40 && !(await run("return !!window.hitAt")); i++) await sleep(250);

  // 県・市・区の名前: 路線や駅が上を通っていても、文字のどこを押してもその名前が選ばれる
  const taps = JSON.parse(await run(`
    let all = 0; const missed = [];
    for (const [x, y, zoom] of [[139.75,35.69,11.6],[139.75,35.69,12.5],[139.6,35.47,11.2],[139.6,35.47,12.2],[135.5,34.68,11.5],[136.9,35.17,11.5],[139.7,35.6,10],[139.6,35.6,7.6],[135.5,34.7,8]]) {
      map.jumpTo({ center: [x, y], zoom }); await new Promise((r) => map.once('idle', r));
      for (const f of map.queryRenderedFeatures({ layers: ['place-pref', 'place-city', 'place-ward'] })) {
        const p = map.project(f.geometry.coordinates);
        if (p.x < 20 || p.x > 370 || p.y < 70 || p.y > 820) continue;
        for (const dx of [-0.8, 0, 0.8]) for (const dy of [-5, 0, 5]) {
          all++;
          if (hitAt({ x: p.x + dx * f.properties.name.length * 7, y: p.y + dy })?.area?.id !== f.properties.id) missed.push(f.properties.name);
        }
      }
    }
    return JSON.stringify({ all, missed });`)) as { all: number; missed: string[] };
  expect(taps.all > 200, `名前が少なすぎて確かめられない(${taps.all})`);
  expect(!taps.missed.length, `名前を押しても選ばれない: ${[...new Set(taps.missed)].join("、")}`);

  // 実際に指で押す: 名前 → その範囲が目立つ
  await run("document.querySelector('#home').click(); map.jumpTo({center:[138.6,35.6],zoom:7.4}); await new Promise(r=>map.once('idle',r))");
  const at = JSON.parse(await run("const f=map.queryRenderedFeatures({layers:['place-pref']}).find(f=>f.properties.name==='山梨県');return JSON.stringify(map.project(f.geometry.coordinates))"));
  await send("Input.synthesizeTapGesture", { ...at, gestureSourceType: "touch" });
  await sleep(2000);
  expect((await card()).startsWith("山梨県") && (await run("return map.queryRenderedFeatures({layers:['area']}).length")) > 0, "山梨県の名前を押しても、範囲が目立たない");

  // 駅カードの住所
  for (const [index, name] of ["神奈川県", "川崎市", "川崎区"].entries()) {
    await station("川崎");
    await run(`document.querySelectorAll('.card-places button')[${index}].click()`);
    expect((await card()).startsWith(name), `川崎駅の「${name}」を押しても開かない`);
  }

  // 構内図: 開く、階を変える、閉じると元に戻る
  await station("新宿");
  await run("document.querySelector('.card-indoor').click()");
  await sleep(3000);
  const gates = "return [...new Set(map.queryRenderedFeatures({layers:['in-gate']}).map(f=>f.properties.text))].join()";
  expect((await run(gates)).includes("西改札"), "新宿の構内図に西改札が出ない");
  await run("[...document.querySelectorAll('#floors button')].find(b=>b.textContent==='1F').click()");
  await sleep(1500);
  expect((await run("return map.queryRenderedFeatures({layers:['in-platform']}).length")) > 0, "新宿の1Fにホームが出ない");
  await run("document.querySelector('.card-close').click()");
  expect(await run("return document.querySelector('#floors').hidden && map.getLayoutProperty('rail','visibility')==='visible'"), "構内図を閉じても元の地図に戻らない");
  ws.close();
  if (!errors.length) console.log(`操作の確認OK: 名前 ${taps.all}か所 / 住所 / 構内図`);
} finally {
  const closed = new Promise((r) => chrome.on("exit", r));
  chrome.kill();
  await closed;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await server.close();
}
if (errors.length) { console.error(errors.map((e) => `- ${e}`).join("\n")); process.exit(1); }
