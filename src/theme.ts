/** 地図の色。画面の部品の色は style.css にある */
export const theme = {
  sea: "#cfe2ea",
  land: "#e1e3da",
  /** 都道府県の境 */
  pref: "#ffffff",
  /** 市区町村の境 */
  muni: "#c3c7bd",
  /** 都道府県・市区町村の名前。駅名より目立たせない */
  place: "#9ea598",
  /** 選んだ県・市・区。路線の色と紛れないよう、色味のない明るい面と濃いふちにする */
  area: "#fffdf2",
  text: "#2b3440",
  halo: "rgba(255,255,255,0.92)",
};
/** 丸ゴシック体(style.css の @font-face)。入っていない字と読み込みに失敗したときだけ、端末の書体で描く */
export const mapFonts = ["Zen Maru Gothic", "Hiragino Maru Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", "Meiryo"];
