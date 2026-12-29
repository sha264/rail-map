/**
 * スマホ相当の画面で実際に動かし、押したものが正しく選ばれるかを確かめる。 npm run check:taps(Chrome が必要、約1分)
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

  // 何もない地面を押す: 名前の有無に関わらず、その拡大率で出ている境の単位(灰色の線があれば市区町村・区、なければ都道府県)が選ばれる
  const tapGround = async (lng: number, lat: number, zoom: number) => {
    await run(`document.querySelector('.card-close')?.click(); map.jumpTo({center:[${lng},${lat}],zoom:${zoom}}); await new Promise(r=>map.once('idle',r))`);
    const pt = JSON.parse(await run(`const p=map.project([${lng},${lat}]); if(hitAt(p)) throw new Error('地面ではない'); return JSON.stringify(p)`));
    await send("Input.synthesizeTapGesture", { ...pt, gestureSourceType: "touch" });
    await sleep(600);
  };
  await tapGround(138.3, 35.25, 6.5);
  expect((await card()).startsWith("静岡県"), `灰色の線がない拡大率で地面を押したのに静岡県にならない(${await card()})`);
  await tapGround(138.75, 35.8, 8.2);
  expect((await card()).startsWith("山梨市"), `市の名前が出る前でも灰色の線がある拡大率なら市が選ばれるはず(${await card()})`);
  await run("document.querySelector('.card-places button').click()");
  expect((await card()).startsWith("山梨県"), "市のカードから都道府県を選べない");
  await tapGround(138.3, 35.25, 9.5);
  expect((await card()).startsWith("葵区"), `区の名前が出る前でも灰色の線がある拡大率なら区が選ばれるはず(${await card()})`);
  await run("document.querySelectorAll('.card-places button')[1].click()");
  expect((await card()).startsWith("静岡市"), "区のカードから政令市を選べない");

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
  // 4つのまとまりの16通り: 出しているものだけが描かれ、押せる。下地の陸はいつも残る
  await run("document.querySelector('.card-close')?.click()");
  const combos = JSON.parse(await run(`
    const all = ['place', 'rail', 'expressway', 'national'], wrong = [];
    const own = Object.fromEntries(all.map((g) => [g, map.getStyle().layers.filter((l) => l.metadata?.group === g).map((l) => l.id)]));
    const free = map.getStyle().layers.filter((l) => !l.metadata?.group && !l.id.startsWith('in-')).map((l) => l.id).join();
    if (free !== 'sea,land,lake') wrong.push('まとまりに入っていない層がある: ' + free);
    for (let n = 0; n < 16; n++) {
      const on = all.filter((_, i) => n & (1 << i));
      for (const g of all) layers.set(g, on.includes(g));
      for (const zoom of [6.5, 9.5, 12]) {
        map.jumpTo({ center: [139.72, 35.66], zoom }); await new Promise((r) => map.once('idle', r));
        const name = (on.join('+') || 'なし') + ' 拡大率' + zoom + ': ';
        for (const g of all) {
          const count = map.queryRenderedFeatures({ layers: own[g] }).length;
          if ((count > 0) !== on.includes(g)) wrong.push(name + g + ' が ' + count + '個');
        }
        if (!map.queryRenderedFeatures({ layers: ['land'] }).length) wrong.push(name + '陸がない');
        for (let y = 90; y < 800; y += 23) for (let x = 15; x < 330; x += 23) {
          const hit = hitAt({ x, y });
          const groups = !hit ? [] : 'area' in hit ? ['place'] : 'station' in hit ? ['rail'] : [...hit.lines.map(() => 'rail'), ...hit.roads.map((r) => r.kind)];
          if (groups.some((g) => !on.includes(g))) wrong.push(name + '消したものが押せる ' + groups);
        }
      }
    }
    return JSON.stringify([...new Set(wrong)]);`)) as string[];
  errors.push(...combos);

  // 切り替え画面: 押すと変わり、Esc で閉じ、次に開いたときも覚えている
  const only = (...groups: string[]) => run(`for (const g of ['place','rail','expressway','national']) layers.set(g, ${JSON.stringify(groups)}.includes(g))`);
  const states = () => run("return [...document.querySelectorAll('#layer-panel [role=switch]')].map(b=>b.ariaChecked).join()");
  await only("place", "rail");
  await run("document.querySelector('#layers').click(); document.querySelectorAll('#layer-panel button')[2].click()");
  expect((await states()) === "true,true,true,false", "切り替え画面で高速道路を出せない");
  await run("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  expect(await run("return document.querySelector('#layer-panel').hidden && document.activeElement.id==='layers'"), "Esc で切り替え画面が閉じない");
  await send("Page.reload");
  await sleep(500);
  for (let i = 0; i < 40 && !(await run("return !!window.hitAt")); i++) await sleep(250);
  expect((await states()) === "true,true,true,false", "開き直すと、選んだ状態を忘れている");

  // 検索で選んだら、消してあったまとまりを出す。消したら、選ぶのをやめる
  await only();
  const search = (text: string) => run(`const i=document.querySelector('#search');i.focus();i.value='${text}';i.dispatchEvent(new Event('input'));for(let n=0;n<40&&!document.querySelector('#search-option-0');n++)await new Promise(r=>setTimeout(r,100));await loadRoads();await new Promise(r=>setTimeout(r));document.querySelector('#search-option-0').click()`);
  for (const [text, group, title] of [["山手線", "rail", "山手線"], ["新宿", "rail", "新宿"], ["圏央道", "expressway", "首都圏中央連絡自動車道"], ["国道16号", "national", "国道16号"]]) {
    await only();
    await search(text);
    const opened = await card();
    expect(opened.includes(title) && (await run(`return layers.isOn('${group}')`)), `「${text}」を検索で選んでも、${group} が出ない`);
    if (group !== "rail") expect(opened.includes("OpenStreetMap"), `${text}のカードに出典がない`);
    await run(`layers.set('${group}', false)`);
    expect((await card()) === "", `${group} を消しても、${text}のカードが残る`);
  }

  // 構内図を開いて閉じても、消してあるものは消えたまま
  await only("rail");
  await station("新宿");
  await run("document.querySelector('.card-indoor').click()");
  await sleep(2500);
  expect((await run("return map.getLayoutProperty('rail','visibility')")) === "none", "構内図の間も路線が出ている");
  await run("document.querySelector('.card-close').click()");
  expect(await run("return map.getLayoutProperty('rail','visibility')==='visible' && map.getLayoutProperty('expressway','visibility')==='none' && map.getLayoutProperty('place-city','visibility')==='none'"), "構内図を閉じると、消してあったものまで出る");

  ws.close();
  if (!errors.length) console.log(`操作の確認OK: 名前 ${taps.all}か所 / 住所 / 構内図 / 出し入れ16通り / 検索`);
} finally {
  const closed = new Promise((r) => chrome.on("exit", r));
  chrome.kill();
  await closed;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await server.close();
}
if (errors.length) { console.error(errors.map((e) => `- ${e}`).join("\n")); process.exit(1); }
