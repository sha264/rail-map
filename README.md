# 日本の路線図

デフォルメせず、実際の位置で見る日本の鉄道路線図。Vite + TypeScript + MapLibre GL JS。

| コマンド | すること |
| --- | --- |
| `npm install` | 準備(最初の1回) |
| `npm run dev` | 開発用に起動 |
| `npm run build` | 型とデータを確認し、公開用の `dist/` を作る |
| `npm run data:rail` | 路線・駅だけ作り直す(数秒) |
| `npm run data:font` | 丸ゴシックだけ作り直す(上下のコマンドにも含まれる) |
| `npm run data` | 陸地と境界もふくめて作り直す |
| `npm run perf` | スマホ相当の条件で滑らかさを測る(Chrome が必要) |

## 決まり

- 載せるのは今ある路線。災害などの一時的な運休は反映せず、ふつうの線で描く。廃止された区間だけを除く
- 路線は実際の線路の上に描く。同じ線路を走る路線は、色ごとに横にずらして並べる
- 都道府県・市区町村の名前は薄く、路線の下に敷く。駅名とぶつかったら駅名を優先する
- 地図の文字は全部押せる。駅・路線・県・市・区のどれも、押すとそこへ動いて目立つ。文字のない地面を押すと、動かさずにその県・市・区を目立たせる
- 県・市・区の形は1つずつ別のファイルにし、押されたときだけ読み込む
- 書体は、画面に出る字だけを抜き出した丸ゴシックを配る。「麴」だけは元の書体になく、端末の書体で出る
- 描く細かさ(`pixelRatio`)は下げない。3倍の画面で文字がぼやける

## 路線の情報を新しくする

1. `scripts/sources.ts` の `VERSIONS` を新しい版にし、`.data-src/` を消す
2. `scripts/overrides.ts` を見直す(廃止区間 `CLOSED`、路線の分け方、名前)。確かめた日を `CHECKED_ON` に書く
3. `npm run data` のあと、`data/report.txt` の「要確認」を読む。新しい路線は `data/colors.json` に色を足す
4. `npm run build` が通れば完成

`data/report.txt` にいつも出るもの: 臨時駅(ラベンダー畑・バルーンさが)、木次線のスイッチバック、函館線の下り専用線(藤城支線。駅がないので描いていない)、鹿児島本線の下関〜門司港。
国のデータより新しい駅は、駅データの位置から自分の路線のいちばん近い線路上に置く。

## 直す場所

- 路線の色: `data/colors.json`(`source` は何で確かめたか)
- 路線の組み立て、駅名が出始める拡大率: `scripts/build-rail.ts`
- 陸地・境界・地名、県・市・区の形: `scripts/build-land.ts`(形の書き方は `src/area-shape.ts`)
- 書体: `scripts/build-font.ts`
- 地図の色: `src/theme.ts`、線の太さや出す順番: `src/style.ts`、カードとボタン: `src/style.css`
- 操作(何を押したことにするかは `hitAt`): `src/main.ts`、検索: `src/search.ts`(表記ゆれは `src/search-match.ts`)

`public/data` `public/tiles` `public/areas` `public/fonts` `src/generated` は自動生成。手で直さない。

## データの出どころ

- 線路・駅の位置、行政区域、湖沼: 国土数値情報(国土交通省)を加工して作成。画面に出典を必ず出す
- 路線の呼び名・駅の並び・読み: TrainLCD / StationAPI(MIT)。著作権表示は `public/NOTICE.txt`
- 書体: Zen Maru Gothic(OFL)。ライセンスは `public/NOTICE.txt`
- 路線の色: TrainLCD、Wikipedia、OpenStreetMap、各社の路線記号を見比べて決めた

## 公開

`main` に入ると `.github/workflows/pages.yml` が確認・ビルドし、GitHub Pages に公開する。確認に落ちたら公開されない。
最初の1回だけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にする。
