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
  /** 都道府県名 */
  pref: string;
  at: [number, number];
  /** 通っている路線の id */
  lines: string[];
}

/** 都道府県・市(東京23区・町・村を含む)・政令市の区。形は public/areas/<id>.json */
export interface Area {
  id: string;
  name: string;
  kind: "pref" | "city" | "ward";
  /** 属する県や市の名前。都道府県は空 */
  within: string;
  /** いちばん大きなかたまりの範囲。離島まで入れると引きすぎるので、移動先にはこちらを使う */
  main: [number, number, number, number];
  /** 離島もふくむ範囲 */
  box: [number, number, number, number];
}
