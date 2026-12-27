/** 元データだけでは決まらないこと。開業・廃止・運休があったら、まずここを見直す */

/** この内容を確かめた日。画面にも出す */
export const CHECKED_ON = "2026-12-27";

/** 色と呼び名が途中で変わる路線を、その駅で分ける */
export const SPLIT: Record<string, { at: string; first: Partial<LinePatch>; second: Partial<LinePatch> }> = {
  "11314": { at: "千葉", first: { name: "総武線(快速)", color: "#0067C0" }, second: { name: "総武本線", color: "#FFC20D", symbol: "" } },
  "21002": { at: "東武動物公園", first: { name: "東武スカイツリーライン", color: "#0F6CC3", symbol: "TS" }, second: { name: "東武伊勢崎線", color: "#ED1A3D" } },
};
export interface LinePatch { name: string; color: string; symbol: string }

/** ほかの路線と重なる部分を除き、この駅の間だけを描く */
export const ONLY: Record<string, string[]> = { "29003": ["武蔵小杉", "羽沢横浜国大"] };

/** ほかの路線がすべて含んでいるので描かないもの(上野東京ライン東京〜上野、成田エクスプレス) */
export const SKIP = new Set(["11343", "11328"]);

/** 最後の駅から最初の駅へ戻る環状線 */
export const LOOPS = new Set(["11302", "11623", "99514", "99104", "99808", "99809", "11345", "99422"]);

/** 愛称より正式な線名のほうが通じる路線。愛称は検索で使う */
export const FORMAL_NAME = new Set([
  "11203", "11208", "11209", "11212", "11216", "11218", "11220", "11221", "11226", "11228", "11409", "11421",
  "11803", "11808", "11913", "11916", "11924", "11925", "11929",
]);

/** 路線名の置き換え */
export const LINE_NAMES: Record<string, string> = {
  "11344": "常磐線(各駅停車)", "11807": "予讃線・内子線", "99341": "野岩鉄道会津鬼怒川線", "99801": "阿佐海岸鉄道阿佐東線",
  "99305": "東京さくらトラム(都電荒川線)", "99817": "とさでん交通ごめん線", "99818": "とさでん交通伊野線", "99819": "とさでん交通桟橋線",
};
/** 会社名の置き換え(社名変更) */
export const COMPANY_NAMES: Record<string, string> = { 土佐電気鉄道: "とさでん交通", 岳南鉄道: "岳南電車", 上田交通: "上田電鉄", 大阪モノレール株式会社: "大阪モノレール" };

/** 国のデータにだけある路線(ケーブルカーなど) */
export const CABLE_COLOR = "#8A6D3B";
export const EXTRA: Record<string, { operator: string; line: string; name: string; company?: string; color?: string }> = {
  k01: { operator: "一般財団法人青函トンネル記念館", line: "青函トンネル竜飛斜坑線", name: "青函トンネル竜飛斜坑線", company: "青函トンネル記念館" },
  k02: { operator: "筑波観光鉄道", line: "筑波山鋼索鉄道線", name: "筑波山ケーブルカー" },
  k03: { operator: "高尾登山電鉄", line: "高尾鋼索線", name: "高尾山ケーブルカー" },
  k04: { operator: "御岳登山鉄道", line: "ケーブルカー", name: "御岳山ケーブルカー" },
  k05: { operator: "大山観光電鉄", line: "大山鋼索線", name: "大山ケーブルカー" },
  k06: { operator: "十国峠", line: "十国鋼索線", name: "十国峠ケーブルカー" },
  k07: { operator: "立山黒部貫光", line: "鋼索線", name: "立山ケーブルカー・黒部ケーブルカー" },
  k08: { operator: "比叡山鉄道", line: "比叡山鉄道線", name: "坂本ケーブル" },
  k09: { operator: "京福電気鉄道", line: "鋼索線", name: "叡山ケーブル" },
  k10: { operator: "鞍馬寺", line: "鞍馬山鋼索鉄道", name: "鞍馬山ケーブル" },
  k11: { operator: "丹後海陸交通", line: "天橋立鋼索鉄道", name: "天橋立ケーブルカー" },
  k12: { operator: "神戸六甲鉄道", line: "六甲ケーブル線", name: "六甲ケーブル" },
  k13: { operator: "こうべ未来都市機構", line: "摩耶ケーブル線", name: "摩耶ケーブル" },
  k14: { operator: "四国ケーブル", line: "八栗ケーブル", name: "八栗ケーブル" },
  k15: { operator: "皿倉登山鉄道", line: "帆柱ケーブル線", name: "皿倉山ケーブルカー" },
  k16: { operator: "ラクテンチ", line: "別府ラクテンチケーブル線", name: "別府ラクテンチケーブル線" },
  k17: { operator: "京成電鉄", line: "東成田線", name: "京成東成田線", color: "#005AAA" },
};

/**
 * 災害などで一時的に止まっている区間は、ふつうの路線として描く。
 * ここに書くのは廃止された区間だけ。
 * 国のデータに残っているが、もう営業していない区間(国のデータは2025年末時点)。値は理由
 */
export const CLOSED: Record<string, string> = {
  "北海道旅客鉄道|留萌線": "2026年4月1日に廃止",
  "九州旅客鉄道|日田彦山線": "添田〜夜明はバス(BRT)に転換",
};

/**
 * 構内図のある駅。OpenStreetMap に、階・通路・改札・ホームがそろっている駅だけを載せる。
 * 足すときは、できた図を必ず目で見る(途切れた通路や抜けた改札が多い駅は、誤解のもとになるので載せない。東京・渋谷は2026年12月時点で不足)。
 * stations: この図を開ける駅 / box: 切り出す範囲 [南, 西, 北, 東] / floors: 載せる階(0が地上1階) / start: 最初に見せる階
 */
export const INDOOR: { id: string; pref: string; stations: string[]; box: [number, number, number, number]; floors: number[]; start: number }[] = [
  { id: "shinjuku", pref: "東京都", stations: ["新宿", "新線新宿", "新宿西口"], box: [35.6862, 139.697, 35.6942, 139.7034], floors: [2, 1, 0, -1, -2, -3, -4, -5], start: -1 },
  { id: "kabe", pref: "東京都", stations: ["河辺"], box: [35.7838, 139.2826, 35.786, 139.286], floors: [1, 0], start: 1 },
];

/** OpenStreetMap で自動車専用道路になっているが、今は通れない道 */
export const CLOSED_ROADS = new Set(["久住高原ロードパーク（閉鎖中）"]);
/** 高速道路の表記ゆれ。同じ道が2つに分かれないようにそろえる */
export const ROAD_NAMES: Record<string, string> = {
  首都高速狩場線: "首都高速神奈川3号狩場線", 首都高速道路6号三郷線: "首都高速6号三郷線",
  名古屋高速1号線: "名古屋高速1号楠線", 名古屋高速3号線: "名古屋高速3号大高線", 名古屋高速3号線大高線: "名古屋高速3号大高線", 名古屋高速環状線: "名古屋高速都心環状線",
  広島高速2号線: "広島高速2号", 広島高速3号線: "広島高速3号",
  福岡都市高速1号線: "福岡都市高速1号香椎線", 福岡都市高速環状線内回り: "福岡都市高速環状線", 福岡都市高速環状線外回り: "福岡都市高速環状線",
  東北縦貫自動車道八戸線: "百石道路",
};
