# 日本の路線図

デフォルメせず、実際の位置で見る日本の鉄道路線図。公開先: https://sha264.github.io/rail-map/

Vite + TypeScript + MapLibre GL JS。

| コマンド | すること |
| --- | --- |
| `npm install` | 準備(最初の1回) |
| `npm run dev` | 開発用に起動 |
| `npm run build` | 型とデータを確認し、公開用の `dist/` を作る |
| `npm run check:taps` | 画面を実際に動かし、名前・駅の住所・構内図のタップを確かめる(Chrome が必要、約20秒) |
| `npm run data:rail` | 路線・駅・構内図を作り直す(数秒) |
| `npm run data:indoor` | 構内図だけ作り直す |
| `npm run data:font` | 丸ゴシックだけ作り直す(ほかの `data` のコマンドにも含まれる) |
| `npm run data` | 陸地と境界もふくめて作り直す |
| `npm run perf` | スマホ相当の条件で滑らかさを測る(Chrome が必要) |

## 決まり

- 載せるのは今ある路線。災害などの一時的な運休は反映せず、ふつうの線で描く。廃止された区間だけを除く
- 路線は実際の線路の上に描く。同じ線路を走る路線は、色ごとに横にずらして並べる
- 都道府県・市区町村の名前は薄く、路線の下に敷く。駅名とぶつかったら駅名を優先する
- 地図の文字は全部押せる。路線や駅の点が文字の上を通っていても、文字が勝つ。駅・路線・県・市・区のどれも、押すとそこへ動いて目立つ。文字のない地面を押すと、動かさずにその県・市・区を目立たせる
- 駅がどの県・市・区にあるかは、駅の住所で決める(線路の位置だけだと、川崎駅のように境をまたぐ駅を間違える)
- 構内図は、見て使える駅だけに付ける。元の地図にない床や通路を推測で足さない
- 県・市・区の形は1つずつ別のファイルにし、押されたときだけ読み込む
- 書体は、画面に出る字だけを抜き出した丸ゴシックを配る。「麴」だけは元の書体になく、端末の書体で出る
- データのアドレスには中身から作った版番号が付く(`vite.config.ts`)。端末に残った古いデータと新しいプログラムを混ぜないため、`public` のデータは必ず `src/style.ts` の `url` を通して読む
- 描く細かさ(`pixelRatio`)は下げない。3倍の画面で文字がぼやける

## 路線の情報を新しくする

1. `scripts/sources.ts` の `VERSIONS` を新しい版にし、`.data-src/` を消す
2. `scripts/overrides.ts` を見直す(廃止区間 `CLOSED`、路線の分け方、名前)。確かめた日を `CHECKED_ON` に書く
3. `npm run data` のあと、`data/report.txt` の「要確認」を読む。新しい路線は `data/colors.json` に色を足す
4. `npm run build` と `npm run check:taps` が通れば完成。`main` に送ると公開される

`data/report.txt` にいつも出るもの: 臨時駅(ラベンダー畑・バルーンさが)、木次線のスイッチバック、函館線の下り専用線(藤城支線。駅がないので描いていない)、鹿児島本線の下関〜門司港。
国のデータより新しい駅は、駅データの位置から自分の路線のいちばん近い線路上に置く。

## 直す場所

- 路線の色: `data/colors.json`(`source` は何で確かめたか)
- 路線の組み立て、駅名が出始める拡大率: `scripts/build-rail.ts`
- 陸地・境界・地名、県・市・区の形: `scripts/build-land.ts`(形の書き方は `src/area-shape.ts`)
- 構内図のある駅: `scripts/overrides.ts` の `INDOOR`(足し方と選ぶ目安もそこにある)。作り方は `scripts/build-indoor.ts`、見た目は `src/indoor.ts`
- 書体: `scripts/build-font.ts`
- 地図の色: `src/theme.ts`、線の太さや出す順番: `src/style.ts`、カードとボタン: `src/style.css`
- 操作(何を押したことにするかは `hitAt`): `src/main.ts`、検索: `src/search.ts`(表記ゆれは `src/search-match.ts`)

`public/data` `public/tiles` `public/areas` `public/indoor` `src/fonts` `src/generated` は自動生成。手で直さない。

## 端末への保存

https://sha264.github.io/ をアプリとして開くと、このサイトも丸ごと端末に保存され、圏外でも開ける。仕組みは [sha264.github.io](https://github.com/sha264/sha264.github.io) の README にある。公開のとき `dist/` の全ファイルが自動で対象になるので、ファイルを足しても作業はない。

- 地図に渡す GeoJSON は `src/style.ts` の `pageData` を通す。地図の別スレッドに読ませると、iPhone の圏外で出ない

## データの出どころ

- 線路・駅の位置、行政区域、湖沼: 国土数値情報(国土交通省)を加工して作成。画面に出典を必ず出す
- 路線の呼び名・駅の並び・読み・住所: TrainLCD / StationAPI(MIT)。著作権表示は `public/NOTICE.txt`
- 駅の構内: OpenStreetMap(ODbL)。構内図を開いている間は、カードに必ず出典を出す。国土交通省の屋内地図(新宿・東京・新横浜)もあるが、取得に G空間情報センターへの登録が必要
- 書体: Zen Maru Gothic(OFL)。ライセンスは `public/NOTICE.txt`
- 路線の色: TrainLCD、Wikipedia、OpenStreetMap、各社の路線記号を見比べて決めた

## 公開

画面や操作を変えたときは、送る前に `npm run check:taps` と `npm run perf` を通す(どちらも Chrome が要るので、自動では走らない)。
`main` に入ると `.github/workflows/pages.yml` が確認・ビルドし、GitHub Pages に公開する。確認に落ちたら公開されない。
最初の1回だけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にする。
