/**
 * 対戦のルールエンジン。
 * 決定が必要な場面では agents[p].decide() に「質問(Decision)」を渡して答えを待つ。
 * 人間は画面で、CPUは ai.ts で答える。
 */
import { SUMMON_POOL } from "./pool";
import type { Card } from "../types";
import type { Genre, LessonFlip } from "./schema";
import type { Ability, ActivatedCost, Amount, Applause, Cond, Effect, Filter, StaticSpec, TargetSpec, TriggerEvent, SpellMode } from "./schema";
import { cardColors, manaValue, parseCost, type Color } from "../lib/mana";
import { findPayment, type ManaUnit } from "./payment";

export type PlayerId = 0 | 1;
export type Zone = "library" | "hand" | "mana" | "battlefield" | "graveyard" | "exile" | "stack" | "extra" | "under" | "limbo";
export type Step = "setup" | "untap" | "upkeep" | "draw" | "main1" | "beginCombat" | "attack" | "block" | "damage" | "main2" | "end" | "cleanup";

export const STEP_NAMES: Record<Step, string> = {
  setup: "準備",
  untap: "アンタップ",
  upkeep: "アップキープ",
  draw: "ドロー",
  main1: "メイン1",
  beginCombat: "戦闘開始",
  attack: "攻撃",
  block: "ブロック",
  damage: "戦闘ダメージ",
  main2: "メイン2",
  end: "終了",
  cleanup: "クリンナップ",
};

type Mod = { p: number; t: number; kw: string[] };

export type Obj = {
  uid: number;
  /** 下に重なっているカード(開拓進化。上から順ではなく、重ねた順) */
  under?: Obj[];
  /** このターン番号の終了時まで戦場を離れない(第11.5弾の「留まる」)。終わるとマナゾーンへ */
  anchorUntil?: number;
  /** マナゾーンで裏向き(名前・色・能力を持たない欠色のカードとして扱う) */
  faceDown?: boolean;
  /** 生成されたカード(チャージできず、手札・スタック・戦場以外に移ると消える) */
  generated?: boolean;
  /** 手札にあるあいだ、唱えるためのコストが少なくなる(《逆鱗》) */
  handDiscount?: number;
  /** 手札にあるあいだ瞬速を持つ(《逆鱗》) */
  handFlash?: boolean;
  /** 残量(《流れる水》の水量)。0になると墓地に置かれる */
  charges?: number;
  card: Card;
  owner: PlayerId;
  controller: PlayerId;
  zone: Zone;
  tapped: boolean;
  /** 召喚酔い */
  sick: boolean;
  damage: number;
  /** +1/+1カウンター */
  counters: number;
  deathtouched: boolean;
  /** ターン終了時までの修整 */
  temp: Mod[];
  /** 戦場にいる間ずっと続く修整 */
  perm: Mod[];
  /** 次のアンタップ・ステップにアンタップしない */
  freeze: boolean;
  /** オーラがつけられているクリーチャー */
  attachedTo: number | null;
  burned: boolean;
  /** 燃焼した枚数(烈燃) */
  burnCount: number;
  kicked: boolean;
  /** 疾駆で出た(終了ステップに手札に戻る) */
  dashed: boolean;
  x: number;
  token: boolean;
  /** トークンの色 */
  tokenColors?: Color[];
  /** このターンに攻撃した */
  attackedThisTurn?: boolean;
  /** 純色払いで支払った色 */
  paidColor?: Color;
  /** ターン終了時に墓地に置かれる、マナゾーンに生成されたカード(マナゾーンを離れると消える) */
  fleeting?: boolean;
  /** 武装進化で合体している発明品(付け替えられない。合体先が離れると一緒に秘蔵庫に戻る) */
  merged?: boolean;
  /** 両面カード:裏面で出ているとき、元の(表面の)カード(第14弾) */
  front?: Card;
  /** 開顕で出た */
  viaKaiken?: boolean;
  /** マナゾーン:このカードの上に重なった狐火の uid(マナを出せず、能力も働かない) */
  coveredBy?: number;
  /** マナゾーン:この狐火が重なっているカードの uid(その紋章を得る) */
  covers?: number;
  /** 稲荷の紋章を持つ狐火 */
  inari?: boolean;
  /** マナゾーンから墓地に置かれたターン番号(百鬼夜行) */
  fromManaTurn?: number;
  /** 百鬼夜行を持つ(墓地にあるあいだ) */
  yakou?: boolean;
  /** 第16a弾:ステラが出したときの数、刺客の蓄積、刺客を与えられた、手札にあるあいだの強化、星座の合計 */
  stellaX?: number;
  /** 唱えて戦場に出た(コピーやトークン、踏み倒しは含まない) */
  summoned?: boolean;
  assassin?: number;
  grantedAssassin?: boolean;
  handBuff?: { p: number; kw: string[] };
  starSum?: number;
  /** 資源トークンの山の数(1つなら undefined) */
  pile?: number;
  /** 第15弾:練習生とアイドルの担当(ダンス・ボーカル・ビジュアル) */
  genre?: Genre;
  /** アイドルになった(レッスンが裏返った) */
  isIdol?: boolean;
  /** 下に重なったアイドルの面(能力が加わる) */
  idolStack?: Card[];
  /** 出来事の通し番号:決闘に勝った、プレイヤーに戦闘ダメージを与えた、レッスンをつけた */
  wonDuelSeq?: number;
  hitPlayerSeq?: number;
  lessonSeq?: number;
  /** 百鬼顕現で出た:このターン番号より後の、対戦相手のターンの終了時に墓地に置かれる */
  hyakkiDoomAfter?: number;
  /** 罠を裏向きで仕掛けた(裏向きに戻した)ターン番号。次のターンから発動できる(第13弾) */
  setTurn?: number;
  /** 任務カウンター(第13弾) */
  quest?: number;
  /** 不死の王墓などで裏向きに戻したターン番号(そのターンはもう発動できない) */
  rearmedTurn?: number;
  /** 第16b弾:時間カウンター(消失)、黒の咎人 モルガナがこのターンに与えたもの */
  timeCounters?: number;
  morganaUsed?: { turn: number; modes: string[] };
  /** 第17弾:麻痺カウンター、鐘カウンター、死亡直前のパワー、唱えるときに追放した数(パピリオニッサ)、
   *  解決後にライブラリーの一番下へ置く呪文、対戦相手のターンに唱えたターン番号(ナイトウィッチ) */
  stun?: number;
  bells?: number;
  lastPower?: number;
  papiN?: number;
  papiBottom?: boolean;
  nightTurn?: number;
  /** 第17弾の追加:濡れている期限のターン(燈海竜)、氷像になっている(彫氷竜)、得た色(白鎖竜)、孵化カウンター(ドラゴンのタマゴ)、
   *  インスタントのタイミングで唱えた(焦土竜)、唱えるために払った{U}の数(燈海竜)、偽りの美、追放領域から唱えられる(おわりのはじまり)、
   *  最後にダメージを与えたもの(白鎖竜が破壊したか)、回復の誘発を待っている */
  wetUntil?: number;
  statue?: boolean;
  gainedColors?: Color[];
  hatch?: number;
  instantCast?: boolean;
  paidBlue?: number;
  beauty?: boolean;
  exileCast?: { cut: number };
  lastHitBy?: number;
  healPending?: boolean;
};

export type Player = {
  id: PlayerId;
  name: string;
  life: number;
  library: Obj[];
  hand: Obj[];
  mana: Obj[];
  battlefield: Obj[];
  graveyard: Obj[];
  exile: Obj[];
  /** 秘蔵庫(リリース召喚で出すクリーチャー) */
  extra: Obj[];
  chargesUsed: number;
  extraChargesThisTurn: number;
  /** 浮いているマナ(W/U/B/R/G/C) */
  pool: string[];
  drewFromEmpty: boolean;
  /** 孤高:デッキに同名カードが2枚以上入っていない */
  highlander: boolean;
  /** このターンに捨てたカードと、戦場を離れたクリーチャーの数(陰謀) */
  lostThisTurn: number;
  /** このターンに一度に攻撃したクリーチャーの最大数(強襲) */
  attackersThisTurn: number;
  /** このターンに唱えたインスタントとソーサリーの数(連唱) */
  spellsThisTurn: number;
  /** このターンにリリース召喚を行った */
  releasedThisTurn: boolean;
  /** 喝采(第9.5弾)。デッキに関係するカードがあるカテゴリーだけが溜まる(加護の枠を使う) */
  applause: Partial<Record<Applause, number>>;
  /** このターンに行動で溜めた喝采(上限の判定用) */
  applauseThisTurn: Partial<Record<Applause, number>>;
  /** このゲーム中に得た喝采の累計(消費しても減らない) */
  applauseTotal: Partial<Record<Applause, number>>;
  /** このターンにエントラータしたカード */
  enteredThisTurn: Set<number>;
  /** 加護(第9.5弾)。喝采と同じ加護の枠を使う */
  blessings: string[];
  /** 喝采(ファラオの呪い)が得た能力(第13弾。シャドウバースの信仰のように、呪いそのものが能力を得る。加護の枠は使わない) */
  applauseGains: string[];
  pioneeredThisTurn: boolean;
  /** このゲームで開拓進化をしたか */
  pioneeredGame: boolean;
  /** このターンに引いた枚数(2枚目を引いたときの誘発用) */
  drawsThisTurn: number;
  assembledThisTurn: boolean;
  evolvedThisTurn: boolean;
  /** このゲームで自分の戦場に出た好漢の名前(集結・招集) */
  heroes: Set<string>;
  /** ゲーム開始時のデッキ(メインと秘蔵庫)のカードID(招集はデッキにない好漢を優先する) */
  deckIds: Set<string>;
  /** 残っている追加ターン */
  extraTurns: number;
  /** このプレイヤーのターンの数(追加ターンも数える) */
  turnCount: number;
  /** 睚眦の追加ターンをこのゲームで使った */
  yaziUsed: boolean;
  /** このゲームで達成した任務の数(第13弾) */
  questsDone: number;
  /** このターンに仕掛けた罠の数(加護《迷宮の回廊》) */
  trapsSetThisTurn: number;
  /** 第16a弾:信仰(名前ごと)、牢獄(使えないタイプ)、アナライザー */
  faith?: Record<string, number>;
  prison?: { type: string; until: number };
  analyzer?: boolean;
  /** 第15弾:出来事の通し番号(黄金を生成した、打ち消すか手札に戻した、引いた、ライフを得た) */
  goldSeq?: number;
  goldTurn?: number;
  cbSeq?: number;
  drawSeq?: number;
  gainSeq?: number;
  lifeGainedThisTurn?: number;
  /** 金剛羅刹の追加ターンを使った(第14弾) */
  rasetsuUsed?: boolean;
  /** ミナモの加護の残りカウントと、出す《銀白の巫女 ミナモ》 */
  minamoCount?: number;
  minamoCard?: Card;
  /** 第16b弾:虚無の歓待の残りカウントと、《虚無の託宣》で得た+1/+1カウンターの数。ネルのゲーム開始時の能力を使った */
  hospitality?: number;
  hospitalityBuff?: number;
  nellStarted?: boolean;
  /** 次に唱えるネルのコストの軽減 */
  nellNext?: number;
  /** 第17弾:自分のカードによって死亡した自分のカードの数、取り除かれたカウンターの数(目覚まし時計)、
   *  次の自分のターンに手札から唱えるコストが{2}多くなる(セミソムヌス)、このターンに唱えた呪文の数 */
  ownKills?: number;
  removedCounters?: number;
  taxNext?: boolean;
  taxActive?: boolean;
  castThisTurn?: number;
  /** 第17弾の追加:淵の呼び声を持つ(呑淵竜)、このターンに唱えた赤の呪文の数(ドラゴンのタマゴ) */
  abyssCall?: boolean;
  redCastThisTurn?: number;
};

export type TargetRef =
  | { kind: "obj"; uid: number; zone: Zone }
  | { kind: "player"; id: PlayerId }
  | { kind: "stack"; id: number };

export type StackItem = {
  id: number;
  kind: "spell" | "trigger" | "activated";
  obj: Obj;
  controller: PlayerId;
  ability: Ability | null;
  targets: TargetRef[];
  burned: boolean;
  burnCount: number;
  kicked: boolean;
  dashed: boolean;
  /** 再演で墓地から唱えた(解決後に追放される) */
  flashback: boolean;
  x: number;
  /** そのプレイヤーがこのターンに最初に唱えた呪文(震律竜 トレモル テラエ) */
  firstCast?: boolean;
};

export type CastFrom = "hand" | "mana" | "graveyard" | "dash" | "extra" | "exile";

export type Action =
  | { type: "pass" }
  | { type: "cast"; uid: number; from: CastFrom }
  | { type: "charge"; uid: number }
  | { type: "activate"; uid: number; index: number }
  | { type: "cycle"; uid: number }
  | { type: "equip"; uid: number }
  /** 百鬼顕現(第14弾) */
  | { type: "hyakki"; uid: number }
  /** 進化(第16a弾):手札のクリーチャーを、場のエンチャントの上に重ねて出す */
  | { type: "evolve"; uid: number; base: number }
  /** 星座:元々1/1を、星の名前のクリーチャーの下に重ねる */
  | { type: "constellate"; uid: number; mat: number }
  /** プロデュース(第15弾):手札を1枚捨てて、秘蔵庫のレッスンを自分のクリーチャーにつけて出す */
  | { type: "produce"; uid: number }
  /** 罠(第13弾):set=手札から仕掛ける、flip=裏向きの罠を発動する(コストなし)、reset=表向きの罠をコストを払って裏向きに仕掛け直す */
  | { type: "trap"; uid: number; mode: "set" | "flip" | "reset" }
  /** 秘蔵庫からリリース召喚する(via: "entrata" ならエントラータ) */
  | { type: "summon"; uid: number; via?: "entrata" | "pioneer" | "assemble" | "evolve" | "curtain" | "dragon"; base?: number };

export type Decision =
  | { kind: "action"; options: Action[] }
  | { kind: "target"; prompt: string; spec: TargetSpec; options: TargetRef[]; source: Obj; effects: Effect[]; index: number }
  | { kind: "yesno"; prompt: string; reason: "may" | "burn" | "kicker" | "lookTop" | "mulligan" | "reclaim" | "blessing" | "learn" | "learnDiscard" | "altCost" | "trap" | "ward"; obj?: Obj; subject?: Obj }
  | { kind: "number"; prompt: string; min: number; max: number; reason?: "x" | "burn"; obj?: Obj }
  | { kind: "chooseCards"; prompt: string; options: number[]; count: number; reason: "discard" | "burn" | "reclaim" | "erode" | "sacrifice" | "bottom" | "tutor" | "sacCost" | "veil" | "pioneerBase" | "heist" | "muster" | "dig" | "shatter" | "tuck" | "rotate" | "dragon" | "dragonBase" | "altTap" | "manaToGrave" | "underToVault" | "underToHand" | "quest" | "setTrap" | "regrow" | "seek" | "foxCover" | "lesson" | "produceDiscard" | "legend" | "pick" }
  /** 攻撃するクリーチャーを1体選ぶ(答えは [uid]。空なら戦闘を終える) */
  | { kind: "attackers"; options: number[] }
  /** 攻撃先を選ぶ(答えは相手のクリーチャーの uid か、プレイヤーなら -1。player が false なら直接攻撃できない) */
  | { kind: "attackTarget"; attacker: number; options: number[]; player: boolean }
  /** モード呪文:選択肢から1つ選ぶ(答えは番号) */
  | { kind: "mode"; prompt: string; options: string[]; source: Obj; modes: SpellMode[]; subject?: Obj }
  /** 純色払いで支払う色を選ぶ */
  | { kind: "color"; prompt: string; options: Color[]; source: Obj }
  /** リリースするカードを選ぶ:values の合計が min 以上になるように選ぶ */
  | { kind: "chooseSum"; prompt: string; options: number[]; values: number[]; min: number; target: Obj; minCount?: number; confirm?: string }
  | { kind: "blockers"; attackers: number[]; blockers: number[] }
  /** マナの支払い:どのマナ源を使うか選ぶ(答えは tapGroup の配列)。suggested はおまかせの払い方 */
  | { kind: "payMana"; prompt: string; cost: string; x: number; units: ManaUnit[]; sources: ManaSource[]; suggested: string[] };

/** 支払いに使えるマナ源(画面の表示用) */
export type ManaSource = { group: string; label: string; colors: string[]; uid?: number };

export type BlockAnswer = Record<number, number[]>;

export interface Agent {
  decide(g: Game, p: PlayerId, d: Decision): Promise<unknown>;
}

export type LogEntry = { id: number; turn: number; player: PlayerId | null; text: string };

export class GameOver extends Error {
  constructor(public winner: PlayerId | null) {
    super("game over");
  }
}

// ---------------------------------------------------------------- 乱数
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- カードの性質
export const isCreatureCard = (c: Card) => c.type.includes("クリーチャー");
export const isInstantCard = (c: Card) => c.type === "インスタント";
export const isSorceryCard = (c: Card) => c.type === "ソーサリー";
export const isPermanentCard = (c: Card) => !isInstantCard(c) && !isSorceryCard(c);
export const abilitiesOf = (c: Card): Ability[] => c.abilities ?? [];
export const hasPrintedKw = (c: Card, kw: string) => abilitiesOf(c).some((a) => a.a === "kw" && a.kw === kw);
export const spellAbility = (c: Card) => abilitiesOf(c).find((a) => a.a === "spell") as Extract<Ability, { a: "spell" }> | undefined;
export const burnAbility = (c: Card) => abilitiesOf(c).find((a) => a.a === "burn") as Extract<Ability, { a: "burn" }> | undefined;
export const releaseAbility = (c: Card) => abilitiesOf(c).find((a) => a.a === "release") as Extract<Ability, { a: "release" }> | undefined;
export const isAura = (c: Card) => abilitiesOf(c).some((a) => a.a === "enchant");
export const isEquipment = (c: Card) => abilitiesOf(c).some((a) => a.a === "equip");
/** 秘蔵庫のカード(リリース召喚を持つ) */
/** 好漢(第12弾。天罡星か地煞星) */
export const isHero = (c: Card) => /(^|・)(天罡星|地煞星)($|・)/.test(c.subtype ?? "");
export const dragonOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "dragon") as Extract<Ability, { a: "dragon" }> | undefined;
/** 龍生九子の名前(睚眦の「9種がそろう」) */
export const NINE_SONS = ["贔屓", "螭吻", "蒲牢", "狴犴", "饕餮", "覇下", "睚眦", "狻猊", "椒図"];
export const isExtraCard = (c: Card) =>
  abilitiesOf(c).some((a) => a.a === "dragon" || a.a === "releaseSummon" || a.a === "entrata" || a.a === "pioneer" || a.a === "assemble" || a.a === "evolveOnly" || a.a === "gem" || a.a === "curtainCall" || a.a === "vaultCast" || a.a === "lesson" || a.a === "idolLesson" || a.a === "galvasCore");
export const curtainOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "curtainCall") as Extract<Ability, { a: "curtainCall" }> | undefined;
export const pioneerOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "pioneer") as Extract<Ability, { a: "pioneer" }> | undefined;
export const assembleOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "assemble") as Extract<Ability, { a: "assemble" }> | undefined;
const COLOR_JA: Record<string, string> = { W: "白", U: "青", B: "黒", R: "赤", G: "緑" };
/** 混成のマナ記号(例 {U/R})を、その色で支払う形に置き換える */
export function withPaid(cost: string, color: Color): string {
  return cost.replace(/\{([WUBRG])\/([WUBRG])\}/, (m, a, b) => (a === color || b === color ? `{${color}}` : m));
}
/** 加護《黄金郷への道》:開拓進化で、戦場とマナゾーンの代わりにライブラリーの上から墓地に置いてよい */
export const BLESSING_ELDORADO = "黄金郷への道";
const BLESSING_ELDORADO_NAME = BLESSING_ELDORADO;
export const entrataOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "entrata") as Extract<Ability, { a: "entrata" }> | undefined;
/** 喝采の枠は加護の枠(5つ)を使う */
export const BLESSING_SLOTS = 5;
/** 第14弾 */
export const BLESSING_MINAMO = "ミナモの加護";
/** 第16b弾:喰災の咎人 ネル */
export const BLESSING_HOSPITALITY = "虚無の歓待";
export const hyakkiOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "hyakki") as Extract<Ability, { a: "hyakki" }> | undefined;
export const isLegendary = (c: Card) => c.type.includes("伝説");
export const idolLessonOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "idolLesson") as Extract<Ability, { a: "idolLesson" }> | undefined;
/** プロデュースで捨てられる:指定のタイプか、裏方を持つカード */
export const canProduceDiscard = (c: Card, need: "creature" | "spell" | "perm") => fitsNeed(c, need) || abilitiesOf(c).some((a) => a.a === "backstage");
export const GENRE_JA: Record<Genre, string> = { Da: "ダンス", Vo: "ボーカル", Vi: "ビジュアル" };
const NEED_JA = { creature: "クリーチャー", spell: "インスタントかソーサリー", perm: "エンチャントかアーティファクト" } as const;
export const fitsNeed = (c: Card, need: "creature" | "spell" | "perm") =>
  need === "creature" ? isCreatureCard(c) : need === "spell" ? c.type.includes("インスタント") || c.type.includes("ソーサリー") : c.type.includes("エンチャント") || c.type.includes("アーティファクト");
/** 同じ名前の伝説がすでに戦場にある(戻しても伝説のルールで墓地に置かれる) */
const isLegendaryOnField = (g: Game, p: PlayerId, o: Obj) => g.players[p].battlefield.some((b) => b.card.name === o.card.name);
/** 稲荷の紋章:マナ総量5以上のインスタントのコストが{2}少なくなる */
const INARI: Ability = { a: "static", from: "mana", st: { s: "discount", filter: { type: "インスタント", minMV: 5 }, n: 2 } } as Ability;
/** 罠(第13弾) */
export const trapOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "trap") as Extract<Ability, { a: "trap" }> | undefined;
export const isTrapCard = (c: Card) => !!trapOf(c);
export const questOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "quest") as Extract<Ability, { a: "quest" }> | undefined;
/** ファラオの加護(第13弾) */
export const BLESSING_HEIR = "王の継承";
export const BLESSING_LABYRINTH = "迷宮の回廊";
export const BLESSING_BOOK = "死者の書";
export const BLESSING_TREASURE = "呪われた財宝";
export const BLESSING_TOMB = "不死の王墓";
/** 加護の説明(画面の表示用) */
export const BLESSING_TEXT: Record<string, string> = {
  [BLESSING_ELDORADO_NAME]: "開拓進化をするとき、マナゾーンのカードの代わりに、ライブラリーの上から墓地に置いてもよい。",
  王の継承: "罠を仕掛けるコストは{1}少なくなる。",
  迷宮の回廊: "罠を仕掛けたターンでも発動できる。各ターン最初に罠を仕掛けたとき、カードを1枚引く。",
  死者の書: "あなたのターンの終了時、表向きの罠が3つ以上あるならカードを1枚引く。",
  呪われた財宝: "あなたが罠を発動するたび、対戦相手は1点失い、あなたは1点のライフを得る。",
  ミナモの加護: "あなたが狐火をインスタントとして使うたびにカウントが1減る。0になったら、この加護を破壊し、《銀白の巫女 ミナモ》を1枚生成して速攻を与えて戦場に出す。",
  虚無の歓待: "効果を持たないクリーチャー(トークンを含む)があなたのコントロールで戦場に出るたび、カウントが1減り、あなたはカードを1枚引き、そのクリーチャーは速攻を得る。0になったら、この加護はなくなる。",
  不死の王墓: "(ファラオの呪いが得る能力)罠を発動したあと、ファラオの呪いを2消費すれば、裏向きのままにしてよい(次のターンから、また発動できる)。",
};
/** 行動で溜まる喝采の、1ターンの上限 */
export const APPLAUSE_CAP: Record<Applause, number> = { 狂気: 2, 悲劇: 3, 喜劇: 3, 呪い: 99 };
/** 喝采・呪いの溜まる条件(画面の表示用) */
export const APPLAUSE_RULE: Record<Applause, string> = {
  狂気: "青か赤のインスタントかソーサリーを唱えるたびに+1(行動で溜まるのは1ターンに2まで)。",
  悲劇: "黒か赤のパーマネントを生け贄に捧げるか、黒か赤のトークンでないクリーチャーが死亡するたびに+1(行動で溜まるのは1ターンに3まで)。",
  喜劇: "赤か白のクリーチャー2体以上で攻撃したときに+1、3体以上なら+2(行動で溜まるのは1ターンに3まで)。",
  呪い: "あなたが罠を発動する(裏向きの罠をコストなしで表向きにして使う)たびに+1。表向きの罠の効果をコストを払って使っただけでは増えない。《大ピラミッド》があれば、各ターン最初の発動でさらに+1。",
};
/** 喝采の表示名(呪いは「ファラオの呪い」) */
export const applauseName = (cat: string) => (cat === "呪い" ? "ファラオの呪い" : `喝采【${cat}】`);
/** カードが関係する喝采のカテゴリー */
export const applauseCatsOf = (c: Card): Applause[] => [
  ...new Set([
    ...[...JSON.stringify(c.abilities).matchAll(/"(?:cat|applause)":"(狂気|悲劇|喜劇|呪い)"/g)].map((m) => m[1] as Applause),
    // 罠があるデッキは、ファラオの呪いが溜まる
    ...(abilitiesOf(c).some((a) => a.a === "trap") ? (["呪い"] as Applause[]) : []),
  ]),
];
export const releaseOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "releaseSummon") as Extract<Ability, { a: "releaseSummon" }> | undefined;
export const offeringOf = (c: Card) => abilitiesOf(c).find((a) => a.a === "offering") as Extract<Ability, { a: "offering" }> | undefined;
/** 紋章(マナゾーンで働く能力)か */
/** 彫氷竜:氷像になったクリーチャーが持つ「死亡したとき」 */
const STATUE_DIES: Ability = { a: "trigger", on: "dies", effects: [{ do: "statueShatter" }] };
export const isCrestAbility = (a: Ability) => (a.a === "static" || a.a === "trigger" || a.a === "buried") && a.from === "mana";
export const hasCrest = (c: Card) => abilitiesOf(c).some(isCrestAbility);
/** マナゾーンのカードの色。裏向きなら欠色 */
export const manaColors = (o: Obj): Color[] => (o.faceDown ? [] : o.tokenColors ?? cardColors(o.card.cost));
/** マナゾーンで紋章が働くカードか(裏向きなら働かない) */
export const crestActive = (o: Obj) => !o.faceDown && hasCrest(o.card);
export function abilityOf<K extends Ability["a"]>(c: Card, kind: K): Extract<Ability, { a: K }> | undefined {
  return abilitiesOf(c).find((a) => a.a === kind) as Extract<Ability, { a: K }> | undefined;
}

/** カードが絞り込みに合うか */
export function matchFilter(c: Card, f: Filter | undefined, colors?: Color[]): boolean {
  if (!f) return true;
  if (f.orig11 && !(isCreatureCard(c) && c.power === 1 && c.toughness === 1)) return false;
  if (f.type && !c.type.includes(f.type)) return false;
  if (f.spell && !(isInstantCard(c) || isSorceryCard(c))) return false;
  if (f.sub && !(c.subtype ?? "").split("・").includes(f.sub)) return false;
  if (f.name && !c.name.includes(f.name)) return false;
  if (f.names && !f.names.includes(c.name)) return false;
  const mv = manaValue(c.cost);
  if (f.mv !== undefined && mv !== f.mv) return false;
  if (f.minMV !== undefined && mv < f.minMV) return false;
  if (f.maxMV !== undefined && mv > f.maxMV) return false;
  if (f.maxPower !== undefined && (c.power ?? 99) > f.maxPower) return false;
  if (f.minPower !== undefined && (c.power ?? -1) < f.minPower) return false;
  if (f.minToughness !== undefined && (c.toughness ?? -1) < f.minToughness) return false;
  if (f.color && !(colors ?? cardColors(c.cost)).includes(f.color)) return false;
  return true;
}

/** コストの汎用部分を n 減らす */
export function reduceGeneric(cost: string, n: number): string {
  if (n <= 0) return cost;
  let generic = 0;
  const rest: string[] = [];
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(m[1])) generic += Number(m[1]);
    else rest.push(m[0]);
  }
  const left = Math.max(0, generic - n);
  return (left > 0 ? `{${left}}` : "") + rest.join("");
}

/** コストの汎用部分の数 */
export function genericOf(cost: string): number {
  let generic = 0;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) if (/^\d+$/.test(m[1])) generic += Number(m[1]);
  return generic;
}

/** コストの汎用部分を n 増やす */
export function addGeneric(cost: string, n: number): string {
  let generic = 0;
  const rest: string[] = [];
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(m[1])) generic += Number(m[1]);
    else rest.push(m[0]);
  }
  return `{${generic + n}}` + rest.join("");
}

const AURA_TARGET: TargetSpec = { t: "creature" };


export type GameOptions = {
  decks: [Card[], Card[]];
  names: [string, string];
  agents: [Agent, Agent];
  seed?: number;
  /** 状態が変わるたびに呼ぶ(画面の更新用) */
  onUpdate?: () => void;
  /** 先攻を固定する(テスト用) */
  first?: PlayerId;
  /** このターン数を超えたら引き分け(テスト用) */
  maxTurns?: number;
};

export class Game {
  players: [Player, Player];
  agents: [Agent, Agent];
  stack: StackItem[] = [];
  active: PlayerId = 0;
  turn = 0;
  step: Step = "setup";
  log: LogEntry[] = [];
  winner: PlayerId | null | undefined = undefined;
  /** 戦闘(1体ずつ攻撃する。target は攻撃先のクリーチャー。なければプレイヤー) */
  combat: { attackers: number[]; blocks: BlockAnswer; target?: number } | null = null;
  /** 質問待ちのプレイヤー(画面表示用) */
  waitingFor: PlayerId | null = null;
  private rng: () => number;
  private onUpdate: () => void;
  private pendingTriggers: { obj: Obj; ability: Extract<Ability, { a: "trigger" }>; controller: PlayerId }[] = [];
  private stackId = 1;
  private logId = 1;
  private firstPlayer: PlayerId;
  private maxTurns: number;
  /** 唱えたり能力を使ったりしたカードのID(テスト用の集計) */
  usedCards = new Set<string>();
  /** カードの通し番号。対戦ごとに1から振る(オンライン対戦で両方の端末の番号を揃えるため) */
  private nextUid = 1;
  private aborted = false;
  /** 招集で見せているカード(どの領域にもない) */
  limbo: Obj[] = [];
  /** このターンに死亡したクリーチャーの数(睚眦) */
  diedThisTurn = 0;

  constructor(opts: GameOptions) {
    this.maxTurns = opts.maxTurns ?? Infinity;
    this.rng = mulberry32(opts.seed ?? Math.floor(Math.random() * 2 ** 31));
    this.onUpdate = opts.onUpdate ?? (() => {});
    this.agents = opts.agents;
    const mk = (id: PlayerId): Player => ({
      id,
      name: opts.names[id],
      life: 20,
      library: opts.decks[id].filter((card) => !isExtraCard(card)).map((card) => this.newObj(card, id, "library")),
      hand: [],
      mana: [],
      battlefield: [],
      graveyard: [],
      exile: [],
      extra: opts.decks[id].filter(isExtraCard).map((card) => this.newObj(card, id, "extra")),
      chargesUsed: 0,
      extraChargesThisTurn: 0,
      pool: [],
      drewFromEmpty: false,
      highlander: (() => {
        const main = opts.decks[id].filter((c) => !isExtraCard(c));
        return new Set(main.map((c) => c.name)).size === main.length;
      })(),
      lostThisTurn: 0,
      attackersThisTurn: 0,
      spellsThisTurn: 0,
      releasedThisTurn: false,
      // 喝采:デッキ(メインか秘蔵庫)に関係するカードがあるカテゴリーだけ、加護の枠を使って0から溜まる
      applause: Object.fromEntries([...new Set(opts.decks[id].flatMap(applauseCatsOf))].slice(0, BLESSING_SLOTS).map((c) => [c, 0])),
      applauseThisTurn: {},
      applauseTotal: {},
      enteredThisTurn: new Set(),
      blessings: [],
      applauseGains: [],
      pioneeredThisTurn: false,
      pioneeredGame: false,
      drawsThisTurn: 0,
      assembledThisTurn: false,
      evolvedThisTurn: false,
      heroes: new Set(),
      deckIds: new Set(opts.decks[id].map((c) => c.id)),
      extraTurns: 0,
      turnCount: 0,
      yaziUsed: false,
      questsDone: 0,
      trapsSetThisTurn: 0,
    });
    this.players = [mk(0), mk(1)];
    this.firstPlayer = opts.first ?? (this.rng() < 0.5 ? 0 : 1);
  }

  // ------------------------------------------------------------ 基本
  private newObj(card: Card, owner: PlayerId, zone: Zone): Obj {
    return {
      uid: this.nextUid++,
      card,
      owner,
      controller: owner,
      zone,
      tapped: false,
      sick: false,
      damage: 0,
      counters: 0,
      deathtouched: false,
      temp: [],
      perm: [],
      freeze: false,
      attachedTo: null,
      burned: false,
      burnCount: 0,
      kicked: false,
      dashed: false,
      x: 0,
      token: false,
    };
  }

  /** 呑淵竜 アビッスス ウォラクス(ライブラリーの一番下に表向きで居続けるカード) */
  isAbyss(o: Obj): boolean {
    return o.zone === "library" && !!abilityOf(o.card, "abyssus");
  }

  /** 夜霧竜 ネブラ ノクティス:夜の霧が出ている(対象にも選ぶこともできない) */
  fogActive(): boolean {
    return this.fogTurn === this.turn;
  }

  /** コストに{U}を含むか(燈海竜 マレ フルゲンスで濡れたものも) */
  costHasU(o: Obj): boolean {
    return cardColors(o.card.cost).includes("U") || (o.wetUntil ?? -1) >= this.turn;
  }

  other(p: PlayerId): PlayerId {
    return p === 0 ? 1 : 0;
  }

  update() {
    this.onUpdate();
  }

  addLog(text: string, player: PlayerId | null = null) {
    this.log.push({ id: this.logId++, turn: this.turn, player, text });
    // 対戦後にログ全体をコピーできるよう、多めに残す
    if (this.log.length > 5000) this.log.splice(0, this.log.length - 5000);
    this.update();
  }

  private shuffle<T>(arr: T[]) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    // 呑淵竜:切り直してもライブラリーの一番下から動かない
    if (this.players?.some((q) => (q.library as unknown) === arr)) this.keepAbyssBottom(arr as unknown as Obj[]);
  }

  private keepAbyssBottom(lib: Obj[]) {
    const ab = lib.filter((o) => abilityOf(o.card, "abyssus"));
    if (!ab.length || ab.every((o, i) => lib[lib.length - ab.length + i] === o)) return;
    for (const o of ab) lib.splice(lib.indexOf(o), 1);
    lib.push(...ab);
  }

  find(uid: number): Obj | undefined {
    for (const p of this.players) {
      for (const z of [p.battlefield, p.hand, p.mana, p.graveyard, p.library, p.exile, p.extra]) {
        const o = z.find((x) => x.uid === uid);
        if (o) return o;
      }
    }
    return this.stack.find((s) => s.obj.uid === uid)?.obj ?? this.limbo.find((x) => x.uid === uid) ?? this.findUnder(uid);
  }

  /** 重なりの下にあるカード */
  private findUnder(uid: number): Obj | undefined {
    for (const p of this.players) for (const o of p.battlefield) for (const u of o.under ?? []) if (u.uid === uid) return u;
    return undefined;
  }

  zoneArray(o: Obj): Obj[] | null {
    const p = this.players[o.zone === "battlefield" ? o.controller : o.owner];
    switch (o.zone) {
      case "battlefield":
        return p.battlefield;
      case "hand":
        return p.hand;
      case "mana":
        return p.mana;
      case "graveyard":
        return p.graveyard;
      case "library":
        return p.library;
      case "exile":
        return p.exile;
      case "extra":
        return p.extra;
      case "limbo":
        return this.limbo;
      default:
        return null;
    }
  }

  /** カードを別の領域に移す。トークンは戦場を離れると消える */
  /** 「留まる」で戦場を離れないか */
  private anchored(o: Obj): boolean {
    return o.zone === "battlefield" && o.anchorUntil !== undefined && this.turn <= o.anchorUntil;
  }

  private move(o: Obj, to: Zone, opts: { top?: boolean; tapped?: boolean; controller?: PlayerId } = {}) {
    // 呑淵竜 アビッスス ウォラクス:カードの効果でライブラリーを離れない(裏返って戦場に出るときだけ動く)
    if (o.zone === "library" && to !== "battlefield" && abilityOf(o.card, "abyssus")) return;
    // 溢精竜 アビッスス フレンス:効果では戦場を離れない(ダメージや-N/-Nで死亡するときだけ)
    if (o.zone === "battlefield" && to !== "battlefield" && abilityOf(o.card, "effectImmune") && !this.dying) {
      this.addLog(`${o.card.name}は戦場を離れなかった`, o.controller);
      return;
    }
    // 第17弾:パピリオニッサで唱えた呪文は、墓地に置かれる代わりにライブラリーの一番下へ(打ち消されても)
    if (o.papiBottom && o.zone === "stack" && to !== "battlefield") {
      o.papiBottom = undefined;
      if (to === "graveyard" || to === "exile") {
        to = "library";
        opts = { ...opts, top: false };
        this.addLog(`${o.card.name}はライブラリーの一番下に置かれた`, o.owner);
      }
    }
    if (to !== "battlefield" && this.anchored(o)) {
      this.addLog(`${o.card.name}は戦場を離れなかった`, o.controller);
      return;
    }
    // 第16b弾:未完成のガルヴァスは戦場を離れない。部位は墓地や追放領域の代わりに本体の下に重なる
    if (to !== "battlefield" && o.zone === "battlefield" && this.galvasIncomplete(o)) {
      this.addLog(`${o.card.name}は戦場を離れなかった`, o.controller);
      return;
    }
    if ((to === "graveyard" || to === "exile") && abilityOf(o.card, "galvasPart")) {
      const body = this.galvasBodyOf(o.owner);
      if (body) {
        this.partUnder(o, body);
        return;
      }
    }
    // 山になった資源トークンは、1つだけ場を離れる(まとめて離れるときを除く)
    if (o.zone === "battlefield" && to !== "battlefield" && (o.pile ?? 1) > 1 && !this.wholePile) {
      o.pile = (o.pile ?? 1) - 1 > 1 ? (o.pile ?? 1) - 1 : undefined;
      const one = this.newObj(o.card, o.controller, "battlefield");
      one.token = o.token;
      one.generated = o.generated;
      one.tokenColors = o.tokenColors;
      this.players[o.controller].battlefield.push(one);
      o = one;
    }
    const fromZone = o.zone;
    // 第14弾:マナゾーンから墓地へ(百鬼夜行)、重なりの解消、両面カードは表に戻る、墓地を離れると百鬼夜行を失う
    if (fromZone === "mana" && to === "graveyard") o.fromManaTurn = this.turn;
    if (fromZone === "mana" && to !== "mana") {
      if (o.covers !== undefined) {
        const u = this.players[o.owner].mana.find((m) => m.uid === o.covers);
        if (u) u.coveredBy = undefined;
        o.covers = undefined;
      }
      if (o.coveredBy !== undefined) {
        const f = this.players[o.owner].mana.find((m) => m.uid === o.coveredBy);
        if (f) f.covers = undefined;
        o.coveredBy = undefined;
      }
    }
    if (fromZone === "graveyard" && to !== "graveyard") o.yakou = false;
    if (fromZone === "battlefield") o.summoned = undefined;
    if (fromZone === "battlefield") o.hyakkiDoomAfter = undefined;
    if (o.front && to !== "battlefield" && to !== "stack") {
      o.card = o.front;
      o.front = undefined;
      o.viaKaiken = false;
    }
    // 下に重なっているカードは、上のカードと一緒に戦場を離れる
    const carried = o.zone === "battlefield" && to !== "battlefield" && o.under?.length ? o.under : [];
    if (carried.length) o.under = [];
    const arr = this.zoneArray(o);
    if (arr) {
      const i = arr.indexOf(o);
      if (i >= 0) arr.splice(i, 1);
    }
    if (o.zone === "stack") this.stack = this.stack.filter((s) => s.obj !== o);
    const wasBattlefield = o.zone === "battlefield";
    // 第16b弾:セラフィナが(自分の効果以外で)戦場を離れたら、追放していたカードを戻す
    if (wasBattlefield && to !== "battlefield" && this.sealed.has(o.uid) && this.selfExiling !== o.uid && this.curCtl !== o.controller) this.pendingReturns.push(o.uid);
    if (carried.length) {
      // 上のカードが秘蔵庫に戻るときは、下のカードは墓地へ(ほかの行き先なら同じ所へ)
      const dest: Zone = to === "extra" || (isExtraCard(o.card) && !abilityOf(o.card, "vaultCast") && to !== "mana" && to !== "stack") ? "graveyard" : to === "stack" ? "graveyard" : to;
      for (const u of carried) this.move(u, dest);
      this.addLog(`下に重なっていた${carried.map((u) => u.card.name).join("、")}も${{ graveyard: "墓地", hand: "手札", mana: "マナゾーン", exile: "追放領域", library: "ライブラリー" }[dest as string] ?? dest}に置かれた`, o.controller);
    }
    // 領域を移ると表向きに戻る
    o.faceDown = false;
    // 手札を離れると、手札にあるあいだの効果は消える(唱えるときはスタックで使い終わる)
    // 手札にあるあいだに与えられた強化は、戦場に出ると残る(第16a弾)
    if (to === "battlefield" && o.handBuff) {
      o.perm.push({ p: o.handBuff.p, t: 0, kw: o.handBuff.kw });
      o.handBuff = undefined;
    } else if (to !== "hand" && to !== "stack") o.handBuff = undefined;
    if (to !== "battlefield" && to !== "hand" && to !== "stack") {
      o.assassin = undefined;
      o.grantedAssassin = undefined;
    }
    if (to !== "hand") {
      o.handDiscount = undefined;
      o.handFlash = undefined;
    }
    // 陰謀:戦場を離れたクリーチャーと、手札から墓地に置かれた(捨てた)カードを数える
    if (wasBattlefield && to !== "battlefield" && isCreatureCard(o.card)) this.noteLost(o.controller);
    if (o.zone === "hand" && to === "graveyard") this.noteLost(o.owner);
    // 手札から墓地に置かれた=捨てた(陶酔・「捨てるたび」)
    const discarded = o.zone === "hand" && to === "graveyard";
    // 領域を移ると新しいオブジェクトとして扱う
    o.tapped = false;
    o.sick = false;
    o.damage = 0;
    o.counters = 0;
    o.stun = undefined;
    o.bells = undefined;
    if (to !== "stack" && to !== "battlefield") {
      o.papiN = undefined;
      o.nightTurn = undefined;
      o.gainedColors = undefined;
      o.instantCast = undefined;
      o.paidBlue = undefined;
    }
    o.wetUntil = undefined;
    o.statue = undefined;
    o.lastHitBy = undefined;
    o.healPending = undefined;
    if (to === "battlefield") o.hatch = undefined;
    o.deathtouched = false;
    o.temp = [];
    o.perm = [];
    o.freeze = false;
    o.attachedTo = null;
    o.merged = false;
    o.attackedThisTurn = false;
    if (wasBattlefield && to !== "battlefield") {
      o.burned = false;
      o.burnCount = 0;
      o.kicked = false;
      o.dashed = false;
      // 装備品は外れる(武装進化で合体している発明品は、一緒に秘蔵庫に戻る)
      const mergedWith: Obj[] = [];
      for (const q of this.players)
        for (const e of q.battlefield)
          if (e.attachedTo === o.uid && isEquipment(e.card)) {
            e.attachedTo = null;
            if (e.merged) mergedWith.push(e);
          }
      for (const e of mergedWith) {
        e.merged = false;
        this.move(e, "extra");
      }
    }
    // 秘蔵庫のカードは、戦場を離れたら(どこへ行く場合も)秘蔵庫に戻る
    // (強盗でマナゾーンに置くこと、マナ解放でスタックに置くことはできる)
    // 秘蔵 ―(第11.5弾)のカードは、秘蔵庫から出たあとは普通のカードと同じく墓地などへ行く
    if (!o.generated && isExtraCard(o.card) && !abilityOf(o.card, "vaultCast") && !abilityOf(o.card, "oneShot") && !abilityOf(o.card, "lesson") && to !== "battlefield" && to !== "extra" && to !== "mana" && to !== "stack") {
      to = "extra";
      o.faceDown = false;
      this.addLog(`${o.card.name}は秘蔵庫に戻った`, o.owner);
      // ウシータ(退場):秘蔵庫に戻るときに誘発する
      if (wasBattlefield)
        for (const ab of abilitiesOf(o.card))
          if (ab.a === "trigger" && ab.on === "uscita") this.pendingTriggers.push({ obj: o, ability: ab, controller: o.owner });
    }
    o.controller = opts.controller ?? o.owner;
    o.zone = to;
    if (o.token && to !== "battlefield") return;
    // 生成されたカードは、手札・スタック・戦場以外に移ると消える(墓地に置かれたときの能力は誘発する)
    if (o.generated && to !== "hand" && to !== "stack" && to !== "battlefield") {
      if (to === "graveyard")
        for (const ab of abilitiesOf(o.card)) if (ab.a === "trigger" && ab.on === "toGraveyard") this.pendingTriggers.push({ obj: o, ability: ab, controller: o.owner });
      return;
    }
    // マナゾーンに生成されたカードは、マナゾーンを離れると消える
    if (o.fleeting) return;
    const p = this.players[to === "battlefield" ? o.controller : o.owner];
    switch (to) {
      case "battlefield":
        p.battlefield.push(o);
        break;
      case "hand":
        p.hand.push(o);
        // 霊龍 ウソラワタリのコピー:手札に加えられたら、対戦相手の戦場に出る(状況起因処理で)
        if (abilityOf(o.card, "usoCopy")) this.pendingUso.push(o);
        break;
      case "mana":
        o.tapped = opts.tapped ?? cardColors(o.card.cost).length >= 2;
        p.mana.push(o);
        break;
      case "graveyard":
        p.graveyard.push(o);
        // 耽読竜 リベル ウォルクリス:インスタントかソーサリーが墓地に置かれるたび+1/+1カウンター
        if (isInstantCard(o.card) || isSorceryCard(o.card))
          for (const q of this.players) for (const b of q.battlefield) if (abilityOf(b.card, "spellToGraveCounter")) b.counters++;
        // 「どこからでも墓地に置かれたとき」
        for (const ab of abilitiesOf(o.card)) if (ab.a === "trigger" && ab.on === "toGraveyard") this.pendingTriggers.push({ obj: o, ability: ab, controller: o.owner });
        if (discarded) {
          // 陶酔:捨てられたこのカード自身
          for (const ab of abilitiesOf(o.card)) if (ab.a === "trigger" && ab.on === "discarded") this.pendingTriggers.push({ obj: o, ability: ab, controller: o.owner });
          // 「あなたがカードを捨てるたび」
          for (const src of this.sources(o.owner))
            for (const ab of this.activeAbilities(src))
              if (ab.a === "trigger" && ab.on === "discard" && matchFilter(o.card, ab.filter)) this.pendingTriggers.push({ obj: src, ability: ab, controller: o.owner });
          // 「対戦相手がカードを捨てるたび」と、手札で軽くなるカード(第16b弾 モルガナ)
          const foe = this.other(o.owner);
          for (const src of this.sources(foe))
            for (const ab of this.activeAbilities(src)) if (ab.a === "trigger" && ab.on === "oppDiscard") this.pendingTriggers.push({ obj: src, ability: ab, controller: foe });
          for (const h of this.players[foe].hand) {
            const dd = abilityOf(h.card, "discardDiscount");
            if (dd) h.handDiscount = (h.handDiscount ?? 0) + (dd.n ?? 1);
          }
        }
        break;
      case "library":
        if (opts.top) p.library.unshift(o);
        else p.library.push(o);
        this.keepAbyssBottom(p.library);
        break;
      case "exile":
        p.exile.push(o);
        break;
      case "extra":
        p.extra.push(o);
        break;
      case "stack":
        break;
    }
  }

  colorsOf(o: Obj): Color[] {
    const base = o.tokenColors ?? o.card.colorIndicator ?? cardColors(o.card.cost);
    // 白鎖竜 クストス カテナ:得た色
    return o.gainedColors?.length ? (["W", "U", "B", "R", "G"] as Color[]).filter((c) => base.includes(c) || o.gainedColors!.includes(c)) : base;
  }

  // ------------------------------------------------------------ 条件・性質
  cond(c: Cond, p: PlayerId, burned = false, kicked = false, obj?: Obj): boolean {
    const pl = this.players[p];
    if (typeof c === "object") {
      if ("under" in c) {
        const n = obj?.under?.length ?? 0;
        return n >= c.under && (c.below === undefined || n < c.below);
      }
      if ("charges" in c) return (obj?.charges ?? 0) >= c.charges;
      if ("armed" in c) return pl.mana.filter((o) => manaColors(o).includes(c.armed)).length >= c.n;
      if ("applause" in c) return (pl.applause[c.applause] ?? 0) >= c.n;
      if ("primary" in c) return this.primaryCount(p, c.primary) >= c.n;
      if ("navy" in c) return this.navyCount(p) >= c.navy || this.navyAlways(p);
      if ("gather" in c) return pl.heroes.size >= c.gather;
      if ("anyName" in c) return pl.battlefield.some((o) => isCreatureCard(o.card) && c.anyName.some((n) => o.card.name.includes(n)));
      if ("oppHand" in c) return this.players[this.other(p)].hand.length >= c.oppHand;
      if ("lineage" in c) return [...pl.battlefield, ...pl.graveyard].some((o) => !(o.zone === "battlefield" && o.faceDown) && c.lineage.includes(o.card.name));
      if ("manaMV" in c) return pl.mana.reduce((s, o) => s + (o.faceDown ? 0 : manaValue(o.card.cost)), 0) >= c.manaMV;
      return pl.battlefield.filter((o) => matchFilter(o.card, c.control, this.colorsOf(o))).length >= c.n;
    }
    switch (c) {
      case "burned":
        return burned;
      case "kicked":
        return kicked;
      case "bloom":
        return pl.mana.length >= 7;
      case "fullBloom":
        return pl.mana.length >= 10;
      case "abyss":
        return pl.graveyard.length >= 12;
      case "oppTurn":
        return this.active !== p;
      case "void":
        return pl.mana.length > 0 && pl.mana.filter((o) => manaColors(o).length === 0).length * 2 >= pl.mana.length;
      case "vacuum":
        return pl.mana.length > 0 && pl.mana.every((o) => manaColors(o).length === 0);
      case "raid":
        return pl.attackersThisTurn >= 2;
      case "chain":
        return pl.spellsThisTurn >= 2;
      case "vaultEmpty":
        return pl.extra.length === 0;
      case "underdog": {
        const o = this.players[this.other(p)];
        return o.life > pl.life || this.creatures(o.id).length > this.creatures(p).length;
      }
      case "hegemonyWei":
        return pl.hand.length > this.players[this.other(p)].hand.length;
      case "hegemonyWu":
        return pl.mana.length > this.players[this.other(p)].mana.length;
      case "hegemonyShu": {
        // 常在能力(全体強化)は数えない:覇業【蜀】で強くなる効果がまたこの判定に入り、無限に回るのを防ぐ
        const raw = (o: Obj) => (o.card.power ?? 0) + o.counters + this.underBonus(o) + [...o.temp, ...o.perm].reduce((s, m) => s + m.p, 0);
        const mine = this.creatures(p).map(raw);
        if (!mine.length) return false;
        const theirs = this.creatures(this.other(p)).map(raw);
        return Math.max(...mine) >= Math.max(0, ...theirs);
      }
      case "pioneeredGame":
        return pl.pioneeredGame;
      case "questDone":
        return pl.questsDone > 0;
      case "kaiken":
        return !!obj?.viaKaiken;
      case "summoned":
        return !!obj?.summoned;
      case "paidW":
        return obj?.paidColor === "W";
      case "paidB":
        return obj?.paidColor === "B";
      case "paidR":
        return obj?.paidColor === "R";
      case "life13":
        return pl.life === 13;
      case "oppNot13":
        return this.players[this.other(p)].life !== 13;
      // ライフが13なら、白でも黒でも両方の効果(ライフの増減は相殺して起きない)
      case "paidWor13":
        return obj?.paidColor === "W" || pl.life === 13;
      case "paidBor13":
        return obj?.paidColor === "B" || pl.life === 13;
      case "paidWnot13":
        return obj?.paidColor === "W" && pl.life !== 13;
      case "paidBnot13":
        return obj?.paidColor === "B" && pl.life !== 13;
      case "groupVoDa":
        return this.hasIdols(p, ["Vo", "Da"]);
      case "groupVoVi":
        return this.hasIdols(p, ["Vo", "Vi"]);
      case "groupDaVi":
        return this.hasIdols(p, ["Da", "Vi"]);
      case "groupAll":
        return this.hasIdols(p, ["Vo", "Da", "Vi"]);
      case "buriedInMana":
        return pl.mana.some((o) => !o.faceDown && abilitiesOf(o.card).some((a) => a.a === "buried"));
      case "pureColor": {
        if (!pl.mana.length) return false;
        const first = manaColors(pl.mana[0]);
        // 欠色だけのマナゾーンも純色(第14弾)
        if (first.length === 0) return pl.mana.every((m) => manaColors(m).length === 0);
        return first.length === 1 && pl.mana.every((m) => { const cs = manaColors(m); return cs.length === 1 && cs[0] === first[0]; });
      }
      case "intrigue":
        return this.players[this.other(p)].lostThisTurn > 0;
      case "fewerMana":
        return pl.mana.length < this.players[this.other(p)].mana.length;
      case "notMoreMana":
        return pl.mana.length <= this.players[this.other(p)].mana.length;
      case "threshold":
        return pl.graveyard.length >= 7;
      case "hellbent":
        return pl.hand.length === 0;
      case "highlander":
        return pl.highlander;
      case "metalcraft":
        return pl.battlefield.filter((o) => o.card.type.includes("アーティファクト")).length >= 3;
      case "ferocious":
        return this.creatures(p).some((o) => this.power(o) >= 4);
    }
  }

  /** 数を数える(自分基準) */
  count(n: Amount, p: PlayerId, x = 0, burnCount = 0): number {
    if (typeof n === "number") return n;
    if (n === "X") return x;
    const pl = this.players[p];
    switch (n.count) {
      case "mana":
        return pl.mana.length;
      case "creatures":
        return this.creatures(p).length;
      case "oppCreatures":
        return this.creatures(this.other(p)).length;
      case "graveyard":
        return pl.graveyard.length;
      case "hand":
        return pl.hand.length;
      case "burned":
        return burnCount;
      case "crests":
        return pl.mana.filter(crestActive).length;
      case "colorlessMana":
        return pl.mana.filter((o) => manaColors(o).length === 0).length;
      case "gold":
        return pl.battlefield.filter((o) => o.card.name === "黄金").reduce((s, o) => s + (o.pile ?? 1), 0);
      case "orig11":
        return this.creatures(p).filter((o) => matchFilter(o.card, { orig11: true })).length;
      case "myGrave":
        return pl.graveyard.length;
      case "analysisGrave":
        return pl.graveyard.filter((o) => o.card.name === "分析対象").length;
      case "facetCount":
        return this.creatures(p).filter((o) => this.isFacet(o)).length;
      case "facetPower":
        return 0;
      case "colorsInMana":
        return new Set(pl.mana.flatMap(manaColors)).size;
      case "perm":
        return pl.battlefield.filter((o) => matchFilter(o.card, n.filter, this.colorsOf(o))).length;
      case "applause":
        return pl.applause[n.cat] ?? 0;
      case "primary":
        return this.primaryCount(p, n.color);
      case "graveyardCreatures":
        return pl.graveyard.filter((o) => isCreatureCard(o.card)).length;
      case "under":
        return 0;
      case "ownKills":
        return pl.ownKills ?? 0;
    }
  }

  /** 水軍:マナゾーンにある青のカードの枚数(多色も数える。裏向きは数えない) */
  navyCount(p: PlayerId): number {
    return this.players[p].mana.filter((o) => manaColors(o).includes("U")).length;
  }

  /** 孫権:覇業【呉】のあいだ、水軍の条件をつねに満たす */
  private navyAlways(p: PlayerId): boolean {
    return this.players[p].battlefield.some((o) => abilityOf(o.card, "navyAlways")) && this.cond("hegemonyWu", p);
  }

  /** 原色:マナゾーンにある、その色の単色カードの枚数(多色・欠色・裏向きは数えない) */
  primaryCount(p: PlayerId, color: Color): number {
    return this.players[p].mana.filter((o) => {
      const cs = manaColors(o);
      return cs.length === 1 && cs[0] === color;
    }).length;
  }

  /** その領域で働いている能力。紋章はマナゾーンでだけ、それ以外は戦場でだけ働く */
  activeAbilities(o: Obj): Ability[] {
    // 彫氷竜:氷像になったクリーチャーは能力を持たない
    if (o.statue && o.zone === "battlefield") return [];
    const inMana = o.zone === "mana";
    // 裏向き(マナゾーンの裏向きのカード、戦場の裏向きの罠)は能力を持たない
    if (o.faceDown) return [];
    if (inMana) {
      // 狐火が重なったカードは働かない。重なった狐火が、その紋章を得る(第14弾)
      if (o.coveredBy !== undefined) return [];
      const own = abilitiesOf(o.card).filter(isCrestAbility);
      const under = o.covers !== undefined ? this.players[o.owner].mana.find((m) => m.uid === o.covers) : undefined;
      return [...own, ...(o.inari ? [INARI] : []), ...(under ? abilitiesOf(under.card).filter(isCrestAbility) : [])];
    }
    let own = abilitiesOf(o.card).filter((a) => !isCrestAbility(a));
    // 下に重ねたカードの陰謀を得る(仮面の刺客 ロザリンド)
    if (o.zone === "battlefield" && abilityOf(o.card, "inheritIntrigue") && o.under?.length)
      own = [...own, ...o.under.flatMap((u) => abilitiesOf(u.card).filter((a) => a.a === "trigger" && a.on === "anyEndStep" && a.if === "intrigue"))];
    // 完成したガルヴァスは、下のアーティファクトの能力を得る(第16b弾)
    if (abilityOf(o.card, "galvasCore")) own = [...own, ...this.galvasGains(o)];
    // 下に重なったアイドルの面の能力も加わる(第15弾)
    if (o.idolStack?.length) return [...own, ...o.idolStack.flatMap((c) => abilitiesOf(c).filter((a) => !isCrestAbility(a) && a.a !== "kw"))];
    return own;
  }

  /** 能力を持ちうるパーマネントとマナゾーンのカード */
  sources(p: PlayerId): Obj[] {
    return [...this.players[p].battlefield, ...this.players[p].mana];
  }

  /** 重なったカード1枚につき+1/+1。龍生九子は「stackBonus」を持つもの(睚眦・饕餮)だけ(ほかは重なりの段階で強くなる) */
  underBonus(o: Obj): number {
    const n = o.under?.length ?? 0;
    if (!n) return 0;
    if (abilityOf(o.card, "flos")) return 0;
    if ((o.card.subtype ?? "").split("・").includes("九子") && !abilityOf(o.card, "stackBonus")) return 0;
    return n;
  }

  private statics(o: Obj): Mod[] {
    const mods: Mod[] = [];
    if (o.zone !== "battlefield") return mods;
    const creature = isCreatureCard(o.card);
    for (const src of this.sources(o.controller)) {
      for (const a of this.activeAbilities(src)) {
        if (a.a !== "static") continue;
        if (a.if && !this.cond(a.if, src.controller, false, false, src)) continue;
        const st = a.st;
        if (st.s === "anthem" && creature && !(st.others && src === o) && matchFilter(o.card, st.filter, this.colorsOf(o)))
          mods.push({ p: st.p, t: st.t, kw: st.kw ?? [] });
        if (st.s === "self" && src === o) mods.push({ p: st.p, t: st.t, kw: st.kw ?? [] });
        if (st.s === "stellaLord" && src !== o && creature && (src.stellaX ?? 0) > 0 && matchFilter(o.card, { orig11: true }))
          mods.push({ p: src.stellaX!, t: src.stellaX!, kw: [] });
        if (st.s === "rivraForm" && src === o && this.players[this.other(o.controller)].life !== 13) {
          const x = this.players[o.controller].faith?.[st.faith] ?? 0;
          mods.push({ p: x - (o.card.power ?? 0), t: 3 - (o.card.toughness ?? 0), kw: ["速攻"] });
        }
        if (st.s === "scale" && src === o) {
          const k = this.count(st.per, o.controller);
          mods.push({ p: st.p * k, t: st.t * k, kw: [] });
        }
      }
    }
    for (const p of this.players) {
      for (const aura of p.battlefield) {
        if (aura.attachedTo !== o.uid) continue;
        for (const a of abilitiesOf(aura.card)) {
          if (a.a === "static" && a.st.s === "auraBuff" && (!a.if || this.cond(a.if, aura.controller)))
            mods.push({ p: a.st.p, t: a.st.t, kw: a.st.kw ?? [] });
        }
      }
    }
    return mods;
  }

  private allMods(o: Obj): Mod[] {
    // 刺客:蓄積した数だけ+1/+0(第16a弾)
    const extra: Mod[] = (o.assassin ?? 0) > 0 && (abilityOf(o.card, "assassin") || o.grantedAssassin) ? [{ p: o.assassin!, t: 0, kw: [] }] : [];
    return [...o.perm, ...o.temp, ...this.statics(o), ...extra];
  }

  power(o: Obj): number {
    return (o.statue && o.zone === "battlefield" ? 0 : o.card.power ?? 0) + o.counters + this.underBonus(o) + this.allMods(o).reduce((s, m) => s + m.p, 0);
  }

  toughness(o: Obj): number {
    return (o.statue && o.zone === "battlefield" ? 6 : o.card.toughness ?? 0) + o.counters + this.underBonus(o) + this.allMods(o).reduce((s, m) => s + m.t, 0);
  }

  keywords(o: Obj): Set<string> {
    const set = new Set<string>();
    const statue = o.statue && o.zone === "battlefield";
    if (!statue) for (const a of abilitiesOf(o.card)) if (a.a === "kw") set.add(a.kw);
    // 白鎖竜 クストス カテナ:持っている色に応じたキーワード
    if (!statue && abilityOf(o.card, "custos"))
      for (const c of this.colorsOf(o)) {
        const k = ({ W: "絆魂", B: "接死", R: "先制攻撃", G: "トランプル" } as Record<string, string>)[c];
        if (k) set.add(k);
      }
    for (const a of this.galvasGains(o)) if (a.a === "kw") set.add(a.kw);
    for (const m of this.allMods(o)) for (const k of m.kw) set.add(k);
    // 防衛か到達を持つクリーチャーは、ブロッカーも持つ
    if (set.has("防衛") || set.has("到達") || set.has("鉄壁")) set.add("ブロッカー");
    // 誘花竜 フロース フラックス:下に1枚以上重なっていれば接死
    if (o.zone === "battlefield" && (o.under?.length ?? 0) >= 1 && abilityOf(o.card, "flos")) set.add("接死");
    return set;
  }

  hasKw(o: Obj, kw: string): boolean {
    return this.keywords(o).has(kw);
  }

  isPacified(o: Obj): boolean {
    for (const p of this.players)
      for (const aura of p.battlefield)
        if (aura.attachedTo === o.uid && abilitiesOf(aura.card).some((a) => a.a === "static" && a.st.s === "pacify")) return true;
    return false;
  }

  creatures(p: PlayerId): Obj[] {
    return this.players[p].battlefield.filter((o) => isCreatureCard(o.card));
  }

  canAttack(o: Obj): boolean {
    return (
      o.zone === "battlefield" &&
      isCreatureCard(o.card) &&
      !o.tapped &&
      (!o.sick || this.hasKw(o, "速攻")) &&
      !this.hasKw(o, "防衛") &&
      !this.isPacified(o)
    );
  }

  canBlock(blocker: Obj, attacker: Obj): boolean {
    if (blocker.tapped || !isCreatureCard(blocker.card) || this.isPacified(blocker) || this.hasKw(blocker, "ブロックできない")) return false;
    // ブロックできるのはブロッカーだけ(デュエマ式)
    if (!this.hasKw(blocker, "ブロッカー")) return false;
    if (this.hasKw(attacker, "飛行") && !this.hasKw(blocker, "飛行") && !this.hasKw(blocker, "到達")) return false;
    if (this.hasKw(attacker, "天翔") && !this.hasKw(blocker, "天翔")) return false;
    // 元のパワーが N 以下のクリーチャーしかブロックできない(第11.5弾。修整は見ない)
    const only = abilityOf(blocker.card, "blockOnly");
    if (only && ((attacker.card.power ?? 0) > only.maxPower || (only.maxToughness !== undefined && (attacker.card.toughness ?? 0) > only.maxToughness))) return false;
    return true;
  }

  chargesAllowed(p: PlayerId): number {
    let n = 1 + this.players[p].extraChargesThisTurn;
    for (const o of this.sources(p))
      for (const a of this.activeAbilities(o)) if (a.a === "static" && a.st.s === "extraCharge" && (!a.if || this.cond(a.if, p))) n += a.st.n;
    return n;
  }

  // ------------------------------------------------------------ 質問
  /** 対戦をやめる(画面を離れたとき) */
  abort() {
    this.aborted = true;
  }

  private async ask<T>(p: PlayerId, d: Decision): Promise<T> {
    if (this.aborted) throw new GameOver(null);
    this.waitingFor = p;
    this.update();
    const ans = (await this.agents[p].decide(this, p, d)) as T;
    if (this.aborted) throw new GameOver(null);
    this.waitingFor = null;
    return ans;
  }

  private async askYesNo(p: PlayerId, prompt: string, reason: Extract<Decision, { kind: "yesno" }>["reason"], obj?: Obj, subject?: Obj) {
    return this.ask<boolean>(p, { kind: "yesno", prompt, reason, obj, ...(subject ? { subject } : {}) });
  }

  private async askCards(p: PlayerId, prompt: string, options: Obj[], count: number, reason: Extract<Decision, { kind: "chooseCards" }>["reason"]) {
    // 選ぶ必要がないときもコピーを返す。元の配列(マナゾーンや手札そのもの)を返すと、
    // 呼び出し側がカードを移しながら回すときに要素が詰まって、1枚おきに飛ばされてしまう
    if (options.length <= count) return [...options];
    const uids = await this.ask<number[]>(p, { kind: "chooseCards", prompt, options: options.map((o) => o.uid), count, reason });
    const picked = options.filter((o) => uids.includes(o.uid)).slice(0, count);
    // 足りない分は先頭から補う(不正な答えへの備え)
    for (const o of options) if (picked.length < count && !picked.includes(o)) picked.push(o);
    return picked;
  }

  // ------------------------------------------------------------ 対象
  describeRef(r: TargetRef): string {
    if (r.kind === "player") return this.players[r.id].name;
    if (r.kind === "stack") return this.stack.find((s) => s.id === r.id)?.obj.card.name ?? "(呪文)";
    return this.find(r.uid)?.card.name ?? "(カード)";
  }

  private targetable(o: Obj, by: PlayerId): boolean {
    if (this.galvasIncomplete(o)) return false;
    // 虚竜 セミソムヌス:それをコントロールしているプレイヤーのカードの対象にならない
    if (o.zone === "battlefield" && o.controller === by && abilityOf(o.card, "semisomnus")) return false;
    return !(o.controller !== by && this.hasKw(o, "呪禁"));
  }

  private matchCreature(o: Obj, spec: Extract<TargetSpec, { t: "creature" }>, by: PlayerId): boolean {
    if (o.zone !== "battlefield" || !isCreatureCard(o.card) || !this.targetable(o, by)) return false;
    if (spec.who === "you" && o.controller !== by) return false;
    if (spec.who === "opp" && o.controller === by) return false;
    if (spec.nonColor && this.colorsOf(o).includes(spec.nonColor)) return false;
    if (spec.tapped && !o.tapped) return false;
    if (spec.minPower !== undefined && this.power(o) < spec.minPower) return false;
    if (spec.maxPower !== undefined && this.power(o) > spec.maxPower) return false;
    if (spec.flying && !this.hasKw(o, "飛行")) return false;
    if (spec.attacking && !this.combat?.attackers.includes(o.uid)) return false;
    if (spec.inCombat && !(this.combat && (this.combat.attackers.includes(o.uid) || Object.values(this.combat.blocks).some((bs) => bs.includes(o.uid))))) return false;
    if (spec.filter && !matchFilter(o.card, spec.filter, this.colorsOf(o))) return false;
    return true;
  }

  targetOptions(spec: TargetSpec, by: PlayerId, exclude?: StackItem): TargetRef[] {
    const out: TargetRef[] = [];
    // 夜霧竜:夜の霧のターンは、パーマネントもプレイヤーも対象にできない(スタックの呪文は対象にできる)
    if (this.fogActive() && spec.t !== "spell") return out;
    const bf = [...this.players[0].battlefield, ...this.players[1].battlefield];
    switch (spec.t) {
      case "creature":
        for (const o of bf) if (this.matchCreature(o, spec, by)) out.push({ kind: "obj", uid: o.uid, zone: o.zone });
        break;
      case "any":
        for (const o of bf) if (this.matchCreature(o, { t: "creature" }, by)) out.push({ kind: "obj", uid: o.uid, zone: o.zone });
        out.push({ kind: "player", id: this.other(by) }, { kind: "player", id: by });
        break;
      case "player":
        out.push({ kind: "player", id: this.other(by) });
        break;
      case "spell":
        for (const s of this.stack) {
          if (s.kind !== "spell" || s === exclude) continue;
          if (spec.noncreature && isCreatureCard(s.obj.card)) continue;
          if (spec.maxMV !== undefined && manaValue(s.obj.card.cost) > spec.maxMV) continue;
          out.push({ kind: "stack", id: s.id });
        }
        break;
      case "permanent":
        for (const o of bf)
          if (
            spec.types.some((t) => o.card.type.includes(t)) &&
            this.targetable(o, by) &&
            !(spec.who === "you" && o.controller !== by) &&
            !(spec.who === "opp" && o.controller === by)
          )
            out.push({ kind: "obj", uid: o.uid, zone: o.zone });
        break;
      case "graveyard":
        for (const o of this.players[by].graveyard)
          if ((!spec.cardType || o.card.type.includes(spec.cardType)) && matchFilter(o.card, spec.filter))
            out.push({ kind: "obj", uid: o.uid, zone: o.zone });
        break;
    }
    return out;
  }

  private stillLegal(r: TargetRef, spec: TargetSpec, by: PlayerId): boolean {
    if (r.kind === "player") return !this.fogActive() && (spec.t === "any" || spec.t === "player");
    if (r.kind === "stack") return this.stack.some((s) => s.id === r.id);
    const o = this.find(r.uid);
    if (!o || o.zone !== r.zone) return false;
    return this.targetOptions(spec, by).some((x) => x.kind === "obj" && x.uid === o.uid);
  }

  /** 対象を選ぶ。選べない対象があれば null */
  private async chooseTargets(p: PlayerId, specs: TargetSpec[], source: Obj, effects: Effect[], exclude?: StackItem): Promise<TargetRef[] | null> {
    const chosen: TargetRef[] = [];
    for (let i = 0; i < specs.length; i++) {
      const options = this.targetOptions(specs[i], p, exclude).filter(
        (o) => !chosen.some((c) => c.kind === o.kind && JSON.stringify(c) === JSON.stringify(o)),
      );
      if (options.length === 0) return null;
      const pick =
        options.length === 1
          ? options[0]
          : await this.ask<TargetRef>(p, { kind: "target", prompt: `${source.card.name}の対象を選んでください`, spec: specs[i], options, source, effects, index: i });
      chosen.push(options.find((o) => JSON.stringify(o) === JSON.stringify(pick)) ?? options[0]);
    }
    return chosen;
  }

  // ------------------------------------------------------------ マナ
  /** only:その色を出せるマナだけを、その色として使う(純色払い) */
  private manaUnits(p: PlayerId, exclude?: Obj, only?: Color): ManaUnit[] {
    const all = this.allManaUnits(p, exclude);
    return only ? all.filter((u) => u.options.includes(only)).map((u) => ({ ...u, options: [only] })) : all;
  }

  private allManaUnits(p: PlayerId, exclude?: Obj): ManaUnit[] {
    const pl = this.players[p];
    const units: ManaUnit[] = [];
    pl.pool.forEach((m, i) => units.push({ tapGroup: `pool${i}`, options: [m], priority: 0 }));
    for (const o of pl.mana) {
      if (o.tapped || o === exclude) continue;
      // 狐火が重なったカードと、稲荷の紋章を持つ狐火は、マナを出せない
      if (o.coveredBy !== undefined || o.inari) continue;
      const cs = manaColors(o);
      units.push({ tapGroup: `m${o.uid}`, options: cs.length ? cs : ["C"], priority: 1 });
    }
    for (const o of pl.battlefield) {
      if (o.tapped || o === exclude) continue;
      if (isCreatureCard(o.card) && o.sick) continue;
      for (const a of abilitiesOf(o.card)) {
        if (a.a !== "mana") continue;
        // 生け贄に捧げて出すマナ(《黄金》)は最後に使う
        if (a.sacSelf) {
          // 山になった《黄金》は、その数だけ使える
          for (let k = 0; k < (o.pile ?? 1); k++)
            units.push({ tapGroup: `s${o.uid}${k ? `.${k}` : ""}`, options: a.produce[0] === "any" ? ["W", "U", "B", "R", "G"] : a.produce.map((s) => s.replace(/[{}]/g, "")), priority: 3 });
          continue;
        }
        if (a.produce[0] === "any") units.push({ tapGroup: `b${o.uid}`, options: ["W", "U", "B", "R", "G"], priority: 2 });
        else if (a.produce.length > 1) {
          // 「{G}か{U}」
          units.push({ tapGroup: `b${o.uid}`, options: a.produce.map((s) => s.replace(/[{}]/g, "")), priority: 2 });
        } else {
          // 「{C}{C}」のように一度に複数出す
          for (const m of parseCost(a.produce[0])) {
            const sym = m.kind === "color" ? m.c : "C";
            units.push({ tapGroup: `b${o.uid}`, options: [sym], priority: 2 });
          }
        }
      }
    }
    return units;
  }

  canPay(p: PlayerId, cost: string, x = 0, exclude?: Obj, only?: Color): boolean {
    return !!findPayment(cost, x, this.manaUnits(p, exclude, only));
  }

  maxX(p: PlayerId, cost: string, exclude?: Obj): number {
    let x = 0;
    while (x < 30 && this.canPay(p, cost, x + 1, exclude)) x++;
    return x;
  }

  /** 純色払いで払える色 */
  pureColors(p: PlayerId, cost: string, x = 0, exclude?: Obj): Color[] {
    return (["W", "U", "B", "R", "G"] as Color[]).filter((c) => this.canPay(p, cost, x, exclude, c));
  }

  /** マナ源の表示名 */
  private manaSourceOf(p: PlayerId, group: string, colors: string[]): ManaSource {
    const pl = this.players[p];
    if (group.startsWith("pool")) return { group, label: "浮いているマナ", colors };
    const uid = parseInt(group.slice(1));
    const o = group.startsWith("m") ? pl.mana.find((m) => m.uid === uid) : pl.battlefield.find((m) => m.uid === uid);
    const name = o ? (o.faceDown && o.zone === "mana" ? `裏:${o.card.name}` : o.card.name) : "?";
    return { group, label: group.startsWith("s") ? `${name}(生け贄に捧げる)` : group.startsWith("b") ? `${name}(タップ)` : name, colors, uid };
  }

  /** マナを払う。選べる余地があれば、どのマナ源を使うかプレイヤーに聞く(CPU・おまかせはいつもの払い方) */
  private async pay(p: PlayerId, cost: string, x: number, exclude?: Obj, only?: Color, prefer?: (o: Obj) => boolean): Promise<boolean> {
    let units = this.manaUnits(p, exclude, only);
    // 先に使いたいマナ源(百鬼顕現:百鬼夜行で戻る百鬼をマナから墓地に落とす)
    if (prefer) {
      const pref = (u: (typeof units)[number]) => {
        const o = u.tapGroup.startsWith("m") ? this.players[p].mana.find((m) => m.uid === Number(u.tapGroup.slice(1))) : undefined;
        return o && prefer(o) ? 0 : 1;
      };
      units = units.map((u) => (pref(u) === 0 ? { ...u, priority: u.priority - 100 } : u));
    }
    let pay = findPayment(cost, x, units);
    if (!pay) return false;
    const groups = [...new Set(units.map((u) => u.tapGroup))];
    if (groups.length > pay.usedGroups.size) {
      const sources = groups.map((gr) => this.manaSourceOf(p, gr, [...new Set(units.filter((u) => u.tapGroup === gr).flatMap((u) => u.options))]));
      const ans = await this.ask<string[]>(p, { kind: "payMana", prompt: `${cost}${x ? `(X=${x})` : ""}を払うマナを選んでください`, cost, x, units, sources, suggested: [...pay.usedGroups] });
      const chosen = new Set(Array.isArray(ans) ? ans : []);
      // 選んだマナ源だけで払えるなら、その払い方にする(払えなければおまかせ)
      const idx = units.map((_, i) => i).filter((i) => chosen.has(units[i].tapGroup));
      const sub = findPayment(cost, x, idx.map((i) => units[i]));
      if (sub) pay = { usedGroups: sub.usedGroups, usedUnits: new Set([...sub.usedUnits].map((k) => idx[k])) };
    }
    this.applyPayment(p, units, pay);
    return true;
  }

  private applyPayment(p: PlayerId, units: ManaUnit[], pay: { usedGroups: Set<string>; usedUnits: Set<number> }) {
    const pl = this.players[p];
    const leftovers: string[] = [];
    // 使った浮きマナを消す
    const poolUsed = [...pay.usedUnits].filter((i) => units[i].tapGroup.startsWith("pool")).map((i) => Number(units[i].tapGroup.slice(4)));
    pl.pool = pl.pool.filter((_, i) => !poolUsed.includes(i));
    for (const g of pay.usedGroups) {
      if (g.startsWith("m")) {
        const o = pl.mana.find((m) => m.uid === Number(g.slice(1)));
        if (o) {
          this.lastPaidMana.push(o);
          o.tapped = true;
          this.queueTriggers("tapped", [o]);
        }
      } else if (g.startsWith("s")) {
        const o = pl.battlefield.find((m) => m.uid === parseInt(g.slice(1)));
        if (o) this.sacrifice(o, p);
      } else if (g.startsWith("b")) {
        const o = pl.battlefield.find((m) => m.uid === Number(g.slice(1)));
        if (o) o.tapped = true;
        // 一度に複数出す能力の余りは浮かせる
        units.forEach((u, i) => {
          if (u.tapGroup === g && !pay.usedUnits.has(i)) leftovers.push(u.options[0]);
        });
      }
    }
    pl.pool.push(...leftovers);
  }

  private emptyPools() {
    for (const p of this.players) p.pool = [];
  }

  // ------------------------------------------------------------ 行動の候補
  private isMain() {
    return this.step === "main1" || this.step === "main2";
  }

  private sorcerySpeed(p: PlayerId) {
    return p === this.active && this.isMain() && this.stack.length === 0;
  }

  /** 実際に払うコスト(共鳴・コスト軽減・零式を反映) */
  effectiveCost(p: PlayerId, o: Obj, from: CastFrom): string | null {
    const c = o.card;
    let cost = c.cost;
    // 偉大なる無垢の蓮華:対戦相手の呪文が解決した直後の、代わりのコスト
    if (this.lotusAltUid === o.uid) return this.lotusAltCost();
    if (from === "mana") {
      if (o.faceDown) return null;
      const rel = releaseAbility(c);
      if (!rel) return null;
      cost = rel.cost;
    } else if (from === "graveyard") {
      const fb = abilityOf(c, "flashback");
      if (!fb || (fb.if && !this.cond(fb.if, p))) return null;
      cost = fb.cost;
    } else if (from === "extra") {
      // 大喝采(喝采の累計)を満たすと、座長を秘蔵庫からコストを少なくして唱えられる
      if (o.zone !== "extra") return null;
      // 秘蔵 ―:秘蔵庫からそのまま唱えられる(第11.5弾)
      if (abilityOf(c, "vaultCast")) {
        /* コストはそのまま */
      } else {
        const cc = curtainOf(c);
        if (!cc || !this.ovationMet(p, c)) return null;
        cost = reduceGeneric(cost, cc.cut ?? 0);
      }
    } else if (from === "dash") {
      const d = abilityOf(c, "dash");
      if (!d) return null;
      cost = d.cost;
    } else if (from === "exile") {
      // おわりのはじまり:追放領域から唱えられる(コストが少なくなることがある)
      if (!o.exileCast || o.zone !== "exile") return null;
      cost = reduceGeneric(cost, o.exileCast.cut);
    } else {
      const free = abilityOf(c, "free");
      if (free && this.cond(free.if, p)) return "";
    }
    // 信仰が溜まると、コストが変わる(均衡の裁定者 リーヴラ)
    const fc = abilityOf(c, "faithCost");
    if (fc && (this.players[p].faith?.[fc.faith] ?? 0) >= fc.n) cost = fc.cost;
    // {X}は対戦相手の手札の枚数(白の咎人 モルガナ)
    if (abilityOf(c, "oppHandX")) {
      const n = this.players[this.other(p)].hand.length;
      cost = cost.replace("{X}", n > 0 ? `{${n}}` : "");
    }
    // おわりのはじまり:Xはマナゾーンのカードの枚数から1を引いた数
    if (abilityOf(c, "endBeginX")) {
      const n = Math.max(0, this.players[p].mana.length - 1);
      cost = cost.replace("{X}", n > 0 ? `{${n}}` : "");
    }
    let discount = from === "hand" ? (o.handDiscount ?? 0) : 0;
    // 次に唱えるネルのコストが少なくなる(虚無を孕む囚人 ネル)
    if (c.name.includes("ネル") && from !== "mana") discount += this.players[p].nellNext ?? 0;
    // 刺客:手札にあるあいだ、蓄積した数だけコストが少なくなる
    if (from === "hand" && (abilityOf(c, "assassin") || o.grantedAssassin)) discount += o.assassin ?? 0;
    const aff = abilityOf(c, "affinity");
    if (aff) discount += this.players[p].battlefield.filter((x) => matchFilter(x.card, aff.filter, this.colorsOf(x))).length;
    if (abilityOf(c, "voidAffinity")) discount += this.players[p].mana.filter((x) => x.faceDown).length;
    // 第11.5弾のコスト軽減(原色など)
    for (const a of abilitiesOf(c))
      if (a.a === "costDown" && (!a.if || this.cond(a.if, p))) discount += a.per !== undefined ? this.count(a.per, p) * (a.mult ?? 1) : (a.n ?? 0);
    // 金庫破り:秘蔵庫が空なら、マナ解放のコストが少なくなる
    const crack = abilityOf(c, "vaultCrack");
    if (crack && from === "mana" && this.players[p].extra.length === 0) discount += crack.n;
    for (const src of this.sources(p))
      for (const a of this.activeAbilities(src))
        if (a.a === "static" && a.st.s === "discount" && matchFilter(c, a.st.filter) && (!a.if || this.cond(a.if, p))) discount += a.st.n;
    // 第17弾
    if (from === "hand" || from === "graveyard" || from === "extra") {
      // 赤冠龍 チチルウェイ:元々のパワーが1のクリーチャーをタップして軽くする
      if (abilityOf(c, "tapOnes") && !this.noTapOnes) discount += this.tapOnesCandidates(p, o).length;
      // 耽美竜 パピリオニッサ キュアネア:インスタントとソーサリーを追放して軽くする
      if (abilityOf(c, "papiExile")) discount += this.papiPick ?? this.papiCandidates(p, o).length;
      // 目覚まし時計:取り除かれたカウンターの数
      if (abilityOf(c, "alarmCost")) discount += this.players[p].removedCounters ?? 0;
    }
    // 黒い太陽:30からライブラリーの枚数を引いた数だけ軽くなる
    if (abilityOf(c, "blackSunCost")) discount += Math.max(0, 30 - this.players[p].library.length);
    let reduced = reduceGeneric(cost, discount);
    // 燈海竜 マレ フルゲンス:濡れた手札のカードは、コストに{U}が足される
    if (from === "hand" && (o.wetUntil ?? -1) >= this.turn) reduced = reduced + "{U}";
    // 虚竜 セミソムヌス:次の自分のターンに手札から唱えるコストが{2}多くなる
    if (from === "hand" && this.players[p].taxActive && this.active === p) return addGeneric(reduced, 2);
    return reduced;
  }

  /** 唱えられるか(コストと対象の有無とタイミング) */
  canCast(p: PlayerId, o: Obj, from: CastFrom): boolean {
    const c = o.card;
    // 罠は唱えず、仕掛ける
    if (isTrapCard(c)) return false;
    // Code: Prison:選ばれたタイプは使えない
    const pr = this.players[p].prison;
    if (pr && this.turn <= pr.until && c.type.includes(pr.type)) return false;
    const instantSpeed = isInstantCard(c) || hasPrintedKw(c, "瞬速") || (from === "hand" && !!o.handFlash);
    if (!instantSpeed && !this.sorcerySpeed(p)) return false;
    // 呑淵竜:唱えられない。黒い太陽:対戦相手の戦闘の開始時にだけ
    if (abilityOf(c, "abyssus")) return false;
    if (abilityOf(c, "blackSunTiming") && !(this.step === "beginCombat" && this.active !== p)) return false;
    const cost = this.effectiveCost(p, o, from);
    if (cost === null) return false;
    const ex = from === "mana" ? o : undefined;
    if (abilityOf(c, "pureCost")) {
      if (this.pureColors(p, cost, 0, ex).length === 0) return false;
    } else if (!this.canPay(p, cost, 0, ex)) return false;
    const sp = spellAbility(c);
    if (sp?.modes) {
      if (!sp.modes.some((m) => (m.targets ?? []).every((t) => this.targetOptions(t, p).length > 0) && (!m.pay || this.canPay(p, withPaid(cost, m.pay), 0, ex)) && (!m.extra || this.canPay(p, cost + m.extra, 0, ex)))) return false;
    } else if (sp?.targets) {
      for (const t of sp.targets) if (this.targetOptions(t, p).length === 0) return false;
      // 同じ種類の対象を複数とる呪文(離間の計など)は、別々の対象がその数だけ必要
      const need = new Map<string, number>();
      for (const t of sp.targets) need.set(JSON.stringify(t), (need.get(JSON.stringify(t)) ?? 0) + 1);
      for (const [k, n] of need) if (n > 1 && this.targetOptions(JSON.parse(k), p).length < n) return false;
    }
    if (isAura(c) && this.targetOptions(AURA_TARGET, p).length === 0) return false;
    return true;
  }

  /** 生け贄コストに使えるクリーチャー */
  sacOptions(p: PlayerId, cost: ActivatedCost): Obj[] {
    if (!cost.sac) return [];
    return this.creatures(p).filter((x) => matchFilter(x.card, cost.sac, this.colorsOf(x)));
  }

  canActivate(p: PlayerId, o: Obj, index: number): boolean {
    const a = abilitiesOf(o.card)[index];
    if (!a || a.a !== "activated" || o.zone !== "battlefield" || o.controller !== p) return false;
    if (a.oncePerTurn && this.onceUsed.has(`act:${o.uid}:${index}`)) return false;
    if (a.cost.tap && (o.tapped || (isCreatureCard(o.card) && o.sick))) return false;
    if (a.cost.sac && this.sacOptions(p, a.cost).length === 0) return false;
    if (a.cost.life && this.players[p].life <= a.cost.life) return false;
    if (a.cost.stunSelf && (o.stun ?? 0) < a.cost.stunSelf) return false;
    if (a.cost.applause && (this.players[p].applause[a.cost.applause.cat] ?? 0) < a.cost.applause.n) return false;
    if (a.cost.discard && this.players[p].hand.length < a.cost.discard) return false;
    if (a.cost.mana && !this.canPay(p, a.cost.mana, 0, a.cost.tap ? o : undefined)) return false;
    if (a.targets) for (const t of a.targets) if (this.targetOptions(t, p).length === 0) return false;
    return true;
  }

  actionOptions(p: PlayerId): Action[] {
    const pl = this.players[p];
    const out: Action[] = [{ type: "pass" }];
    if (this.winner !== undefined) return out;
    if (this.sorcerySpeed(p) && pl.chargesUsed < this.chargesAllowed(p)) {
      for (const o of pl.hand) if (!o.generated) out.push({ type: "charge", uid: o.uid });
    }
    for (const o of pl.hand) if (this.canCast(p, o, "hand")) out.push({ type: "cast", uid: o.uid, from: "hand" });
    for (const o of pl.mana) if (!o.faceDown && releaseAbility(o.card) && this.canCast(p, o, "mana")) out.push({ type: "cast", uid: o.uid, from: "mana" });
    for (const o of pl.extra) if ((curtainOf(o.card) || abilityOf(o.card, "vaultCast")) && this.canCast(p, o, "extra")) out.push({ type: "cast", uid: o.uid, from: "extra" });
    for (const o of pl.graveyard) if (abilityOf(o.card, "flashback") && this.canCast(p, o, "graveyard")) out.push({ type: "cast", uid: o.uid, from: "graveyard" });
    for (const o of pl.exile) if (o.exileCast && this.canCast(p, o, "exile")) out.push({ type: "cast", uid: o.uid, from: "exile" });
    for (const o of pl.hand) if (abilityOf(o.card, "dash") && this.canCast(p, o, "dash")) out.push({ type: "cast", uid: o.uid, from: "dash" });
    for (const o of pl.hand) {
      const cy = abilityOf(o.card, "cycling");
      if (cy && this.canPay(p, cy.cost)) out.push({ type: "cycle", uid: o.uid });
    }
    if (this.sorcerySpeed(p))
      for (const o of pl.battlefield) {
        const eq = abilityOf(o.card, "equip");
        // 実行時と同じ条件で装備先を探す(対象にとれないクリーチャーしかいないと、何も起きない選択肢が出続ける)
        if (eq && !o.merged && this.canPay(p, eq.cost) && this.targetOptions({ t: "creature", who: "you" }, p).some((r) => r.kind === "obj" && r.uid !== o.attachedTo)) out.push({ type: "equip", uid: o.uid });
      }
    for (const o of pl.battlefield)
      abilitiesOf(o.card).forEach((a, i) => {
        if (a.a === "activated" && this.canActivate(p, o, i)) out.push({ type: "activate", uid: o.uid, index: i });
      });
    if (this.sorcerySpeed(p) && !pl.releasedThisTurn)
      for (const o of pl.extra) if (this.canRelease(p, o)) out.push({ type: "summon", uid: o.uid });
    if (this.sorcerySpeed(p)) for (const o of pl.extra) if (this.canEntrata(p, o)) out.push({ type: "summon", uid: o.uid, via: "entrata" });
    if (this.sorcerySpeed(p)) {
      for (const o of pl.extra) if (this.canPioneer(p, o)) out.push({ type: "summon", uid: o.uid, via: "pioneer" });
      for (const o of pl.extra) if (this.canAssemble(p, o)) out.push({ type: "summon", uid: o.uid, via: "assemble" });
      for (const o of pl.battlefield) if (this.canEvolve(p, o)) out.push({ type: "summon", uid: o.uid, via: "evolve" });
      for (const o of pl.extra) if (this.canCurtain(p, o)) out.push({ type: "summon", uid: o.uid, via: "curtain" });
    }
    // 罠(第13弾)
    if (this.sorcerySpeed(p)) for (const o of pl.hand) if (isTrapCard(o.card) && this.canPay(p, this.trapSetCost(p, o))) out.push({ type: "trap", uid: o.uid, mode: "set" });
    for (const o of pl.battlefield) {
      const tr = trapOf(o.card);
      if (!tr || o.controller !== p) continue;
      // 表向きの罠は効果を使えない。コストを払って裏向きに仕掛け直せる(「〜とき」の罠も)
      if (!o.faceDown) {
        if (this.canPay(p, tr.cost)) out.push({ type: "trap", uid: o.uid, mode: "reset" });
        continue;
      }
      if (tr.on || !(tr.targets ?? []).every((t) => this.targetOptions(t, p).length > 0)) continue;
      if (this.trapReady(p, o)) out.push({ type: "trap", uid: o.uid, mode: "flip" });
    }
    // 進化・星座(第16a弾)
    if (this.sorcerySpeed(p)) {
      for (const o of pl.hand) for (const b of this.evolveBases(p, o)) out.push({ type: "evolve", uid: o.uid, base: b.uid });
      for (const o of pl.battlefield) {
        if (!abilityOf(o.card, "constellation")) continue;
        for (const m of this.creatures(p)) if (m !== o && matchFilter(m.card, { orig11: true })) out.push({ type: "constellate", uid: o.uid, mat: m.uid });
      }
    }
    // プロデュース(第15弾):秘蔵庫のレッスン
    if (this.sorcerySpeed(p)) for (const o of pl.extra) if (this.canProduce(p, o)) out.push({ type: "produce", uid: o.uid });
    // 百鬼顕現:手札にほかのカードがないなら、マナゾーンか手札から(第14弾)
    if (this.sorcerySpeed(p)) for (const o of [...pl.mana, ...pl.hand]) if (this.canHyakki(p, o)) out.push({ type: "hyakki", uid: o.uid });
    // 龍生:メインフェイズ(狴犴は相手の悪事に割り込める)。回数の制限はない
    for (const o of pl.extra) {
      const dr = dragonOf(o.card);
      if (!dr || (!this.sorcerySpeed(p) && !(dr.ambush && this.ambushWindow(p)))) continue;
      for (const base of this.dragonBases(p)) if (this.canDragon(p, o, base)) out.push({ type: "summon", uid: o.uid, via: "dragon", base: base.uid });
    }
    return out;
  }

  // ------------------------------------------------------------ 行動
  private async performAction(p: PlayerId, a: Action) {
    if (a.type === "charge") {
      const o = this.players[p].hand.find((x) => x.uid === a.uid);
      if (!o || !this.sorcerySpeed(p) || this.players[p].chargesUsed >= this.chargesAllowed(p)) return;
      this.players[p].chargesUsed++;
      if (abilitiesOf(o.card).some((ab) => ab.a === "trigger" && ab.on === "charge")) this.usedCards.add(o.card.id);
      this.addLog(`${o.card.name}をチャージした`, p);
      this.putIntoMana(o, p);
    } else if (a.type === "cast") {
      const pl = this.players[p];
      const zone = a.from === "hand" || a.from === "dash" ? pl.hand : a.from === "mana" ? pl.mana : a.from === "extra" ? pl.extra : a.from === "exile" ? pl.exile : pl.graveyard;
      const o = zone.find((x) => x.uid === a.uid);
      if (o && this.canCast(p, o, a.from)) await this.cast(p, o, a.from);
    } else if (a.type === "summon") {
      if (a.via === "entrata") this.entrata(p, a.uid);
      else if (a.via === "pioneer") await this.pioneer(p, a.uid);
      else if (a.via === "assemble") await this.assemble(p, a.uid);
      else if (a.via === "evolve") this.evolve(p, a.uid);
      else if (a.via === "curtain") this.curtainCall(p, a.uid);
      else if (a.via === "dragon") await this.dragonEvolve(p, a.uid, a.base, !this.sorcerySpeed(p));
      else await this.releaseSummon(p, a.uid);
    } else if (a.type === "cycle") {
      const o = this.players[p].hand.find((x) => x.uid === a.uid);
      const cy = o && abilityOf(o.card, "cycling");
      if (!o || !cy || !await this.pay(p, cy.cost, 0)) return;
      this.usedCards.add(o.card.id);
      this.move(o, "graveyard");
      this.addLog(`${o.card.name}を循環した`, p);
      this.draw(p, 1);
    } else if (a.type === "equip") {
      const o = this.players[p].battlefield.find((x) => x.uid === a.uid);
      const eq = o && abilityOf(o.card, "equip");
      if (!o || !eq || !this.sorcerySpeed(p)) return;
      const spec: TargetSpec = { t: "creature", who: "you" };
      const opts = this.targetOptions(spec, p).filter((r) => r.kind === "obj" && r.uid !== o.attachedTo);
      if (!opts.length || !this.canPay(p, eq.cost)) return;
      const pick =
        opts.length === 1
          ? opts[0]
          : await this.ask<TargetRef>(p, { kind: "target", prompt: `${o.card.name}を装備するクリーチャーを選んでください`, spec, options: opts, source: o, effects: [], index: 0 });
      const target = opts.find((r) => JSON.stringify(r) === JSON.stringify(pick)) ?? opts[0];
      if (!await this.pay(p, eq.cost, 0)) return;
      this.usedCards.add(o.card.id);
      o.attachedTo = (target as { uid: number }).uid;
      o.lessonSeq = ++this.evSeq;
      this.addLog(`${o.card.name}を${this.describeRef(target)}に装備した`, p);
    } else if (a.type === "activate") {
      const o = this.players[p].battlefield.find((x) => x.uid === a.uid);
      if (o && this.canActivate(p, o, a.index)) await this.activate(p, o, a.index);
    } else if (a.type === "evolve") {
      const o = this.players[p].hand.find((x) => x.uid === a.uid);
      const b = this.find(a.base);
      if (o && b && this.sorcerySpeed(p) && this.evolveBases(p, o).includes(b)) await this.evolveOnto(p, o, b);
    } else if (a.type === "constellate") {
      const o = this.find(a.uid);
      const m = this.find(a.mat);
      if (o && m && this.sorcerySpeed(p) && o.controller === p && m.controller === p && m.zone === "battlefield" && abilityOf(o.card, "constellation")) this.constellate(p, o, m);
    } else if (a.type === "produce") {
      const o = this.players[p].extra.find((x) => x.uid === a.uid);
      if (o && this.canProduce(p, o) && this.sorcerySpeed(p)) await this.produce(p, o);
    } else if (a.type === "hyakki") {
      const o = this.find(a.uid);
      if (o && o.controller === p && this.canHyakki(p, o) && this.sorcerySpeed(p)) await this.hyakki(p, o);
    } else if (a.type === "trap") {
      const pl = this.players[p];
      if (a.mode === "set") {
        const o = pl.hand.find((x) => x.uid === a.uid);
        if (o && isTrapCard(o.card) && this.sorcerySpeed(p)) await this.setTrap(p, o);
      } else {
        const o = pl.battlefield.find((x) => x.uid === a.uid);
        const tr = o && trapOf(o.card);
        if (!o || !tr) return;
        if (a.mode === "flip" && !tr.on && o.faceDown && this.trapReady(p, o)) await this.useTrap(p, o, true);
        if (a.mode === "reset" && !o.faceDown && await this.pay(p, tr.cost, 0)) {
          o.faceDown = true;
          o.setTurn = this.turn;
          o.rearmedTurn = this.turn;
          this.usedCards.add(o.card.id);
          this.addLog(`${tr.cost}を払って、${o.card.name}を裏向きに仕掛け直した`, p);
        }
      }
    }
  }

  // ------------------------------------------------------------ 第17弾(大いなる竜たち)
  /** 偉大なる無垢の蓮華を代わりのコストで唱えている */
  private lotusAltUid?: number;
  /** コストの計算で、チチルウェイのタップの軽減を数えない */
  private noTapOnes = false;
  /** コストの計算で、パピリオニッサの追放の数をこの値にする */
  private papiPick?: number;
  /** 手札に加えられたウソラワタリのコピー */
  private pendingUso: Obj[] = [];
  /** 第17弾の追加:夜の霧が出ているターン(夜霧竜)、霧隠れで追放され、次のアップキープの終わりに戻るもの、効果で戦場を離れないものの死亡中 */
  fogTurn?: number;
  private nebulaReturns: { o: Obj; after: number }[] = [];
  private dying = false;
  /** 目覚まし時計で取り除き、ターン終了時に戻すカウンター */
  private alarmRestore: { o: Obj; counters: number; stun: number; bells: number; time: number }[] = [];
  /** 生け贄に捧げているプレイヤー */
  private sacBy?: PlayerId;
  /** 直前に解決した呪文 */
  private lastResolved?: StackItem;
  /** ウソラワタリのコピー(元のカードごとに1つ) */
  private usoCopies = new Map<string, Card>();

  /** チチルウェイ:タップできる元々のパワーが1のクリーチャー */
  tapOnesCandidates(p: PlayerId, o: Obj): Obj[] {
    return this.creatures(p).filter((x) => x !== o && !x.tapped && x.card.power === 1);
  }

  /** パピリオニッサ:追放できる手札と墓地のインスタントとソーサリー */
  papiCandidates(p: PlayerId, o: Obj): Obj[] {
    const pl = this.players[p];
    const spell = (x: Obj) => x !== o && (isInstantCard(x.card) || isSorceryCard(x.card));
    // 墓地のものを先に(手札は残したい)
    return [...pl.graveyard.filter(spell), ...pl.hand.filter(spell)];
  }

  /** 偉大なる無垢の蓮華の代わりのコスト:{5}{G}{G}から、お互いのマナゾーンのタップしているカード1枚につき{1}少なくなる */
  lotusAltCost(): string {
    const tapped = this.players[0].mana.filter((m) => m.tapped).length + this.players[1].mana.filter((m) => m.tapped).length;
    return reduceGeneric("{5}{G}{G}", tapped);
  }

  /** 果敢:クリーチャーでない呪文を唱えるたび、果敢を持つクリーチャーは+1/+1 */
  private prowess(p: PlayerId) {
    const list = this.creatures(p).filter((o) => this.hasKw(o, "果敢"));
    for (const o of list) o.temp.push({ p: 1, t: 1, kw: [] });
    if (list.length) this.addLog(`果敢:${list.length === 1 ? list[0].card.name : `${list.length}体のクリーチャー`}が+1/+1`, p);
  }

  /** カウンターが取り除かれた(目覚まし時計の数。どちらのプレイヤーも数える) */
  private noteRemoved(n: number) {
    if (n <= 0) return;
    for (const q of this.players) q.removedCounters = (q.removedCounters ?? 0) + n;
  }

  /** 唱えられる呪文か(対象があるか。コストとタイミングは見ない) */
  hasLegalTargets(p: PlayerId, o: Obj): boolean {
    const sp = spellAbility(o.card);
    if (!sp) return false;
    if (sp.modes) return sp.modes.some((m) => (m.targets ?? []).every((t) => this.targetOptions(t, p).length > 0));
    return (sp.targets ?? []).every((t) => this.targetOptions(t, p).length > 0);
  }

  /** 呪文が解決した直後 */
  private async afterSpellResolved(item: StackItem) {
    const q = this.other(item.controller);
    // 震律竜 トレモル テラエ:対戦相手がこのターンに最初に唱えた呪文が解決したとき
    if (item.firstCast)
      for (const o of this.players[q].battlefield)
        for (const ab of this.activeAbilities(o))
          if (ab.a === "tremor") this.pendingTriggers.push({ obj: o, ability: { a: "trigger", on: "etb", effects: [{ do: "tapAllMana" }] }, controller: q });
    await this.flushTriggers();
    // 偉大なる無垢の蓮華:対戦相手の呪文が解決した直後に、代わりのコストで唱えてもよい
    if (this.winner !== undefined) return;
    for (const o of [...this.players[q].hand]) {
      if (!abilityOf(o.card, "lotusAlt") || o.zone !== "hand") continue;
      const cost = this.lotusAltCost();
      if (!this.canPay(q, cost)) continue;
      if (!(await this.askYesNo(q, `偉大なる無垢の蓮華:対戦相手の呪文が解決しました。${cost}で唱えますか?`, "may", o))) continue;
      this.lotusAltUid = o.uid;
      try {
        await this.cast(q, o, "hand");
      } finally {
        this.lotusAltUid = undefined;
      }
      await this.flushTriggers();
      break;
    }
  }

  /** 霊龍 ウソラワタリのコピーのカード */
  private usoCopyCard(card: Card): Card {
    if (abilityOf(card, "usoCopy")) return card;
    const cached = this.usoCopies.get(card.id);
    if (cached) return cached;
    const copy: Card = {
      ...card,
      id: `${card.id}c`,
      rarity: "生成",
      abilities: [
        ...abilitiesOf(card).filter((a) => a.a === "kw"),
        { a: "usoCopy" },
        { a: "trigger", on: "dies", effects: [{ do: "usoGen", n: 2 }] },
      ],
      text: [
        abilitiesOf(card).flatMap((a) => (a.a === "kw" ? [a.kw] : [])).join("、"),
        `これが手札に加えられたとき、これを対戦相手の戦場に出す。(代わりのカードは引かない)`,
        `${card.name}が死亡したとき、これのコピーを2枚、対戦相手のライブラリーに生成して切り直す。`,
      ],
      flavor: "乗っ取られた者の怨念。",
    };
    this.usoCopies.set(card.id, copy);
    return copy;
  }

  /** 誘花竜 フロース フラックス:下に5枚以上重なったら、2枚になるように追放してトークンのコピーを出す */
  private async flosCheck(o: Obj) {
    if (o.zone !== "battlefield" || (o.under?.length ?? 0) < 5) return;
    const n = o.under!.length - 2;
    const picked = await this.askCards(o.controller, `${o.card.name}:下から追放するカードを${n}枚選んでください`, [...o.under!], n, "bottom");
    o.under = o.under!.filter((u) => !picked.includes(u));
    for (const u of picked) {
      u.zone = "limbo";
      this.move(u, "exile");
    }
    const tok = this.newObj(o.card, o.controller, "limbo");
    tok.token = true;
    this.addLog(`${o.card.name}:下のカードを${n}枚追放し、トークンのコピーを出した`, o.controller);
    this.enterBattlefield(tok, o.controller);
  }

  /** 虚竜 セミソムヌス:ターン終了時の無作為の効果 */
  private async semiRandom(o: Obj) {
    const p = o.controller;
    const pl = this.players[p];
    const others = (x: Obj) => x !== o && !this.galvasIncomplete(x);
    const table: { label: string; ok: boolean; run: () => Promise<void> | void }[] = [
      {
        label: "手札を1枚捨てる",
        ok: pl.hand.length > 0,
        run: async () => {
          const [x] = await this.askCards(p, "虚竜 セミソムヌス:捨てるカードを1枚選んでください", pl.hand, 1, "discard");
          if (x) this.move(x, "graveyard");
        },
      },
      {
        label: "これ以外のクリーチャーを1体生け贄に捧げる",
        ok: this.creatures(p).some(others),
        run: async () => {
          const [x] = await this.askCards(p, "虚竜 セミソムヌス:生け贄に捧げるクリーチャーを1体選んでください", this.creatures(p).filter(others), 1, "sacrifice");
          if (x) this.sacrifice(x, p);
        },
      },
      { label: "次の自分のターンに手札から唱えるコストが{2}多くなる", ok: true, run: () => void (pl.taxNext = true) },
      {
        label: "これの麻痺カウンターを10個取り除く",
        ok: true,
        run: () => {
          const k = Math.min(10, o.stun ?? 0);
          o.stun = (o.stun ?? 0) - k;
          this.noteRemoved(k);
        },
      },
      { label: "これを追放する", ok: true, run: () => this.move(o, "exile") },
      { label: "3点のライフを失う", ok: true, run: () => void (pl.life -= 3) },
      {
        label: "ライブラリーの上から2枚を追放する",
        ok: pl.library.length > 0,
        run: () => {
          for (const x of pl.library.slice(0, 2)) this.move(x, "exile");
        },
      },
      {
        label: "これ以外の自分のパーマネントを1つ手札に戻す",
        ok: pl.battlefield.some(others),
        run: async () => {
          const [x] = await this.askCards(p, "虚竜 セミソムヌス:手札に戻すパーマネントを1つ選んでください", pl.battlefield.filter(others), 1, "sacrifice");
          if (x) this.move(x, "hand");
        },
      },
    ];
    const ok = table.filter((t) => t.ok);
    const pick = ok[Math.floor(this.rng() * ok.length)];
    this.addLog(`虚竜 セミソムヌスの寝返り:${pick.label}`, p);
    const prev = this.curCtl;
    this.curCtl = p;
    try {
      await pick.run();
    } finally {
      this.curCtl = prev;
    }
    this.checkState();
  }

  // ------------------------------------------------------------ 第16b弾(オルドレニア刑務所)
  /** 未完成のガルヴァス(本体) */
  galvasIncomplete(o: Obj): boolean {
    return o.zone === "battlefield" && !!abilityOf(o.card, "galvasBody");
  }

  galvasBodyOf(p: PlayerId): Obj | undefined {
    return this.players[p].battlefield.find((o) => abilityOf(o.card, "galvasBody"));
  }

  /** 本体の下に重なっている部位の数と、完成に必要な数 */
  galvasProgress(o: Obj): { n: number; need: number } {
    const b = abilityOf(o.card, "galvasBody");
    return { n: (o.under ?? []).filter((u) => abilityOf(u.card, "galvasPart")).length, need: b?.need ?? 15 };
  }

  /** 部位を本体の下に重ねる */
  private partUnder(o: Obj, body: Obj) {
    const wasBf = o.zone === "battlefield";
    const arr = this.zoneArray(o);
    if (arr) {
      const i = arr.indexOf(o);
      if (i >= 0) arr.splice(i, 1);
    }
    if (o.zone === "stack") this.stack = this.stack.filter((s) => s.obj !== o);
    if (wasBf && isCreatureCard(o.card)) this.noteLost(o.controller);
    if (wasBf) for (const q of this.players) for (const e of q.battlefield) if (e.attachedTo === o.uid && isEquipment(e.card)) e.attachedTo = null;
    o.zone = "under";
    o.tapped = false;
    o.sick = false;
    o.damage = 0;
    o.counters = 0;
    o.temp = [];
    o.perm = [];
    o.attachedTo = null;
    o.timeCounters = undefined;
    o.controller = o.owner;
    body.under = [...(body.under ?? []), o];
    const { n, need } = this.galvasProgress(body);
    this.addLog(`${o.card.name}が${body.card.name}の下に重なった(部位 ${n}/${need})`, body.controller);
    if (n >= need) this.galvasPending.add(body);
  }

  /** 部位がすべてそろったガルヴァスが完成する */
  private async completeGalvas() {
    if (!this.galvasPending.size) return;
    for (const body of [...this.galvasPending]) {
      this.galvasPending.delete(body);
      if (body.zone !== "battlefield" || !this.galvasIncomplete(body)) continue;
      const p = body.controller;
      const pl = this.players[p];
      const core = pl.extra.find((o) => abilityOf(o.card, "galvasCore"));
      if (!core) continue;
      pl.extra.splice(pl.extra.indexOf(core), 1);
      core.zone = "limbo";
      body.card = core.card;
      body.sick = false;
      this.addLog(`部位がすべてそろい、《${body.card.name}》が完成した`, p);
      // ほかのアーティファクトをすべて破壊する(手札・ライブラリー・戦場。効果は働かない)
      const before = this.pendingTriggers.length;
      const gone: Obj[] = [];
      for (const q of this.players)
        for (const zone of [q.hand, q.library, q.battlefield])
          for (const o of [...zone])
            if (o !== body && o.card.type.includes("アーティファクト")) {
              gone.push(o);
              this.move(o, "graveyard");
            }
      this.pendingTriggers = [...this.pendingTriggers.slice(0, before), ...this.pendingTriggers.slice(before).filter((t) => !gone.includes(t.obj))];
      // お互いの墓地のアーティファクトをすべて吸収する
      let absorbed = 0;
      for (const q of this.players)
        for (const o of [...q.graveyard])
          if (o.card.type.includes("アーティファクト")) {
            q.graveyard.splice(q.graveyard.indexOf(o), 1);
            o.zone = "under";
            o.controller = o.owner;
            body.under = [...(body.under ?? []), o];
            absorbed++;
          }
      this.addLog(`${body.card.name}:アーティファクト${gone.length}つを破壊し、墓地のアーティファクト${absorbed}枚を吸収した(${this.power(body)}/${this.toughness(body)})`, p);
      // 下のアーティファクトの「戦場に出たとき」が1回ずつ働く
      for (const u of body.under ?? [])
        for (const ab of abilitiesOf(u.card)) if (ab.a === "trigger" && ab.on === "etb") this.pendingTriggers.push({ obj: body, ability: ab, controller: p });
      this.checkState();
    }
  }

  /** 完成したガルヴァスが、下のアーティファクトから得る能力(「戦場に出たとき」以外) */
  private galvasGains(o: Obj): Ability[] {
    if (o.zone !== "battlefield" || !abilityOf(o.card, "galvasCore") || !o.under?.length) return [];
    return o.under.filter((u) => u.card.type.includes("アーティファクト")).flatMap((u) => abilitiesOf(u.card).filter((a) => !(a.a === "trigger" && a.on === "etb") && !isCrestAbility(a) && a.a !== "galvasPart"));
  }

  /** 虚無の歓待を n 得る(すでにあれば増える。加護の枠が空いていなければ何もしない) */
  private gainHospitality(p: PlayerId, n: number, buff = false) {
    const pl = this.players[p];
    if (pl.blessings.includes(BLESSING_HOSPITALITY)) pl.hospitality = (pl.hospitality ?? 0) + n;
    else if (this.gainBlessing(p, BLESSING_HOSPITALITY)) {
      pl.hospitality = n;
      pl.hospitalityBuff = 0;
    } else {
      this.addLog(`加護の枠が空いていないので、虚無の歓待を得られなかった`, p);
      return;
    }
    if (buff) pl.hospitalityBuff = (pl.hospitalityBuff ?? 0) + 1;
    this.addLog(`虚無の歓待:残り${pl.hospitality}${pl.hospitalityBuff ? `(+1/+1カウンター${pl.hospitalityBuff}個)` : ""}`, p);
  }

  /** 効果を持たないクリーチャー(バニラ。トークンを含む) */
  isVanilla(o: Obj): boolean {
    return isCreatureCard(o.card) && abilitiesOf(o.card).length === 0;
  }

  private hospitalityEnter(o: Obj) {
    const p = o.controller;
    const pl = this.players[p];
    if (!(pl.hospitality ?? 0) || !pl.blessings.includes(BLESSING_HOSPITALITY) || !this.isVanilla(o)) return;
    pl.hospitality = (pl.hospitality ?? 0) - 1;
    o.perm.push({ p: 0, t: 0, kw: ["速攻"] });
    if (pl.hospitalityBuff) o.counters += pl.hospitalityBuff;
    this.addLog(`虚無の歓待:${o.card.name}は速攻を得た${pl.hospitalityBuff ? `(+1/+1カウンター${pl.hospitalityBuff}個)` : ""}。カードを1枚引く(残り${pl.hospitality})`, p);
    this.draw(p, 1);
    if (pl.hospitality <= 0) {
      pl.blessings = pl.blessings.filter((b) => b !== BLESSING_HOSPITALITY);
      pl.hospitality = undefined;
      pl.hospitalityBuff = undefined;
      this.addLog("虚無の歓待がなくなった", p);
    }
  }

  /** セラフィナが戦場を離れたとき、追放していたカードを対戦相手の戦場に戻す */
  private processReturns() {
    while (this.pendingReturns.length) {
      const uid = this.pendingReturns.shift()!;
      const rec = this.sealed.get(uid);
      if (!rec) continue;
      this.sealed.delete(uid);
      const back = rec.cards.filter((c) => c.zone === "exile");
      for (const c of back) this.enterBattlefield(c, c.owner);
      if (back.length) this.addLog(`セラフィナが戦場を離れ、追放されていた${back.map((c) => c.card.name).join("、")}が戻った`, this.other(rec.controller));
    }
  }

  /** 護法:対戦相手の護法を持つパーマネントを対象にしているなら、手札を1枚捨てなければ打ち消される */
  private async wardCounters(item: StackItem): Promise<boolean> {
    const p = item.controller;
    const seen = new Set<number>();
    for (const t of item.targets) {
      if (t.kind !== "obj" || seen.has(t.uid)) continue;
      seen.add(t.uid);
      const o = this.find(t.uid);
      if (!o || o.zone !== "battlefield" || o.controller === p) continue;
      // 護法 ― ダメージ(叛雷竜):自分のクリーチャー1体か自分自身が、これのパワー分のダメージを受ければ通る
      if (abilityOf(o.card, "wardDamage")) {
        const n = this.power(o);
        const pay = await this.askYesNo(p, `護法 ― ダメージ:${o.card.name}を対象にしています。自分のクリーチャー1体か自分自身に${n}点のダメージを受けますか?(受けなければ${item.obj.card.name}は打ち消される)`, "ward", item.obj, o);
        if (pay) {
          const mine = this.creatures(p);
          const self = mine.length === 0 || (await this.askYesNo(p, `護法 ― ダメージ:自分自身が${n}点を受けますか?(いいえなら、受けるクリーチャーを選ぶ)`, "ward", item.obj, o));
          if (self) {
            this.dealDamage(o, { kind: "player", id: p }, n);
            this.addLog(`護法 ― ダメージ:${this.players[p].name}が${n}点のダメージを受けた`, p);
          } else {
            const [v] = await this.askCards(p, `護法 ― ダメージ:${n}点のダメージを受けるクリーチャーを選んでください`, mine, 1, "pick");
            this.dealDamage(o, v, n);
            this.addLog(`護法 ― ダメージ:${v.card.name}が${n}点のダメージを受けた`, p);
          }
          this.checkState();
          continue;
        }
        this.addLog(`護法 ― ダメージ:${item.obj.card.name}は打ち消された`, p);
        this.stack.pop();
        if (item.kind === "spell" && item.obj.zone === "stack") this.move(item.obj, item.flashback ? "exile" : "graveyard");
        this.checkState();
        return true;
      }
      if (!this.hasKw(o, "護法")) continue;
      const hand = this.players[p].hand;
      const pay = hand.length > 0 && (await this.askYesNo(p, `護法:${o.card.name}を対象にしています。手札を1枚捨てますか?(捨てなければ${item.obj.card.name}は打ち消される)`, "ward", item.obj, o));
      if (pay) {
        const [d] = await this.askCards(p, "護法:捨てるカードを1枚選んでください", hand, 1, "discard");
        if (d) {
          this.move(d, "graveyard");
          this.addLog(`護法:${d.card.name}を捨てた`, p);
          continue;
        }
      }
      this.addLog(`護法:${item.obj.card.name}は打ち消された`, p);
      this.stack.pop();
      if (item.kind === "spell" && item.obj.zone === "stack") this.move(item.obj, item.flashback ? "exile" : "graveyard");
      this.checkState();
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ 第16a弾
  /** 陰謀の記録。そのプレイヤーの対戦相手が、このターンに初めて陰謀を行ったなら、刺客が溜まる */
  private noteLost(q: PlayerId) {
    const pl = this.players[q];
    pl.lostThisTurn++;
    if (pl.lostThisTurn !== 1) return;
    for (const r of this.players)
      for (const o of [...r.hand, ...r.battlefield])
        if (abilityOf(o.card, "assassin") || o.grantedAssassin) o.assassin = (o.assassin ?? 0) + 1;
  }

  /** 進化先:場のその色のエンチャント(higher なら、自分の今のコストより重いもの) */
  evolveBases(p: PlayerId, o: Obj): Obj[] {
    const ev = abilityOf(o.card, "evolve");
    if (!ev || o.zone !== "hand") return [];
    const now = manaValue(this.effectiveCost(p, o, "hand") ?? o.card.cost);
    const cost = this.evolveCost(o);
    if (!this.canPay(p, cost, 0)) return [];
    return this.players[p].battlefield.filter((b) => b.card.type.includes("エンチャント") && ev.colors.some((col) => this.colorsOf(b).includes(col)) && (!ev.higher || manaValue(b.card.cost) > now));
  }

  evolveCost(o: Obj): string {
    const ev = abilityOf(o.card, "evolve")!;
    const asn = abilityOf(o.card, "assassin") || o.grantedAssassin ? o.assassin ?? 0 : 0;
    return reduceGeneric(ev.cost, asn);
  }

  /** Code・連剣の鉄茨などを、コストを払わずに唱えるとき */
  private freeCastUid?: number;

  private async evolveOnto(p: PlayerId, o: Obj, base: Obj) {
    const cost = this.evolveCost(o);
    if (!(await this.pay(p, cost, 0))) return;
    const pl = this.players[p];
    pl.battlefield.splice(pl.battlefield.indexOf(base), 1);
    const unders = [base, ...(base.under ?? [])];
    base.under = [];
    base.attachedTo = null;
    this.usedCards.add(o.card.id);
    this.move(o, "battlefield", { controller: p });
    for (const u of unders) u.zone = "under";
    o.under = [...(o.under ?? []), ...unders];
    o.perm.push({ p: 0, t: 0, kw: ["速攻"] });
    this.addLog(`進化:${o.card.name}を${base.card.name}の上に重ねて出した(速攻)`, p);
    this.entered(o);
  }

  /** 星座:元々1/1を下に重ねる。今のパワーとタフネスの合計が要求値に届くと裏返る */
  private constellate(p: PlayerId, o: Obj, m: Obj) {
    const c = abilityOf(o.card, "constellation")!;
    const pl = this.players[p];
    const v = Math.max(0, this.power(m)) + Math.max(0, this.toughness(m));
    pl.battlefield.splice(pl.battlefield.indexOf(m), 1);
    for (const e of pl.battlefield) if (e.attachedTo === m.uid) e.attachedTo = null;
    if (!m.token) {
      m.zone = "under";
      (o.under ??= []).push(m);
    } else m.zone = "limbo";
    o.starSum = (o.starSum ?? 0) + v;
    this.addLog(`${m.card.name}を${o.card.name}の下に重ねた(${o.starSum}/${c.need})`, p);
    if (o.starSum >= c.need) {
      const back = c.back as Card;
      const before = o.card.name;
      o.card = back;
      // 星の「出たときの強化」は、星座に裏返ると消える
      o.perm = o.perm.filter((m) => (m as { tag?: string }).tag !== "star");
      this.addLog(`${before}は星座《${back.name}》になった!`, p);
      for (const ab of abilitiesOf(back)) if (ab.a === "trigger" && ab.on === "etb") this.pendingTriggers.push({ obj: o, ability: ab, controller: p });
    }
  }

  private async offerFreeOnIntrigue(p: PlayerId) {
    const pl = this.players[p];
    for (const o of [...pl.hand]) {
      if (!abilityOf(o.card, "freeOnIntrigue")) continue;
      if (!(await this.askYesNo(p, `陰謀が働きます。${o.card.name}をコストを払わずに唱えますか?`, "may", o))) continue;
      this.freeCastUid = o.uid;
      try {
        await this.cast(p, o, "hand");
      } finally {
        this.freeCastUid = undefined;
      }
    }
  }

  /** 信仰を増やす */
  private addFaith(p: PlayerId, name: string, n = 1) {
    const pl = this.players[p];
    pl.faith ??= {};
    pl.faith[name] = (pl.faith[name] ?? 0) + n;
    this.addLog(`信仰(${name}):${pl.faith[name]}`, p);
  }

  /** 信仰(リーヴラ):ライフが13に近づくように回復するか、ダメージを受けたとき(行きすぎたら増えない) */
  private faithLife(p: PlayerId, before: number, after: number) {
    const pl = this.players[p];
    if (!pl.faith || pl.faith["リーヴラ"] === undefined) return;
    if (before === after) return;
    if (Math.abs(after - 13) < Math.abs(before - 13) && (before - 13) * (after - 13) >= 0) this.addFaith(p, "リーヴラ");
  }

  // ------------------------------------------------------------ 第15弾:オーディション・プロデュース・レッスン
  private evSeq = 0;

  /** ファセットシャイン・クリーチャー:曲「ファセット・シャイン」のアイドル(重なった面も含む) */
  isFacet(o: Obj): boolean {
    return !!o.isIdol && [o.card, ...(o.idolStack ?? [])].some((c) => c.song === "ファセット・シャイン");
  }

  /** グループ活動:指定の担当のアイドルをコントロールしている */
  hasIdols(p: PlayerId, gs: Genre[]): boolean {
    const idols = this.creatures(p).filter((o) => o.isIdol);
    return gs.every((g) => idols.some((o) => o.genre === g));
  }

  canProduce(p: PlayerId, o: Obj): boolean {
    const l = idolLessonOf(o.card);
    if (!l || o.zone !== "extra") return false;
    const pl = this.players[p];
    if (!pl.hand.some((h) => canProduceDiscard(h.card, l.need))) return false;
    if (!this.creatures(p).length) return false;
    return this.canPay(p, o.card.cost, 0);
  }

  private async produce(p: PlayerId, o: Obj) {
    const l = idolLessonOf(o.card)!;
    const pl = this.players[p];
    const discards = pl.hand.filter((h) => canProduceDiscard(h.card, l.need));
    const [d] = await this.askCards(p, `プロデュース:捨てる${NEED_JA[l.need]}(か裏方のカード)を選んでください`, discards, 1, "produceDiscard");
    if (!d) return;
    // 練習生(担当が合うもの)を先に並べる
    const cs = [...this.creatures(p)].sort((a, b) => Number(b.genre === l.genre) - Number(a.genre === l.genre));
    if (!cs.length) return;
    if (!(await this.pay(p, o.card.cost, 0))) return;
    this.move(d, "graveyard");
    const [c] = await this.askCards(p, `${o.card.name}をつけるクリーチャーを選んでください(${GENRE_JA[l.genre]}の練習生なら、条件を満たすと裏返る)`, cs, 1, "lesson");
    this.usedCards.add(o.card.id);
    this.move(o, "battlefield", { controller: p });
    o.attachedTo = c.uid;
    o.lessonSeq = ++this.evSeq;
    this.addLog(`プロデュース:${d.card.name}を捨てて、${o.card.name}を${c.card.name}につけた`, p);
    this.entered(o);
  }

  /** レッスンの裏返りの条件(つけたあとに起きたこと) */
  private lessonReady(l: LessonFlip, eq: Obj, c: Obj): boolean {
    const pl = this.players[c.controller];
    const after = (n?: number) => n !== undefined && n > (eq.lessonSeq ?? 0);
    switch (l) {
      case "duelWin":
        return after(c.wonDuelSeq);
      case "counterBounce":
        return after(pl.cbSeq);
      // 「このターンに」の条件は、つける前に満たしていてもよい
      case "gold":
        return pl.goldTurn === this.turn;
      case "hitPlayer":
        return after(c.hitPlayerSeq);
      case "secondDraw":
        return pl.drawsThisTurn >= 2;
      case "gain6":
        return (pl.lifeGainedThisTurn ?? 0) >= 6;
    }
  }

  /** 状況起因:条件を満たしたレッスンは裏返り、装備しているクリーチャーに重なってアイドルになる */
  private checkLessons(): boolean {
    let changed = false;
    for (const pl of this.players)
      for (const eq of [...pl.battlefield]) {
        const l = idolLessonOf(eq.card);
        if (!l || eq.attachedTo === null || eq.attachedTo === undefined || !eq.card.back) continue;
        const c = pl.battlefield.find((x) => x.uid === eq.attachedTo);
        if (!c || c.genre !== l.genre || !this.lessonReady(l.flip, eq, c)) continue;
        const idol = eq.card.back;
        const before = c.card.name;
        if (c.isIdol) (c.idolStack ??= []).push(c.card);
        c.card = idol;
        c.isIdol = true;
        // レッスンは裏返って、クリーチャーの下に重なる(戦場を離れると一緒に離れ、秘蔵庫に戻る)
        pl.battlefield.splice(pl.battlefield.indexOf(eq), 1);
        eq.attachedTo = null;
        eq.zone = "under";
        (c.under ??= []).push(eq);
        this.addLog(`${eq.card.name}が裏返り、${before}は《${idol.name}》になった!`, c.controller);
        // 裏面の「戦場に出たとき」
        for (const ab of abilitiesOf(idol)) if (ab.a === "trigger" && ab.on === "etb") this.pendingTriggers.push({ obj: c, ability: ab, controller: c.controller });
        changed = true;
      }
    return changed;
  }

  // ------------------------------------------------------------ 第14弾:百鬼顕現・開顕・狐火
  /** 百鬼の一番槍の紋章:自分のマナゾーンは対戦相手の効果を受けない */
  manaWarded(p: PlayerId): boolean {
    return this.players[p].mana.some((m) => this.activeAbilities(m).some((a) => a.a === "static" && a.st.s === "manaWard"));
  }

  hyakkiCost(p: PlayerId, o: Obj): string {
    const h = hyakkiOf(o.card)!;
    let d = 0;
    for (const src of this.sources(p)) for (const a of this.activeAbilities(src)) if (a.a === "static" && a.st.s === "hyakkiDiscount") d += a.st.n;
    return `{${Math.max(0, h.n - d)}}`;
  }

  canHyakki(p: PlayerId, o: Obj): boolean {
    if (!hyakkiOf(o.card) || o.faceDown) return false;
    if (o.zone !== "mana" && o.zone !== "hand") return false;
    const pl = this.players[p];
    if (pl.hand.some((x) => x !== o)) return false;
    return this.canPay(p, this.hyakkiCost(p, o), 0, o.zone === "mana" ? o : undefined);
  }

  private async hyakki(p: PlayerId, o: Obj) {
    const cost = this.hyakkiCost(p, o);
    this.lastPaidMana = [];
    const yakou = !!hyakkiOf(o.card)?.then?.some((e) => e.do === "awakenYakou");
    if (!(await this.pay(p, cost, 0, o.zone === "mana" ? o : undefined, undefined, yakou ? (m) => !!hyakkiOf(m.card) && !isLegendaryOnField(this, p, m) : undefined))) return;
    const paid = this.lastPaidMana.filter((m) => m.zone === "mana");
    this.usedCards.add(o.card.id);
    this.addLog(`百鬼顕現:${cost}を払って${o.card.name}を呼び出した`, p);
    this.enterBattlefield(o, p);
    // 百鬼顕現で出たクリーチャーは+2/-2され、次の対戦相手のターンの終了時に墓地に置かれる
    if (o.zone === "battlefield") {
      o.perm.push({ p: 2, t: -2, kw: ["速攻"] });
      o.hyakkiDoomAfter = this.turn;
    }
    // その後、支払いでタップしたマナゾーンのカードを墓地に置く
    for (const m of paid) this.move(m, "graveyard");
    if (paid.length) this.addLog(`支払いに使ったマナゾーンのカード${paid.length}枚(${paid.map((m) => m.card.name).join("、")})が墓地に置かれた`, p);
    const h = hyakkiOf(o.card)!;
    if (h.then?.length) this.pendingTriggers.push({ obj: o, ability: { a: "trigger", on: "etb", effects: h.then, ...(h.targets ? { targets: h.targets } : {}) }, controller: p });
  }

  /** 生成したカードを戦場に出す(速攻) */
  private genToBattlefield(card: Card, p: PlayerId, haste: boolean) {
    const o = this.newObj(card, p, "exile");
    o.generated = true;
    this.enterBattlefield(o, p);
    if (haste) o.perm.push({ p: 0, t: 0, kw: ["速攻"] });
    return o;
  }

  /** 狐火をインスタントとして使ったとき:純白の妖狐 ミナモ(裏面を出す)と、ミナモの加護のカウント */
  private async onFoxInstant(p: PlayerId, c: Card) {
    const pl = this.players[p];
    if (c.back && isCreatureCard(c.back) && this.sources(p).some((s) => this.activeAbilities(s).some((a) => a.a === "static" && a.st.s === "foxBack"))) {
      this.genToBattlefield(c.back, p, true);
      this.addLog(`${c.name}の裏面《${c.back.name}》が速攻を得て戦場に出た`, p);
    }
    if (pl.minamoCount !== undefined && pl.blessings.includes(BLESSING_MINAMO)) {
      pl.minamoCount--;
      if (pl.minamoCount > 0) this.addLog(`ミナモの加護:残り${pl.minamoCount}`, p);
      else {
        pl.blessings = pl.blessings.filter((b) => b !== BLESSING_MINAMO);
        pl.minamoCount = undefined;
        if (pl.minamoCard) {
          this.addLog(`ミナモの加護が破壊され、《${pl.minamoCard.name}》が速攻を得て戦場に出た`, p);
          this.genToBattlefield(pl.minamoCard, p, true);
        }
      }
    }
  }

  /** 支払いでタップしたマナゾーンのカード(百鬼顕現が使う) */
  private lastPaidMana: Obj[] = [];

  // ------------------------------------------------------------ 罠・任務(第13弾)
  /** 罠を仕掛けるコスト(加護《王の継承》で{1}少なくなる) */
  trapSetCost(p: PlayerId, o: Obj): string {
    return reduceGeneric(o.card.cost, this.players[p].blessings.includes(BLESSING_HEIR) ? 1 : 0);
  }

  /** 裏向きの罠を発動できるか(仕掛けた次のターンから。加護《迷宮の回廊》なら仕掛けたターンでも) */
  trapReady(p: PlayerId, o: Obj): boolean {
    if (o.zone !== "battlefield" || !o.faceDown || !isTrapCard(o.card) || o.rearmedTurn === this.turn) return false;
    return (o.setTurn ?? -1) < this.turn || this.players[p].blessings.includes(BLESSING_LABYRINTH);
  }

  /** 罠を裏向きで戦場に置く(コストは払い済み) */
  private placeTrap(p: PlayerId, o: Obj) {
    this.move(o, "battlefield", { controller: p });
    o.faceDown = true;
    o.setTurn = this.turn;
  }

  private async setTrap(p: PlayerId, o: Obj) {
    if (!await this.pay(p, this.trapSetCost(p, o), 0)) return;
    this.usedCards.add(o.card.id);
    this.placeTrap(p, o);
    const pl = this.players[p];
    pl.trapsSetThisTurn++;
    this.addLog("罠を1枚、裏向きで仕掛けた", p);
    // 加護《迷宮の回廊》:各ターン最初に罠を仕掛けたとき、カードを1枚引く
    if (pl.trapsSetThisTurn === 1 && pl.blessings.includes(BLESSING_LABYRINTH)) {
      this.addLog(`加護《${BLESSING_LABYRINTH}》:カードを1枚引いた`, p);
      this.draw(p, 1);
    }
  }

  /** 罠の効果を使う。flip なら裏向きから発動(コストなし)、そうでなければ起動コストを払う。preset は決まった対象(誘発のとき) */
  private async useTrap(p: PlayerId, o: Obj, flip: boolean, preset?: TargetRef[]) {
    const tr = trapOf(o.card)!;
    const effects = tr.effects;
    const targets = preset ?? (await this.chooseTargets(p, tr.targets ?? [], o, effects));
    if (!targets) return;
    if (!flip && !await this.pay(p, tr.cost, 0)) return;
    this.usedCards.add(o.card.id);
    const pl = this.players[p];
    const tgt = targets.length ? `(対象:${targets.map((t) => this.describeRef(t)).join("、")})` : "";
    if (flip) {
      o.faceDown = false;
      this.addLog(`罠《${o.card.name}》を発動した${tgt}`, p);
      this.gainApplause(p, "呪い", 1, false);
      this.queueTriggers("trapUse", this.sources(p));
      // 加護《呪われた財宝》
      if (pl.blessings.includes(BLESSING_TREASURE)) {
        this.players[this.other(p)].life -= 1;
        this.gainLife(p, 1);
        this.addLog(`加護《${BLESSING_TREASURE}》:${this.players[this.other(p)].name}は1点失い、1点のライフを得た`, p);
      }
    } else this.addLog(`${o.card.name}の罠の効果を使った${tgt}`, p);
    // 加護《不死の王墓》:ファラオの呪いを2消費して、裏向きのままにする
    if (pl.applauseGains.includes(BLESSING_TOMB) && (pl.applause["呪い"] ?? 0) >= 2) {
      if (await this.askYesNo(p, `ファラオの呪い《${BLESSING_TOMB}》:ファラオの呪いを2消費して、《${o.card.name}》を裏向きのままにしますか?(次のターンから、また発動できる)`, "blessing", o)) {
        this.spendApplause(p, "呪い", 2);
        o.faceDown = true;
        o.setTurn = this.turn;
        o.rearmedTurn = this.turn;
        this.addLog(`ファラオの呪い《${BLESSING_TOMB}》:罠を裏向きに戻した`, p);
      }
    }
    const ability: Ability = { a: "activated", cost: {}, effects, ...(tr.targets ? { targets: tr.targets } : {}) };
    this.stack.push({ id: this.stackId++, kind: "activated", obj: o, controller: p, ability, targets, burned: false, burnCount: 0, kicked: false, dashed: false, flashback: false, x: 0 });
  }

  /** 「〜とき」の罠の機会(相手のクリーチャーが出たとき・相手がカードを引いたとき) */
  private trapEvents: { kind: "oppEnter" | "oppDraw"; owner: PlayerId; uid?: number }[] = [];

  private pushTrapEvent(kind: "oppEnter" | "oppDraw", owner: PlayerId, uid?: number) {
    if (this.turn < 1) return;
    if (!this.players[owner].battlefield.some((o) => trapOf(o.card)?.on === kind)) return;
    this.trapEvents.push({ kind, owner, uid });
  }

  private async processTrapEvents() {
    while (this.trapEvents.length) {
      const ev = this.trapEvents.shift()!;
      const p = ev.owner;
      for (const o of [...this.players[p].battlefield]) {
        const tr = trapOf(o.card);
        if (!tr || tr.on !== ev.kind || o.zone !== "battlefield") continue;
        // 表向きの罠は使えない(仕掛け直してから)
        const flip = true;
        if (!o.faceDown || !this.trapReady(p, o)) continue;
        let preset: TargetRef[] = [];
        if (ev.kind === "oppEnter") {
          const c = ev.uid !== undefined ? this.find(ev.uid) : undefined;
          if (!c || c.zone !== "battlefield" || !this.targetable(c, p)) continue;
          preset = [{ kind: "obj", uid: c.uid, zone: "battlefield" }];
        }
        const what = ev.kind === "oppEnter" ? `${this.find(ev.uid!)?.card.name}が出た` : "相手がカードを引いた";
        const how = flip ? "発動しますか?(コストなし)" : `${tr.cost}を払って使いますか?`;
        const subject = ev.uid !== undefined ? this.find(ev.uid) : undefined;
        if (await this.askYesNo(p, `${what}。罠《${o.card.name}》を${how}`, "trap", o, subject)) await this.useTrap(p, o, flip, preset);
      }
    }
  }

  /** 任務を進める(自分の任務1つを選ぶ)。メジャイの長がいれば2回 */
  private async advanceQuest(p: PlayerId, n = 1) {
    const quests = this.players[p].battlefield.filter((o) => questOf(o.card) && !o.faceDown);
    if (!quests.length) return;
    const double = this.sources(p).some((s) => this.activeAbilities(s).some((a) => a.a === "static" && a.st.s === "questDouble"));
    const times = n * (double ? 2 : 1);
    for (let i = 0; i < times; i++) {
      const live = quests.filter((o) => o.zone === "battlefield");
      if (!live.length) return;
      const [q] = await this.askCards(p, "進める任務を選んでください", live, 1, "quest");
      if (q) await this.questTick(p, q);
    }
  }

  /** 任務カウンターを1つ置き、規定の数になったら達成する */
  private async questTick(p: PlayerId, o: Obj) {
    const q = questOf(o.card);
    if (!q || o.zone !== "battlefield") return;
    o.quest = (o.quest ?? 0) + 1;
    this.addLog(`任務《${o.card.name}》が進んだ(${o.quest}/${q.n})`, p);
    if (o.quest < q.n) return;
    this.addLog(`任務《${o.card.name}》を達成した`, p);
    this.usedCards.add(o.card.id);
    const pl = this.players[p];
    pl.questsDone++;
    const item: StackItem = { id: this.stackId++, kind: "trigger", obj: o, controller: p, ability: { a: "activated", cost: {}, effects: q.reward }, targets: [], burned: false, burnCount: 0, kicked: false, dashed: false, flashback: false, x: 0 };
    this.move(o, "graveyard");
    await this.runEffects(q.reward, { item, legal: [] });
    for (const src of this.sources(p)) this.queueTriggers("questDone", [src]);
  }

  /** マナゾーンに置く(チャージや効果)。チャージ時能力が誘発する */
  private putIntoMana(o: Obj, p: PlayerId, tapped?: boolean) {
    this.move(o, "mana", { tapped: tapped || undefined });
    // チャージ時の能力でマナゾーンに置かれたカードのチャージ時は誘発しない(連鎖しない)
    if (!this.inChargeTrigger)
      for (const ab of abilitiesOf(o.card)) {
        if (ab.a === "trigger" && ab.on === "charge") this.pendingTriggers.push({ obj: o, ability: ab, controller: p });
      }
    this.queueTriggers("manaEnter", this.sources(p));
  }

  private async cast(p: PlayerId, o: Obj, from: CastFrom) {
    // 開顕:コストが0以下まで軽減されているなら、裏面で唱えてもよい(第14弾)
    if (o.card.back && abilityOf(o.card, "kaiken") && from === "hand" && manaValue(this.effectiveCost(p, o, from) ?? o.card.cost) === 0) {
      if (await this.askYesNo(p, `開顕:${o.card.name}を裏面《${o.card.back.name}》で唱えますか?`, "may", o)) {
        o.front = o.card;
        o.card = o.card.back;
        o.viaKaiken = true;
        this.addLog(`開顕:${o.front.name}を裏面《${o.card.name}》で唱える`, p);
      }
    }
    const c = o.card;
    let cost = (o.viaKaiken || this.freeCastUid === o.uid ? "" : this.effectiveCost(p, o, from)) ?? c.cost;
    const paying = !o.viaKaiken && this.freeCastUid !== o.uid && this.lotusAltUid !== o.uid;
    // 赤冠龍 チチルウェイ:元々のパワーが1のクリーチャーをタップして軽くする
    if (paying && abilityOf(c, "tapOnes") && from !== "mana") {
      this.noTapOnes = true;
      const base = this.effectiveCost(p, o, from) ?? c.cost;
      this.noTapOnes = false;
      const cands = this.tapOnesCandidates(p, o);
      const n = Math.min(cands.length, genericOf(base));
      cost = base;
      if (n > 0) {
        const picked = await this.askCards(p, `${c.name}:タップする元々のパワーが1のクリーチャーを${n}体選んでください(1体につきコストが{1}少なくなる)`, cands, n, "altTap");
        for (const x of picked) x.tapped = true;
        cost = reduceGeneric(base, picked.length);
        this.addLog(`${c.name}:${picked.map((x) => x.card.name).join("、")}をタップして、コストを{${picked.length}}少なくした`, p);
      }
    }
    // 耽美竜 パピリオニッサ キュアネア:手札と墓地のインスタントとソーサリーを追放して軽くする
    if (paying && abilityOf(c, "papiExile") && from === "hand") {
      this.papiPick = 0;
      const base = this.effectiveCost(p, o, from) ?? c.cost;
      this.papiPick = undefined;
      const cands = this.papiCandidates(p, o);
      let minK = 0;
      while (minK < cands.length && !this.canPay(p, reduceGeneric(base, minK))) minK++;
      let k = minK;
      if (cands.length > minK) {
        k = await this.ask<number>(p, { kind: "number", prompt: `${c.name}:手札と墓地のインスタントとソーサリーを何枚追放しますか?(1枚につきコストが{1}少なくなり、+1/+1カウンターが1個置かれる)`, min: minK, max: cands.length, obj: o });
        k = Math.max(minK, Math.min(cands.length, Math.floor(k ?? minK)));
      }
      const picked = k >= cands.length ? [...cands] : await this.askCards(p, `${c.name}:追放するインスタントとソーサリーを${k}枚選んでください`, cands, k, "pick");
      for (const x of picked) this.move(x, "exile");
      if (picked.length) this.addLog(`${c.name}:${picked.map((x) => x.card.name).join("、")}を追放した`, p);
      o.papiN = picked.length;
      cost = reduceGeneric(base, picked.length);
    }
    // 払う色を選ぶ(第16a弾:混成マナの色で効果が変わる)
    if (abilityOf(c, "paidChoice") && cost) {
      const m = cost.match(/\{([WUBRG])\/([WUBRG])\}/);
      if (m) {
        const cols = ([m[1], m[2]] as Color[]).filter((col) => this.canPay(p, withPaid(cost, col), 0, from === "mana" ? o : undefined));
        const col = cols.length <= 1 ? cols[0] ?? (m[1] as Color) : await this.ask<Color>(p, { kind: "color", prompt: `${c.name}:混成マナをどちらの色で払いますか?(払った色で効果が変わる)`, options: cols, source: o });
        o.paidColor = cols.includes(col) ? col : cols[0] ?? (m[1] as Color);
        cost = withPaid(cost, o.paidColor);
        this.addLog(`${c.name}の混成マナを${COLOR_JA[o.paidColor]}で払う`, p);
      }
    }
    const exclude = from === "mana" ? o : undefined;
    let x = 0;
    if (cost.includes("{X}")) {
      const max = this.maxX(p, cost, exclude);
      x = max === 0 ? 0 : await this.ask<number>(p, { kind: "number", prompt: `${c.name}:Xの値を決めてください`, min: 0, max });
      x = Math.max(0, Math.min(max, Math.floor(x)));
    }
    if (abilityOf(c, "oppHandX")) x = this.players[this.other(p)].hand.length;
    if (abilityOf(c, "endBeginX")) x = Math.max(0, this.players[p].mana.length - 1);
    // 焦土竜:インスタントのタイミングで唱えたか(ソーサリーを唱えられないとき)
    o.instantCast = !this.sorcerySpeed(p);
    let sp = spellAbility(c);
    // モード呪文:使えるモードから1つ選ぶ
    if (sp?.modes) {
      const usable = sp.modes.filter((m) => (m.targets ?? []).every((t) => this.targetOptions(t, p).length > 0) && (!m.pay || this.canPay(p, withPaid(cost, m.pay), x, exclude)) && (!m.extra || this.canPay(p, cost + m.extra, x, exclude)));
      if (!usable.length) return;
      const idx =
        usable.length === 1
          ? 0
          : await this.ask<number>(p, { kind: "mode", prompt: `${c.name}:モードを1つ選んでください`, options: usable.map((m) => m.label), source: o, modes: usable });
      const mode = usable[Math.max(0, Math.min(usable.length - 1, Math.floor(idx ?? 0)))];
      this.addLog(`${c.name}:「${mode.label}」を選んだ`, p);
      // 払った色で効果が変わるカード:混成の記号をその色で払う
      if (mode.pay) cost = withPaid(cost, mode.pay);
      // 放題:選んだモードの追加コストを払う
      if (mode.extra) cost = cost + mode.extra;
      sp = { a: "spell", effects: mode.effects, ...(mode.targets ? { targets: mode.targets } : {}) };
    }
    const specs = isAura(c) ? [AURA_TARGET] : sp?.targets ?? [];
    const targets = await this.chooseTargets(p, specs, o, sp?.effects ?? []);
    if (!targets) return;
    let burnCount = 0;
    const b = burnAbility(c);
    const manaLeft = this.players[p].mana.filter((m) => m !== o).length;
    if (b && b.upTo) {
      const max = Math.min(b.n, manaLeft);
      if (max > 0) {
        const n = await this.ask<number>(p, { kind: "number", prompt: `${c.name}:烈燃 何枚燃焼しますか?(マナゾーンのカードを墓地に置く)`, min: 0, max, reason: "burn", obj: o });
        burnCount = Math.max(0, Math.min(max, Math.floor(n || 0)));
      }
    } else if (b && manaLeft >= b.n) {
      if (await this.askYesNo(p, `${c.name}:燃焼 ${b.n}(マナゾーンのカードを${b.n}枚墓地に置く)を行いますか?`, "burn", o)) burnCount = b.n;
    }
    const burned = burnCount > 0;
    let kicked = false;
    const k = abilityOf(c, "kicker");
    if (k && this.canPay(p, cost + k.cost, x, exclude)) {
      kicked = await this.askYesNo(p, `${c.name}:追加払い ${k.cost} を支払いますか?`, "kicker", o);
      if (kicked) cost = cost + k.cost;
    }
    // 純色払い:同じ1色のマナだけで払う
    let only: Color | undefined;
    if (abilityOf(c, "pureCost")) {
      const colors = this.pureColors(p, cost, x, exclude);
      if (!colors.length) return;
      only = colors.length === 1 ? colors[0] : await this.ask<Color>(p, { kind: "color", prompt: `${c.name}:純色払い。支払う色を選んでください`, options: colors, source: o });
      if (!colors.includes(only)) only = colors[0];
      o.paidColor = only;
      this.addLog(`${c.name}を${COLOR_JA[only]}のマナだけで支払う`, p);
    }
    this.lastPaidMana = [];
    if (!await this.pay(p, cost, x, exclude, only)) return;
    // 燈海竜:支払った{U}の数。白鎖竜:不特定マナを支払ったカードの色を得る({W}の分の1枚は数えない)
    const paidCards = [...this.lastPaidMana];
    o.paidBlue = paidCards.filter((m) => manaColors(m).includes("U")).length;
    if (abilityOf(c, "custos")) {
      const rest = [...paidCards];
      const wi = rest.findIndex((m) => manaColors(m).includes("W"));
      if (wi >= 0) rest.splice(wi, 1);
      const got = [...new Set(rest.flatMap((m) => manaColors(m)))];
      o.gainedColors = got;
      if (got.length) this.addLog(`${c.name}は支払ったマナの色(${got.map((x) => COLOR_JA[x]).join("・")})を得た`, p);
    }
    if (burned) {
      const opts = this.players[p].mana.filter((m) => m !== o);
      const picked = await this.askCards(p, `燃焼:墓地に置くマナゾーンのカードを${burnCount}枚選んでください`, opts, burnCount, "burn");
      for (const m of picked) this.move(m, "graveyard");
    }
    this.move(o, "stack");
    this.usedCards.add(c.id);
    if (c.name.includes("ネル") && this.players[p].nellNext) this.players[p].nellNext = undefined;
    // 第17弾:このターンに唱えた呪文の数(震律竜)、夜襲竜の印、目覚まし時計で数を0に戻す、果敢
    const caster = this.players[p];
    caster.castThisTurn = (caster.castThisTurn ?? 0) + 1;
    if (abilityOf(c, "nightRaid") && this.active !== p) o.nightTurn = this.turn;
    if (abilityOf(c, "alarmCost")) caster.removedCounters = 0;
    if (!isCreatureCard(c)) this.prowess(p);
    if (cardColors(c.cost).includes("R")) caster.redCastThisTurn = (caster.redCastThisTurn ?? 0) + 1;
    if (isInstantCard(c) || isSorceryCard(c)) {
      this.players[p].spellsThisTurn++;
      // 狂気:青か赤のインスタントかソーサリー
      if (cardColors(c.cost).some((x) => x === "U" || x === "R")) this.gainApplause(p, "狂気", 1, true);
    }
    // 狐火をインスタントとして使った(第14弾)
    if (isInstantCard(c) && (c.subtype ?? "").split("・").includes("狐火")) await this.onFoxInstant(p, c);
    // 「唱えたとき」(呪文より先に解決する。打ち消されても失われない)
    for (const ab of abilitiesOf(c)) if (ab.a === "trigger" && ab.on === "castSelf") this.pendingTriggers.push({ obj: o, ability: ab, controller: p });
    const item: StackItem = {
      id: this.stackId++,
      kind: "spell",
      obj: o,
      controller: p,
      ability: sp ?? null,
      targets,
      burned,
      burnCount,
      kicked,
      dashed: from === "dash",
      flashback: from === "graveyard",
      x,
      firstCast: caster.castThisTurn === 1,
    };
    this.stack.push(item);
    const tgt = targets.length ? `(対象:${targets.map((t) => this.describeRef(t)).join("、")})` : "";
    const how = from === "extra" ? (abilityOf(c, "vaultCast") ? "秘蔵庫から" : "大喝采に応えて秘蔵庫から") : from === "mana" ? "マナ解放で" : from === "graveyard" ? "再演で" : from === "dash" ? "疾駆で" : cost === "" && c.cost !== "" ? (abilityOf(c, "free") && this.cond(abilityOf(c, "free")!.if, p) ? "零式で" : "コスト0で") : "";
    this.addLog(`${c.name}を${how}唱えた${burned ? `(燃焼${burnCount}枚)` : ""}${kicked ? "(追加払い)" : ""}${x ? `(X=${x})` : ""}${tgt}`, p);
    for (const src of this.sources(p))
      for (const ab of this.activeAbilities(src)) {
        if (ab.a !== "trigger") continue;
        if (ab.on === "castSpell" && (isInstantCard(c) || isSorceryCard(c))) this.pendingTriggers.push({ obj: src, ability: ab, controller: p });
        if (ab.on === "cast" && matchFilter(c, ab.filter)) this.pendingTriggers.push({ obj: src, ability: ab, controller: p });
      }
    await this.nebulaCheck(item);
  }

  /** 夜霧竜 ネブラ ノクティス(霧隠れ):これを対象にする呪文や能力がスタックに置かれたら、追放してもよい */
  private async nebulaCheck(item: StackItem | undefined) {
    if (!item) return;
    for (const t of item.targets) {
      if (t.kind !== "obj") continue;
      const o = this.find(t.uid);
      if (!o || o.zone !== "battlefield" || !abilityOf(o.card, "nebulaHide")) continue;
      if (!(await this.askYesNo(o.controller, `霧隠れ:${item.obj.card.name}が${o.card.name}を対象にしています。${o.card.name}を追放して霧に隠れますか?(次のアップキープの終わりに戻る)`, "may", o))) continue;
      this.move(o, "exile");
      if ((o.zone as Zone) !== "exile") continue;
      this.nebulaReturns.push({ o, after: this.turn });
      this.addLog(`${o.card.name}は霧に隠れた`, o.owner);
    }
  }

  private async activate(p: PlayerId, o: Obj, index: number) {
    const a = abilitiesOf(o.card)[index] as Extract<Ability, { a: "activated" }>;
    const targets = await this.chooseTargets(p, a.targets ?? [], o, a.effects);
    if (!targets) return;
    if (a.cost.mana && !await this.pay(p, a.cost.mana, 0, a.cost.tap ? o : undefined)) return;
    if (a.cost.tap) o.tapped = true;
    if (a.cost.stunSelf) {
      o.stun = Math.max(0, (o.stun ?? 0) - a.cost.stunSelf);
      this.noteRemoved(a.cost.stunSelf);
    }
    if (a.cost.life) {
      this.players[p].life -= a.cost.life;
      this.addLog(`${a.cost.life}点のライフを支払った`, p);
    }
    if (a.cost.sac) {
      const [victim] = await this.askCards(p, "生け贄に捧げるクリーチャーを選んでください", this.sacOptions(p, a.cost), 1, "sacCost");
      if (victim) this.sacrifice(victim, p);
    }
    if (a.cost.sacSelf) this.sacrifice(o, p);
    if (a.cost.applause) this.spendApplause(p, a.cost.applause.cat, a.cost.applause.n);
    if (a.cost.discard) {
      const picked = await this.askCards(p, `捨てるカードを${a.cost.discard}枚選んでください`, this.players[p].hand, a.cost.discard, "discard");
      for (const x of picked) {
        this.move(x, "graveyard");
        this.addLog(`${x.card.name}を捨てた`, p);
      }
    }
    this.usedCards.add(o.card.id);
    if (a.oncePerTurn) this.onceUsed.add(`act:${o.uid}:${index}`);
    // 生け贄に捧げるだけの起動型能力(効果は「生け贄に捧げられたとき」の誘発で起きる)
    if (!a.effects.length) return;
    this.stack.push({ id: this.stackId++, kind: "activated", obj: o, controller: p, ability: a, targets, burned: false, burnCount: 0, kicked: false, dashed: false, flashback: false, x: 0 });
    this.addLog(`${o.card.name}の能力を起動した`, p);
    await this.nebulaCheck(this.stack[this.stack.length - 1]);
  }

  // ------------------------------------------------------------ 誘発
  private queueTriggers(on: TriggerEvent, objs: Obj[]) {
    for (const o of objs)
      for (const ab of this.activeAbilities(o)) if (ab.a === "trigger" && ab.on === on) this.pendingTriggers.push({ obj: o, ability: ab, controller: o.controller });
  }

  /** 伝説:同じ名前の伝説が2つ以上あれば、どれを残すか選ぶ(第16a弾から) */
  private legendPending = false;
  private async resolveLegends() {
    if (!this.legendPending) return;
    this.legendPending = false;
    for (const [i, pl] of this.players.entries()) {
      const groups = new Map<string, Obj[]>();
      for (const o of pl.battlefield) if (isLegendary(o.card)) groups.set(o.card.name, [...(groups.get(o.card.name) ?? []), o]);
      for (const [name, list] of groups) {
        if (list.length < 2) continue;
        // 新しいものを先に並べる(CPUは新しいほうを残す)
        const opts = [...list].reverse();
        const [keep] = await this.askCards(i as PlayerId, `伝説:${name}は1つしか置けません。残すものを選んでください`, opts, 1, "legend");
        // 自分で選んで墓地に置く(対戦相手によって離れたのではない)
        const prev = this.curCtl;
        this.curCtl = i as PlayerId;
        for (const o of list) if (o !== (keep ?? opts[0])) this.move(o, "graveyard");
        this.curCtl = prev;
        this.addLog(`伝説:${name}を1つ残し、ほかを墓地に置いた`, i as PlayerId);
      }
    }
    this.checkState();
  }

  private async flushTriggers() {
    await this.completeGalvas();
    await this.resolveLegends();
    await this.processTrapEvents();
    while (this.pendingTriggers.length || this.trapEvents.length) {
      await this.processTrapEvents();
      if (!this.pendingTriggers.length) continue;
      // 手番のプレイヤーの誘発を先にスタックに置く(後に解決される)
      const list = this.pendingTriggers.splice(0);
      list.sort((a, b) => (a.controller === this.active ? 0 : 1) - (b.controller === this.active ? 0 : 1));
      for (const t of list) {
        const ab = t.ability;
        if (ab.if && !this.cond(ab.if, t.controller, t.obj.burned, t.obj.kicked, t.obj)) continue;
        // 陰謀が働くとき、《連剣の鉄茨》をコストを払わずに唱えてもよい(第16a弾)
        if (ab.on === "anyEndStep" && ab.if === "intrigue") await this.offerFreeOnIntrigue(t.controller);
        // 「1ターンに1回」の誘発
        if (ab.oncePerTurn) {
          const key = `${t.obj.uid}:${abilitiesOf(t.obj.card).indexOf(ab)}`;
          if (this.onceUsed.has(key)) continue;
          this.onceUsed.add(key);
        }
        // 燃焼・追加払いしたときだけの効果しかない誘発は、していなければ置かない
        if (ab.effects.every((e) => e.if === "burned") && !t.obj.burned) continue;
        if (ab.effects.every((e) => e.if === "kicked") && !t.obj.kicked) continue;
        const targets = await this.chooseTargets(t.controller, ab.targets ?? [], t.obj, ab.effects);
        if (!targets) continue;
        this.stack.push({
          id: this.stackId++,
          kind: "trigger",
          obj: t.obj,
          controller: t.controller,
          ability: ab,
          targets,
          burned: t.obj.burned,
          burnCount: t.obj.burnCount,
          kicked: t.obj.kicked,
          dashed: false,
          flashback: false,
          x: 0,
        });
        await this.nebulaCheck(this.stack[this.stack.length - 1]);
      }
      this.update();
    }
  }

  // ------------------------------------------------------------ 解決
  private async resolveTop() {
    const item = this.stack[this.stack.length - 1];
    if (!item) return;
    if (item.targets.length && (await this.wardCounters(item))) return;
    const c = item.obj.card;
    if (item.kind === "spell") {
      this.stack.pop();
      this.lastResolved = item;
      if (isPermanentCard(c)) {
        if (isAura(c)) {
          const t = item.targets[0];
          if (!t || !this.stillLegal(t, AURA_TARGET, item.controller)) {
            this.addLog(`${c.name}は対象がいなくなり、墓地に置かれた`, item.controller);
            this.move(item.obj, "graveyard");
            return;
          }
          this.move(item.obj, "battlefield", { controller: item.controller });
          item.obj.attachedTo = (t as { uid: number }).uid;
          this.addLog(`${c.name}が${this.describeRef(t)}につけられた`, item.controller);
          this.entered(item.obj);
          return;
        }
        // 召喚して(唱えて)出た(第16a弾:アナライザーの「召喚したとき」)
        item.obj.summoned = true;
        // 夜霧竜 ネブラ ノクティス:手札から出たターンは夜の霧
        if (abilityOf(c, "nebulaFog")) {
          this.fogTurn = this.turn;
          this.addLog(`夜の霧が立ちこめた:このターン、パーマネントもプレイヤーも対象にも選ぶこともできない`, item.controller);
        }
        this.enterBattlefield(item.obj, item.controller, item.burned, item.x, item.kicked, item.burnCount, item.dashed);
        return;
      }
      await this.runAbility(item);
      // おわりのはじまり:墓地ではなく追放領域へ
      if (item.obj.zone === "stack") this.move(item.obj, item.flashback || abilityOf(c, "endBeginX") ? "exile" : "graveyard");
      return;
    }
    this.stack.pop();
    await this.runAbility(item);
  }

  private enterBattlefield(o: Obj, controller: PlayerId, burned = false, x = 0, kicked = false, burnCount = 0, dashed = false) {
    this.move(o, "battlefield", { controller });
    o.anchorUntil = undefined;
    // 留まる:次の対戦相手のターンの終了時まで戦場を離れず、その終了時にマナゾーンへ
    if (abilityOf(o.card, "anchor")) o.anchorUntil = this.active === controller ? this.turn + 1 : this.turn + 2;
    o.sick = true;
    o.burned = burned;
    o.burnCount = burnCount;
    o.kicked = kicked;
    o.dashed = dashed;
    if (dashed) o.perm.push({ p: 0, t: 0, kw: ["速攻"] });
    o.x = x;
    // 第17弾:パピリオニッサは追放した数の+1/+1カウンター、セミソムヌスはタップ状態で麻痺カウンター99個
    if (o.papiN) {
      o.counters += o.papiN;
      o.papiN = undefined;
    }
    if (abilityOf(o.card, "semisomnus")) {
      o.tapped = true;
      o.stun = 99;
    }
    this.addLog(`${o.card.name}が戦場に出た`, controller);
    this.entered(o);
  }

  /** 戦場に出たときの誘発(自身と、他のパーマネントの「〜が出るたび」) */
  /** 資源トークンを1つ生成して、場の山に置く */
  private putPile(card: Card, p: PlayerId) {
    const o = this.newObj(card, p, "battlefield");
    o.generated = true;
    this.players[p].battlefield.push(o);
    this.entered(o);
  }

  /** まとめて場を離れる(山ごと) */
  private wholePile = false;

  /** 資源トークンを山に重ねる。重ねたら true */
  private mergePile(o: Obj): boolean {
    if (!o.card.pile || o.zone !== "battlefield") return false;
    const pl = this.players[o.controller];
    const pile = pl.battlefield.find((x) => x !== o && x.card.name === o.card.name && x.card.pile);
    if (!pile) return false;
    pile.pile = (pile.pile ?? 1) + (o.pile ?? 1);
    pl.battlefield.splice(pl.battlefield.indexOf(o), 1);
    o.zone = "limbo";
    this.addLog(`${pile.card.name}が山に重なった(×${pile.pile})`, o.controller);
    return true;
  }

  private entered(o: Obj) {
    if (this.mergePile(o)) return;
    if (isHero(o.card)) this.players[o.controller].heroes.add(o.card.name);
    if (isCreatureCard(o.card)) this.pushTrapEvent("oppEnter", this.other(o.controller), o.uid);
    this.hospitalityEnter(o);
    this.queueTriggers("etb", [o]);
    for (const src of this.sources(o.controller)) {
      if (src === o) continue;
      for (const ab of this.activeAbilities(src))
        if (ab.a === "trigger" && ab.on === "allyEnter" && matchFilter(o.card, ab.filter, this.colorsOf(o)))
          this.pendingTriggers.push({ obj: src, ability: ab, controller: src.controller });
    }
  }

  /** ライフを得る(ライフを得たときの誘発つき) */
  gainLife(p: PlayerId, n: number) {
    if (n <= 0) return;
    this.faithLife(p, this.players[p].life, this.players[p].life + n);
    this.players[p].life += n;
    this.players[p].lifeGainedThisTurn = (this.players[p].lifeGainedThisTurn ?? 0) + n;
    this.players[p].gainSeq = ++this.evSeq;
    this.queueTriggers("lifeGain", this.sources(p));
    // 吸精虫 ヒルド:+1/+1カウンター1個。溢精竜 アビッスス フレンス:得た点数の+1/+1カウンター
    for (const o of this.players[p].battlefield) {
      if (abilityOf(o.card, "hirudo")) o.counters += 1;
      if (abilityOf(o.card, "furensGain")) o.counters += n;
    }
  }

  /** チャージ時の能力を解決している最中か(その能力でマナゾーンに置かれたカードのチャージ時は誘発しない) */
  /** このターンに使った「1ターンに1回」の誘発 */
  private onceUsed = new Set<string>();
  /** 第16b弾:セラフィナが追放したカード(セラフィナの uid ごと)、効果を解決しているプレイヤー、戻すもの、完成するガルヴァス */
  private sealed = new Map<number, { controller: PlayerId; returnTurn: number; cards: Obj[] }>();
  private curCtl: PlayerId | undefined;
  private selfExiling: number | undefined;
  private pendingReturns: number[] = [];
  private galvasPending = new Set<Obj>();

  private inChargeTrigger = false;

  private async runAbility(item: StackItem) {
    const ab = item.ability;
    if (!ab || !("effects" in ab)) return;
    if (ab.a === "trigger" && ab.on === "charge") {
      this.inChargeTrigger = true;
      try {
        await this.runAbilityBody(item, ab);
      } finally {
        this.inChargeTrigger = false;
      }
      return;
    }
    await this.runAbilityBody(item, ab);
  }

  private async runAbilityBody(item: StackItem, ab: Extract<Ability, { effects: Effect[] }>) {
    const specs = "targets" in ab && ab.targets ? ab.targets : [];
    const legal = item.targets.map((t, i) => this.stillLegal(t, specs[i], item.controller));
    if (specs.length && legal.every((l) => !l)) {
      this.addLog(`${item.obj.card.name}は対象が不正になり、効果を発揮しなかった`, item.controller);
      return;
    }
    if (ab.a === "trigger" && ab.if && !this.cond(ab.if, item.controller, item.burned, item.kicked, item.obj)) return;
    const prevCtl = this.curCtl;
    this.curCtl = item.controller;
    try {
      await this.runEffects(ab.effects, { item, legal });
    } finally {
      this.curCtl = prevCtl;
    }
  }

  private amount(n: Amount, ctx: Ctx): number {
    if (typeof n === "object" && n.count === "under") return ctx.item.obj.under?.length ?? 0;
    if (typeof n === "object" && n.count === "facetPower")
      return this.creatures(ctx.item.controller).filter((o) => o !== ctx.item.obj && this.isFacet(o)).reduce((s, o) => s + Math.max(0, this.power(o)), 0);
    return this.count(n, ctx.item.controller, ctx.item.x, ctx.item.burnCount);
  }

  private ref(ctx: Ctx, i: number | undefined): TargetRef | null {
    if (i === undefined) return null;
    if (!ctx.legal[i]) return null;
    return ctx.item.targets[i] ?? null;
  }

  private refObj(ctx: Ctx, i: number | undefined): Obj | null {
    const r = this.ref(ctx, i);
    if (!r || r.kind !== "obj") return null;
    return this.find(r.uid) ?? null;
  }

  private async runEffects(effects: Effect[], ctx: Ctx) {
    for (const e of effects) {
      const p = ctx.item.controller;
      if (e.if && !this.cond(e.if, p, ctx.item.burned, ctx.item.kicked, ctx.item.obj)) continue;
      if (e.unless && this.cond(e.unless, p, ctx.item.burned, ctx.item.kicked, ctx.item.obj)) continue;
      if (e.may) {
        if (!(await this.mayApply(e, ctx))) continue;
        const ok = await this.askYesNo(p, `${ctx.item.obj.card.name}:${effectSummary(e)}を行いますか?`, "may", ctx.item.obj);
        if (!ok) continue;
      }
      await this.runEffect(e, ctx);
      this.checkState();
    }
  }

  /** 「してもよい」の効果が実行できる状況か */
  private async mayApply(e: Effect, ctx: Ctx): Promise<boolean> {
    if ("tg" in e && typeof e.tg === "number") return !!this.ref(ctx, e.tg);
    return true;
  }

  private dealDamage(source: Obj | null, target: TargetRef | Obj, n: number, combat = false) {
    if (n <= 0) return;
    const srcName = source?.card.name ?? "";
    if ("uid" in target && "card" in target) {
      const o = target;
      if (o.zone !== "battlefield") return;
      // 黒煙竜 カリビアン-ティーチ:戦闘以外のダメージを受けない
      if (!combat && abilityOf(o.card, "combatOnly")) return;
      o.damage += n;
      if (source) o.lastHitBy = source.uid;
      // 叛雷竜:戦闘以外でダメージを受けるたび
      if (!combat) this.queueTriggers("noncombatDamaged", [o]);
      if (source && this.hasKw(source, "接死")) o.deathtouched = true;
    } else if (target.kind === "player") {
      this.faithLife(target.id, this.players[target.id].life, this.players[target.id].life - n);
      this.players[target.id].life -= n;
      if (!combat) this.addLog(`${srcName}が${this.players[target.id].name}に${n}点のダメージ`, source?.controller ?? null);
    } else if (target.kind === "obj") {
      const o = this.find(target.uid);
      if (o) this.dealDamage(source, o, n, combat);
      return;
    }
    if (source && source.zone === "battlefield" && this.hasKw(source, "絆魂")) this.gainLife(source.controller, n);
    if (source && source.zone === "battlefield" && isCreatureCard(source.card) && this.hasKw(source, "吸血")) source.counters += 1;
  }

  private destroy(o: Obj) {
    if (o.zone !== "battlefield") return;
    if (this.hasKw(o, "破壊不能")) {
      this.addLog(`${o.card.name}は破壊されなかった(破壊不能)`, o.controller);
      return;
    }
    if (abilityOf(o.card, "combatOnly")) {
      this.addLog(`${o.card.name}は破壊されなかった(戦闘以外では破壊されない)`, o.controller);
      return;
    }
    if (abilityOf(o.card, "effectImmune")) {
      this.addLog(`${o.card.name}は破壊されなかった(効果では戦場を離れない)`, o.controller);
      return;
    }
    this.die(o);
  }

  /** 生け贄に捧げる(「生け贄に捧げるたび」が誘発する) */
  private sacrifice(o: Obj, p: PlayerId) {
    if (o.zone !== "battlefield") return;
    // 虚竜 セミソムヌス:それをコントロールしているプレイヤーは生け贄にできない
    if ((abilityOf(o.card, "semisomnus") && o.controller === p) || abilityOf(o.card, "effectImmune")) {
      this.addLog(`${o.card.name}は生け贄にできない`, p);
      return;
    }
    this.addLog(`${o.card.name}を生け贄に捧げた`, p);
    // 悲劇:生け贄に捧げるか、トークンでないクリーチャーが死亡するたび(クリーチャーは die の側で数える)
    // 悲劇は黒か赤のものだけ
    if ((!isCreatureCard(o.card) || o.token) && this.colorsOf(o).some((x) => x === "B" || x === "R")) this.gainApplause(p, "悲劇", 1, true);
    const card = o.card;
    const colors = this.colorsOf(o);
    for (const src of this.sources(p))
      for (const ab of this.activeAbilities(src))
        if (ab.a === "trigger" && ab.on === "sacrifice" && src !== o && matchFilter(card, ab.filter, colors))
          this.pendingTriggers.push({ obj: src, ability: ab, controller: p });
    // ラストワード:このパーマネント自身の「生け贄に捧げられたとき」(破壊や死亡では誘発しない)
    for (const ab of abilitiesOf(card)) if (ab.a === "trigger" && ab.on === "sacrificed") this.pendingTriggers.push({ obj: o, ability: ab, controller: p });
    const prevSac = this.sacBy;
    this.sacBy = p;
    try {
      this.die(o);
    } finally {
      this.sacBy = prevSac;
    }
  }

  // ------------------------------------------------------------ リリース召喚(秘蔵庫)
  /** リリースに使えるカードと、そのとき数えるマナ総量(奉納を足す) */
  releaseFodder(p: PlayerId, target: Obj): { o: Obj; value: number }[] {
    const subs = (target.card.subtype ?? "").split("・");
    // 素材にできるもの:カードごとの指定(なければエンチャント)。奉納を持つものはいつでも使える
    const from = releaseOf(target.card)?.from ?? [{ type: "エンチャント" }];
    return this.players[p].battlefield
      .filter((o) => !o.token && (!!offeringOf(o.card) || from.some((f) => matchFilter(o.card, f, this.colorsOf(o)))))
      .map((o) => {
        const off = offeringOf(o.card);
        const bonus = off && (!off.sub || subs.includes(off.sub)) ? off.n : 0;
        return { o, value: (manaValue(o.card.cost) + bonus) * (o.pile ?? 1) };
      });
  }

  canRelease(p: PlayerId, o: Obj): boolean {
    const r = releaseOf(o.card);
    if (!r || o.zone !== "extra") return false;
    return this.releaseFodder(p, o).reduce((s, x) => s + x.value, 0) >= r.n;
  }

  private async releaseSummon(p: PlayerId, uid: number) {
    const pl = this.players[p];
    const o = pl.extra.find((x) => x.uid === uid);
    if (!o || !this.sorcerySpeed(p) || pl.releasedThisTurn || !this.canRelease(p, o)) return;
    const r = releaseOf(o.card)!;
    const fodder = this.releaseFodder(p, o);
    const ans = await this.ask<number[]>(p, {
      kind: "chooseSum",
      prompt: `${o.card.name}をリリース召喚します。リリースするカードを、マナ総量の合計が${r.n}以上になるように選んでください`,
      options: fodder.map((x) => x.o.uid),
      values: fodder.map((x) => x.value),
      min: r.n,
      target: o,
    });
    let picked = fodder.filter((x) => (ans ?? []).includes(x.o.uid));
    // 足りなければ、価値の低い順に補う(不正な答えへの備え)
    if (picked.reduce((s, x) => s + x.value, 0) < r.n)
      for (const x of [...fodder].sort((a, b) => a.value - b.value)) {
        if (picked.reduce((s, y) => s + y.value, 0) >= r.n) break;
        if (!picked.includes(x)) picked.push(x);
      }
    pl.releasedThisTurn = true;
    this.addLog(`${picked.map((x) => x.o.card.name).join("、")}をリリースし、${o.card.name}をリリース召喚した`, p);
    this.wholePile = true;
    for (const x of picked) this.sacrifice(x.o, p);
    this.wholePile = false;
    this.usedCards.add(o.card.id);
    this.enterBattlefield(o, p);
  }

  // ------------------------------------------------------------ 喝采とエントラータ(第9.5弾)
  /** 喝采を増やす。capped なら行動で溜まる分として1ターンの上限を守る。デッキに関係のないカテゴリーは溜まらない */
  gainApplause(p: PlayerId, cat: Applause, n: number, capped: boolean) {
    const pl = this.players[p];
    if (pl.applause[cat] === undefined || n <= 0) return;
    let add = n;
    if (capped) {
      add = Math.min(n, APPLAUSE_CAP[cat] - (pl.applauseThisTurn[cat] ?? 0));
      if (add <= 0) return;
      pl.applauseThisTurn[cat] = (pl.applauseThisTurn[cat] ?? 0) + add;
    }
    pl.applause[cat] = (pl.applause[cat] ?? 0) + add;
    pl.applauseTotal[cat] = (pl.applauseTotal[cat] ?? 0) + add;
    this.addLog(`${applauseName(cat)}+${add}(${pl.applause[cat]})`, p);
  }

  private spendApplause(p: PlayerId, cat: Applause, n: number) {
    const pl = this.players[p];
    pl.applause[cat] = Math.max(0, (pl.applause[cat] ?? 0) - n);
  }

  canEntrata(p: PlayerId, o: Obj): boolean {
    const en = entrataOf(o.card);
    const pl = this.players[p];
    return !!en && o.zone === "extra" && !pl.enteredThisTurn.has(o.uid) && (pl.applause[en.cat] ?? 0) >= en.n;
  }

  /** 大喝采:このゲームで得た喝采の累計が規定値以上か */
  ovationMet(p: PlayerId, c: Card): boolean {
    const cc = curtainOf(c);
    return !!cc?.ovation && (this.players[p].applauseTotal[cc.cat] ?? 0) >= cc.ovation;
  }

  /** カーテンコール:戦場の化身(base)の上に重ねて、座長本人を出す */
  canCurtain(p: PlayerId, o: Obj): boolean {
    const cc = curtainOf(o.card);
    const pl = this.players[p];
    return !!cc && o.zone === "extra" && !pl.enteredThisTurn.has(o.uid) && (pl.applause[cc.cat] ?? 0) >= cc.n && pl.battlefield.some((x) => x.card.id === cc.base);
  }

  private curtainCall(p: PlayerId, uid: number) {
    const pl = this.players[p];
    const o = pl.extra.find((x) => x.uid === uid);
    if (!o || !this.sorcerySpeed(p) || !this.canCurtain(p, o)) return;
    const cc = curtainOf(o.card)!;
    const base = pl.battlefield.find((x) => x.card.id === cc.base)!;
    this.spendApplause(p, cc.cat, cc.n);
    pl.enteredThisTurn.add(o.uid);
    this.addLog(`喝采【${cc.cat}】を${cc.n}消費し、${base.card.name}の上に重ねて、${o.card.name}がカーテンコールで現れた`, p);
    this.move(base, "extra");
    this.usedCards.add(o.card.id);
    this.enterBattlefield(o, p);
  }

  private entrata(p: PlayerId, uid: number) {
    const pl = this.players[p];
    const o = pl.extra.find((x) => x.uid === uid);
    if (!o || !this.sorcerySpeed(p) || !this.canEntrata(p, o)) return;
    const en = entrataOf(o.card)!;
    this.spendApplause(p, en.cat, en.n);
    pl.enteredThisTurn.add(o.uid);
    this.addLog(en.cat === "呪い" ? `ファラオの呪いを${en.n}消費し、${o.card.name}が王の目覚めで現れた` : `喝采【${en.cat}】を${en.n}消費し、${o.card.name}がエントラータ(登場)した`, p);
    this.usedCards.add(o.card.id);
    this.enterBattlefield(o, p);
  }

  // ------------------------------------------------------------ 加護・開拓進化・組み立て・武装進化(第9.5弾)
  /** 加護の枠(喝采と共通、5つ)の空き */
  blessingSlotsUsed(p: PlayerId) {
    const pl = this.players[p];
    return Object.keys(pl.applause).length + pl.blessings.length;
  }

  gainBlessing(p: PlayerId, id: string) {
    const pl = this.players[p];
    if (pl.blessings.includes(id) || this.blessingSlotsUsed(p) >= BLESSING_SLOTS) return false;
    pl.blessings.push(id);
    this.addLog(`加護《${id}》を得た`, p);
    return true;
  }

  /** 開拓進化の素材にできるクリーチャー */
  pioneerBases(p: PlayerId, target: Obj): Obj[] {
    const pi = pioneerOf(target.card);
    if (!pi) return [];
    // 相手のクリーチャーも素材にできる開拓者(苔むす防人):相手の場のクリーチャーが minOpp 体以上なら、元のパワーとタフネスが maxStat 以下のもの
    const opp = abilityOf(target.card, "pioneerOppBase");
    const oppCs = opp && this.creatures(this.other(p)).length >= opp.minOpp ? this.creatures(this.other(p)).filter((o) => (o.card.power ?? 0) + (o.card.toughness ?? 0) <= opp.maxSum && !this.anchored(o)) : [];
    // 防衛を持つクリーチャー(苔むす防人など)は、開拓進化の素材にならない
    return [...this.creatures(p).filter((o) => !this.hasKw(o, "防衛") && !this.anchored(o)).filter((o) =>
      pi.grand ? isExtraCard(o.card) && !!pioneerOf(o.card) && !pioneerOf(o.card)!.grand : this.colorsOf(o).includes(pi.color),
    ), ...oppCs];
  }

  /** 開拓進化で墓地に置けるカード(マナゾーンだけ)と、そのマナ総量(紋章 ― 埋蔵 N を足す) */
  pioneerFodder(p: PlayerId, _base?: Obj): { o: Obj; value: number }[] {
    return this.players[p].mana.map((o) => {
      if (o.faceDown) return { o, value: 0 };
      const buried = abilitiesOf(o.card).find((a) => a.a === "buried") as { n: number } | undefined;
      return { o, value: manaValue(o.card.cost) + (buried?.n ?? 0) };
    });
  }

  private canMillPioneer(p: PlayerId, n: number, minCount: number) {
    const pl = this.players[p];
    return pl.blessings.includes(BLESSING_ELDORADO) && pl.library.length >= minCount && pl.library.reduce((s, o) => s + manaValue(o.card.cost), 0) >= n;
  }

  canPioneer(p: PlayerId, o: Obj): boolean {
    const pi = pioneerOf(o.card);
    const pl = this.players[p];
    if (!pi || o.zone !== "extra" || pl.pioneeredThisTurn) return false;
    const minCount = pi.grand ? 3 : 1;
    return this.pioneerBases(p, o).some((b) => {
      const f = this.pioneerFodder(p, b);
      return (f.length >= minCount && f.reduce((s, x) => s + x.value, 0) >= pi.n) || this.canMillPioneer(p, pi.n, minCount);
    });
  }

  private async pioneer(p: PlayerId, uid: number) {
    const pl = this.players[p];
    const o = pl.extra.find((x) => x.uid === uid);
    if (!o || !this.sorcerySpeed(p) || !this.canPioneer(p, o)) return;
    const pi = pioneerOf(o.card)!;
    const minCount = pi.grand ? 3 : 1;
    const word = pi.grand ? "大開拓進化" : "開拓進化";
    const okBase = (b: Obj) => {
      const f = this.pioneerFodder(p, b);
      return (f.length >= minCount && f.reduce((s, x) => s + x.value, 0) >= pi.n) || this.canMillPioneer(p, pi.n, minCount);
    };
    const bases = this.pioneerBases(p, o).filter(okBase);
    const [base] = bases.length === 1 ? bases : await this.askCards(p, `${o.card.name}の${word}の素材にするクリーチャーを選んでください`, bases, 1, "pioneerBase");
    if (!base) return;
    const fodder = this.pioneerFodder(p, base);
    const canBoard = fodder.length >= minCount && fodder.reduce((s, x) => s + x.value, 0) >= pi.n;
    let mill = false;
    if (this.canMillPioneer(p, pi.n, minCount))
      mill = !canBoard || (await this.ask<boolean>(p, { kind: "yesno", prompt: `加護《${BLESSING_ELDORADO}》:マナゾーンの代わりに、ライブラリーの上からマナ総量の合計が${pi.n}以上になるまで墓地に置きますか?`, reason: "blessing", obj: o }));
    pl.pioneeredThisTurn = true;
    pl.pioneeredGame = true;
    if (mill) {
      let sum = 0;
      let count = 0;
      const milled: string[] = [];
      while ((sum < pi.n || count < minCount) && pl.library.length && !this.isAbyss(pl.library[0])) {
        const top = pl.library[0];
        sum += manaValue(top.card.cost);
        count++;
        milled.push(top.card.name);
        this.move(top, "graveyard");
      }
      this.addLog(`加護《${BLESSING_ELDORADO}》:ライブラリーの上から${count}枚(マナ総量${sum})を墓地に置いた(${milled.join("、")})`, p);
      if (sum < pi.n || count < minCount) {
        this.addLog(`ライブラリーが足りず、${word}できなかった`, p);
        return;
      }
    } else {
      const ans = await this.ask<number[]>(p, {
        kind: "chooseSum",
        prompt: `${o.card.name}を${word}します。墓地に置くマナゾーンのカードを、マナ総量(埋蔵を含む)の合計が${pi.n}以上${minCount > 1 ? `(${minCount}枚以上)` : ""}になるように選んでください`,
        options: fodder.map((x) => x.o.uid),
        values: fodder.map((x) => x.value),
        min: pi.n,
        minCount,
        confirm: `墓地に置いて${word}する`,
        target: o,
      });
      const picked = fodder.filter((x) => (ans ?? []).includes(x.o.uid));
      // 足りなければ、価値の低い順に補う(不正な答えへの備え)
      for (const x of [...fodder].sort((a, b) => b.value - a.value)) {
        if (picked.reduce((s, y) => s + y.value, 0) >= pi.n && picked.length >= minCount) break;
        if (!picked.includes(x)) picked.push(x);
      }
      this.addLog(`${picked.map((x) => x.o.card.name).join("、")}を墓地に置いた(マナ総量${picked.reduce((s, x) => s + x.value, 0)})`, p);
      for (const x of picked) {
        if (x.o.zone === "battlefield") this.die(x.o);
        else this.move(x.o, "graveyard");
      }
    }
    this.addLog(`${base.card.name}${base.controller !== p ? "(相手のクリーチャー)" : ""}の上に重ねて、${o.card.name}が${word}した`, p);
    this.usedCards.add(o.card.id);
    this.enterBattlefield(o, p);
    this.putUnder(o, base);
  }

  /** 開拓進化:base(とその下のカード)を、top の下に重ねる。重なったカード1枚につき top は+1/+1 */
  private putUnder(top: Obj, base: Obj) {
    const arr = this.zoneArray(base);
    if (arr) {
      const i = arr.indexOf(base);
      if (i >= 0) arr.splice(i, 1);
    }
    if (isCreatureCard(base.card)) this.noteLost(base.controller);
    const below = base.under ?? [];
    base.under = [];
    for (const u of [base, ...below]) {
      u.zone = "under";
      u.tapped = false;
      u.sick = false;
      u.damage = 0;
      u.counters = 0;
      u.temp = [];
      u.perm = [];
      u.attachedTo = null;
      u.anchorUntil = undefined;
      u.controller = u.owner;
    }
    top.under = [...(top.under ?? []), ...below, base];
  }

  // ------------------------------------------------------------ 龍生(第12弾)
  /** 重なり(このカードと下のカード)の名前 */
  stackNames(o: Obj): string[] {
    return [o, ...(o.under ?? [])].map((x) => x.card.name);
  }

  /** 九子を重ねられる自分のクリーチャー(贔屓を含む重なり) */
  dragonBases(p: PlayerId): Obj[] {
    return this.creatures(p).filter((o) => this.stackNames(o).some((n) => n.includes("贔屓")));
  }

  /** 相手が悪事を働いている:相手のクリーチャーが攻撃しているか、相手の呪文・能力がスタックにある(狴犴) */
  ambushWindow(p: PlayerId): boolean {
    if (this.active === p) return false;
    if (this.combat && this.combat.attackers.length > 0) return true;
    return this.stack.some((s) => s.controller !== p);
  }

  /** 進化コスト(睚眦と《守護者の死骸》の軽減を含む) */
  dragonCost(p: PlayerId, o: Obj, base: Obj): string {
    const dr = dragonOf(o.card);
    let n = 0;
    if (dr?.selfReduce) n += 1 + (base.under?.length ?? 0) + this.diedThisTurn;
    for (const src of this.players[p].battlefield)
      for (const ab of this.activeAbilities(src)) if (ab.a === "static" && ab.st.s === "dragonDiscount" && (!ab.if || this.cond(ab.if, p))) n += ab.st.n;
    return reduceGeneric(o.card.cost, n);
  }

  /** 代わりの払い方ができるか */
  private canAlt(p: PlayerId, o: Obj, base: Obj): boolean {
    const alt = dragonOf(o.card)?.alt;
    if (!alt) return false;
    const pl = this.players[p];
    if (alt.mill && pl.library.length < alt.mill) return false;
    if (alt.discard && pl.hand.length < alt.discard) return false;
    if (alt.life && pl.life <= alt.life) return false;
    if (alt.sacOther && !pl.battlefield.some((c) => c !== base)) return false;
    if (alt.tapCreatures && pl.battlefield.filter((c) => !c.tapped && c !== base).length < alt.tapCreatures) return false;
    if (alt.manaToGrave && pl.mana.length < alt.manaToGrave) return false;
    if (alt.underToVault && (base.under ?? []).filter((u) => isExtraCard(u.card)).length < alt.underToVault) return false;
    return true;
  }

  canDragon(p: PlayerId, o: Obj, base: Obj): boolean {
    if (o.zone !== "extra" || !dragonOf(o.card) || base.controller !== p || base.zone !== "battlefield") return false;
    return this.canPay(p, this.dragonCost(p, o, base)) || this.canAlt(p, o, base);
  }

  altText(o: Obj): string {
    const a = dragonOf(o.card)?.alt;
    if (!a) return "";
    if (a.mill) return `ライブラリーの上から${a.mill}枚を墓地に置く`;
    if (a.discard) return `手札を${a.discard}枚捨てる`;
    if (a.life) return `ライフを${a.life}点払う`;
    if (a.sacOther) return "ほかの自分のパーマネント1つを生け贄に捧げる";
    if (a.tapCreatures) return `タップしていない自分のパーマネントを${a.tapCreatures}つタップする`;
    if (a.manaToGrave) return `マナゾーンのカードを${a.manaToGrave}枚墓地に置く`;
    if (a.underToVault) return `下に重なったカードを${a.underToVault}枚秘蔵庫に戻す`;
    return "";
  }

  private async payAlt(p: PlayerId, o: Obj, base: Obj) {
    const a = dragonOf(o.card)!.alt!;
    const pl = this.players[p];
    if (a.mill) {
      const cards = pl.library.slice(0, a.mill);
      for (const c of cards) this.move(c, "graveyard");
      this.addLog(`ライブラリーの上から${cards.length}枚を墓地に置いた`, p);
    }
    if (a.discard) {
      const picked = await this.askCards(p, `${o.card.name}:捨てるカードを${a.discard}枚選んでください`, pl.hand, a.discard, "discard");
      for (const c of picked) this.move(c, "graveyard");
      this.addLog(`${picked.map((c) => c.card.name).join("、")}を捨てた`, p);
    }
    if (a.life) {
      pl.life -= a.life;
      this.addLog(`ライフを${a.life}点払った`, p);
    }
    if (a.sacOther) {
      const [v] = await this.askCards(p, `${o.card.name}:生け贄に捧げるパーマネントを選んでください`, pl.battlefield.filter((c) => c !== base), 1, "sacCost");
      if (v) this.sacrifice(v, p);
    }
    if (a.tapCreatures) {
      const picked = await this.askCards(p, `${o.card.name}:タップするパーマネントを${a.tapCreatures}つ選んでください`, pl.battlefield.filter((c) => !c.tapped && c !== base), a.tapCreatures, "altTap");
      for (const c of picked) c.tapped = true;
      this.queueTriggers("tapped", picked);
      this.addLog(`${picked.map((c) => c.card.name).join("、")}をタップした`, p);
    }
    if (a.manaToGrave) {
      const picked = await this.askCards(p, `${o.card.name}:墓地に置くマナゾーンのカードを${a.manaToGrave}枚選んでください`, pl.mana, a.manaToGrave, "manaToGrave");
      for (const c of picked) this.move(c, "graveyard");
      this.addLog(`マナゾーンの${picked.map((c) => c.card.name).join("、")}を墓地に置いた`, p);
    }
    if (a.underToVault) {
      const opts = (base.under ?? []).filter((u) => isExtraCard(u.card));
      const picked = await this.askCards(p, `${o.card.name}:秘蔵庫に戻す下のカードを選んでください`, opts, a.underToVault, "underToVault");
      for (const u of picked) {
        base.under = (base.under ?? []).filter((x) => x !== u);
        u.zone = "extra";
        pl.extra.push(u);
      }
      this.addLog(`${picked.map((c) => c.card.name).join("、")}を秘蔵庫に戻した`, p);
    }
  }

  /** 龍生:九子 o を base の上に重ねて出す */
  private async dragonEvolve(p: PlayerId, uid: number, baseUid: number | undefined, instant: boolean) {
    const pl = this.players[p];
    const o = pl.extra.find((x) => x.uid === uid);
    const base = pl.battlefield.find((x) => x.uid === baseUid) ?? this.dragonBases(p)[0];
    if (!o || !base) return;
    const dr = dragonOf(o.card);
    if (!dr) return;
    if (instant && !(dr.ambush && this.ambushWindow(p))) return;
    const cost = this.dragonCost(p, o, base);
    const canMana = this.canPay(p, cost);
    const canAlt = this.canAlt(p, o, base);
    if (!canMana && !canAlt) return;
    let useAlt = !canMana;
    if (canMana && canAlt) useAlt = await this.askYesNo(p, `${o.card.name}:進化コスト${cost || "{0}"}の代わりに「${this.altText(o)}」で重ねますか?`, "altCost", o);
    if (useAlt) await this.payAlt(p, o, base);
    else if (!await this.pay(p, cost, 0)) return;
    if (base.zone !== "battlefield" || o.zone !== "extra") return;
    const wasSick = base.sick;
    this.usedCards.add(o.card.id);
    this.addLog(`${base.card.name}の上に${o.card.name}を重ねた(龍生${useAlt ? "・" + this.altText(o) : ""})`, p);
    this.enterBattlefield(o, p);
    // 進化:下のクリーチャーの召喚酔いを引き継ぐ
    o.sick = wasSick;
    this.putUnder(o, base);
  }

  /** 重なったカード1枚を一番上にして、その「出たとき」を使う(椒図・九子の巡り) */
  private async rotate(p: PlayerId, top: Obj) {
    const opts = (top.under ?? []).filter((u) => abilitiesOf(u.card).some((ab) => ab.a === "trigger" && ab.on === "etb"));
    if (!opts.length || top.zone !== "battlefield") return;
    const [pick] = await this.askCards(p, "一番上にする、下に重なったカードを選んでください", opts, 1, "rotate");
    if (!pick) return;
    const rest = [top, ...(top.under ?? [])].filter((x) => x !== pick);
    const arr = this.zoneArray(top);
    const i = arr ? arr.indexOf(top) : -1;
    // 新しい一番上は、元の一番上の状態(タップ・修整・カウンター)を引き継ぐ
    Object.assign(pick, { zone: "battlefield", controller: top.controller, tapped: top.tapped, sick: top.sick, damage: top.damage, counters: top.counters, temp: top.temp, perm: top.perm });
    for (const u of rest) {
      u.zone = "under";
      u.tapped = false;
      u.damage = 0;
      u.counters = 0;
      u.temp = [];
      u.perm = [];
    }
    top.under = [];
    pick.under = rest;
    if (arr && i >= 0) arr[i] = pick;
    this.addLog(`${pick.card.name}が一番上になった`, p);
    this.queueTriggers("etb", [pick]);
  }

  canAssemble(p: PlayerId, o: Obj): boolean {
    const as = assembleOf(o.card);
    const pl = this.players[p];
    if (!as || o.zone !== "extra" || pl.assembledThisTurn) return false;
    if (!this.canPay(p, o.card.cost)) return false;
    return this.creatures(p).some((c) => !c.tapped && this.colorsOf(c).includes(as.color));
  }

  private async assemble(p: PlayerId, uid: number) {
    const pl = this.players[p];
    const o = pl.extra.find((x) => x.uid === uid);
    if (!o || !this.sorcerySpeed(p) || !this.canAssemble(p, o)) return;
    const as = assembleOf(o.card)!;
    const makers = this.creatures(p).filter((c) => !c.tapped && this.colorsOf(c).includes(as.color));
    const [maker] = makers.length === 1 ? makers : await this.askCards(p, `${o.card.name}を組み立てるクリーチャー(タップして、それにつける)を選んでください`, makers, 1, "pioneerBase");
    if (!maker || !await this.pay(p, o.card.cost, 0)) return;
    pl.assembledThisTurn = true;
    maker.tapped = true;
    this.addLog(`${maker.card.name}をタップし、${o.card.name}を組み立てた`, p);
    this.usedCards.add(o.card.id);
    this.enterBattlefield(o, p);
    if (maker.zone === "battlefield") o.attachedTo = maker.uid;
  }

  /** 武装進化できる発明品か(o は戦場の発明品) */
  canEvolve(p: PlayerId, o: Obj): boolean {
    const as = assembleOf(o.card);
    const pl = this.players[p];
    if (!as || o.zone !== "battlefield" || o.controller !== p || o.merged || o.attachedTo == null || pl.evolvedThisTurn) return false;
    const holder = pl.battlefield.find((x) => x.uid === o.attachedTo);
    if (!holder || !pl.extra.some((x) => x.card.id === as.partner)) return false;
    if (as.cond === "attacked") return !!holder.attackedThisTurn;
    return pl.battlefield.filter((e) => e.attachedTo === holder.uid && isEquipment(e.card)).length >= 2;
  }

  private evolve(p: PlayerId, uid: number) {
    const pl = this.players[p];
    const inv = pl.battlefield.find((x) => x.uid === uid);
    if (!inv || !this.sorcerySpeed(p) || !this.canEvolve(p, inv)) return;
    const as = assembleOf(inv.card)!;
    const holder = pl.battlefield.find((x) => x.uid === inv.attachedTo)!;
    const partner = pl.extra.find((x) => x.card.id === as.partner)!;
    pl.evolvedThisTurn = true;
    this.addLog(`${holder.card.name}と${inv.card.name}が武装進化し、${partner.card.name}になった`, p);
    // 素材のクリーチャーを墓地に置く(発明品は外れるが、戦場に残る)
    this.die(holder);
    this.usedCards.add(partner.card.id);
    this.enterBattlefield(partner, p);
    if (inv.zone === "battlefield" && partner.zone === "battlefield") {
      inv.attachedTo = partner.uid;
      inv.merged = true;
    }
  }

  /** 戦場から墓地へ(死亡) */
  private die(o: Obj) {
    if (o.zone !== "battlefield" || this.anchored(o)) return;
    const controller = o.controller;
    const wasCreature = isCreatureCard(o.card);
    // 彫氷竜:氷像になったクリーチャーは、元の能力の代わりに氷像の「死亡したとき」を持つ
    const wasStatue = !!o.statue;
    const dyingAbilities = wasStatue ? [STATUE_DIES] : abilitiesOf(o.card).filter((a) => !isCrestAbility(a));
    // 彫氷竜:麻痺カウンターを持つクリーチャーが死亡するたび、その数の麻痺カウンターを得る
    const stunHad = o.stun ?? 0;
    if (wasCreature && stunHad > 0)
      for (const q of this.players)
        for (const g of q.battlefield)
          if (g !== o && abilityOf(g.card, "glaciesFeed")) {
            g.stun = (g.stun ?? 0) + stunHad;
            this.addLog(`${g.card.name}は砕けた氷を取り込んだ(麻痺カウンター+${stunHad})`, g.controller);
          }
    const undying = wasCreature && !o.token && o.counters === 0 && this.hasKw(o, "不屈");
    const rinne = wasCreature && !o.token && this.hasKw(o, "輪廻");
    const tragic = wasCreature && !o.token && this.colorsOf(o).some((x) => x === "B" || x === "R");
    // 第17弾:死亡直前のパワー(黒煙竜)、自分のカードによって死亡した自分のカード(霊龍 ウソラワタリ)
    if (wasCreature) o.lastPower = this.power(o);
    const byOwn = !o.token && (this.curCtl === o.owner || this.sacBy === o.owner);
    this.dying = true;
    try {
      this.move(o, "graveyard");
    } finally {
      this.dying = false;
    }
    if (byOwn) this.players[o.owner].ownKills = (this.players[o.owner].ownKills ?? 0) + 1;
    if (wasCreature) this.diedThisTurn++;
    if ((o.zone as Zone) !== "under") this.addLog(`${o.card.name}が墓地に置かれた`, controller);
    if (tragic) this.gainApplause(controller, "悲劇", 1, true);
    if (wasCreature) {
      for (const ab of dyingAbilities) if (ab.a === "trigger" && ab.on === "dies") this.pendingTriggers.push({ obj: o, ability: ab, controller });
      this.queueTriggers("allyDies", this.sources(controller));
      this.queueTriggers("oppDies", this.sources(this.other(controller)));
    }
    if (undying && (o.zone as Zone) === "graveyard") {
      this.enterBattlefield(o, o.owner);
      o.counters = 1;
      this.addLog(`${o.card.name}が不屈で戻ってきた`, o.owner);
    } else if (rinne && (o.zone as Zone) === "graveyard") {
      this.putIntoMana(o, o.owner);
      this.addLog(`${o.card.name}が輪廻でマナゾーンに置かれた`, o.owner);
    }
  }

  private async runEffect(e: Effect, ctx: Ctx) {
    const p = ctx.item.controller;
    const opp = this.other(p);
    const src = ctx.item.obj;
    const pl = this.players[p];
    switch (e.do) {
      case "muster": {
        // 招集:まだ自分の戦場に出ていないその宿星の好漢から3枚。デッキに入っていない好漢を優先する
        const all = SUMMON_POOL.filter((c) => (c.subtype ?? "").split("・").includes(e.star) && !pl.heroes.has(c.name));
        const outside = all.filter((c) => !pl.deckIds.has(c.id));
        const inside = all.filter((c) => pl.deckIds.has(c.id));
        this.shuffle(outside);
        this.shuffle(inside);
        const picks = [...outside, ...inside].slice(0, 3);
        if (!picks.length) {
          this.addLog(`${e.star === "天罡星" ? "天罡" : "地煞"}招集:呼べる好漢がいなかった`, p);
          break;
        }
        this.limbo = picks.map((c) => this.newObj(c, p, "limbo"));
        const [chosen] = await this.askCards(p, `${e.star === "天罡星" ? "天罡" : "地煞"}招集:戦場に出す好漢を1人選んでください`, this.limbo, 1, "muster");
        const pick = chosen ?? this.limbo[0];
        this.limbo = this.limbo.filter((x) => x === pick);
        pick.generated = true;
        this.addLog(`${e.star === "天罡星" ? "天罡" : "地煞"}招集:${pick.card.name}が駆けつけた`, p);
        this.enterBattlefield(pick, p);
        this.limbo = [];
        break;
      }
      case "dig": {
        const n = this.amount(e.n, ctx);
        const seen = pl.library.slice(0, n + e.plus);
        if (!seen.length) break;
        const take = Math.min(n, e.max, seen.length);
        const picked = take > 0 ? await this.askCards(p, `手札に加えるカードを${take}枚選んでください(残りはライブラリーの一番下へ)`, seen, take, "dig") : [];
        for (const o of picked) this.move(o, "hand");
        for (const o of seen) if (!picked.includes(o)) {
          if (e.grave) {
            this.move(o, "graveyard");
            continue;
          }
          pl.library.splice(pl.library.indexOf(o), 1);
          pl.library.push(o);
        }
        this.addLog(`ライブラリーの上から${seen.length}枚を見て、${picked.length}枚を手札に加えた`, p);
        break;
      }
      case "volley": {
        const n = this.amount(e.n, ctx);
        let toPlayer = 0;
        const hit = new Map<Obj, number>();
        for (let i = 0; i < n; i++) {
          const alive = this.creatures(opp).filter((c) => c.damage < this.toughness(c) || this.hasKw(c, "破壊不能"));
          if (!alive.length) {
            toPlayer++;
            continue;
          }
          const c = alive[Math.floor(this.rng() * alive.length)];
          this.dealDamage(src, c, e.dmg);
          hit.set(c, (hit.get(c) ?? 0) + e.dmg);
        }
        for (const [o, d] of hit) this.addLog(`${src.card.name}が${o.card.name}に${d}点のダメージ`, p);
        if (toPlayer) this.dealDamage(src, { kind: "player", id: opp }, toPlayer);
        break;
      }
      case "shrink": {
        const o = this.refObj(ctx, e.tg);
        const n = this.amount(e.n, ctx);
        if (o && n > 0) {
          o.temp.push({ p: -n, t: -n, kw: [] });
          this.addLog(`${o.card.name}は-${n}/-${n}の修整を受けた`, p);
        }
        break;
      }
      case "fightSelf": {
        const o = this.refObj(ctx, e.tg);
        if (o && src.zone === "battlefield") {
          this.dealDamage(src, o, this.power(src));
          this.dealDamage(o, src, this.power(o));
          this.addLog(`${src.card.name}と${o.card.name}が格闘した`, p);
        }
        break;
      }
      case "shatter": {
        const n = Math.min(this.amount(e.n, ctx), e.max ?? 99);
        const mvCap = e.maxMV !== undefined ? this.amount(e.maxMV, ctx) : 99;
        const opts = this.players[opp].battlefield.filter((o) => manaValue(o.card.cost) <= mvCap);
        if (!opts.length || n <= 0) break;
        const picked = await this.askCards(p, `破壊する相手のパーマネントを${Math.min(n, opts.length)}個選んでください`, [...opts], Math.min(n, opts.length), "shatter");
        for (const o of picked) this.destroy(o);
        this.addLog(`${picked.map((o) => o.card.name).join("、")}を破壊した`, p);
        break;
      }
      case "washGrave": {
        const g = [...this.players[opp].graveyard];
        for (const o of g) this.move(o, "library");
        if (g.length) this.addLog(`相手の墓地のカード${g.length}枚をライブラリーの一番下に置いた`, p);
        break;
      }
      case "tuckUpTo": {
        const n = this.amount(e.n, ctx);
        const opts = this.creatures(opp).filter((o) => manaValue(o.card.cost) <= n);
        if (!opts.length) break;
        const [o] = await this.askCards(p, `ライブラリーの一番下に置く相手のクリーチャーを選んでください(マナ総量${n}以下)`, opts, 1, "tuck");
        if (o) {
          this.move(o, "library");
          this.addLog(`${o.card.name}を持ち主のライブラリーの一番下に置いた`, p);
        }
        break;
      }
      case "rotate": {
        const top = e.tg === undefined ? src : this.refObj(ctx, e.tg);
        if (top) await this.rotate(p, top);
        break;
      }
      case "underToHand": {
        // 《逆鱗》:重なりの下のカード1枚のコピーを生成して手札に加え、瞬速とコスト軽減を与える(重なりはそのまま)
        const top = this.refObj(ctx, e.tg);
        const opts = top?.under ?? [];
        if (!top || !opts.length) break;
        const [pick] = await this.askCards(p, "コピーを手札に加える、下に重なっているカードを選んでください", opts, 1, "underToHand");
        if (!pick) break;
        const copy = this.newObj(pick.card, p, "hand");
        copy.generated = true;
        copy.handDiscount = e.n;
        copy.handFlash = true;
        pl.hand.push(copy);
        this.addLog(`${top.card.name}の下の${pick.card.name}をコピーして手札に加えた(瞬速、コスト{${e.n}}軽減)`, p);
        break;
      }
      case "yazi": {
        const names = this.stackNames(src);
        if (src.zone !== "battlefield" || !NINE_SONS.every((n) => names.some((x) => x.includes(n)))) break;
        src.perm.push({ p: 0, t: 0, kw: ["トランプル", "破壊不能"] });
        this.addLog(`九子がそろった。${src.card.name}はトランプルと破壊不能を得た`, p);
        if (!pl.yaziUsed) {
          pl.yaziUsed = true;
          pl.extraTurns++;
          this.addLog("このターンのあと、追加のターンを得る", p);
        }
        break;
      }
      case "dragonNow": {
        const pairs: { o: Obj; base: Obj }[] = [];
        for (const o of pl.extra) if (dragonOf(o.card)) for (const base of this.dragonBases(p)) if (this.canDragon(p, o, base)) pairs.push({ o, base });
        if (!pairs.length) break;
        const sons = pairs.map((x) => x.o).filter((o, i, a) => a.indexOf(o) === i);
        const [son] = await this.askCards(p, "重ねる九子を選んでください", sons, 1, "dragon");
        const bases = pairs.filter((x) => x.o === son).map((x) => x.base);
        const [base] = bases.length > 1 ? await this.askCards(p, "重ねる先のクリーチャーを選んでください", bases, 1, "dragonBase") : bases;
        // 登龍門はいつでも重ねられる(タイミングの判定をしない)
        if (son && base) await this.dragonEvolve(p, son.uid, base.uid, false);
        break;
      }
      case "perApplause": {
        // このゲームで得た喝采の累計 div ごとに1回、効果をくり返す
        const rounds = Math.floor((pl.applauseTotal[e.cat] ?? 0) / e.div);
        if (rounds > 0) this.addLog(`喝采【${e.cat}】の累計に応えて${rounds}回`, p);
        for (let r = 0; r < rounds; r++) for (const sub of e.effects) await this.runEffect(sub, ctx);
        break;
      }
      case "handBlast": {
        // 手札をすべて捨て、その枚数だけ、対戦相手か対戦相手のクリーチャーにランダムに1点ずつ
        // per があれば、その喝采の累計 div ごとに1回くり返す
        const rounds = e.per ? Math.floor((pl.applauseTotal[e.per.cat] ?? 0) / e.per.div) : 1;
        const hand = [...pl.hand];
        if (hand.length === 0 || rounds === 0) break;
        for (const o of hand) this.move(o, "graveyard");
        this.addLog(`手札を${hand.length}枚すべて捨てた${rounds > 1 ? `(${rounds}回分)` : ""}`, p);
        let toPlayer = 0;
        const hit = new Map<Obj, number>();
        for (let i = 0; i < hand.length * rounds; i++) {
          const alive = this.creatures(opp).filter((c) => c.damage < this.toughness(c) || this.hasKw(c, "破壊不能"));
          const k = Math.floor(this.rng() * (alive.length + 1));
          if (k === alive.length) toPlayer++;
          else {
            this.dealDamage(src, alive[k], 1);
            hit.set(alive[k], (hit.get(alive[k]) ?? 0) + 1);
          }
        }
        for (const [o, n] of hit) this.addLog(`${o.card.name}に${n}点のダメージ`, p);
        if (toPlayer) this.dealDamage(src, { kind: "player", id: opp }, toPlayer);
        break;
      }
      case "damage": {
        const n = this.amount(e.n, ctx);
        if (e.to === "opp") this.dealDamage(src, { kind: "player", id: opp }, n);
        else {
          const r = this.ref(ctx, e.tg);
          if (r) {
            this.dealDamage(src, r, n);
            if (r.kind === "obj") this.addLog(`${src.card.name}が${this.describeRef(r)}に${n}点のダメージ`, p);
          }
        }
        break;
      }
      case "damageAll": {
        const n = this.amount(e.n, ctx);
        const victims = e.who === "opp" ? this.creatures(opp) : [...this.creatures(0), ...this.creatures(1)];
        for (const o of victims) this.dealDamage(src, o, n);
        if (e.players) for (const id of (e.who === "opp" ? [opp] : [0, 1]) as PlayerId[]) this.dealDamage(src, { kind: "player", id }, n);
        this.addLog(`${src.card.name}が${e.who === "opp" ? "相手の" : "すべての"}クリーチャー${e.players ? "とプレイヤー" : ""}に${n}点のダメージ`, p);
        break;
      }
      case "destroy": {
        const o = this.refObj(ctx, e.tg);
        if (o) this.destroy(o);
        break;
      }
      case "destroyAll":
        for (const o of e.who === "opp" ? this.creatures(opp) : [...this.creatures(0), ...this.creatures(1)])
          if ((e.maxPower === undefined || this.power(o) <= e.maxPower) && (!e.untapped || !o.tapped) && matchFilter(o.card, e.filter, this.colorsOf(o))) this.destroy(o);
        break;
      case "exile": {
        const o = this.refObj(ctx, e.tg);
        if (o) {
          this.move(o, "exile");
          this.addLog(`${o.card.name}が追放された`, p);
        }
        break;
      }
      case "bounce": {
        const o = this.refObj(ctx, e.tg);
        if (o) {
          if (o.controller !== p) pl.cbSeq = ++this.evSeq;
          this.move(o, "hand");
          this.addLog(`${o.card.name}が手札に戻った`, p);
        }
        break;
      }
      case "bounceAll":
        for (const o of e.who === "opp" ? this.creatures(opp) : [...this.creatures(0), ...this.creatures(1)]) this.move(o, "hand");
        this.addLog(e.who === "opp" ? "相手のクリーチャーがすべて手札に戻った" : "すべてのクリーチャーが手札に戻った", p);
        break;
      case "tuck": {
        const o = this.refObj(ctx, e.tg);
        if (o) {
          this.move(o, "library", { top: true });
          this.addLog(`${o.card.name}がライブラリーの一番上に置かれた`, p);
        }
        break;
      }
      case "tap": {
        const o = this.refObj(ctx, e.tg);
        if (o) {
          o.tapped = true;
          if (e.freeze) o.freeze = true;
          this.addLog(`${o.card.name}をタップした`, p);
        }
        break;
      }
      case "untap": {
        if (e.all) for (const o of this.creatures(p)) o.tapped = false;
        else {
          const o = this.refObj(ctx, e.tg);
          if (o) o.tapped = false;
        }
        this.addLog(e.all ? "自分のクリーチャーをすべてアンタップした" : "アンタップした", p);
        break;
      }
      case "tapAll":
        for (const o of this.creatures(opp)) o.tapped = true;
        this.addLog("相手のクリーチャーをすべてタップした", p);
        break;
      case "pump": {
        const o = e.self ? (src.zone === "battlefield" ? src : null) : this.refObj(ctx, e.tg);
        if (o) {
          const pp = this.amount(e.p, ctx);
          const tt = this.amount(e.t, ctx);
          o.temp.push({ p: pp, t: tt, kw: e.kw ?? [] });
          this.addLog(`${o.card.name}が${signed(pp)}/${signed(tt)}${e.kw?.length ? `と${e.kw.join("・")}` : ""}を得た`, p);
        }
        break;
      }
      case "pumpAll": {
        const targets = e.who === "all" ? [...this.creatures(0), ...this.creatures(1)] : e.who === "opp" ? this.creatures(opp) : this.creatures(p);
        for (const o of targets) if (matchFilter(o.card, e.filter, this.colorsOf(o))) o.temp.push({ p: e.p, t: e.t, kw: e.kw ?? [] });
        break;
      }
      case "buffSelf":
        if (src.zone === "battlefield") src.perm.push({ p: e.p, t: e.t, kw: e.kw ?? [], ...((e as { tag?: string }).tag ? { tag: (e as { tag?: string }).tag } : {}) });
        break;
      case "counters": {
        const o = e.self ? (src.zone === "battlefield" ? src : null) : this.refObj(ctx, e.tg);
        if (o) o.counters += this.amount(e.n, ctx);
        break;
      }
      case "countersAll":
        for (const o of this.creatures(p)) if (matchFilter(o.card, e.filter, this.colorsOf(o))) o.counters += e.n;
        break;
      case "draw":
        this.draw(p, this.amount(e.n, ctx));
        break;
      case "discard": {
        const who = e.who === "opp" ? opp : p;
        const hand = this.players[who].hand;
        if (hand.length === 0) break;
        const picked = await this.askCards(who, `捨てるカードを${e.n}枚選んでください`, hand, e.n, "discard");
        for (const o of picked) {
          this.move(o, "graveyard");
          this.addLog(`${o.card.name}を捨てた`, who);
        }
        break;
      }
      case "gainLife": {
        const n = this.amount(e.n, ctx);
        this.gainLife(p, n);
        this.addLog(`${n}点のライフを得た`, p);
        break;
      }
      case "loseLife": {
        const who = e.who === "opp" ? opp : p;
        const n = this.amount(e.n, ctx);
        this.faithLife(who, this.players[who].life, this.players[who].life - n);
        this.players[who].life -= n;
        this.addLog(`${this.players[who].name}は${n}点のライフを失った`, p);
        break;
      }
      case "token": {
        const pp = this.amount(e.p, ctx);
        const tt = this.amount(e.t, ctx);
        const count = this.amount(e.n, ctx);
        for (let i = 0; i < count; i++) {
          const card: Card = {
            id: `token-${e.sub}`,
            name: `${e.sub}トークン`,
            cost: "",
            type: e.artifact ? "アーティファクト・クリーチャー" : "クリーチャー",
            subtype: e.sub,
            power: pp,
            toughness: tt,
            rarity: "トークン",
            text: [...(e.kw?.length ? [e.kw.join("、")] : []), ...(e.spawn ? ["このクリーチャーを生け贄に捧げる:{C}を加える。"] : [])],
            abilities: [
              ...(e.kw ?? []).map((k) => ({ a: "kw" as const, kw: k })),
              ...(e.spawn ? [{ a: "activated" as const, cost: { sacSelf: true }, effects: [{ do: "addMana" as const, mana: "{C}" }] }] : []),
            ],
          };
          const o = this.newObj(card, p, "battlefield");
          o.token = true;
          o.tokenColors = e.color === "C" ? [] : [e.color];
          this.players[p].battlefield.push(o);
          o.sick = true;
          this.entered(o);
        }
        if (count > 0) this.addLog(`${pp}/${tt}の${e.sub}トークンを${count}体生成した`, p);
        break;
      }
      case "counter": {
        const r = this.ref(ctx, e.tg);
        if (r && r.kind === "stack") {
          const s = this.stack.find((x) => x.id === r.id);
          if (s) {
            this.stack = this.stack.filter((x) => x !== s);
            this.addLog(`${s.obj.card.name}が打ち消された`, p);
            pl.cbSeq = ++this.evSeq;
            if (s.kind === "spell") this.move(s.obj, s.flashback ? "exile" : "graveyard");
          }
        }
        break;
      }
      case "returnCard": {
        const o = this.refObj(ctx, e.tg);
        if (!o || o.zone !== "graveyard") break;
        if (e.to === "hand") {
          this.move(o, "hand");
          this.addLog(`${o.card.name}を墓地から手札に戻した`, p);
        } else if (e.to === "mana") {
          this.putIntoMana(o, p);
          this.addLog(`${o.card.name}を墓地からマナゾーンに置いた`, p);
        } else if (isPermanentCard(o.card) && !isAura(o.card)) {
          this.enterBattlefield(o, p);
        }
        break;
      }
      case "rampTop":
        for (let i = 0; i < e.n; i++) {
          const o = pl.library[0];
          if (!o) break;
          this.putIntoMana(o, p, e.tapped);
          this.addLog(`ライブラリーの一番上の${o.card.name}をマナゾーンに置いた`, p);
        }
        break;
      case "extraCharge":
        pl.extraChargesThisTurn += e.n;
        break;
      case "learn": {
        // 献策:秘蔵庫の計略を手札に加えるか、手札を1枚捨てて1枚引く
        const lessons = pl.extra.filter((o) => abilityOf(o.card, "lesson"));
        if (lessons.length && (await this.askYesNo(p, `${src.card.name}:献策 ― 秘蔵庫の計略を1枚手札に加えますか?`, "learn", src))) {
          const [pick] = await this.askCards(p, "手札に加える計略を選んでください", lessons, 1, "tutor");
          if (pick) {
            this.move(pick, "hand");
            this.addLog(`献策:計略《${pick.card.name}》を手札に加えた`, p);
          }
          break;
        }
        if (pl.hand.length && (await this.askYesNo(p, `${src.card.name}:献策 ― 手札を1枚捨てて、カードを1枚引きますか?`, "learnDiscard", src))) {
          const [o] = await this.askCards(p, "捨てるカードを選んでください", pl.hand, 1, "discard");
          if (o) {
            this.move(o, "graveyard");
            this.addLog(`献策:${o.card.name}を捨てて1枚引いた`, p);
            this.draw(p, 1);
          }
        }
        break;
      }
      case "callForest": {
        const placed: Obj[] = [];
        for (let i = 0; i < e.n; i++) {
          const o = pl.library[0];
          if (!o) break;
          this.putIntoMana(o, p);
          placed.push(o);
        }
        this.addLog(`ライブラリーの上から${placed.length}枚をマナゾーンに置いた`, p);
        const big = placed.filter((o) => o.zone === "mana" && isCreatureCard(o.card) && manaValue(o.card.cost) >= e.minMV);
        if (!big.length) break;
        const [pick] = await this.askCards(p, `戦場に出すクリーチャーを選んでください(マナ総量${e.minMV}以上)`, big, 1, "tutor");
        if (pick) {
          this.addLog(`${pick.card.name}をマナゾーンから戦場に出した`, p);
          this.enterBattlefield(pick, p);
        }
        break;
      }
      case "stomp": {
        const mine = this.creatures(p);
        if (!mine.length) break;
        const big = mine.reduce((a, b) => (this.power(b) > this.power(a) ? b : a));
        const n = this.power(big);
        if (n <= 0) break;
        for (const o of this.creatures(opp)) this.dealDamage(big, o, n);
        this.addLog(`${big.card.name}が対戦相手のクリーチャーそれぞれに${n}点のダメージを与えた`, p);
        break;
      }
      case "reclaim": {
        if (pl.mana.length === 0) break;
        if (e.then?.length) {
          const ok = await this.askYesNo(p, `${src.card.name}:還元(マナゾーンのカードを1枚手札に戻す)を行いますか?`, "reclaim", src);
          if (!ok) break;
        }
        const [o] = await this.askCards(p, "還元:手札に戻すマナゾーンのカードを選んでください", pl.mana, 1, "reclaim");
        this.move(o, "hand");
        this.addLog(`還元で${o.card.name}を手札に戻した`, p);
        if (e.then) await this.runEffects(e.then, ctx);
        break;
      }
      case "erode": {
        if (this.manaWarded(opp)) { this.addLog(`${this.players[opp].name}のマナゾーンは対戦相手の効果を受けない`, p); break; }
        const zone = this.players[opp].mana;
        const picked = await this.askCards(p, `侵食:相手のマナゾーンから墓地に置くカードを${e.n}枚選んでください`, zone, Math.min(e.n, zone.length), "erode");
        for (const o of picked) {
          this.move(o, "graveyard");
          this.addLog(`侵食で${this.players[opp].name}の${o.card.name}を墓地に置いた`, p);
        }
        if (picked.length < e.n)
          this.addLog(`侵食 ${e.n}:${this.players[opp].name}のマナゾーンにカードが${picked.length}枚しかなかったので、あるだけ墓地に置いた`, p);
        break;
      }
      case "sacrifice": {
        for (let i = 0; i < (e.n ?? 1); i++) {
          const cs = this.creatures(opp);
          if (cs.length === 0) break;
          const [o] = await this.askCards(opp, "生け贄に捧げるクリーチャーを選んでください", cs, 1, "sacrifice");
          this.sacrifice(o, opp);
        }
        break;
      }
      case "fight":
      case "bite": {
        const a = this.refObj(ctx, e.tg[0]);
        const b = this.refObj(ctx, e.tg[1]);
        if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield") break;
        const pa = this.power(a);
        const pb = this.power(b);
        this.dealDamage(a, b, pa);
        if (e.do === "fight") this.dealDamage(b, a, pb);
        this.addLog(`${a.card.name}と${b.card.name}が${e.do === "fight" ? "格闘した" : "噛みついた"}`, p);
        break;
      }
      case "duel": {
        const a = e.self ? src : this.refObj(ctx, e.tg[0]);
        const b = this.refObj(ctx, e.self ? e.tg[0] : e.tg[1]);
        if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || !isCreatureCard(a.card)) break;
        const lethal = (o: Obj) =>
          o.zone !== "battlefield" || ((o.damage >= this.toughness(o) || (o.deathtouched && o.damage > 0)) && !this.hasKw(o, "破壊不能"));
        // 決闘では、先制攻撃(二段攻撃)を持つ側だけが先にダメージを与える。それで倒れた側はダメージを返せない
        const first = (o: Obj) => this.hasKw(o, "先制攻撃") || this.hasKw(o, "二段攻撃");
        const pa = this.power(a);
        const pb = this.power(b);
        if (first(a) && !first(b)) {
          this.dealDamage(a, b, pa);
          if (!lethal(b)) this.dealDamage(b, a, pb);
        } else if (first(b) && !first(a)) {
          this.dealDamage(b, a, pb);
          if (!lethal(a)) this.dealDamage(a, b, pa);
        } else {
          this.dealDamage(a, b, pa);
          this.dealDamage(b, a, pb);
        }
        const won = lethal(b) && !lethal(a);
        this.addLog(`${a.card.name}が${b.card.name}と決闘した${won ? "(勝利)" : ""}`, p);
        if (won) {
          a.wonDuelSeq = ++this.evSeq;
          await this.runEffects(e.win ?? [], ctx);
          this.queueTriggers("duelWin", this.sources(p));
        }
        break;
      }
      case "lookTop": {
        const top = pl.library[0];
        if (!top) break;
        const bottom = await this.askYesNo(p, `ライブラリーの一番上は「${top.card.name}」です。一番下に置きますか?`, "lookTop", top);
        if (bottom) {
          pl.library.shift();
          pl.library.push(top);
          this.addLog("ライブラリーの一番上のカードを一番下に置いた", p);
        }
        break;
      }
      case "addMana":
        for (const m of parseCost(e.mana)) pl.pool.push(m.kind === "color" ? m.c : "C");
        this.addLog(`${e.mana}を加えた`, p);
        break;
      case "tutor": {
        const found = pl.library.filter((o) => matchFilter(o.card, e.filter));
        if (found.length) {
          // 同じ名前は1つにまとめて選ばせる
          const unique = found.filter((o, i) => found.findIndex((x) => x.card.name === o.card.name) === i);
          const [o] = await this.askCards(p, "ライブラリーから探すカードを選んでください", unique, 1, "tutor");
          if (e.to === "hand") {
            this.move(o, "hand");
            this.addLog(`ライブラリーから${o.card.name}を手札に加えた`, p);
          } else if (e.to === "mana") {
            this.putIntoMana(o, p);
            this.addLog(`ライブラリーから${o.card.name}をマナゾーンに置いた`, p);
          } else {
            this.enterBattlefield(o, p);
          }
        } else this.addLog("ライブラリーに当てはまるカードがなかった", p);
        this.shuffle(pl.library);
        break;
      }
      case "manifest": {
        const opts = pl.mana.filter((o) => !o.faceDown && isCreatureCard(o.card) && manaValue(o.card.cost) <= e.maxMV);
        if (!opts.length) {
          this.addLog("顕現:マナゾーンに出せるクリーチャーがなかった", p);
          break;
        }
        const [o] = await this.askCards(p, `顕現:マナゾーンから戦場に出すクリーチャー(マナ総量${e.maxMV}以下)を選んでください`, opts, 1, "tutor");
        this.addLog(`顕現で${o.card.name}をマナゾーンから戦場に出した`, p);
        this.enterBattlefield(o, p);
        if (e.haste) o.temp.push({ p: 0, t: 0, kw: ["速攻"] });
        break;
      }
      case "plunder": {
        if (this.manaWarded(opp)) { this.addLog(`${this.players[opp].name}のマナゾーンは対戦相手の効果を受けない`, p); break; }
        const zone = this.players[opp].mana;
        const picked = await this.askCards(p, `略奪:相手のマナゾーンから奪うカードを${e.n}枚選んでください`, zone, Math.min(e.n, zone.length), "erode");
        const names: string[] = [];
        for (const o of picked) {
          names.push(o.faceDown ? "裏向きのカード" : o.card.name);
          zone.splice(zone.indexOf(o), 1);
          o.owner = p;
          o.controller = p;
          // 裏向きにして置く(チャージ時の能力は誘発しない)
          this.move(o, "mana", { tapped: true });
          o.faceDown = true;
        }
        // 何枚奪ったかが分かるように、1行にまとめて書く
        if (picked.length)
          this.addLog(`略奪 ${e.n}:${this.players[opp].name}のマナゾーンから${picked.length}枚(${names.join("、")})を奪い、裏向きで自分のマナゾーンに置いた`, p);
        if (picked.length) this.queueTriggers("manaEnter", this.sources(p));
        // 相手のマナゾーンのカードが足りないときは、選ばずにあるだけ奪う。そのことをログに残す
        if (zone.length === 0 && picked.length < e.n)
          this.addLog(
            picked.length === 0
              ? `略奪 ${e.n}:${this.players[opp].name}のマナゾーンにカードがなかったので、何も奪えなかった`
              : `略奪 ${e.n}:${this.players[opp].name}のマナゾーンにカードが${picked.length}枚しかなかったので、選ばずに${picked.length}枚すべてを奪った`,
            p,
          );
        break;
      }
      case "applause":
        this.gainApplause(p, e.cat, e.n, false);
        break;
      case "blessing":
        this.gainBlessing(p, e.id);
        break;
      case "drawSortCard": {
        const o = pl.hand.find((x) => x.uid === e.uid);
        if (!o) break;
        if (isCreatureCard(o.card)) {
          if (await this.askYesNo(p, `${src.card.name}の紋章:引いた${o.card.name}をマナゾーンに置きますか?`, "may", o)) {
            this.putIntoMana(o, p);
            this.addLog(`引いた${o.card.name}をマナゾーンに置いた`, p);
          }
        } else {
          this.move(o, "graveyard");
          this.addLog(`引いた${o.card.name}を捨てた`, p);
        }
        break;
      }
      case "audition": {
        const cards = e.cards as Record<Genre, Card>;
        const genresOf = (c: Card): Genre[] => {
          const t = c.type;
          const gs: Genre[] = [];
          if (t.includes("クリーチャー")) gs.push("Da");
          if (t.includes("インスタント") || t.includes("ソーサリー")) gs.push("Vo");
          if (t.includes("エンチャント") || t.includes("アーティファクト")) gs.push("Vi");
          return gs;
        };
        for (let i = 0; i < e.n; i++) {
          // 練習生は担当ごとに場に1体まで(アイドルになった子は数えない)
          const onField = new Set(this.creatures(p).filter((o) => o.genre && !o.isIdol).map((o) => o.genre as Genre));
          const open = (c: Card) => genresOf(c).filter((g) => !onField.has(g));
          // 出せないことが確定しているなら、代わりに1枚引く
          if (!pl.library.some((o) => open(o.card).length)) {
            this.addLog(`オーディション:${onField.size >= 3 ? "練習生が3人そろっている" : "ライブラリーに新しい練習生になれるカードがない"}ので、代わりにカードを1枚引く`, p);
            this.draw(p, 1);
            continue;
          }
          // まだ場にない練習生になれるカードが出るまでめくる
          const shown: string[] = [];
          let hit: Obj | undefined;
          for (const o of pl.library) {
            shown.push(o.card.name);
            if (open(o.card).length) {
              hit = o;
              break;
            }
          }
          const gs = open(hit!.card);
          let g = gs[0];
          if (gs.length > 1) {
            const idx = await this.ask<number>(p, { kind: "mode", prompt: `オーディション:${hit!.card.name}。どの練習生を生成しますか?`, options: gs.map((x) => `${GENRE_JA[x]}の練習生`), source: src, modes: [] });
            g = gs[Math.max(0, Math.min(gs.length - 1, Math.floor(idx ?? 0)))];
          }
          this.addLog(`オーディション:${shown.length}枚めくった(${shown.join("、")})。${GENRE_JA[g]}の練習生を生成した`, p);
          this.shuffle(pl.library);
          const o = this.newObj(cards[g], p, "battlefield");
          o.token = true;
          o.genre = g;
          o.tokenColors = [{ Da: "R", Vo: "U", Vi: "W" }[g] as Color];
          pl.battlefield.push(o);
          o.sick = true;
          this.entered(o);
        }
        break;
      }
      // ---------------------------------------------------------- 第16a弾
      case "stellaReveal": {
        const top = pl.library.slice(0, e.n);
        const ones = top.filter((o) => matchFilter(o.card, { orig11: true }));
        this.addLog(`${src.card.name}:ライブラリーの上から${top.length}枚をめくった(${top.map((o) => o.card.name).join("、")})`, p);
        for (const o of ones) {
          this.move(o, "battlefield", { controller: p });
          this.entered(o);
        }
        for (const o of top) if (!ones.includes(o) && o.zone === "library") {
          pl.library.splice(pl.library.indexOf(o), 1);
          pl.library.push(o);
        }
        const x = ones.length;
        if (src.zone === "battlefield") {
          src.counters += x;
          src.stellaX = x;
        }
        this.addLog(`${src.card.name}:元々1/1を${x}体出した。+1/+1カウンター${x}個、ほかの元々1/1は+${x}/+${x}`, p);
        break;
      }
      case "grantAssassin": {
        const cs = pl.hand.filter((o) => isCreatureCard(o.card));
        if (!cs.length) break;
        const [o] = await this.askCards(p, "刺客を与える手札のクリーチャーを選んでください", cs, 1, "pick");
        if (!o) break;
        if (abilityOf(o.card, "assassin") || o.grantedAssassin) {
          o.assassin = (o.assassin ?? 0) + 2;
          this.addLog(`${o.card.name}はすでに刺客を持つので、刺客が2溜まった`, p);
        } else {
          o.grantedAssassin = true;
          this.addLog(`手札の${o.card.name}に刺客を与えた`, p);
        }
        break;
      }
      case "handBuff": {
        const cs = pl.hand.filter((o) => isCreatureCard(o.card));
        if (!cs.length) break;
        const [o] = await this.askCards(p, "強化する手札のクリーチャーを選んでください", cs, 1, "pick");
        if (!o) break;
        o.handBuff = { p: (o.handBuff?.p ?? 0) + e.p, kw: [...(o.handBuff?.kw ?? []), ...(e.kw ?? [])] };
        this.addLog(`手札の${o.card.name}は、戦場に出たとき+${e.p}/+0${e.kw?.length ? `と${e.kw.join("・")}` : ""}を得る`, p);
        break;
      }
      case "tuckUnder": {
        const es = pl.hand.filter((o) => o.card.type.includes("エンチャント"));
        if (!es.length || src.zone !== "battlefield") break;
        const [o] = await this.askCards(p, `${src.card.name}の下に重ねる手札のエンチャントを選んでください`, es, 1, "pick");
        if (!o) break;
        pl.hand.splice(pl.hand.indexOf(o), 1);
        o.zone = "under";
        (src.under ??= []).push(o);
        this.addLog(`手札の${o.card.name}を${src.card.name}の下に重ねた`, p);
        break;
      }
      case "eachBounceOwn": {
        for (const q of [p, opp] as PlayerId[]) {
          const ps = this.players[q].battlefield.filter((o) => !o.token || true);
          if (!ps.length) continue;
          const [o] = await this.askCards(q, "手札に戻す自分のパーマネントを選んでください", ps, 1, "pick");
          if (o) {
            this.move(o, "hand");
            this.addLog(`${this.players[q].name}は${o.card.name}を手札に戻した`, q);
          }
        }
        break;
      }
      case "renken": {
        const gold = e.card as Card;
        const ench = [...pl.battlefield, ...this.players[opp].battlefield].filter((o) => o.card.type.includes("エンチャント"));
        const best = ench.reduce((m, o) => Math.max(m, manaValue(o.card.cost)), 0);
        let limit = -1;
        const i1 = ench.length ? await this.ask<number>(p, { kind: "mode", prompt: `${src.card.name}:1つ目`, options: [`場のエンチャントを手札に戻す(${best + 1})`, "《黄金》を2個生成する(2)"], source: src, modes: [] }) : 1;
        if (i1 === 0 && ench.length) {
          const [o] = await this.askCards(p, "手札に戻すエンチャントを選んでください", [...ench].sort((a, b) => Number(b.controller !== p) - Number(a.controller !== p) || manaValue(b.card.cost) - manaValue(a.card.cost)), 1, "pick");
          if (o) {
            limit = manaValue(o.card.cost);
            this.move(o, "hand");
            this.addLog(`${o.card.name}を手札に戻した`, p);
          }
        } else for (let k = 0; k < 2; k++) this.putPile(gold, p);
        const victims = this.players[opp].battlefield.filter((o) => manaValue(o.card.cost) <= limit);
        const i2 = victims.length ? await this.ask<number>(p, { kind: "mode", prompt: `${src.card.name}:2つ目`, options: [`マナ総量${limit}以下のパーマネントを破壊する(3)`, "《黄金》を1個生成する(1)"], source: src, modes: [] }) : 1;
        if (i2 === 0 && victims.length) {
          const [o] = await this.askCards(p, "破壊するパーマネントを選んでください", victims, 1, "pick");
          if (o) this.destroy(o);
        } else this.putPile(gold, p);
        this.putPile(gold, p);
        this.addLog(`${src.card.name}:最後に《黄金》を1個生成した`, p);
        break;
      }
      case "millBoth": {
        for (const q of [p, opp] as PlayerId[]) {
          const lib = this.players[q].library;
          const n = Math.min(e.n, lib.length);
          for (let k = 0; k < n; k++) this.move(lib[0], "graveyard");
          this.addLog(`${this.players[q].name}のライブラリーの上から${n}枚を墓地に置いた(切削)`, p);
        }
        break;
      }
      case "willOfBalance": {
        const cs = pl.library.filter((o) => o.card.name !== "均衡の意志");
        if (cs.length) {
          const o = cs[Math.floor(this.rng() * cs.length)];
          this.move(o, "hand");
          this.addLog(`均衡の意志:ライブラリーから${o.card.name}を手札に加えた`, p);
        } else if (pl.graveyard.length) {
          const [o] = await this.askCards(p, "均衡の意志:墓地から手札に加えるカードを選んでください", pl.graveyard, 1, "pick");
          if (o) this.move(o, "hand");
        }
        break;
      }
      case "nudge13": {
        const d = 13 - pl.life;
        if (d > 0) this.gainLife(p, Math.min(e.n, d));
        else if (d < 0) {
          const n = Math.min(e.n, -d);
          this.faithLife(p, pl.life, pl.life - n);
          pl.life -= n;
          this.addLog(`${pl.name}は${n}点のライフを失った(13に近づける)`, p);
        }
        break;
      }
      case "codePick": {
        const groups = e.groups as { label: string; cards: Card[] }[];
        for (const gr of groups) {
          const idx = await this.ask<number>(p, { kind: "mode", prompt: `${src.card.name}:Code: ${gr.label} から1枚選んで手札に生成します`, options: gr.cards.map((c) => c.name), source: src, modes: [] });
          const c = gr.cards[Math.max(0, Math.min(gr.cards.length - 1, Math.floor(idx ?? 0)))];
          const o = this.newObj(c, p, "hand");
          o.generated = true;
          pl.hand.push(o);
          this.addLog(`《${c.name}》を手札に生成した`, p);
        }
        break;
      }
      case "analyzerReduce": {
        const kinds = new Set<string>();
        for (const m of pl.mana) {
          const cs = manaColors(m);
          if (!cs.length) kinds.add("C");
          for (const c of cs) kinds.add(c);
        }
        const k = Math.min(3, Math.floor(kinds.size / 2));
        for (let i = 0; i < k && pl.hand.length; i++) {
          const [o] = await this.askCards(p, `${src.card.name}:コストを{1}少なくする手札のカードを選んでください(${i + 1}/${k})`, [...pl.hand].sort((a, b) => manaValue(b.card.cost) - manaValue(a.card.cost)), 1, "pick");
          if (o) o.handDiscount = (o.handDiscount ?? 0) + 1;
        }
        if (k) this.addLog(`${src.card.name}:マナの種類が${kinds.size}つ。手札のカードのコストを${k}つ少なくした`, p);
        if (kinds.size >= 6) {
          const ab = abilitiesOf(src.card).find((a) => a.a === "trigger" && a.on === "etb");
          if (ab && ab.a === "trigger") await this.runEffects(ab.effects, ctx);
        }
        break;
      }
      case "analysisDraw": {
        const n = this.count({ count: "analysisGrave" }, p) + 1;
        const k = n <= 1 ? n : await this.ask<number>(p, { kind: "number", prompt: `分析対象:何枚引きますか?(${n}枚まで)`, min: 0, max: n });
        this.draw(p, Math.max(0, Math.min(n, Math.floor(k))));
        break;
      }
      case "copyEmulate": {
        // アナライザーもコピーできる(コピーは唱えていないので「召喚したとき」は働かない)
        const es = this.creatures(p).filter((o) => matchFilter(o.card, { sub: "エミュレート" }));
        if (!es.length) break;
        const [o] = await this.askCards(p, "コピーするエミュレートを選んでください", [...es].sort((a, b) => this.power(b) - this.power(a)), 1, "pick");
        if (!o) break;
        const t = this.newObj(o.card, p, "battlefield");
        t.token = true;
        t.tokenColors = o.tokenColors;
        pl.battlefield.push(t);
        t.sick = true;
        this.entered(t);
        this.addLog(`${o.card.name}のコピーを出した`, p);
        break;
      }
      case "emulatesPump": {
        for (const o of this.creatures(p)) if (matchFilter(o.card, { sub: "エミュレート" })) o.temp.push({ p: e.p, t: e.t, kw: e.kw ?? [] });
        break;
      }
      case "counterUpTo": {
        const limit = this.amount("X", ctx) + e.plus;
        const t = ctx.item.targets[e.tg];
        const it = t && t.kind === "stack" ? this.stack.find((x) => x.id === t.id) : undefined;
        if (!it) break;
        if (manaValue(it.obj.card.cost) > limit) {
          this.addLog(`${it.obj.card.name}はマナ総量が${limit}より大きいので、打ち消せなかった`, p);
          break;
        }
        await this.runEffect({ do: "counter", tg: e.tg } as Effect, ctx);
        break;
      }
      case "prison": {
        const types = ["クリーチャー", "インスタント", "ソーサリー", "エンチャント", "アーティファクト"];
        const cnt = (t: string) => this.players[opp].hand.length ? types.indexOf(t) : 0;
        void cnt;
        const idx = await this.ask<number>(p, { kind: "mode", prompt: `${src.card.name}:対戦相手が次のターンの終わりまで使えないタイプを選んでください`, options: types.map((t) => `${t}(${t === "クリーチャー" ? 5 : t === "インスタント" ? 3 : 1})`), source: src, modes: [] });
        const type = types[Math.max(0, Math.min(4, Math.floor(idx ?? 0)))];
        this.players[opp].prison = { type, until: this.active === opp ? this.turn + 2 : this.turn + 1 };
        this.addLog(`${src.card.name}:対戦相手は次のターンの終わりまで${type}を使えない`, p);
        break;
      }
      case "handExile": {
        const h = this.players[opp].hand;
        this.addLog(`${src.card.name}:対戦相手の手札を見た(${h.map((o) => o.card.name).join("、") || "なし"})`, p);
        if (!h.length) break;
        const [o] = await this.askCards(p, "追放する対戦相手の手札のカードを選んでください", [...h].sort((a, b) => manaValue(b.card.cost) - manaValue(a.card.cost)), 1, "pick");
        if (o) {
          this.move(o, "exile");
          this.addLog(`${o.card.name}を追放した`, p);
        }
        break;
      }
      // ---------------------------------------------------------- 第16b弾(オルドレニア刑務所)
      case "serafinaEtb": {
        // 対戦相手のパーマネント1つと、このカードを追放する。次のターンの終了時に、このカードは戻る
        const worth = (o: Obj) => manaValue(o.card.cost) + (isCreatureCard(o.card) ? this.power(o) + this.toughness(o) : 0) + (o.token ? -2 : 0);
        const opts = this.players[opp].battlefield.filter((o) => this.targetable(o, p)).sort((a, b) => worth(b) - worth(a));
        if (!opts.length) {
          if (src.zone === "battlefield") src.perm.push({ p: 0, t: 0, kw: ["飛行", "速攻"] });
          this.addLog(`${src.card.name}:対戦相手のパーマネントがないので、飛行と速攻を得た`, p);
          break;
        }
        const [t] = await this.askCards(p, `${src.card.name}:追放する対戦相手のパーマネントを選んでください`, opts, 1, "pick");
        if (!t) break;
        const rec = this.sealed.get(src.uid) ?? { controller: p, returnTurn: 0, cards: [] };
        this.move(t, "exile");
        if (t.zone === "exile") rec.cards.push(t);
        this.addLog(`${src.card.name}:${t.card.name}を追放した`, p);
        if (src.zone === "battlefield") {
          this.selfExiling = src.uid;
          this.move(src, "exile");
          this.selfExiling = undefined;
          rec.controller = p;
          rec.returnTurn = this.turn + 1;
          this.addLog(`${src.card.name}も追放された(次のターンの終了時に戻る)`, p);
        }
        this.sealed.set(src.uid, rec);
        break;
      }
      case "nellEtb": {
        this.draw(p, e.n);
        const vs = pl.hand.filter((o) => this.isVanilla(o));
        this.addLog(`${src.card.name}:効果を持たないクリーチャー・カードを${vs.length}枚公開した${vs.length ? `(${vs.map((o) => o.card.name).join("、")})` : ""}`, p);
        if (vs.length >= 5) {
          this.gainHospitality(p, vs.length);
          for (const o of vs) this.enterBattlefield(o, p);
        } else {
          for (const o of [...pl.hand]) this.move(o, "library");
          this.shuffle(pl.library);
          this.addLog(`${src.card.name}:5枚に届かず、手札をすべてライブラリーに加えて切り直した`, p);
        }
        break;
      }
      case "hospitality":
        this.gainHospitality(p, e.n, !!e.buff);
        break;
      // ---------------------------------------------------------- 第17弾(大いなる竜たち)
      case "usoGen": {
        const copy = this.usoCopyCard(src.card);
        const lib = this.players[opp].library;
        for (let i = 0; i < e.n; i++) {
          const g = this.newObj(copy, opp, "library");
          g.generated = true;
          lib.push(g);
        }
        this.shuffle(lib);
        this.addLog(`${src.card.name}:怨念のコピーを${e.n}枚、${this.players[opp].name}のライブラリーに生成した`, p);
        break;
      }
      case "bell": {
        if (src.zone !== "battlefield") break;
        src.bells = (src.bells ?? 0) + 1;
        const n = src.bells;
        if (n === 1) {
          this.addLog(`${src.card.name}の1度目の鐘:3点のライフを得た`, p);
          this.gainLife(p, 3);
        } else if (n === 2) {
          const foes = this.creatures(opp);
          if (!foes.length) {
            this.addLog(`${src.card.name}の2度目の鐘:すくませる相手がいなかった`, p);
            break;
          }
          const [t] = await this.askCards(p, `${src.card.name}:タップする対戦相手のクリーチャーを選んでください(次のアンタップ・ステップにアンタップしない)`, foes, 1, "shatter");
          t.tapped = true;
          t.freeze = true;
          this.addLog(`${src.card.name}の2度目の鐘:${t.card.name}はすくんで動けない`, p);
        } else {
          src.bells = 0;
          this.noteRemoved(n);
          const foes = this.creatures(opp);
          const top = Math.max(-99, ...foes.map((c) => this.power(c)));
          const cands = foes.filter((c) => this.power(c) === top);
          if (!cands.length) {
            this.addLog(`${src.card.name}の3度目の鐘:鳴り終わった`, p);
            break;
          }
          const [t] = await this.askCards(p, `${src.card.name}:追放する対戦相手のクリーチャーを選んでください`, cands, 1, "shatter");
          this.move(t, "exile");
          this.addLog(`${src.card.name}の3度目の鐘:${t.card.name}を追放した`, p);
        }
        break;
      }
      case "mitama": {
        for (const x of pl.library.slice(0, 3)) this.move(x, "graveyard");
        const isSpirit = (x: Obj) => isCreatureCard(x.card) && (x.card.subtype ?? "").split("・").includes("スピリット");
        const perms = pl.graveyard.filter((x) => isPermanentCard(x.card));
        if (perms.length) {
          // スピリットが1枚しかないなら、それは戦場に出すために残す(重いものから)
          const keep = pl.graveyard.filter(isSpirit).length === 1;
          const order = [...perms].sort((a, b) => (keep ? Number(isSpirit(a)) - Number(isSpirit(b)) : 0) || manaValue(b.card.cost) - manaValue(a.card.cost));
          const [x] = await this.askCards(p, "ミタマオクリ:手札に加えるパーマネント・カードを1枚選んでください", order, 1, "pick");
          this.move(x, "hand");
          this.addLog(`ミタマオクリ:${x.card.name}を手札に加えた`, p);
        }
        const spirits = pl.graveyard.filter(isSpirit);
        if (!spirits.length) break;
        const [sp] = await this.askCards(p, "ミタマオクリ:戦場に出すスピリットを1枚選んでください", spirits, 1, "tutor");
        this.enterBattlefield(sp, p);
        const tok = this.newObj(sp.card, p, "limbo");
        tok.token = true;
        this.enterBattlefield(tok, p);
        this.addLog(`ミタマオクリ:${sp.card.name}とそのコピーを呼び戻し、もう一度死なせた`, p);
        this.die(sp);
        this.die(tok);
        break;
      }
      case "liberEtb": {
        const x = src.x;
        const milled = pl.library.slice(0, x);
        for (const m of milled) this.move(m, "graveyard");
        let need = milled.length;
        let n = 0;
        const them = this.players[opp];
        while (need > 0 && them.library.length && !this.isAbyss(them.library[0])) {
          const t = them.library[0];
          if (isInstantCard(t.card) || isSorceryCard(t.card)) need--;
          this.move(t, "graveyard");
          n++;
        }
        this.addLog(`${src.card.name}:自分のライブラリーを${milled.length}枚、${them.name}のライブラリーを${n}枚切削した`, p);
        break;
      }
      case "papiCast": {
        const cands = pl.exile.filter((x) => (isInstantCard(x.card) || isSorceryCard(x.card)) && this.hasLegalTargets(p, x));
        if (!cands.length) break;
        const sorted = [...cands].sort((a, b) => manaValue(b.card.cost) - manaValue(a.card.cost));
        const [x] = await this.askCards(p, `${src.card.name}:コストを払わずに唱える、追放領域のインスタントかソーサリーを選んでください`, sorted, 1, "pick");
        if (!x || !(await this.askYesNo(p, `${src.card.name}:${x.card.name}をコストを払わずに唱えますか?(その後、ライブラリーの一番下に置かれる)`, "may", x))) break;
        x.papiBottom = true;
        this.freeCastUid = x.uid;
        try {
          await this.cast(p, x, "hand");
        } finally {
          this.freeCastUid = undefined;
          if (x.zone === "exile") x.papiBottom = undefined;
        }
        break;
      }
      case "engrossed": {
        for (const x of pl.library.slice(0, 5)) this.move(x, "graveyard");
        const isSpell = (x: Obj) => isInstantCard(x.card) || isSorceryCard(x.card);
        const mine = pl.graveyard.filter(isSpell);
        this.shuffle(mine);
        for (const x of mine) this.move(x, "library", { top: true });
        const theirs = this.players[opp].graveyard.filter(isSpell);
        for (const x of theirs) this.move(x, "library");
        this.addLog(`のめり込む熱望:自分のインスタントとソーサリー${mine.length}枚をライブラリーの一番上に、${this.players[opp].name}のもの${theirs.length}枚を一番下に置いた`, p);
        break;
      }
      case "singDance": {
        const hit = () => {
          const opts: (Obj | PlayerId)[] = [opp, ...this.creatures(opp)];
          const t = opts[Math.floor(this.rng() * opts.length)];
          if (typeof t === "number") this.dealDamage(src, { kind: "player", id: t }, 1);
          else {
            this.dealDamage(src, t, 1);
            this.addLog(`${src.card.name}が${t.card.name}に1点のダメージ`, p);
          }
        };
        hit();
        const n = this.creatures(p).filter((c) => c.card.power === 1).length;
        if (n > 0) this.addLog(`${src.card.name}:コピーを${n}回唱えた`, p);
        for (let i = 0; i < n; i++) {
          // コピーを唱えた(果敢と「インスタントかソーサリーを唱えるたび」が働く)
          pl.spellsThisTurn++;
          this.prowess(p);
          for (const s2 of this.sources(p))
            for (const ab of this.activeAbilities(s2)) if (ab.a === "trigger" && ab.on === "castSpell") this.pendingTriggers.push({ obj: s2, ability: ab, controller: p });
          hit();
          this.checkState();
        }
        break;
      }
      case "saxumFlip": {
        if (src.zone !== "graveyard" || !src.card.back) break;
        src.front = src.card;
        src.card = src.card.back;
        this.addLog(`${src.front.name}の岩盤がはがれ、《${src.card.name}》が現れた`, p);
        this.enterBattlefield(src, p);
        break;
      }
      case "tapAllMana": {
        for (const q of this.players) for (const m of q.mana) m.tapped = true;
        this.addLog(`${src.card.name}が大地を鳴らした:お互いのマナゾーンのカードがすべてタップした`, p);
        break;
      }
      case "lotus": {
        const dragons = pl.hand.filter((x) => isCreatureCard(x.card) && (x.card.subtype ?? "").split("・").includes("ドラゴン"));
        if (!dragons.length) {
          this.addLog("偉大なる無垢の蓮華:手札にドラゴンがいなかった", p);
          break;
        }
        const [d] = await this.askCards(p, "偉大なる無垢の蓮華:戦場に出すドラゴンを選んでください", dragons, 1, "tutor");
        this.enterBattlefield(d, p);
        const foes = this.creatures(opp);
        if (foes.length) {
          const pw = this.power(d);
          const v = (c: Obj) => (this.toughness(c) - c.damage <= pw || this.hasKw(d, "接死") ? 100 : 0) + this.power(c) + this.toughness(c);
          const [t] = await this.askCards(p, `偉大なる無垢の蓮華:${d.card.name}と格闘させる対戦相手のクリーチャーを選んでください`, [...foes].sort((a, b) => v(b) - v(a)), 1, "pick");
          this.dealDamage(d, t, this.power(d));
          this.dealDamage(t, d, this.power(t));
          this.addLog(`${d.card.name}と${t.card.name}が格闘した`, p);
          this.checkState();
        }
        if (d.zone === "battlefield") this.destroy(d);
        break;
      }
      case "alarm": {
        const total = (o: Obj) => o.counters + (o.stun ?? 0) + (o.bells ?? 0) + (o.timeCounters ?? 0);
        const mine = this.creatures(p);
        if (!mine.length) break;
        const [t] = await this.askCards(p, "目覚まし時計:起こす自分のクリーチャーを選んでください", [...mine].sort((a, b) => total(b) - total(a)), 1, "pick");
        const rec = { o: t, counters: t.counters, stun: t.stun ?? 0, bells: t.bells ?? 0, time: t.timeCounters ?? 0 };
        const k = total(t);
        this.alarmRestore.push(rec);
        t.counters = 0;
        t.stun = undefined;
        t.bells = undefined;
        t.timeCounters = undefined;
        t.tapped = false;
        const b = Math.min(10, k);
        if (b > 0) t.temp.push({ p: b, t: b, kw: [] });
        this.addLog(`目覚まし時計が鳴った:${t.card.name}が目を覚ました(カウンター${k}個を取り除き、+${b}/+${b})`, p);
        break;
      }
      case "flosFight": {
        if (src.zone !== "battlefield") break;
        const foes = this.creatures(opp);
        if (!foes.length) break;
        const pw = this.power(src);
        const dt = this.hasKw(src, "接死");
        const v = (c: Obj) => (this.toughness(c) - c.damage <= pw || dt ? 100 : 0) - (this.power(c) >= this.toughness(src) - src.damage ? 50 : 0) + this.power(c) + this.toughness(c);
        const [t] = await this.askCards(p, `${src.card.name}:格闘する対戦相手のクリーチャーを選んでください`, [...foes].sort((a, b) => v(b) - v(a)), 1, "pick");
        this.dealDamage(src, t, this.power(src));
        this.dealDamage(t, src, this.power(t));
        this.addLog(`${src.card.name}と${t.card.name}が格闘した`, p);
        this.checkState();
        if (src.zone === "battlefield" && t.zone === "graveyard" && !t.token && !t.generated) {
          this.putUnder(src, t);
          this.addLog(`${src.card.name}は${t.card.name}を呑み込み、下に重ねた`, p);
          await this.flosCheck(src);
        }
        break;
      }
      // ---------------------------------------------------------- 第17弾の追加(2026-12-24)
      case "mareWet": {
        // 燈海竜:支払った{U}の数だけ相手のクリーチャーを選び、あふれた分は相手の手札から無作為に。次の相手のターンの終わりまで濡れる
        let n = src.paidBlue ?? 0;
        if (n <= 0) break;
        const until = this.active === p ? this.turn + 1 : this.turn + 2;
        const foes = this.creatures(opp);
        const picked = n >= foes.length ? [...foes] : await this.askCards(p, `${src.card.name}:濡らす相手のクリーチャーを${n}体選んでください`, foes, n, "pick");
        for (const c of picked) c.wetUntil = until;
        n -= picked.length;
        const hand = [...this.players[opp].hand];
        const wetHand: Obj[] = [];
        while (n-- > 0 && hand.length) wetHand.push(...hand.splice(Math.floor(this.rng() * hand.length), 1));
        for (const h of wetHand) h.wetUntil = until;
        this.addLog(`${src.card.name}が雨を降らせた:${[...picked.map((c) => c.card.name), ...(wetHand.length ? [`${this.players[opp].name}の手札${wetHand.length}枚`] : [])].join("、")}が濡れた`, p);
        break;
      }
      case "abyssAbsorb": {
        const hs = this.players.flatMap((q) => q.battlefield.filter((o) => abilityOf(o.card, "hirudo")));
        const n = hs.length + hs.reduce((t, o) => t + o.counters, 0);
        for (const h of hs) this.destroy(h);
        if (n > 0) {
          src.counters += n;
          this.addLog(`${src.card.name}は吸精虫を呑み込み、+1/+1カウンターを${n}個得た`, p);
        }
        break;
      }
      case "blackSun": {
        const f = pl.battlefield.find((o) => abilityOf(o.card, "abyssNoLose"));
        if (!f) {
          this.addLog("黒い太陽:溢精竜がいないので、何も起きなかった", p);
          break;
        }
        this.addLog(`黒い太陽が昇った。${f.card.name}が、${this.players[opp].name}のクリーチャーすべてと格闘する`, p);
        for (;;) {
          const foes = this.creatures(opp);
          if (!foes.length || f.zone !== "battlefield") break;
          const [c] = await this.askCards(opp, `黒い太陽:${f.card.name}と次に格闘するクリーチャーを選んでください`, foes, 1, "pick");
          const fp = this.power(f), cp = this.power(c);
          this.addLog(`${f.card.name}と${c.card.name}が格闘した`, p);
          this.dealDamage(f, c, fp);
          this.dealDamage(c, f, cp);
          this.checkState();
        }
        if (f.zone === "battlefield") {
          this.winner = p;
          this.addLog(`黒い太陽がすべてを消し飛ばした。${pl.name}の勝ち`, p);
          throw new GameOver(p);
        }
        break;
      }
      case "devilMill": {
        const n = this.players[0].graveyard.length + this.players[1].graveyard.length;
        for (const q of [p, opp] as PlayerId[]) {
          const lib = this.players[q].library;
          const k = Math.min(n, lib.filter((o) => !this.isAbyss(o)).length);
          for (let i = 0; i < k; i++) this.move(lib[0], "graveyard");
        }
        this.addLog(`悪魔の誘い:お互いにライブラリーを${n}枚ずつ切削した`, p);
        break;
      }
      case "endBegin": {
        const x = ctx.item.x;
        const fin = pl.library.find((o) => o.card.name === "終焉龍 フィーニス ムンディ");
        if (!fin) {
          this.addLog("おわりのはじまり:ライブラリーに終焉龍がいなかった", p);
          break;
        }
        if (x >= 10) {
          this.addLog(`おわりのはじまり(X=${x}):終焉龍 フィーニス ムンディが降臨した`, p);
          this.enterBattlefield(fin, p);
          fin.counters += x - 10;
        } else {
          this.move(fin, "exile");
          fin.exileCast = { cut: x >= 6 ? Math.floor(x / 2) : 0 };
          this.addLog(`おわりのはじまり(X=${x}):終焉龍 フィーニス ムンディを追放した。追放領域から唱えられる${fin.exileCast.cut ? `(コストが{${fin.exileCast.cut}}少なくなる)` : ""}`, p);
        }
        this.shuffle(pl.library);
        break;
      }
      case "glaciesEtb": {
        for (const q of this.players) for (const c of this.creatures(q.id)) c.stun = (c.stun ?? 0) + 3;
        this.addLog(`${src.card.name}の冷気:戦場のクリーチャーすべてに麻痺カウンターを3個置いた`, p);
        break;
      }
      case "glaciesPump": {
        const k = src.stun ?? 0;
        if (k > 0) {
          src.temp.push({ p: 2 * k, t: 2 * k, kw: [] });
          this.addLog(`${src.card.name}は+${2 * k}/+${2 * k}`, p);
        }
        break;
      }
      case "statueShatter": {
        for (const q of [p, opp] as PlayerId[]) {
          const mine = this.creatures(q);
          if (!mine.length) continue;
          const [c] = await this.askCards(q, "砕けた氷像:麻痺カウンターを置く自分のクリーチャーを1体選んでください", mine, 1, "pick");
          c.stun = (c.stun ?? 0) + 1;
          this.addLog(`砕けた氷が${c.card.name}に降りかかった(麻痺カウンター+1)`, q);
        }
        break;
      }
      case "nebulaFreeze": {
        const foes = this.creatures(opp);
        for (const c of foes) {
          c.tapped = true;
          c.stun = (c.stun ?? 0) + 1;
        }
        if (foes.length) this.addLog(`${src.card.name}の氷結の息:${this.players[opp].name}のクリーチャーすべてが凍りついた`, p);
        break;
      }
      case "nebulaHail": {
        const foes = this.creatures(opp).filter((c) => (c.stun ?? 0) > 0);
        if (!foes.length) break;
        this.addLog(`${src.card.name}の氷塊の雨:凍ったもの(${foes.map((c) => c.card.name).join("、")})に4点のダメージ`, p);
        for (const c of foes) this.dealDamage(src, c, 4);
        break;
      }
      case "mirrorBeauty": {
        const lib = pl.library;
        const k = Math.min(3, lib.filter((o) => !this.isAbyss(o)).length);
        for (let i = 0; i < k; i++) this.move(lib[0], "graveyard");
        this.addLog(`ライブラリーの上から${k}枚を墓地に置いた`, p);
        const pool = [...pl.graveyard, ...this.players[opp].graveyard];
        if (pool.length < 3) break;
        if (!(await this.askYesNo(p, `${src.card.name}:墓地からカードを3枚追放して、《偽りの美》を3枚マナゾーンに置きますか?`, "may", src))) break;
        const picked = await this.askCards(p, "追放するカードを3枚選んでください(そのカードの色の《偽りの美》になる)", pool, 3, "pick");
        for (const x of picked) {
          const cols = this.colorsOf(x);
          this.move(x, "exile");
          const g = this.newObj(e.card as Card, p, "mana");
          g.generated = true;
          g.beauty = true;
          g.tokenColors = cols;
          pl.mana.push(g);
        }
        this.addLog(`${picked.map((x) => x.card.name).join("、")}を追放し、《偽りの美》を${picked.length}枚マナゾーンに置いた`, p);
        break;
      }
      case "beautyFade": {
        if (src.zone !== "mana") break;
        this.move(src, "exile");
        if (!pl.mana.some((m) => m.beauty)) {
          const ins = pl.graveyard.filter((o) => isInstantCard(o.card));
          this.addLog("偽りの美は消えた", p);
          if (ins.length) {
            const [c] = await this.askCards(p, "偽りの美:墓地のインスタントを1枚選んで手札に加えてください", ins, 1, "regrow");
            this.move(c, "hand");
            this.addLog(`偽りの美の残り香:${c.card.name}を手札に加えた`, p);
          }
        }
        break;
      }
      case "milvusEtb": {
        const inst = !!src.instantCast;
        src.instantCast = undefined;
        if (inst) {
          const spells = this.stack.filter((x) => x.kind === "spell" && x.controller === opp && isCreatureCard(x.obj.card));
          if (spells.length) {
            const s0 = spells[spells.length - 1];
            this.stack = this.stack.filter((x) => x !== s0);
            this.move(s0.obj, "graveyard");
            this.addLog(`${src.card.name}が${s0.obj.card.name}を焼き払った(打ち消した)`, p);
          }
          this.addLog(`${src.card.name}が一面を焼き払った:クリーチャーすべてに8点のダメージ`, p);
          for (const q of this.players) for (const c of [...this.creatures(q.id)]) if (c !== src) this.dealDamage(src, c, 8);
          if (src.zone === "battlefield") {
            this.move(src, "library");
            this.addLog(`${src.card.name}は飛び去り、ライブラリーの一番下に置かれた`, src.owner);
          }
        } else {
          this.addLog(`${src.card.name}が一面を焼き払った:ほかのクリーチャーすべてに8点のダメージ`, p);
          for (const q of this.players) for (const c of [...this.creatures(q.id)]) if (c !== src) this.dealDamage(src, c, 8);
        }
        break;
      }
      case "selfPowerDmg": {
        const t = this.refObj(ctx, e.tg);
        const n = src.zone === "battlefield" ? this.power(src) : src.lastPower ?? src.card.power ?? 0;
        if (!t || n <= 0) break;
        this.addLog(`${src.card.name}の雷が${t.card.name}に${n}点のダメージ`, p);
        this.dealDamage(src, t, n);
        break;
      }
      case "rebelFire": {
        const x = ctx.item.x;
        this.addLog(`叛火の大逆:すべてに1点のダメージを${x}回`, p);
        for (let i = 0; i < x; i++) {
          for (const q of this.players) for (const c of [...this.creatures(q.id)]) this.dealDamage(src, c, 1);
          for (const q of [p, opp] as PlayerId[]) this.dealDamage(src, { kind: "player", id: q }, 1);
          this.checkState();
        }
        break;
      }
      case "chainLook": {
        const t = this.refObj(ctx, e.tg);
        if (!t) break;
        const n = this.colorsOf(t).length;
        const seen = pl.library.filter((o) => !this.isAbyss(o)).slice(0, n);
        if (!seen.length) {
          this.addLog(`断ち切れない鎖:${t.card.name}は色を持たないので、何も見なかった`, p);
          break;
        }
        const DEST = ["手札", "マナゾーン", "墓地", "追放", "ライブラリーの一番下"];
        const toGrave: Obj[] = [];
        const toExile: Obj[] = [];
        for (const c of seen) {
          const i = await this.ask<number>(p, { kind: "mode", prompt: `断ち切れない鎖:《${c.card.name}》をどこに置きますか?`, options: DEST, source: src, modes: [], subject: c });
          const k = Math.max(0, Math.min(4, Math.floor(i ?? 0)));
          if (k === 0) this.move(c, "hand");
          else if (k === 1) this.move(c, "mana", { tapped: true });
          else if (k === 2) {
            this.move(c, "graveyard");
            toGrave.push(c);
          } else if (k === 3) {
            this.move(c, "exile");
            toExile.push(c);
          } else this.move(c, "library");
          this.addLog(`断ち切れない鎖:${c.card.name}を${DEST[k]}に置いた`, p);
        }
        const dmg = toGrave.filter((c) => isCreatureCard(c.card)).reduce((t2, c) => t2 + (c.card.power ?? 0), 0);
        const foes = this.creatures(opp).filter((c) => this.targetable(c, p));
        if (dmg > 0 && foes.length && !this.fogActive()) {
          const [v] = await this.askCards(p, `断ち切れない鎖:${dmg}点のダメージを与える相手のクリーチャーを選んでください`, foes, 1, "pick");
          this.addLog(`断ち切れない鎖:${v.card.name}に${dmg}点のダメージ`, p);
          this.dealDamage(src, v, dmg);
          this.checkState();
        }
        if (toExile.length) {
          const mv = Math.max(...toExile.map((c) => manaValue(c.card.cost)));
          const back = this.players.flatMap((q) => this.creatures(q.id)).filter((c) => manaValue(c.card.cost) <= mv);
          for (const c of back) this.move(c, "hand");
          if (back.length) this.addLog(`断ち切れない鎖:マナ総量${mv}以下のクリーチャー(${back.map((c) => c.card.name).join("、")})を手札に戻した`, p);
        }
        break;
      }
      case "eggHatch": {
        const h = src.hatch ?? 0;
        const top = pl.library[0];
        if (!top || this.isAbyss(top)) break;
        const dragon = isCreatureCard(top.card) && (top.card.subtype ?? "").split("・").includes("ドラゴン");
        this.addLog(`ドラゴンのタマゴが割れた:ライブラリーの一番上は${top.card.name}(孵化カウンター${h}個)`, p);
        if (dragon && manaValue(top.card.cost) <= h) {
          this.addLog(`${top.card.name}が孵った`, p);
          this.freeCastUid = top.uid;
          try {
            await this.cast(p, top, "hand");
          } finally {
            this.freeCastUid = undefined;
          }
          if (top.zone === "library") this.move(top, "library");
        } else {
          this.move(top, "library");
          this.addLog(`${top.card.name}はライブラリーの一番下に置かれた`, p);
        }
        break;
      }
      case "custosHeal": {
        src.healPending = undefined;
        if (src.zone !== "battlefield") break;
        const hurt = src.damage > 0 || [...src.temp, ...src.perm].some((m) => m.p < 0 || m.t < 0);
        const arts = pl.battlefield.filter((x) => x.card.type.includes("アーティファクト"));
        if (!hurt || !arts.length) break;
        if (!(await this.askYesNo(p, `${src.card.name}:アーティファクトを1つ生け贄に捧げて、傷を治しますか?`, "may", src))) break;
        const [a0] = await this.askCards(p, "生け贄に捧げるアーティファクトを選んでください", arts, 1, "sacCost");
        this.sacrifice(a0, p);
        src.damage = 0;
        src.deathtouched = false;
        src.temp = src.temp.filter((m) => m.p >= 0 && m.t >= 0);
        src.perm = src.perm.filter((m) => m.p >= 0 && m.t >= 0);
        this.addLog(`${src.card.name}は${a0.card.name}を取り込み、傷を治した`, p);
        break;
      }
      case "genField": {
        for (let i = 0; i < e.n; i++) {
          const g = this.newObj(e.card as Card, p, "limbo");
          g.generated = true;
          this.enterBattlefield(g, p);
        }
        break;
      }
      case "teachBlast": {
        const n = src.lastPower ?? src.card.power ?? 0;
        if (n <= 0) break;
        this.addLog(`${src.card.name}が爆発した:各クリーチャーと各プレイヤーに${n}点のダメージ`, p);
        for (const q of this.players) for (const c of [...this.creatures(q.id)]) this.dealDamage(src, c, n);
        for (const q of [p, opp] as PlayerId[]) this.dealDamage(src, { kind: "player", id: q }, n);
        break;
      }
      case "nellNext":
        pl.nellNext = (pl.nellNext ?? 0) + e.n;
        this.addLog(`次に唱えるネルのコストが{${pl.nellNext}}少なくなる`, p);
        break;
      case "nellReveal": {
        const vs = pl.hand.filter((o) => this.isVanilla(o));
        if (vs.length < e.n) break;
        const mine = pl.battlefield.filter((o) => !this.galvasIncomplete(o));
        const theirs = this.players[opp].battlefield.filter((o) => !this.galvasIncomplete(o));
        if (!theirs.length) break;
        if (!(await this.askYesNo(p, `${src.card.name}:手札の効果を持たないクリーチャーを${e.n}枚見せて、お互いの場のパーマネントを1つずつ手札に戻しますか?`, "may", src))) break;
        const shown = await this.askCards(p, `見せる効果を持たないクリーチャーを${e.n}枚選んでください`, vs, e.n, "pick");
        this.addLog(`${src.card.name}:${shown.map((o) => o.card.name).join("、")}を見せた`, p);
        // 自分のものは、このカード(また出たときの能力が使える)を先に、トークンは後に
        const ownSorted = [...mine].sort((a, b) => Number(b === src) - Number(a === src) || Number(a.token) - Number(b.token) || manaValue(a.card.cost) - manaValue(b.card.cost));
        const worth = (o: Obj) => manaValue(o.card.cost) + (isCreatureCard(o.card) ? this.power(o) + this.toughness(o) : 0) + (o.token ? 3 : 0);
        const oppSorted = [...theirs].sort((a, b) => worth(b) - worth(a));
        const [m] = ownSorted.length ? await this.askCards(p, "手札に戻すあなたのパーマネントを選んでください", ownSorted, 1, "pick") : [];
        const [t] = await this.askCards(p, "手札に戻す対戦相手のパーマネントを選んでください", oppSorted, 1, "pick");
        for (const o of [m, t]) if (o && o.zone === "battlefield") {
          this.move(o, "hand");
          this.addLog(`${o.card.name}が持ち主の手札に戻った`, p);
        }
        break;
      }
      case "morganaWhiteEtb": {
        const n = Math.max(0, src.x ?? 0);
        const h = this.players[opp].hand;
        if (!n || !h.length) break;
        const picked = await this.askCards(opp, `${src.card.name}:捨てるカードを${Math.min(n, h.length)}枚選んでください`, h, Math.min(n, h.length), "discard");
        for (const o of picked) {
          this.move(o, "graveyard");
          this.addLog(`${o.card.name}を捨てた`, opp);
        }
        break;
      }
      case "morganaBlackEtb": {
        const n = Math.max(0, e.n - this.players[opp].hand.length);
        const gy = pl.graveyard.filter((o) => isInstantCard(o.card) || isSorceryCard(o.card)).sort((a, b) => manaValue(b.card.cost) - manaValue(a.card.cost));
        if (!n || !gy.length) break;
        const picked = await this.askCards(p, `${src.card.name}:手札に戻すインスタントかソーサリーを${Math.min(n, gy.length)}枚選んでください`, gy, Math.min(n, gy.length), "regrow");
        for (const o of picked) this.move(o, "hand");
        this.addLog(`${src.card.name}:${picked.map((o) => o.card.name).join("、")}を手札に戻した`, p);
        break;
      }
      case "morganaGrant": {
        // 絆魂・護法・警戒・消失から、このターンにまだ選んでいないものを1つ選び、クリーチャー1体に与える
        if (src.morganaUsed?.turn !== this.turn) src.morganaUsed = { turn: this.turn, modes: [] };
        const all = this.creatures(p).length + this.creatures(opp).length;
        if (!all) break;
        const MODES: { label: string; kw: string; effects: Effect[]; targets: TargetSpec[] }[] = [
          { label: "絆魂", kw: "絆魂", effects: [{ do: "pump", tg: 0, p: 1, t: 0, kw: ["絆魂"] } as Effect], targets: [{ t: "creature", who: "you" }] },
          { label: "護法", kw: "護法", effects: [{ do: "pump", tg: 0, p: 1, t: 1 } as Effect], targets: [{ t: "creature", who: "you" }] },
          { label: "警戒", kw: "警戒", effects: [{ do: "pump", tg: 0, p: 0, t: 1, kw: ["警戒"] } as Effect], targets: [{ t: "creature", who: "you" }] },
          { label: `消失 ${e.vanish}`, kw: "消失", effects: [{ do: "destroy", tg: 0 } as Effect], targets: [{ t: "creature", who: "opp" }] },
        ];
        const usable = MODES.filter((m) => !src.morganaUsed!.modes.includes(m.kw));
        if (!usable.length) break;
        const idx = usable.length === 1 ? 0 : await this.ask<number>(p, { kind: "mode", prompt: `${src.card.name}:クリーチャーに与えるものを選んでください`, options: usable.map((m) => m.label), source: src, modes: usable.map((m) => ({ label: m.label, effects: m.effects, targets: m.targets })) });
        const mode = usable[Math.max(0, Math.min(usable.length - 1, Math.floor(idx ?? 0)))];
        src.morganaUsed.modes.push(mode.kw);
        const mine = this.creatures(p).sort((a, b) => this.power(b) - this.power(a));
        const theirs = this.creatures(opp).sort((a, b) => manaValue(b.card.cost) + this.power(b) - manaValue(a.card.cost) - this.power(a));
        const opts = mode.kw === "消失" ? [...theirs, ...mine] : [...mine, ...theirs];
        const [t] = await this.askCards(p, `${src.card.name}:${mode.label}を与えるクリーチャーを選んでください`, opts, 1, "pick");
        if (!t) break;
        if (mode.kw === "消失") {
          t.timeCounters = (t.timeCounters ?? 0) + e.vanish;
          if (!this.hasKw(t, "消失")) t.perm.push({ p: 0, t: 0, kw: ["消失"] });
          this.addLog(`${src.card.name}:${t.card.name}は消失を得た(時間カウンター${t.timeCounters})`, p);
        } else {
          t.perm.push({ p: 0, t: 0, kw: [mode.kw] });
          this.addLog(`${src.card.name}:${t.card.name}は${mode.kw}を得た`, p);
        }
        break;
      }
      case "pickSpells": {
        // ライブラリーの上から n 枚を見て、インスタントかソーサリー1枚(条件を満たせば好きな数)を手札に加え、残りを切り直す
        const top = pl.library.slice(0, e.n);
        const sp = top.filter((o) => isInstantCard(o.card) || isSorceryCard(o.card));
        const any = !!e.anyIf && this.cond(e.anyIf, p);
        const picked = any ? sp : await this.askCards(p, `${src.card.name}:手札に加えるカードを選んでください`, sp, Math.min(1, sp.length), "pick");
        for (const o of picked) this.move(o, "hand");
        this.addLog(`${src.card.name}:${top.length}枚を見て${picked.length ? `${picked.map((o) => o.card.name).join("、")}を手札に加えた` : "何も手札に加えなかった"}`, p);
        this.shuffle(pl.library);
        break;
      }
      case "peekDiscard": {
        const h = this.players[opp].hand;
        this.addLog(`${src.card.name}:対戦相手の手札を見た(${h.map((o) => o.card.name).join("、") || "なし"})`, p);
        if (!h.length) break;
        const sorted = [...h].sort((a, b) => manaValue(b.card.cost) - manaValue(a.card.cost));
        const [o] = await this.askCards(p, `${src.card.name}:対戦相手が捨てるカードを選んでください`, sorted, 1, "pick");
        if (o) {
          this.move(o, "graveyard");
          this.addLog(`${o.card.name}を捨てさせた`, p);
        }
        break;
      }
      case "galvasFetch": {
        const parts = pl.library.filter((o) => abilityOf(o.card, "galvasPart"));
        if (!parts.length) break;
        const o = parts[Math.floor(this.rng() * parts.length)];
        this.move(o, "hand");
        this.addLog(`${src.card.name}:ライブラリーから《${o.card.name}》を手札に加えた`, p);
        break;
      }
      case "galvasCrush": {
        // 自分の部位を好きな数だけ破壊し(本体の下に重なる)、その数まで対戦相手のパーマネントを破壊する
        const parts = pl.battlefield.filter((o) => abilityOf(o.card, "galvasPart")).sort((a, b) => manaValue(a.card.cost) - manaValue(b.card.cost));
        const worth = (o: Obj) => manaValue(o.card.cost) + (isCreatureCard(o.card) ? this.power(o) + this.toughness(o) : 0) + (o.token ? -2 : 0);
        const foes = this.players[opp].battlefield.filter((o) => !this.hasKw(o, "破壊不能")).sort((a, b) => worth(b) - worth(a));
        const max = Math.min(parts.length, foes.length);
        if (!max) break;
        const k = Math.max(0, Math.min(max, Math.floor((await this.ask<number>(p, { kind: "number", prompt: `${src.card.name}:破壊する部位の数を決めてください(その数まで対戦相手のパーマネントを破壊する)`, min: 0, max })) ?? 0)));
        if (!k) break;
        const mine = await this.askCards(p, `破壊する部位を${k}つ選んでください`, parts, k, "pick");
        for (const o of mine) this.destroy(o);
        this.checkState();
        const left = foes.filter((o) => o.zone === "battlefield");
        const theirs = await this.askCards(p, `破壊する対戦相手のパーマネントを${Math.min(k, left.length)}つ選んでください`, left, Math.min(k, left.length), "pick");
        for (const o of theirs) this.destroy(o);
        this.addLog(`${src.card.name}:部位${mine.length}つを破壊し、${theirs.map((o) => o.card.name).join("、")}を破壊した`, p);
        break;
      }
      case "violettaEtb": {
        // 自身のパワーXだけ、自身と相手の全クリーチャーを-X/+0。パワー0になったものをタップし、その数だけ相手に1点
        const x = Math.max(0, this.power(src));
        const list = [src, ...this.creatures(opp)].filter((o) => o.zone === "battlefield");
        for (const o of list) o.temp.push({ p: -x, t: 0, kw: [] });
        let n = 0;
        for (const o of list)
          if (this.power(o) <= 0) {
            o.tapped = true;
            n++;
          }
        this.addLog(`${src.card.name}:パワー${x}。-${x}/+0で${n}体がパワー0になってタップした`, p);
        if (n) this.dealDamage(src, { kind: "player", id: opp }, n, false);
        await this.runEffect({ do: "handBuff", p: 1, kw: ["絆魂"] } as Effect, ctx);
        break;
      }
      case "returnSelf":
        if (src.zone === "battlefield") {
          this.move(src, "hand");
          this.addLog(`${src.card.name}が手札に戻った`, p);
        }
        break;
      case "sacOwn": {
        const cs = this.creatures(p);
        if (!cs.length) break;
        const [o] = await this.askCards(p, "生け贄に捧げる自分のクリーチャーを選んでください", [...cs].sort((a, b) => this.power(a) - this.power(b)), 1, "sacCost");
        if (o) this.sacrifice(o, p);
        break;
      }
      case "invest": {
        const golds = () => pl.battlefield.filter((o) => o.card.name === "黄金").reduce((s, o) => s + (o.pile ?? 1), 0);
        if (golds() < e.n) break;
        if (!(await this.askYesNo(p, `資産運用 ${e.n}:《黄金》を${e.n}個使いますか?`, "may", src))) break;
        for (let k = 0; k < e.n; k++) {
          const g = pl.battlefield.find((o) => o.card.name === "黄金");
          if (g) this.move(g, "graveyard");
        }
        this.addLog(`資産運用:《黄金》を${e.n}個使った`, p);
        await this.runEffects(e.then, ctx);
        break;
      }
      case "lessonDuel": {
        const a = src.zone === "battlefield" && src.attachedTo !== null ? this.find(src.attachedTo as number) : undefined;
        const b = this.refObj(ctx, e.tg);
        if (!a || !b) break;
        await this.runEffect({ do: "duel", tg: [e.tg], self: true } as Effect, { ...ctx, item: { ...ctx.item, obj: a } } as Ctx);
        break;
      }
      case "handAllToMana": {
        const hand = [...pl.hand];
        for (const o of hand) this.putIntoMana(o, p);
        if (hand.length) this.addLog(`手札${hand.length}枚をすべてマナゾーンに置いた`, p);
        break;
      }
      case "topIfSub": {
        const o = pl.library[0];
        if (!o) break;
        if ((o.card.subtype ?? "").split("・").includes(e.sub)) {
          this.move(o, "hand");
          this.addLog(`ライブラリーの一番上の${o.card.name}を手札に加えた`, p);
        } else this.addLog(`ライブラリーの一番上は${o.card.name}だった`, p);
        break;
      }
      case "genLib": {
        const n = this.amount(e.n, ctx);
        for (let i = 0; i < n; i++) {
          const g = this.newObj(e.card as Card, p, "library");
          g.generated = true;
          pl.library.push(g);
        }
        this.shuffle(pl.library);
        if (n > 0) this.addLog(`《${(e.card as Card).name}》を${n}枚ライブラリーに生成して、切り直した`, p);
        break;
      }
      case "foxInari": {
        const targets = pl.mana.filter((m) => m.coveredBy === undefined && !m.inari && m.covers === undefined);
        const fox = this.newObj(e.card as Card, p, "mana");
        fox.generated = true;
        fox.inari = true;
        if (targets.length) {
          const [under] = await this.askCards(p, "狐火を重ねるマナゾーンのカードを選んでください(そのカードはマナを出せなくなる)", targets, 1, "foxCover");
          if (under) {
            under.coveredBy = fox.uid;
            fox.covers = under.uid;
          }
        }
        pl.mana.push(fox);
        this.addLog(`稲荷の紋章を持つ狐火を生成し、マナゾーンに置いた${fox.covers !== undefined ? `(${this.find(fox.covers)?.card.name}の上に重ねた)` : ""}`, p);
        this.queueTriggers("manaEnter", this.sources(p));
        break;
      }
      case "millExceptSub": {
        const out = pl.library.filter((o) => !(o.card.subtype ?? "").split("・").includes(e.sub));
        for (const o of out) this.move(o, "graveyard");
        this.addLog(`ライブラリーの${e.sub}以外のカード${out.length}枚を墓地に置いた(残り${pl.library.length}枚)`, p);
        break;
      }
      case "foxWipe": {
        const kinds = ["クリーチャー", "アーティファクト", "エンチャント"];
        const count = (k: string) => this.players[opp].battlefield.filter((o) => o.card.type.includes(k)).length;
        const idx = await this.ask<number>(p, { kind: "mode", prompt: `${src.card.name}:相手の場のどれをすべて破壊しますか?`, options: kinds.map((k) => `${k}(${count(k)})`), source: src, modes: [] });
        const k = kinds[Math.max(0, Math.min(2, Math.floor(idx ?? 0)))];
        const victims = this.players[opp].battlefield.filter((o) => o.card.type.includes(k));
        this.wholePile = true;
        for (const o of victims) this.destroy(o);
        this.wholePile = false;
        this.addLog(`${src.card.name}:相手の${k}を${victims.length}つ破壊した`, p);
        const n = Math.max(0, e.base - victims.length);
        for (let i = 0; i < n; i++) {
          const g = this.newObj(e.card as Card, p, "library");
          g.generated = true;
          pl.library.push(g);
        }
        this.shuffle(pl.library);
        if (n > 0) this.addLog(`《${(e.card as Card).name}》を${n}枚ライブラリーに生成した`, p);
        break;
      }
      case "minamoBlessing": {
        if (!pl.blessings.includes(BLESSING_MINAMO) && this.gainBlessing(p, BLESSING_MINAMO)) {
          pl.minamoCount = e.n;
          pl.minamoCard = e.card as Card;
        }
        break;
      }
      case "handToMana": {
        const cs = pl.hand.filter((o) => isCreatureCard(o.card));
        if (!pl.hand.length) {
          if (e.orElse) await this.runEffects(e.orElse, ctx);
          break;
        }
        if (!cs.length) break;
        if (!(await this.askYesNo(p, `${src.card.name}:手札のクリーチャーをマナゾーンに置きますか?`, "may", src))) break;
        const [o] = await this.askCards(p, "マナゾーンに置くクリーチャーを選んでください", cs, 1, "tutor");
        if (o) {
          this.putIntoMana(o, p);
          this.addLog(`手札の${o.card.name}をマナゾーンに置いた`, p);
        }
        break;
      }
      case "selfToMana":
        if (src.zone === "graveyard") {
          this.putIntoMana(src, p);
          this.addLog(`${src.card.name}が墓地からマナゾーンに置かれた`, p);
        }
        break;
      case "awakenYakou": {
        const list = pl.graveyard.filter((o) => hyakkiOf(o.card));
        for (const o of list) o.yakou = true;
        if (list.length) this.addLog(`墓地の${list.map((o) => o.card.name).join("、")}が百鬼夜行を得た`, p);
        break;
      }
      case "rasetsuTurn": {
        if (pl.rasetsuUsed) break;
        const mine = pl.library[0], theirs = this.players[opp].library[0];
        const a = mine ? manaValue(mine.card.cost) : -1, b = theirs ? manaValue(theirs.card.cost) : -1;
        this.addLog(`${src.card.name}:ライブラリーの一番上を比べた(自分${mine ? `${mine.card.name}・${a}` : "なし"} / 相手${theirs ? `${theirs.card.name}・${b}` : "なし"})`, p);
        if (a > b) {
          pl.rasetsuUsed = true;
          pl.extraTurns++;
          this.addLog(`${src.card.name}:追加のターンを得た`, p);
        }
        break;
      }
      case "seek": {
        const seen = pl.library.slice(0, e.n);
        if (!seen.length) break;
        const hits = seen.filter((o) => matchFilter(o.card, e.filter));
        const [pick] = hits.length ? await this.askCards(p, "手札に加えるカードを1枚選んでください", hits, 1, "seek") : [];
        if (pick) {
          this.move(pick, "hand");
          this.addLog(`ライブラリーの上から${seen.length}枚を見て、${pick.card.name}を手札に加えた`, p);
        } else this.addLog(`ライブラリーの上から${seen.length}枚を見たが、手札に加えられるカードはなかった`, p);
        for (const o of seen)
          if (o !== pick) {
            if (e.rest === "graveyard") this.move(o, "graveyard");
            else {
              pl.library.splice(pl.library.indexOf(o), 1);
              pl.library.push(o);
            }
          }
        break;
      }
      case "regrow": {
        const opts = pl.graveyard.filter((o) => matchFilter(o.card, e.filter));
        const picked = await this.askCards(p, `手札に戻すカードを${e.n}枚まで選んでください`, opts, e.n, "regrow");
        for (const o of picked) {
          this.move(o, "hand");
          this.addLog(`${o.card.name}を墓地から手札に戻した`, p);
        }
        break;
      }
      case "selfToHand":
        if (src.zone === "graveyard") {
          this.move(src, "hand");
          this.addLog(`${src.card.name}が手札に戻った`, src.owner);
        }
        break;
      case "advance":
        await this.advanceQuest(p, e.n ?? 1);
        break;
      case "questTick":
        await this.questTick(p, src);
        break;
      case "reanimateAll": {
        const list = pl.graveyard.filter((o) => isCreatureCard(o.card) && matchFilter(o.card, e.filter));
        for (const o of list) this.enterBattlefield(o, p);
        if (list.length) this.addLog(`墓地の${list.map((o) => o.card.name).join("、")}が戦場に戻った`, p);
        break;
      }
      case "applauseGain":
        if (pl.applause[e.cat] === undefined || pl.applauseGains.includes(e.id)) break;
        pl.applauseGains.push(e.id);
        this.addLog(`${applauseName(e.cat)}が《${e.id}》を得た`, p);
        break;
      case "consume": {
        if ((pl.applause[e.cat] ?? 0) < e.n) break;
        if (!(await this.askYesNo(p, `${src.card.name}:${applauseName(e.cat)}を${e.n}消費しますか?`, "may", src))) break;
        this.spendApplause(p, e.cat, e.n);
        this.addLog(`${applauseName(e.cat)}を${e.n}消費した`, p);
        await this.runEffects(e.then, ctx);
        break;
      }
      case "curseSplit": {
        const total = pl.applause["呪い"] ?? 0;
        const parts = [0, 0, 0];
        for (let i = 0; i < total; i++) parts[Math.floor(this.rng() * 3)]++;
        const [x, y, z] = parts;
        this.addLog(`ファラオの呪い${total}を分けた:強化${x}・吸収${y}・ダメージ${z}`, p);
        if (x) {
          // このクリーチャーに。いなければ自分のクリーチャーからランダムに
          const mine = this.creatures(p);
          const to = src.zone === "battlefield" && isCreatureCard(src.card) ? src : mine.length ? mine[Math.floor(this.rng() * mine.length)] : null;
          if (to) to.counters += x;
        }
        if (y) {
          this.players[opp].life -= y;
          this.gainLife(p, y);
        }
        if (z) {
          const cs = this.creatures(opp);
          if (cs.length) {
            const c = cs[Math.floor(this.rng() * cs.length)];
            this.dealDamage(src, c, z);
            this.addLog(`${src.card.name}が${c.card.name}に${z}点のダメージ`, p);
          } else this.dealDamage(src, { kind: "player", id: opp }, z);
        }
        break;
      }
      case "setFromGrave": {
        // 戦場の表向きの罠と、墓地の罠から選ぶ
        const opts = [...pl.battlefield.filter((o) => isTrapCard(o.card) && !o.faceDown), ...pl.graveyard.filter((o) => isTrapCard(o.card))];
        const picked = await this.askCards(p, `裏向きで仕掛け直す罠を${e.n}つまで選んでください`, opts, e.n, "setTrap");
        for (const o of picked) {
          if (o.zone === "battlefield") {
            o.faceDown = true;
            o.setTurn = this.turn;
            o.rearmedTurn = this.turn;
          } else this.placeTrap(p, o);
        }
        if (picked.length) this.addLog(`罠を${picked.length}つ、裏向きで仕掛け直した`, p);
        break;
      }
      case "paidColorKw": {
        const o = ctx.item.obj;
        const kw = o.paidColor ? ({ W: "警戒", U: "飛行", B: "接死", R: "速攻", G: "トランプル" } as Record<string, string>)[o.paidColor] : undefined;
        if (kw && o.zone === "battlefield") {
          o.perm.push({ p: 0, t: 0, kw: [kw] });
          this.addLog(`${o.card.name}は${kw}を得た`, p);
        }
        break;
      }
      case "heist": {
        const pool = [...pl.extra];
        if (pool.length === 0) {
          if (e.fallback) {
            const fb = e.fallback as Card;
            if (fb.pile && fb.cost === "{0}") this.putPile(fb, p);
            else {
              const o = this.newObj(fb, p, "hand");
              o.generated = true;
              pl.hand.push(o);
            }
            this.addLog(`強盗 ${e.n}:秘蔵庫が空なので、《${fb.name}》を生成した`, p);
          }
          break;
        }
        const picked = await this.askCards(p, `強盗 ${e.n}:マナゾーンに置く秘蔵庫のカードを選んでください`, pool, Math.min(e.n, pool.length), "heist");
        for (const o of picked) this.move(o, "mana", { tapped: true });
        this.addLog(`強盗 ${e.n}:${picked.map((o) => o.card.name).join("、")}を秘蔵庫からマナゾーンに置いた`, p);
        break;
      }
      case "selfToMana": {
        const o = ctx.item.obj;
        if (o.zone === "graveyard" || o.zone === "hand") {
          this.move(o, "mana", { tapped: true });
          this.addLog(`${o.card.name}をマナゾーンに置いた`, p);
        }
        break;
      }
      case "addiction": {
        if (pl.hand.length === 0) {
          pl.life -= e.n;
          this.addLog(`依存:捨てる手札がないので、${e.n}点のライフを失った`, p);
          break;
        }
        const [o] = await this.askCards(p, "依存:捨てるカードを1枚選んでください", pl.hand, 1, "discard");
        if (o) {
          this.move(o, "graveyard");
          this.addLog(`依存:${o.card.name}を捨てた`, p);
        }
        break;
      }
      case "createMana": {
        const n = Math.min(this.amount(e.n, ctx), e.max ?? 99);
        for (let i = 0; i < n; i++) {
          const o = this.newObj(e.card as Card, p, "mana");
          o.generated = true;
          if (!e.stay) o.fleeting = true;
          o.tapped = !!e.tapped;
          if (e.charges !== undefined) o.charges = this.amount(e.charges, ctx);
          pl.mana.push(o);
          this.queueTriggers("created", [o]);
        }
        if (n > 0) this.addLog(`《${e.card.name}》を${n}枚生成し、${e.tapped ? "タップ状態で" : ""}マナゾーンに置いた${e.stay ? "" : "(ターン終了時に墓地に置かれる)"}`, p);
        break;
      }
      case "deplete": {
        src.charges = (src.charges ?? 1) - 1;
        if (src.charges > 0) {
          this.addLog(`${src.card.name}の水量が${src.charges}になった`, p);
          break;
        }
        this.addLog(`${src.card.name}の水量が0になり、墓地に置かれた`, p);
        this.move(src, "graveyard");
        break;
      }
      case "sacrificeThis": {
        if (src.zone === "battlefield") this.sacrifice(src, p);
        else if (src.zone === "mana") {
          this.addLog(`マナゾーンの${src.card.name}を生け贄に捧げた`, p);
          this.move(src, "graveyard");
        }
        break;
      }
      case "create": {
        // {0}の資源トークン(《黄金》)は、手札を通らず場の山に重なる
        if ((e.card as Card).pile && (e.card as Card).cost === "{0}") {
          for (let i = 0; i < e.n; i++) this.putPile(e.card as Card, p);
          this.addLog(`《${e.card.name}》を${e.n}個生成して、場に置いた`, p);
        } else {
          for (let i = 0; i < e.n; i++) {
            const o = this.newObj(e.card as Card, p, "hand");
            o.generated = true;
            pl.hand.push(o);
          }
          this.addLog(`《${e.card.name}》を${e.n}枚手札に加えた(生成)`, p);
        }
        if (e.card.name === "黄金" && e.n > 0) {
          pl.goldSeq = ++this.evSeq;
          pl.goldTurn = this.turn;
        }
        break;
      }
      case "ingest": {
        const lib = this.players[opp].library;
        const taken: Obj[] = [];
        for (let i = 0; i < e.n && lib.length; i++) {
          const o = lib[0];
          lib.shift();
          o.owner = p;
          o.controller = p;
          this.move(o, "mana", { tapped: true });
          o.faceDown = true;
          taken.push(o);
        }
        if (taken.length) {
          this.addLog(`嚥下 ${e.n}:${this.players[opp].name}のライブラリーの上から${taken.length}枚を裏向きで自分のマナゾーンに置いた`, p);
          this.queueTriggers("manaEnter", this.sources(p));
        }
        break;
      }
      case "veilOpp": {
        if (this.manaWarded(opp)) { this.addLog(`${this.players[opp].name}のマナゾーンは対戦相手の効果を受けない`, p); break; }
        let cands = this.players[opp].mana.filter((o) => !o.faceDown);
        if (e.crest) cands = cands.filter(crestActive);
        const picked = e.all ? cands : await this.askCards(p, `裏向きにする相手のマナゾーンのカードを${e.n}枚選んでください`, cands, Math.min(e.n, cands.length), "erode");
        for (const o of picked) o.faceDown = true;
        if (picked.length) this.addLog(`${this.players[opp].name}のマナゾーンの${picked.length}枚を裏向きにした`, p);
        break;
      }
      case "shuffleGraveyard": {
        const owner = this.players[src.owner];
        const n = owner.graveyard.length;
        for (const o of [...owner.graveyard]) this.move(o, "library");
        this.shuffle(owner.library);
        this.addLog(`${owner.name}の墓地のカード${n}枚をライブラリーに加えて切り直した`, src.owner);
        break;
      }
      case "veil": {
        // 自分のマナゾーンをN枚、続いて相手のマナゾーンをN枚裏向きにする(どちらも自分が選ぶ)
        const faceUp = pl.mana.filter((o) => !o.faceDown);
        const picked = await this.askCards(p, `虚化:裏向きにする自分のマナゾーンのカードを${e.n}枚選んでください`, faceUp, Math.min(e.n, faceUp.length), "veil");
        for (const o of picked) o.faceDown = true;
        if (picked.length) this.addLog(`虚化で自分の${picked.map((o) => o.card.name).join("、")}を裏向きにした`, p);
        const theirs = this.players[opp].mana.filter((o) => !o.faceDown);
        const pickedOpp = await this.askCards(p, `虚化:裏向きにする相手のマナゾーンのカードを${e.n}枚選んでください`, theirs, Math.min(e.n, theirs.length), "erode");
        for (const o of pickedOpp) o.faceDown = true;
        if (pickedOpp.length) this.addLog(`虚化で${this.players[opp].name}の${pickedOpp.map((o) => o.card.name).join("、")}を裏向きにした`, p);
        break;
      }
      case "mill": {
        const who = e.who === "opp" ? opp : p;
        const lib = this.players[who].library;
        const n = Math.min(this.amount(e.n, ctx), lib.filter((o) => !this.isAbyss(o)).length);
        for (let i = 0; i < n; i++) this.move(lib[0], "graveyard");
        this.addLog(`${this.players[who].name}のライブラリーの上から${n}枚を墓地に置いた`, p);
        break;
      }
    }
  }

  draw(p: PlayerId, n: number) {
    const pl = this.players[p];
    for (let i = 0; i < n; i++) {
      const o = pl.library[0];
      // 呑淵竜はライブラリーを離れないので、これしかなければ引けない
      if (!o || this.isAbyss(o)) {
        pl.drewFromEmpty = true;
        return;
      }
      this.move(o, "hand");
      // 金剛羅刹の紋章:引いたカードを、クリーチャーならマナゾーンに置いてもよい。そうでないなら捨てる(第14弾)
      if (this.turn >= 1)
        for (const src of pl.mana)
          if (this.activeAbilities(src).some((a) => a.a === "static" && a.st.s === "drawSort")) {
            this.pendingTriggers.push({ obj: src, ability: { a: "trigger", on: "endStep", effects: [{ do: "drawSortCard", uid: o.uid }] }, controller: p });
            break;
          }
      pl.drawsThisTurn++;
      pl.drawSeq = ++this.evSeq;
      if (pl.drawsThisTurn === 2) this.queueTriggers("secondDraw", this.sources(p));
      if (i === 0) this.pushTrapEvent("oppDraw", this.other(p));
    }
  }

  // ------------------------------------------------------------ 状況起因処理
  checkState() {
    this.processReturns();
    for (const pl of this.players) {
      // 呑淵竜:ライブラリーが表向きのこれだけになったら、裏返して戦場に出す
      this.keepAbyssBottom(pl.library);
      if (pl.library.length && pl.library.every((o) => this.isAbyss(o))) {
        for (const o of [...pl.library]) {
          if (!o.card.back) continue;
          o.front = o.card;
          o.card = o.card.back;
          this.addLog(`山が尽き、深淵がひらいた:《${o.card.name}》が現れた`, pl.id);
          this.enterBattlefield(o, o.owner);
        }
      }
    }
    // 彫氷竜:対戦相手の、麻痺カウンターを持つクリーチャーは、タップして氷像になる
    for (const q of this.players)
      if (q.battlefield.some((g) => abilityOf(g.card, "glacies")))
        for (const c of this.creatures(this.other(q.id)))
          if ((c.stun ?? 0) > 0 && !c.statue) {
            c.statue = true;
            c.tapped = true;
            this.addLog(`${c.card.name}は凍りつき、氷像になった`, q.id);
          }
    // 霊龍 ウソラワタリのコピー:手札に加えられたら、対戦相手(元の側)の戦場に出る
    if (this.pendingUso.length) {
      const list = this.pendingUso.splice(0);
      for (const o of list) {
        if (o.zone !== "hand") continue;
        const to = this.other(o.owner);
        this.addLog(`${o.card.name}の怨念が${this.players[o.owner].name}を乗っ取り、${this.players[to].name}の戦場に現れた`, to);
        this.enterBattlefield(o, to);
      }
    }
    for (let guard = 0; guard < 20; guard++) {
      let changed = false;
      for (const p of this.players) {
        for (const o of [...p.battlefield]) {
          if (!isCreatureCard(o.card) || this.anchored(o)) continue;
          const lethal = o.damage >= this.toughness(o) || (o.deathtouched && o.damage > 0);
          if (this.toughness(o) <= 0 || (lethal && !this.hasKw(o, "破壊不能"))) {
            // 白鎖竜 クストス カテナ:破壊したクリーチャーの色を得て、竜乳の結晶を出す
            const killer = lethal && o.lastHitBy !== undefined ? this.find(o.lastHitBy) : undefined;
            const colors = this.colorsOf(o);
            this.die(o);
            if (killer && killer.zone === "battlefield" && abilityOf(killer.card, "custos") && (o.zone as Zone) !== "battlefield") this.custosKill(killer, colors);
            changed = true;
          }
        }
      }
      if (this.checkLessons()) changed = true;
      // 伝説:同じ名前の伝説が2つ以上あれば、新しいものを残して墓地へ(第14弾)
      // (どちらを残すかは、誘発を解決する前に選ぶ。resolveLegends)
      for (const p of this.players) {
        const seen = new Set<string>();
        for (const o of p.battlefield) {
          if (!isLegendary(o.card)) continue;
          if (seen.has(o.card.name)) this.legendPending = true;
          seen.add(o.card.name);
        }
      }
      for (const p of this.players) {
        for (const o of [...p.battlefield]) {
          if (o.attachedTo !== null) {
            const host = this.find(o.attachedTo);
            if (!host || host.zone !== "battlefield") {
              if (isEquipment(o.card)) o.attachedTo = null;
              else this.move(o, "graveyard");
              changed = true;
            }
          } else if (isAura(o.card)) {
            this.move(o, "graveyard");
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
    // 白鎖竜:ダメージやマイナスの修整を受けても生きていたら、アーティファクトを生け贄に捧げて回復してもよい
    for (const q of this.players)
      for (const o of q.battlefield)
        if (abilityOf(o.card, "custos") && !o.healPending && (o.damage > 0 || [...o.temp, ...o.perm].some((m) => m.p < 0 || m.t < 0)) && q.battlefield.some((x) => x.card.type.includes("アーティファクト"))) {
          o.healPending = true;
          this.pendingTriggers.push({ obj: o, ability: { a: "trigger", on: "etb", effects: [{ do: "custosHeal" }] }, controller: o.controller });
        }
    // 溢精竜 アビッスス フレンスが戦場にいるかぎり、そのプレイヤーはゲームに負けない
    const safe = this.players.map((p) => p.battlefield.some((o) => abilityOf(o.card, "abyssNoLose")));
    for (const p of this.players) if (safe[p.id]) p.drewFromEmpty = false;
    const lost = this.players.map((p) => !safe[p.id] && (p.life <= 0 || p.drewFromEmpty));
    if (lost[0] || lost[1]) {
      this.winner = lost[0] && lost[1] ? null : lost[0] ? 1 : 0;
      this.addLog(this.winner === null ? "引き分け" : `${this.players[this.winner].name}の勝ち`);
      throw new GameOver(this.winner);
    }
    this.update();
  }

  /** 白鎖竜 クストス カテナ:破壊したクリーチャーの色を得て、竜乳の結晶を1つ出す */
  private custosKill(k: Obj, colors: Color[]) {
    const before = this.colorsOf(k);
    const add = colors.filter((c) => !before.includes(c));
    if (add.length) {
      k.gainedColors = [...(k.gainedColors ?? []), ...add];
      this.addLog(`${k.card.name}は倒した相手の色(${add.map((x) => COLOR_JA[x]).join("・")})を吸い取った`, k.controller);
    }
    const cr = abilityOf(k.card, "custos")?.crystal as Card | undefined;
    if (cr) {
      const g = this.newObj(cr, k.controller, "battlefield");
      g.generated = true;
      this.players[k.controller].battlefield.push(g);
      this.addLog(`${k.card.name}:《${cr.name}》が生まれた`, k.controller);
    }
  }

  // ------------------------------------------------------------ 優先権
  private async priorityStep() {
    for (;;) {
      await this.flushTriggers();
      this.checkState();
      await this.resolveLegends();
      let p = this.active;
      let passes = 0;
      while (passes < 2) {
        // 相手のメインフェイズでスタックが空のときは、相手に優先権を渡さない(簡略化)
        if (p !== this.active && this.isMain() && this.stack.length === 0) {
          passes++;
          p = this.other(p);
          continue;
        }
        const options = this.actionOptions(p);
        const mustAsk = options.length > 1 || (p === this.active && this.isMain() && this.stack.length === 0);
        if (!mustAsk) {
          passes++;
          p = this.other(p);
          continue;
        }
        const a = await this.ask<Action>(p, { kind: "action", options });
        if (!a || a.type === "pass") {
          passes++;
          p = this.other(p);
          continue;
        }
        await this.performAction(p, a);
        await this.flushTriggers();
        this.checkState();
        passes = 0;
      }
      if (this.stack.length === 0) break;
      await this.resolveTop();
      this.checkState();
      // 第17弾:呪文が解決した直後(震律竜 トレモル テラエ、偉大なる無垢の蓮華)
      if (this.lastResolved) {
        const it = this.lastResolved;
        this.lastResolved = undefined;
        await this.afterSpellResolved(it);
      }
    }
    this.emptyPools();
  }

  // ------------------------------------------------------------ 戦闘
  private async combatPhase() {
    const p = this.active;
    // 誘花竜 フロース フラックス:下に2枚以上重なっていれば、各戦闘の開始時にアンタップ
    for (const q of this.players)
      for (const o of q.battlefield)
        if (o.tapped && abilityOf(o.card, "flos") && (o.under?.length ?? 0) >= 2) {
          o.tapped = false;
          this.addLog(`${o.card.name}がアンタップした`, o.controller);
        }
    // 戦闘の開始時(第17弾の追加):燈海竜の電撃、対戦相手が黒い太陽や夜霧竜を唱える機会
    this.step = "beginCombat";
    for (const o of [...this.players[p].battlefield]) if (abilityOf(o.card, "mareZap") && o.zone === "battlefield") await this.mareZap(o);
    const d0 = this.other(p);
    if (this.pendingTriggers.length || this.actionOptions(d0).some((a) => a.type === "cast" && (() => { const c = this.find(a.uid)?.card; return !!c && (!!abilityOf(c, "blackSunTiming") || !!abilityOf(c, "nebulaFog")); })())) await this.priorityStep();
    if (this.winner !== undefined) return;
    // 夜霧竜:夜の霧のターンは攻撃先を選べない(攻撃できない)
    if (this.fogActive()) {
      this.addLog("夜の霧で何も見えない。誰も攻撃できない", p);
      return;
    }
    // 1体ずつ攻撃する(デュエマ式)。攻撃先はプレイヤーか、相手のタップしているクリーチャー
    const attackedNow = new Set<number>();
    const allAttackers: Obj[] = [];
    while (this.winner === undefined) {
      const candidates = this.creatures(p).filter((o) => this.canAttack(o) && !attackedNow.has(o.uid) && (this.attackableFoes(o).length > 0 || this.canAttackDirectly(o)));
      if (candidates.length === 0) break;
      this.step = "attack";
      this.combat = null;
      this.update();
      const chosen = await this.ask<number[]>(p, { kind: "attackers", options: candidates.map((o) => o.uid) });
      const a = candidates.find((o) => o.uid === chosen?.[0]);
      if (!a) break;
      const foes = this.attackableFoes(a);
      const direct = this.canAttackDirectly(a);
      let target: Obj | undefined;
      if (foes.length) {
        const t = await this.ask<number>(p, { kind: "attackTarget", attacker: a.uid, options: foes.map((o) => o.uid), player: direct });
        target = foes.find((o) => o.uid === t);
        // 直接攻撃できないのに -1 が返ったら、最初のクリーチャーに攻撃する
        if (!target && !direct) target = foes[0];
      }
      attackedNow.add(a.uid);
      allAttackers.push(a);
      await this.oneAttack(a, target);
      this.combat = null;
    }
    this.players[p].attackersThisTurn = Math.max(this.players[p].attackersThisTurn, allAttackers.length);
    // 喜劇:このターンに赤か白のクリーチャー2体以上で攻撃したとき
    const comic = allAttackers.filter((o) => this.colorsOf(o).some((x) => x === "R" || x === "W")).length;
    if (comic >= 2) this.gainApplause(p, "喜劇", comic >= 3 ? 2 : 1, true);
  }

  /** 燈海竜 マレ フルゲンス:戦闘の開始時、コストに{U}を含む相手のクリーチャーすべてに4点。死亡した数まで、相手のクリーチャーか相手に4点 */
  private async mareZap(src: Obj) {
    const p = src.controller;
    const d = this.other(p);
    const wet = this.creatures(d).filter((c) => this.costHasU(c));
    if (!wet.length) return;
    this.addLog(`${src.card.name}の雷:濡れたもの(${wet.map((c) => c.card.name).join("、")})に4点のダメージ`, p);
    for (const c of wet) this.dealDamage(src, c, 4);
    this.checkState();
    let k = wet.filter((c) => c.zone !== "battlefield").length;
    const hit = new Set<string>();
    while (k-- > 0 && !this.fogActive()) {
      const options: TargetRef[] = [
        ...this.creatures(d).filter((c) => this.targetable(c, p) && !hit.has(`o${c.uid}`)).map((c) => ({ kind: "obj" as const, uid: c.uid, zone: c.zone })),
        ...(hit.has("p") ? [] : [{ kind: "player" as const, id: d }]),
      ];
      if (!options.length) break;
      const pick = options.length === 1 ? options[0] : await this.ask<TargetRef>(p, { kind: "target", prompt: `${src.card.name}:連鎖の雷の対象を選んでください(4点)`, spec: { t: "any" }, options, source: src, effects: [{ do: "damage", n: 4, tg: 0 } as Effect], index: 0 });
      const t = options.find((o) => JSON.stringify(o) === JSON.stringify(pick)) ?? options[0];
      hit.add(t.kind === "player" ? "p" : `o${(t as { uid: number }).uid}`);
      this.addLog(`連鎖の雷:${this.describeRef(t)}に4点のダメージ`, p);
      this.dealDamage(src, t, 4);
      this.checkState();
    }
  }

  /** 攻撃できる相手のクリーチャー(遊戯王式:どのクリーチャーでも) */
  attackableFoes(a: Obj): Obj[] {
    return this.creatures(this.other(a.controller)).filter((o) => !this.galvasIncomplete(o));
  }

  /** 相手プレイヤーに直接攻撃できるか:相手の場がガラ空き、飛行(相手に飛行・到達がいない)、威圧・大威圧 */
  canAttackDirectly(a: Obj): boolean {
    // 白鎖竜 クストス カテナ:プレイヤーを攻撃できない
    if (abilityOf(a.card, "custos")) return false;
    const foes = this.attackableFoes(a);
    if (foes.length === 0) return true;
    if (this.hasKw(a, "飛行") && !foes.some((o) => this.hasKw(o, "飛行") || this.hasKw(o, "到達"))) return true;
    const pw = this.power(a);
    if (this.hasKw(a, "大威圧") && foes.every((o) => this.power(o) <= pw)) return true;
    if (this.hasKw(a, "威圧") && foes.every((o) => this.power(o) < pw)) return true;
    return false;
  }

  /** 1体の攻撃:攻撃 → ブロック → ダメージ */
  private async oneAttack(a: Obj, target: Obj | undefined) {
    const p = this.active;
    const d = this.other(p);
    if (!this.hasKw(a, "警戒")) a.tapped = true;
    a.attackedThisTurn = true;
    this.combat = { attackers: [a.uid], blocks: {}, target: target?.uid };
    this.addLog(target ? `${a.card.name}で${target.card.name}に攻撃した` : `${a.card.name}で${this.players[d].name}に攻撃した`, p);
    this.queueTriggers("attacks", [a]);
    // 白鎖竜:青を持つなら、攻撃するたびカードを1枚引く
    if (abilityOf(a.card, "custos") && this.colorsOf(a).includes("U")) {
      this.draw(p, 1);
      this.addLog(`${a.card.name}:青の力でカードを1枚引いた`, p);
    }
    // 装備しているクリーチャーが攻撃するたび(第15弾のレッスン)
    this.queueTriggers("equippedAttacks", this.players[p].battlefield.filter((o) => o.attachedTo === a.uid));
    // 自分のクリーチャーが攻撃するたび(任務など)
    for (const src of this.sources(p))
      for (const ab of this.activeAbilities(src))
        if (ab.a === "trigger" && ab.on === "allyAttacks" && matchFilter(a.card, ab.filter, this.colorsOf(a))) this.pendingTriggers.push({ obj: src, ability: ab, controller: p });
    // 対戦相手のクリーチャーが攻撃するたび(攻撃された側の誘発)
    this.queueTriggers("oppAttack", this.sources(d));
    await this.priorityStep();
    if (this.winner !== undefined || a.zone !== "battlefield") return;

    // ブロック(ブロッカーだけ。ブロックしてもタップしない)
    this.step = "block";
    const blockers = this.creatures(d).filter((b) => this.canBlock(b, a));
    if (blockers.length >= this.minBlockers(a)) {
      const ans = await this.ask<BlockAnswer>(d, { kind: "blockers", attackers: [a.uid], blockers: blockers.map((o) => o.uid) });
      this.combat.blocks = this.validateBlocks(ans ?? {}, [a], blockers);
      const bs = (this.combat.blocks[a.uid] ?? []).map((u) => this.find(u)).filter((o): o is Obj => !!o);
      if (bs.length) {
        this.addLog(`${a.card.name}を${bs.map((b) => b.card.name).join("と")}でブロックした`, d);
        // ブロックするたび(任務など)
        this.queueTriggers("blocks", bs);
        for (const b of bs)
          for (const src of this.sources(d))
            for (const ab of this.activeAbilities(src))
              if (ab.a === "trigger" && ab.on === "allyBlocks" && matchFilter(b.card, ab.filter, this.colorsOf(b))) this.pendingTriggers.push({ obj: src, ability: ab, controller: d });
      }
    }
    await this.priorityStep();
    if (this.winner !== undefined) return;

    // ダメージ
    this.step = "damage";
    // 誘花竜 フロース フラックス(下に2枚以上):これと戦闘したクリーチャーを覚えておく
    const foes = [...this.blockersInCombat(), ...(target && !(a.uid in this.combat.blocks) && target.zone === "battlefield" ? [target] : [])];
    const flosFoes: [Obj, Obj][] = [];
    for (const y of foes)
      for (const [x, z] of [[a, y], [y, a]] as [Obj, Obj][]) if (abilityOf(x.card, "flos") && (x.under?.length ?? 0) >= 2) flosFoes.push([x, z]);
    const anyFirst = [a, ...foes].some((o) => o.zone === "battlefield" && (this.hasKw(o, "先制攻撃") || this.hasKw(o, "二段攻撃")));
    if (anyFirst) {
      this.combatDamage(true);
      this.checkState();
    }
    this.combatDamage(false);
    this.checkState();
    for (const [f, y] of flosFoes) {
      if (f.zone !== "battlefield" || y.zone !== "graveyard" || y.token || y.generated) continue;
      this.putUnder(f, y);
      this.addLog(`${f.card.name}は${y.card.name}を呑み込み、下に重ねた`, f.controller);
      await this.flosCheck(f);
    }
    await this.priorityStep();
  }

  private blockersInCombat(): Obj[] {
    if (!this.combat) return [];
    return Object.values(this.combat.blocks)
      .flat()
      .map((u) => this.find(u))
      .filter((o): o is Obj => !!o && o.zone === "battlefield");
  }

  /** この攻撃クリーチャーをブロックするのに必要な体数 */
  minBlockers(_a: Obj): number {
    // 遊戯王式に変えてから、威圧・大威圧は直接攻撃の条件になった(ブロックに必要な体数は1)
    return 1;
  }

  private validateBlocks(ans: BlockAnswer, attackers: Obj[], blockers: Obj[]): BlockAnswer {
    const out: BlockAnswer = {};
    const used = new Set<number>();
    for (const a of attackers) {
      const bs = (ans[a.uid] ?? [])
        .map((u) => blockers.find((b) => b.uid === u))
        .filter((b, i, arr): b is Obj => !!b && arr.indexOf(b) === i && (!used.has(b.uid) || this.hasKw(b, "鉄壁")) && this.canBlock(b, a));
      if (bs.length < this.minBlockers(a)) continue;
      if (bs.length) {
        out[a.uid] = bs.map((b) => b.uid);
        bs.forEach((b) => used.add(b.uid));
      }
    }
    return out;
  }

  private combatDamage(firstStrikeStep: boolean | null) {
    if (!this.combat) return;
    const p = this.active;
    const d = this.other(p);
    const dealsNow = (o: Obj) => {
      const fs = this.hasKw(o, "先制攻撃");
      const ds = this.hasKw(o, "二段攻撃");
      return firstStrikeStep ? fs || ds : !fs || ds || firstStrikeStep === null;
    };
    const hits: { src: Obj; to: Obj | PlayerId; n: number }[] = [];
    for (const uid of this.combat.attackers) {
      const a = this.find(uid);
      if (!a || a.zone !== "battlefield") continue;
      const blocked = uid in this.combat.blocks;
      const blockers = (this.combat.blocks[uid] ?? []).map((u) => this.find(u)).filter((o): o is Obj => !!o && o.zone === "battlefield");
      if (dealsNow(a)) {
        let remaining = this.power(a);
        const tgt = this.combat.target !== undefined ? this.find(this.combat.target) : undefined;
        if (!blocked && this.combat.target !== undefined) {
          // クリーチャーへの攻撃:お互いにダメージを与え合う(いなくなっていたら何も起きない)
          if (tgt && tgt.zone === "battlefield") {
            // トランプル(貫通):倒すのに必要な分を超えたダメージは相手プレイヤーへ
            if (this.hasKw(a, "トランプル")) {
              const lethal = this.hasKw(a, "接死") ? 1 : Math.max(0, this.toughness(tgt) - tgt.damage);
              const n = Math.min(remaining, lethal);
              hits.push({ src: a, to: tgt, n });
              if (remaining - n > 0) hits.push({ src: a, to: d, n: remaining - n });
            } else hits.push({ src: a, to: tgt, n: remaining });
          }
        } else if (!blocked) hits.push({ src: a, to: d, n: remaining });
        else if (blockers.length === 0) {
          if (this.hasKw(a, "トランプル")) hits.push({ src: a, to: d, n: remaining });
        } else {
          const trample = this.hasKw(a, "トランプル");
          const deathtouch = this.hasKw(a, "接死");
          blockers.forEach((b, i) => {
            if (remaining <= 0) return;
            const lethal = deathtouch ? 1 : Math.max(0, this.toughness(b) - b.damage);
            const isLast = i === blockers.length - 1;
            const n = isLast && !trample ? remaining : Math.min(remaining, lethal);
            if (n > 0) hits.push({ src: a, to: b, n });
            remaining -= n;
          });
          if (trample && remaining > 0) hits.push({ src: a, to: d, n: remaining });
        }
      }
      for (const b of blockers) if (dealsNow(b)) hits.push({ src: b, to: a, n: this.power(b) });
      // 攻撃されたクリーチャーも攻撃クリーチャーにダメージを与える。ただしタップしているなら反撃しない
      if (!blocked && this.combat.target !== undefined) {
        const tgt = this.find(this.combat.target);
        if (tgt && tgt.zone === "battlefield" && !tgt.tapped && dealsNow(tgt)) hits.push({ src: tgt, to: a, n: this.power(tgt) });
      }
    }
    const toPlayer: Record<number, number> = {};
    for (const h of hits) {
      if (typeof h.to === "number") {
        this.dealDamage(h.src, { kind: "player", id: h.to as PlayerId }, h.n, true);
        if (h.n > 0 && h.src.zone === "battlefield") {
          h.src.hitPlayerSeq = ++this.evSeq;
          this.queueTriggers("hitPlayer", [h.src]);
        }
        toPlayer[h.to] = (toPlayer[h.to] ?? 0) + h.n;
      } else this.dealDamage(h.src, h.to, h.n, true);
    }
    for (const [id, n] of Object.entries(toPlayer)) if (n > 0) this.addLog(`${this.players[Number(id)].name}に${n}点の戦闘ダメージ`, p);
  }

  // ------------------------------------------------------------ ゲームの流れ
  /** ゲーム開始時の処理(ライブラリーを切る前) */
  /** 呑淵竜:淵の呼び声 */
  private async abyssCall(p: PlayerId) {
    const pl = this.players[p];
    // 手札を1枚捨ててもよい。そうしたなら切削3。ダメージとヒルドは、ライブラリーが20枚以下のときだけ
    //   (2026-12-25 ユーザー決定。最初から無料で働くと勝率がほぼ100%になった)
    if (!pl.hand.length) return;
    const deep = pl.library.length <= 20;
    const ab0 = [...pl.library].reverse().find((o) => this.isAbyss(o));
    if (!(await this.askYesNo(p, `淵の呼び声:手札を1枚捨てて、ライブラリーで切削 3 を行いますか?${deep ? "(クリーチャー1枚につき1点を受け、吸精虫 ヒルドを出す)" : "(ライブラリーが20枚以下になるまで、ヒルドは出ない)"}`, "may", ab0))) return;
    const [x] = await this.askCards(p, "淵の呼び声:捨てるカードを1枚選んでください", pl.hand, 1, "discard");
    if (!x) return;
    this.move(x, "graveyard");
    this.addLog(`淵の呼び声:${x.card.name}を捨てた`, p);
    const milled = pl.library.filter((o) => !this.isAbyss(o)).slice(0, 3);
    for (const o of milled) this.move(o, "graveyard");
    const n = milled.filter((o) => isCreatureCard(o.card)).length;
    this.addLog(`淵の呼び声:ライブラリーの上から${milled.length}枚を墓地に置いた${n ? `(クリーチャー${n}枚)` : ""}`, p);
    const ab = this.players.flatMap((q) => [...q.library, ...q.battlefield, ...q.graveyard]).find((o) => o.owner === p && abilityOf(o.front ?? o.card, "abyssus"));
    const hirudo = (ab ? abilityOf(ab.front ?? ab.card, "abyssus")?.hirudo : undefined) as Card | undefined;
    for (let i = 0; i < n && deep; i++) {
      this.faithLife(p, pl.life, pl.life - 1);
      pl.life -= 1;
      if (hirudo) {
        const g = this.newObj(hirudo, p, "limbo");
        g.generated = true;
        this.enterBattlefield(g, p);
      }
    }
    if (n && deep) this.addLog(`淵の呼び声:${n}点のダメージを受け、《吸精虫 ヒルド》を${n}体生み出した`, p);
    this.checkState();
  }

  gameStart() {
    for (const [i, pl] of this.players.entries()) {
      // 呑淵竜 アビッスス ウォラクス:ライブラリーの一番下に表向きで置き、淵の呼び声を得る
      if (pl.library.some((o) => abilityOf(o.card, "abyssus"))) {
        pl.abyssCall = true;
        this.keepAbyssBottom(pl.library);
        this.addLog("呑淵竜 アビッスス ウォラクス:ライブラリーの一番下で、深淵がひらくのを待っている(淵の呼び声を得た)", i as PlayerId);
      }
      const all = [...pl.library, ...pl.extra];
      const an = all.map((o) => abilityOf(o.card, "analyzer")).find((a) => a);
      if (an) {
        pl.analyzer = true;
        (pl.faith ??= {})["アナライザー"] = 0;
        for (let k = 0; k < an.n; k++) {
          const g = this.newObj(an.card as Card, i as PlayerId, "library");
          g.generated = true;
          pl.library.push(g);
        }
        this.addLog(`アナライザー:ライブラリーに《分析対象》を${an.n}枚生成した`, i as PlayerId);
      }
      if (all.some((o) => abilityOf(o.card, "faithCost")?.faith === "リーヴラ")) (pl.faith ??= {})["リーヴラ"] = 0;
      // 第16b弾:喰災の咎人 ネル(虚無の歓待。1ゲームに1回)
      const nell = all.map((o) => abilityOf(o.card, "nellStart")).find((a) => a);
      if (nell && !pl.nellStarted) {
        pl.nellStarted = true;
        this.addLog("喰災の咎人 ネル:ゲーム開始時に虚無の歓待を得た", i as PlayerId);
        this.gainHospitality(i as PlayerId, nell.n);
      }
      // 第16b弾:鎧装の咎人 ガルヴァス(本体を戦場に出し、部位をライブラリーに生成する)
      const core = pl.extra.map((o) => abilityOf(o.card, "galvasCore")).find((a) => a);
      if (core) {
        const body = this.newObj(core.body as Card, i as PlayerId, "battlefield");
        body.generated = true;
        pl.battlefield.push(body);
        let n = 0;
        for (const part of core.parts)
          for (let k = 0; k < part.n; k++) {
            const g = this.newObj(part.card as Card, i as PlayerId, "library");
            g.generated = true;
            pl.library.push(g);
            n++;
          }
        this.addLog(`鎧装の咎人 ガルヴァス:《${body.card.name}》が戦場に出て、ライブラリーに部位を${n}枚生成した`, i as PlayerId);
      }
    }
  }

  async run(): Promise<PlayerId | null> {
    try {
      this.gameStart();
      for (const p of this.players) this.shuffle(p.library);
      for (const id of [0, 1] as PlayerId[]) {
        this.draw(id, 6);
        const again = await this.askYesNo(id, "この手札で始めますか?「いいえ」で1回だけ引き直せます(引き直したら1枚をライブラリーの一番下に置く)", "mulligan");
        if (again === false) {
          const pl = this.players[id];
          for (const o of [...pl.hand]) this.move(o, "library");
          this.shuffle(pl.library);
          this.draw(id, 6);
          const [o] = await this.askCards(id, "ライブラリーの一番下に置くカードを1枚選んでください", pl.hand, 1, "bottom");
          this.move(o, "library");
          this.addLog("マリガンした", id);
        }
      }
      this.active = this.firstPlayer;
      this.addLog(`${this.players[this.active].name}が先攻`);
      for (;;) {
        await this.takeTurn();
      }
    } catch (e) {
      if (e instanceof GameOver) {
        this.update();
        return e.winner;
      }
      throw e;
    }
  }

  private async takeTurn() {
    this.turn++;
    this.diedThisTurn = 0;
    if (this.turn > this.maxTurns) {
      this.winner = null;
      throw new GameOver(null);
    }
    const p = this.active;
    const pl = this.players[p];
    pl.turnCount++;
    this.addLog(`― ${pl.name}のターン${pl.turnCount} ―`, p);
    // 虚竜 セミソムヌス:各ターンの最初に、ターンを行っているプレイヤーがコントロールを得る
    for (const q of [this.other(p)] as PlayerId[])
      for (const o of [...this.players[q].battlefield])
        if (abilityOf(o.card, "semisomnus")) {
          this.players[q].battlefield.splice(this.players[q].battlefield.indexOf(o), 1);
          pl.battlefield.push(o);
          o.controller = p;
          o.sick = false;
          this.addLog(`${o.card.name}は境界を渡り、${pl.name}のものになった`, p);
        }
    // セミソムヌスの効果:このターン、手札から唱えるコストが{2}多くなる
    pl.taxActive = !!pl.taxNext;
    pl.taxNext = false;
    // アンタップ
    this.step = "untap";
    for (const o of pl.battlefield) {
      if (o.freeze) o.freeze = false;
      else if (abilityOf(o.card, "glacies")) o.tapped = false;
      else if (o.tapped && (o.stun ?? 0) > 0) {
        // 麻痺カウンター:アンタップする代わりに1個取り除く
        o.stun = o.stun! - 1;
        this.noteRemoved(1);
      } else {
        o.tapped = false;
        if (o.statue) {
          o.statue = undefined;
          this.addLog(`${o.card.name}の氷が解けた`, p);
        }
      }
      o.sick = false;
    }
    for (const o of pl.mana) o.tapped = false;
    pl.chargesUsed = 0;
    pl.extraChargesThisTurn = 0;
    for (const q of this.players) {
      q.lostThisTurn = 0;
      q.attackersThisTurn = 0;
      q.spellsThisTurn = 0;
      q.releasedThisTurn = false;
      q.applauseThisTurn = {};
      q.enteredThisTurn.clear();
      q.pioneeredThisTurn = false;
      q.drawsThisTurn = 0;
      q.lifeGainedThisTurn = 0;
      q.assembledThisTurn = false;
      q.evolvedThisTurn = false;
      q.trapsSetThisTurn = 0;
      q.castThisTurn = 0;
      q.redCastThisTurn = 0;
      for (const o of q.battlefield) o.attackedThisTurn = false;
    }
    this.onceUsed.clear();
    // アップキープ
    this.step = "upkeep";
    // 消失:時間カウンターを1つ取り除き、最後の1つなら生け贄に捧げる(第16b弾)
    for (const o of [...pl.battlefield])
      if ((o.timeCounters ?? 0) > 0) {
        o.timeCounters = o.timeCounters! - 1;
        this.noteRemoved(1);
        if (o.timeCounters <= 0) {
          this.addLog(`消失:${o.card.name}の時間カウンターがなくなった`, p);
          this.sacrifice(o, p);
        } else this.addLog(`消失:${o.card.name}の時間カウンターが1つ減った(残り${o.timeCounters})`, p);
      }
    this.checkState();
    this.queueTriggers("upkeep", this.sources(p));
    // 溢精竜:対戦相手のアップキープの開始時、パワーとタフネスの合計が50以上なら黒い太陽を手札に
    for (const o of this.players[this.other(p)].battlefield) {
      const bs = abilityOf(o.card, "blackSunGen");
      if (!bs || this.power(o) + this.toughness(o) < 50) continue;
      const owner = this.players[o.controller];
      if (owner.hand.some((h) => h.card.name === (bs.card as Card).name)) continue;
      const g = this.newObj(bs.card as Card, o.controller, "hand");
      g.generated = true;
      owner.hand.push(g);
      this.addLog(`${o.card.name}の中に、黒い太陽が生まれた`, o.controller);
    }
    await this.priorityStep();
    // 夜霧竜:霧隠れで追放したものは、次のアップキープの終わりに戻る(夜の霧は出ない)
    for (const r of this.nebulaReturns.splice(0)) {
      if (r.after >= this.turn || r.o.zone !== "exile") {
        if (r.o.zone === "exile") this.nebulaReturns.push(r);
        continue;
      }
      this.addLog(`${r.o.card.name}が霧の中から戻ってきた`, r.o.owner);
      this.enterBattlefield(r.o, r.o.owner);
    }
    await this.priorityStep();
    // ドロー
    this.step = "draw";
    if (this.turn > 1) this.draw(p, 1);
    this.checkState();
    // メイン1
    this.step = "main1";
    await this.priorityStep();
    // 戦闘
    await this.combatPhase();
    // メイン2
    this.step = "main2";
    await this.priorityStep();
    // 終了
    this.step = "end";
    for (const o of [...pl.battlefield]) {
      if (o.dashed) {
        this.move(o, "hand");
        this.addLog(`${o.card.name}は疾駆の効果で手札に戻った`, p);
      }
    }
    // 夜襲竜 ナイトウィッチ:対戦相手のターンに唱えたなら、ライブラリーの一番下へ
    for (const q of this.players)
      for (const o of [...q.battlefield])
        if (o.nightTurn === this.turn && abilityOf(o.card, "nightRaid")) {
          this.addLog(`${o.card.name}は夜の闇に帰り、ライブラリーの一番下に置かれた`, o.controller);
          this.move(o, "library");
        }
    // 呑淵竜:淵の呼び声(あなたのターンの終わりに切削3。クリーチャー1枚につき1点を受けて吸精虫 ヒルドを出す)
    if (pl.abyssCall) await this.abyssCall(p);
    // ドラゴンのタマゴ:このターンに唱えた赤の呪文の数だけ孵化カウンター
    for (const q of this.players)
      for (const o of q.battlefield)
        if (abilityOf(o.card, "dragonEgg") && (q.redCastThisTurn ?? 0) > 0) {
          o.hatch = (o.hatch ?? 0) + q.redCastThisTurn!;
          this.addLog(`${o.card.name}の孵化カウンターが${q.redCastThisTurn}個増えた(${o.hatch}個)`, q.id);
        }
    // 虚竜 セミソムヌス:麻痺カウンターがあるなら、コントローラーに無作為に何かが起きる
    for (const o of [...pl.battlefield]) if (abilityOf(o.card, "semisomnus") && (o.stun ?? 0) > 0 && o.zone === "battlefield") await this.semiRandom(o);
    this.checkState();
    this.queueTriggers("endStep", this.sources(p));
    // 陰謀 ― ターン終了時に(どちらのターンでも)
    for (const q of [p, this.other(p)] as PlayerId[]) this.queueTriggers("anyEndStep", this.sources(q));
    // セラフィナ:追放されていたなら、次のターンの終了時に戦場に戻る(第16b弾)
    for (const [uid, rec] of this.sealed)
      if (rec.returnTurn === this.turn) {
        const o = this.players[rec.controller].exile.find((x) => x.uid === uid) ?? this.players[this.other(rec.controller)].exile.find((x) => x.uid === uid);
        if (!o) continue;
        this.addLog(`${o.card.name}が追放領域から戦場に戻った`, rec.controller);
        this.enterBattlefield(o, rec.controller);
      }
    // 百鬼顕現で出たクリーチャー:次の対戦相手のターンの終了時に墓地に置かれる
    for (const q of [0, 1] as PlayerId[])
      for (const o of [...this.players[q].battlefield])
        if (o.hyakkiDoomAfter !== undefined && this.active !== o.controller && this.turn > o.hyakkiDoomAfter) {
          this.addLog(`百鬼顕現:${o.card.name}が墓地に置かれた`, o.controller);
          this.move(o, "graveyard");
        }
    // 百鬼夜行:このターンにマナゾーンから墓地に置かれた百鬼夜行を持つカードを戦場に出し、場のクリーチャーを+2/+1(第14弾)
    for (const q of [this.active, this.other(this.active)] as PlayerId[]) {
      for (const o of [...this.players[q].graveyard]) {
        if (!o.yakou || o.fromManaTurn !== this.turn || !isCreatureCard(o.card)) continue;
        this.addLog(`百鬼夜行:${o.card.name}が墓地から戦場に出た`, q);
        this.enterBattlefield(o, q);
        for (const c of this.creatures(q)) c.perm.push({ p: 2, t: 1, kw: [] });
        this.addLog(`百鬼夜行:${this.players[q].name}のクリーチャーは+2/+1`, q);
      }
    }
    // 信仰(アナライザー):ライブラリーに分析対象がなく、手札が13枚なら+1。3で勝利
    if (pl.analyzer && !pl.library.some((o) => o.card.name === "分析対象") && pl.hand.length === 13) {
      this.addFaith(p, "アナライザー");
      if ((pl.faith?.["アナライザー"] ?? 0) >= 3) {
        this.winner = p;
        this.addLog(`信仰(アナライザー)が3になった。${pl.name}の勝ち`, p);
        throw new GameOver(p);
      }
    }
    // 加護《死者の書》:あなたのターンの終了時、表向きの罠が3つ以上あるならカードを1枚引く
    if (pl.blessings.includes(BLESSING_BOOK) && pl.battlefield.filter((o) => isTrapCard(o.card) && !o.faceDown).length >= 3) {
      this.addLog(`加護《${BLESSING_BOOK}》:カードを1枚引いた`, p);
      this.draw(p, 1);
    }
    await this.priorityStep();
    // クリンナップ
    this.step = "cleanup";
    if (pl.hand.length > 7) {
      const n = pl.hand.length - 7;
      const picked = await this.askCards(p, `手札が7枚になるように${n}枚捨ててください`, pl.hand, n, "discard");
      for (const o of picked) this.move(o, "graveyard");
    }
    for (const q of this.players)
      for (const o of q.battlefield) {
        o.damage = 0;
        o.deathtouched = false;
        o.temp = [];
      }
    // 目覚まし時計:取り除いたカウンターを元に戻す
    for (const r of this.alarmRestore.splice(0)) {
      if (r.o.zone !== "battlefield") continue;
      r.o.counters += r.counters;
      if (r.stun) r.o.stun = (r.o.stun ?? 0) + r.stun;
      if (r.bells) r.o.bells = (r.o.bells ?? 0) + r.bells;
      if (r.time) r.o.timeCounters = (r.o.timeCounters ?? 0) + r.time;
      this.addLog(`目覚まし時計:${r.o.card.name}のカウンターが元に戻った`, r.o.controller);
    }
    pl.taxActive = false;
    // 留まる:期限のターンの終わりに、マナゾーンに置く
    for (const q of this.players)
      for (const o of [...q.battlefield])
        if (o.anchorUntil === this.turn) {
          o.anchorUntil = undefined;
          this.addLog(`${o.card.name}はマナゾーンに置かれた`, o.controller);
          this.move(o, "mana");
        }
    // マナゾーンに生成したカード(《火の粉》など)は、ターン終了時に墓地に置かれる
    for (const q of this.players) {
      const fleeting = q.mana.filter((o) => o.fleeting);
      for (const o of fleeting) this.move(o, "graveyard");
      if (fleeting.length) this.addLog(`マナゾーンの《${fleeting[0].card.name}》${fleeting.length}枚が墓地に置かれた`, q.id);
    }
    this.emptyPools();
    if (pl.extraTurns > 0) {
      pl.extraTurns--;
      this.addLog(`${pl.name}の追加ターン`, p);
    } else this.active = this.other(p);
  }
}

type Ctx = { item: StackItem; legal: boolean[] };

function signed(n: number) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function effectSummary(e: Effect): string {
  switch (e.do) {
    case "returnCard":
      return e.to === "hand" ? "墓地のカードを手札に戻す" : e.to === "battlefield" ? "墓地のカードを戦場に戻す" : "墓地のカードをマナゾーンに置く";
    case "fightSelf":
      return "格闘";
    case "selfToMana":
      return "このカードを墓地からマナゾーンに置く";
    case "awakenYakou":
      return "墓地の百鬼に百鬼夜行を与える";
    case "rasetsuTurn":
      return "ライブラリーの一番上を比べる(追加のターン)";
    case "rampTop":
      return "ライブラリーの上からマナゾーンに置く";
    case "damage":
      return "ダメージを与える";
    case "damageAll":
      return `各クリーチャーに${typeof e.n === "number" ? e.n : ""}点のダメージを与える`;
    case "destroy":
      return "対象を破壊する";
    case "duel":
      return "決闘";
    default:
      return "効果";
  }
}

export function staticSpecText(st: StaticSpec): string {
  return st.s;
}
