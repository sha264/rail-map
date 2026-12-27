/** 1つの路線。scripts/build-rail.ts が作り、画面が読む */
export interface Line {
  id: string;
  name: string;
  /** 読みと別名。検索に使う */
  words: string[];
  company: string;
  color: string;
  /** 「JY」などの路線記号 */
  symbol?: string;
  /** 停車順の駅の番号(stations の並び順) */
  stations: number[];
  /** 全体が収まる範囲 [西, 南, 東, 北] */
  bounds: [number, number, number, number];
}

/** 1つの駅。同じ名前で乗り換えられる駅はまとめる */
export interface Station {
  name: string;
  kana: string;
  /** ある場所の県・市・区の id(大きい順) */
  areas: string[];
  at: [number, number];
  /** 通っている路線の id */
  lines: string[];
  /** 構内図の名前(public/indoor/<名前>.json)。ある駅だけ */
  indoor?: string;
}

/** 都道府県・市(東京23区・町・村を含む)・政令市の区。形は public/areas/<id>.json */
export interface Area {
  id: string;
  name: string;
  kind: "pref" | "city" | "ward";
  /** 属する県、市の id。都道府県は空 */
  parents: string[];
  /** いちばん大きなかたまりの範囲。離島まで入れると引きすぎるので、移動先にはこちらを使う */
  main: [number, number, number, number];
  /** 離島もふくむ範囲 */
  box: [number, number, number, number];
}

/** 駅の構内図。scripts/build-indoor.ts が作る */
export interface Indoor {
  /** 最初に見せる範囲。start の階の改札とホームが収まる所 [西, 南, 東, 北] */
  view: [number, number, number, number];
  /** 最初に見せる階 */
  start: number;
  /** 元データの日付 */
  date: string;
  /** 上の階から順に */
  floors: { level: number; label: string; data: GeoJSON.FeatureCollection }[];
}

/** 高速道路(自動車専用道路をふくむ)か国道の1本。scripts/build-roads.ts が作る */
export interface Road {
  id: string;
  kind: "expressway" | "national";
  name: string;
  /** 読み・略称・区間の名前。検索に使う */
  words: string[];
  /** 「E1」「C2」、国道は番号。番号のない高速道路は空 */
  symbols: string[];
  bounds: [number, number, number, number];
  /** 国道の起点と終点(元データにあるものだけ) */
  from?: string;
  to?: string;
}
export interface Roads {
  /** 元データの日付 */
  date: string;
  roads: Road[];
  /** あるタイルの番号。ない場所には取りに行かない */
  tiles: Record<Road["kind"], string[]>;
}
