// カード定義の書き方の補助と、効果データから日本語のカード文章を作る処理。
// 効果データの形式は app/src/game/schema.ts を参照。

// ---------------------------------------------------------------- カードの種類
export const RARITY = { C: "コモン", U: "アンコモン", R: "レア", M: "神話レア" };

const base = (id, name, cost, type, rar, abilities, extra) => ({
  id,
  name,
  cost,
  type,
  rarity: RARITY[rar],
  abilities: [abilities ?? []].flat(2),
  ...extra,
});

/** クリーチャー */
export const cr = (id, name, cost, sub, p, t, rar, abilities = [], extra = {}) => ({
  ...base(id, name, cost, "クリーチャー", rar, abilities, extra),
  subtype: sub,
  power: p,
  toughness: t,
});
/** アーティファクト・クリーチャー */
export const acr = (...args) => ({ ...cr(...args), type: "アーティファクト・クリーチャー" });
/** エンチャント・クリーチャー */
export const ecr = (...args) => ({ ...cr(...args), type: "エンチャント・クリーチャー" });
export const ins = (id, name, cost, rar, abilities, extra = {}) => base(id, name, cost, "インスタント", rar, abilities, extra);
export const sor = (id, name, cost, rar, abilities, extra = {}) => base(id, name, cost, "ソーサリー", rar, abilities, extra);
export const ench = (id, name, cost, rar, abilities, extra = {}) => base(id, name, cost, "エンチャント", rar, abilities, extra);
export const art = (id, name, cost, rar, abilities, extra = {}) => base(id, name, cost, "アーティファクト", rar, abilities, extra);
/** オーラ(クリーチャーにつける) */
export const aura = (id, name, cost, rar, abilities, extra = {}) => ({
  ...base(id, name, cost, "エンチャント", rar, [{ a: "enchant" }, abilities].flat(2), extra),
  subtype: "オーラ",
});
/** 装備品:装備コストと、装備したクリーチャーへの修整 */
export const equipment = (id, name, cost, rar, equipCost, buff, abilities = [], extra = {}) => ({
  ...base(id, name, cost, "アーティファクト", rar, [stat({ s: "auraBuff", p: buff.p, t: buff.t, ...(buff.kw ? { kw: buff.kw } : {}) }), abilities, { a: "equip", cost: equipCost }].flat(2), extra),
  subtype: "装備品",
});

/** カードの一覧にまとめてタグを付ける */
export const tagAll = (tag, cards) => cards.map((c) => ({ ...c, tags: [...new Set([...(c.tags ?? []), tag])] }));

// ---------------------------------------------------------------- 能力
export const kw = (...k) => k.map((x) => ({ a: "kw", kw: x }));
export const burn = (n) => ({ a: "burn", n });
/** 烈燃 N:0〜N枚の好きな枚数を燃焼できる */
export const fierceBurn = (n) => ({ a: "burn", n, upTo: true });
/** 疾駆 {コスト} */
export const dash = (cost) => ({ a: "dash", cost });
export const release = (cost) => ({ a: "release", cost });
export const kicker = (cost) => ({ a: "kicker", cost });
export const flashback = (cost) => ({ a: "flashback", cost });
export const cycling = (cost) => ({ a: "cycling", cost });
export const affinity = (filter) => ({ a: "affinity", filter });
export const free = (cond) => ({ a: "free", if: cond });
export const spell = (effects, targets, text) => ({
  a: "spell",
  effects: [effects].flat(),
  ...(targets ? { targets: [targets].flat() } : {}),
  ...(text ? { text } : {}),
});
const trig =
  (on, filter) =>
  (effects, targets, opts = {}) => ({
    a: "trigger",
    on,
    effects: [effects].flat(),
    ...(targets ? { targets: [targets].flat() } : {}),
    ...(filter ? { filter } : {}),
    ...opts,
  });
export const etb = trig("etb");
/** このカードがタップされたとき(紋章で使う) */
export const onTapped = trig("tapped");
/** このカードが生成されたとき */
export const onCreated = trig("created");
/** このカードが(どこからでも)墓地に置かれたとき */
export const onToGraveyard = trig("toGraveyard");
export const dies = trig("dies");
export const attacks = trig("attacks");
export const charge = trig("charge");
export const upkeep = trig("upkeep");
export const endStep = trig("endStep");
export const castSpell = trig("castSpell");
export const allyDies = trig("allyDies");
export const manaEnter = trig("manaEnter");
export const lifeGain = trig("lifeGain");
/** あなたが決闘に勝つたび */
export const duelWin = trig("duelWin");
/** この呪文を唱えたとき(打ち消されても誘発する) */
export const onCastSelf = trig("castSelf");
/** どこからでも墓地に置かれたとき */
export const toGraveyard = trig("toGraveyard");
/** 虚食:マナゾーンの裏向きのカード1枚につきコストが{1}少なくなる */
export const voidAffinity = () => ({ a: "voidAffinity" });
/** あなたが(filter に合う)パーマネントを生け贄に捧げるたび */
export const onSacrifice = (filter) => trig("sacrifice", filter);
/** 誘発を「1ターンに1回」にする */
export const once = (ability) => ({ ...ability, oncePerTurn: true });
/** リリース召喚 N(秘蔵庫のクリーチャー) */
/** リリース召喚 N:from は素材にできるパーマネントの条件の一覧(省略するとエンチャント)。{} はトークン以外のすべて */
export const releaseSummon = (n, from) => ({ a: "releaseSummon", n, ...(from ? { from } : {}) });
/** エントラータ N【cat】:喝采【cat】をN消費して秘蔵庫から出す */
export const entrata = (n, cat) => ({ a: "entrata", n, cat });
/** 開拓進化【color】N(grand なら大開拓進化) */
export const pioneer = (n, color, grand = false) => ({ a: "pioneer", n, color, ...(grand ? { grand } : {}) });
/** 組み立て【color】:秘蔵庫の発明品。partner(ID と名前)に武装進化する */
export const assemble = (color, partner, partnerName, cond = "attacked") => ({ a: "assemble", color, partner, partnerName, cond });
/** 秘蔵 ―:秘蔵庫に入れ、そこから唱えられる */
export const vaultCast = () => ({ a: "vaultCast" });
/** 留まる:次の対戦相手のターンの終了時まで戦場を離れず、その終了時にマナゾーンに置かれる */
export const anchor = () => ({ a: "anchor" });
/** 元のパワー(と、指定があればタフネス)が n 以下のクリーチャーしかブロックできない */
export const blockOnly = (maxPower, maxToughness) => ({ a: "blockOnly", maxPower, ...(maxToughness !== undefined ? { maxToughness } : {}) });
/** 開拓進化の素材に相手のクリーチャーも使える */
export const pioneerOppBase = (maxSum, minOpp) => ({ a: "pioneerOppBase", maxSum, minOpp });
/** 対戦相手のクリーチャーが攻撃するたび */
export const oppAttack = trig("oppAttack");
/** 縁 ―《名前》:その武将をコントロールしているならコスト{n}軽減(三国志スターター) */
export const en = (names, n) => ({ a: "costDown", n, if: { anyName: names }, en: names });
/** 計略:秘蔵庫に入れ、献策で手札に加える */
export const lesson = () => ({ a: "lesson" });
/** 原色 ―:マナゾーンの color の単色カード1枚につきコスト{1}軽減(第11.5弾) */
export const primaryDown = (color, mult = 1) => ({ a: "costDown", per: { count: "primary", color }, mult, label: "原色" });
/** そのほかのコスト軽減。per があれば「per 1つにつき{mult}」、なければ{n}。if があればその条件のときだけ */
export const costDown = (opts) => ({ a: "costDown", ...opts });
/** 染色 ―:このカードをチャージしたとき、マナゾーンが純色なら */
export const dye = (effects, targets) => ({ ...trig("charge")(effects, targets), if: "pureColor", dye: true });
/** あなたが各ターンに2枚目のカードを引くたび */
export const secondDraw = trig("secondDraw");
/** 原色の数(効果の量に使う) */
export const primaryCount = (color) => ({ count: "primary", color });
/** 純色払い */
export const pureCost = () => ({ a: "pureCost" });
/** 陶酔 ―:このカードが手札から捨てられたとき */
export const onDiscarded = trig("discarded");
/** あなたがカードを捨てるたび */
export const onDiscard = (filter) => trig("discard", filter);
/** 宝石獣:秘蔵庫に入り、強盗でマナに置かれ、マナ解放で唱える */
export const gem = () => ({ a: "gem" });
/** 金庫破り ― 秘蔵庫が空ならマナ解放のコスト{n}軽減 */
export const vaultCrack = (n) => ({ a: "vaultCrack", n });
/** 依存:アップキープに手札を1枚捨てる。捨てられないならNを失う */
export const addiction = (n = 2) => ({ a: "trigger", on: "upkeep", effects: [{ do: "addiction", n }], text: `依存(あなたのアップキープの開始時に、手札を1枚捨てる。捨てられないなら、あなたは${n}点のライフを失う)` });
/** 紋章 ― 埋蔵 N:マナゾーンから開拓進化で墓地に置くとき、マナ総量に+N */
export const buried = (n) => ({ a: "buried", n, from: "mana" });
/** 武装進化でのみ戦場に出る */
export const evolveOnly = () => ({ a: "evolveOnly" });
/** カーテンコール N【cat】:戦場の base の上に重ねて出す */
export const curtainCall = (n, cat, base, baseName, ovation, cut = 4) => ({ a: "curtainCall", n, cat, base, baseName, ...(ovation ? { ovation, cut } : {}) });
/** ウシータ(退場):秘蔵庫に戻るとき */
export const uscita = trig("uscita");
/** 喝采 */
export const applause = (cat, n) => ({ applause: cat, n });
/** 奉納 N(sub) */
export const offering = (n, sub) => ({ a: "offering", n, ...(sub ? { sub } : {}) });
/** モード呪文:modes は [ラベル, 効果, 対象] の配列 */
export const modal = (modes) => ({
  a: "spell",
  effects: [],
  modes: modes.map(([label, effects, targets, pay]) => ({ label, effects: [effects].flat(), ...(targets ? { targets: [targets].flat() } : {}), ...(pay ? { pay } : {}) })),
});
/** 生成されるカード(カードリストには入らない) */
export const gen = (id, name, cost, type, abilities, extra = {}) => {
  const c = { id, name, cost, type, rarity: "生成", abilities: [abilities ?? []].flat(2), ...extra };
  const text = cardText(c);
  // 資源トークン:同じ名前のものは場で1つの山に重なる
  return { ...c, text: c.pile ? [...text, "(山:同じ名前のものは場で1つに重なり、数で数える。1つずつ使える)"] : text };
};
/** filter に合う呪文を唱えるたび */
export const onCast = (filter) => trig("cast", filter);
/** filter に合う他のパーマネントがあなたのコントロールで戦場に出るたび */
export const allyEnter = (filter) => trig("allyEnter", filter);
export const stat = (st, opts = {}) => ({ a: "static", st, ...opts });
export const act = (cost, effects, targets, text) => ({
  a: "activated",
  cost,
  effects: [effects].flat(),
  ...(targets ? { targets: [targets].flat() } : {}),
  ...(text ? { text } : {}),
});
export const mana = (...produce) => ({ a: "mana", produce });
/** 紋章:このカードがマナゾーンにあるあいだだけ働く常在・誘発能力にする */
export const crest = (ability) => ({ ...ability, from: "mana" });
/** 元になったカードとの関係(強化パック用):kind は 強化版 / リメイク / サポート */
export const basedOn = (card, id, kind) => ({ ...card, basedOn: { id, kind } });

// 常在能力の略記
export const anthem = (p, t, opts = {}) => stat({ s: "anthem", p, t, ...opts });
export const lord = (filter, p, t, kw, others = true) => stat({ s: "anthem", p, t, filter, others, ...(kw ? { kw } : {}) });
export const scale = (per, p, t) => stat({ s: "scale", per, p, t });
export const discount = (filter, n = 1) => stat({ s: "discount", filter, n });
export const selfIf = (cond, p, t, kw) => stat({ s: "self", p, t, ...(kw ? { kw } : {}) }, { if: cond });

// ---------------------------------------------------------------- 絞り込み・数・条件
export const F = {
  human: { sub: "人間" },
  goblin: { sub: "ゴブリン" },
  elf: { sub: "エルフ" },
  zombie: { sub: "ゾンビ" },
  knight: { sub: "騎士" },
  wizard: { sub: "ウィザード" },
  creature: { type: "クリーチャー" },
  enchant: { type: "エンチャント" },
  artifact: { type: "アーティファクト" },
  spell: { spell: true },
  mv3: { mv: 3 },
  hoshi: { name: "星詠み" },
  tekki: { name: "鉄機" },
};
export const count = (kind) => ({ count: kind });
export const countPerm = (filter) => ({ count: "perm", filter });
export const armed = (color, n) => ({ armed: color, n });
export const control = (filter, n) => ({ control: filter, n });

// 対象
export const T = {
  cre: { t: "creature" },
  opp: { t: "creature", who: "opp" },
  you: { t: "creature", who: "you" },
  any: { t: "any" },
  player: { t: "player" },
  spell: { t: "spell" },
  gyCre: { t: "graveyard", cardType: "クリーチャー" },
  gy: { t: "graveyard" },
  gyF: (filter) => ({ t: "graveyard", filter }),
  creF: (filter, who) => ({ t: "creature", filter, ...(who ? { who } : {}) }),
  perm: (types, who) => ({ t: "permanent", types, ...(who ? { who } : {}) }),
};

// 効果
/** 龍生:九子(秘蔵庫)。alt は代わりの払い方 */
export const dragon = (alt, opts = {}) => ({ a: "dragon", ...(alt ? { alt } : {}), ...opts });
/** 下に重なっている枚数 */
export const UNDER = { count: "under" };
/** 集結 N */
export const gather = (n) => ({ gather: n });
export const E = {
  muster: (star) => ({ do: "muster", star }),
  dig: (n, plus, max) => ({ do: "dig", n, plus, max }),
  volley: (n, dmg) => ({ do: "volley", n, dmg }),
  shrink: (n) => ({ do: "shrink", tg: 0, n }),
  fightSelf: () => ({ do: "fightSelf", tg: 0 }),
  shatter: (n, max, maxMV) => ({ do: "shatter", n, ...(max ? { max } : {}), ...(maxMV !== undefined ? { maxMV } : {}) }),
  washGrave: () => ({ do: "washGrave" }),
  tuckUpTo: (n) => ({ do: "tuckUpTo", n }),
  rotate: (tg) => ({ do: "rotate", ...(tg !== undefined ? { tg } : {}) }),
  yazi: () => ({ do: "yazi" }),
  dragonNow: () => ({ do: "dragonNow" }),
  underToHand: (n) => ({ do: "underToHand", tg: 0, n }),
  dmg: (n, tg = 0) => ({ do: "damage", n, tg }),
  dmgOpp: (n) => ({ do: "damage", n, to: "opp" }),
  dmgAll: (n, players = false) => ({ do: "damageAll", n, ...(players ? { players } : {}) }),
  dmgAllOpp: (n, players = false) => ({ do: "damageAll", n, who: "opp", ...(players ? { players } : {}) }),
  destroy: (tg = 0) => ({ do: "destroy", tg }),
  destroyAll: (maxPower, filter, who) => ({ do: "destroyAll", ...(maxPower !== undefined ? { maxPower } : {}), ...(filter ? { filter } : {}), ...(who ? { who } : {}) }),
  exile: (tg = 0) => ({ do: "exile", tg }),
  bounce: (tg = 0) => ({ do: "bounce", tg }),
  bounceAll: (who) => ({ do: "bounceAll", ...(who ? { who } : {}) }),
  tuck: (tg = 0) => ({ do: "tuck", tg }),
  tap: (tg = 0, freeze = false) => ({ do: "tap", tg, ...(freeze ? { freeze } : {}) }),
  untap: (tg = 0) => ({ do: "untap", tg }),
  untapAll: () => ({ do: "untap", all: true }),
  tapAll: () => ({ do: "tapAll", who: "opp" }),
  pump: (p, t, kw, tg = 0) => ({ do: "pump", tg, p, t, ...(kw ? { kw } : {}) }),
  pumpSelf: (p, t, kw) => ({ do: "pump", self: true, p, t, ...(kw ? { kw } : {}) }),
  pumpAll: (p, t, kw, who = "you", filter) => ({ do: "pumpAll", who, p, t, ...(kw ? { kw } : {}), ...(filter ? { filter } : {}) }),
  buffSelf: (p, t, kw) => ({ do: "buffSelf", p, t, ...(kw ? { kw } : {}) }),
  counters: (n, tg = 0) => ({ do: "counters", tg, n }),
  countersSelf: (n) => ({ do: "counters", self: true, n }),
  countersAll: (n, filter) => ({ do: "countersAll", n, ...(filter ? { filter } : {}) }),
  draw: (n) => ({ do: "draw", n }),
  discard: (n, who = "you") => ({ do: "discard", n, who }),
  gain: (n) => ({ do: "gainLife", n }),
  lose: (n, who = "opp") => ({ do: "loseLife", n, who }),
  token: (n, p, t, color, sub, kw, artifact = false) => ({ do: "token", n, p, t, color, sub, ...(kw ? { kw } : {}), ...(artifact ? { artifact } : {}) }),
  counter: (tg = 0) => ({ do: "counter", tg }),
  ret: (to, tg = 0) => ({ do: "returnCard", tg, to }),
  ramp: (n, tapped = false) => ({ do: "rampTop", n, ...(tapped ? { tapped } : {}) }),
  extraCharge: (n = 1) => ({ do: "extraCharge", n }),
  reclaim: (then) => ({ do: "reclaim", ...(then ? { then } : {}) }),
  erode: (n) => ({ do: "erode", n }),
  sac: (n = 1) => ({ do: "sacrifice", ...(n > 1 ? { n } : {}) }),
  fight: () => ({ do: "fight", tg: [0, 1] }),
  bite: () => ({ do: "bite", tg: [0, 1] }),
  lookTop: () => ({ do: "lookTop" }),
  addMana: (m) => ({ do: "addMana", mana: m }),
  tutor: (filter, to = "hand") => ({ do: "tutor", filter, to }),
  mill: (n, who = "opp") => ({ do: "mill", n, who }),
  plunder: (n) => ({ do: "plunder", n }),
  /** 虚化 N:自分のマナゾーンのカードをN枚裏向きにする */
  veil: (n) => ({ do: "veil", n }),
  /** 嚥下 N:相手のライブラリーの上からN枚を裏向きで自分のマナゾーンに置く */
  ingest: (n) => ({ do: "ingest", n }),
  /** 相手のマナゾーンのカードを裏向きにする */
  veilOpp: (n, opts = {}) => ({ do: "veilOpp", n, ...opts }),
  shuffleGy: () => ({ do: "shuffleGraveyard" }),
  /** 落とし子:生け贄に捧げると{C}を出す 0/1 */
  spawn: (n) => ({ do: "token", n, p: 0, t: 1, color: "C", sub: "虚無・落とし子", spawn: true }),
  manifest: (maxMV, haste = false) => ({ do: "manifest", maxMV, ...(haste ? { haste } : {}) }),
  /** 生成:card(gen で作る)をN枚手札に加える */
  create: (card, n = 1) => ({ do: "create", card, n }),
  /** 喝采【cat】を N 増やす */
  applause: (cat, n = 1) => ({ do: "applause", cat, n }),
  /** card を N 枚生成してマナゾーンに置く(ターン終了時に墓地に置かれる) */
  createMana: (card, n = 1, opts = {}) => ({ do: "createMana", card, n, ...opts }),
  sacrificeThis: () => ({ do: "sacrificeThis" }),
  deplete: () => ({ do: "deplete" }),
  /** 強盗 N(fallback:秘蔵庫が空のときに手札に加える生成カード) */
  perApplause: (cat, div, effects) => ({ do: "perApplause", cat, div, effects: [effects].flat() }),
  learn: () => ({ do: "learn" }),
  callForest: (n, minMV) => ({ do: "callForest", n, minMV }),
  stomp: () => ({ do: "stomp" }),
  handBlast: (per) => ({ do: "handBlast", ...(per ? { per } : {}) }),
  heist: (n, fallback) => ({ do: "heist", n, ...(fallback ? { fallback } : {}) }),
  /** 純色払いの色に応じたキーワードを得る */
  paidColorKw: () => ({ do: "paidColorKw" }),
  /** このカードをマナゾーンに置く */
  selfToMana: () => ({ do: "selfToMana" }),
  /** 加護を得る */
  blessing: (id) => ({ do: "blessing", id }),
  /** 決闘:対象は [自分のクリーチャー, 相手のクリーチャー]。win は勝ったときの効果 */
  duel: (win) => ({ do: "duel", tg: [0, 1], ...(win ? { win: [win].flat() } : {}) }),
  /** このクリーチャー自身が決闘する。対象は [相手のクリーチャー] */
  duelSelf: (win) => ({ do: "duel", tg: [0], self: true, ...(win ? { win: [win].flat() } : {}) }),
};
// ---------------------------------------------------------------- 第13弾
/** 系譜:親の神のどれかが自分の戦場か墓地にあるなら、コストが{2}少なくなる */
export const lineage = (...names) => ({ a: "costDown", n: 1, if: { lineage: names }, lineage: names });
/** 罠:マナコストで裏向きに仕掛け、次のターンからコストなしで発動。表向きのあとは効果を使えず、cost を払って裏向きに仕掛け直せる */
export const trap = (cost, effects, targets, on) => ({ a: "trap", cost, effects: [effects].flat(), ...(targets ? { targets: [targets].flat() } : {}), ...(on ? { on } : {}) });
/** 任務:on の条件(filter)を満たすたびに任務カウンター。n 個で reward */
export const quest = (n, on, filter, reward) => [
  { a: "trigger", on, ...(filter ? { filter } : {}), effects: [{ do: "questTick" }] },
  { a: "quest", n, reward: [reward].flat() },
];
export const allyAttacks = (filter) => trig("allyAttacks", filter);
export const allyBlocks = (filter) => trig("allyBlocks", filter);
export const onBlocks = trig("blocks");
export const oppDies = trig("oppDies");
export const onQuestDone = trig("questDone");
export const onTrapUse = trig("trapUse");
export const E13 = {
  seek: (n, filter, rest = "bottom") => ({ do: "seek", n, filter, rest }),
  regrow: (n, filter) => ({ do: "regrow", n, filter }),
  selfToHand: () => ({ do: "selfToHand" }),
  advance: (n) => ({ do: "advance", ...(n ? { n } : {}) }),
  reanimateAll: (filter) => ({ do: "reanimateAll", filter }),
  setFromGrave: (n) => ({ do: "setFromGrave", n }),
  curseSplit: () => ({ do: "curseSplit" }),
  /** ファラオの呪いを n 消費してもよい。そうしたなら then(シャドウバースの信仰の消費を参考) */
  /** ファラオの呪いそのものが能力 id を得る */
  curseGain: (id) => ({ do: "applauseGain", cat: "呪い", id }),
  consume: (n, then) => ({ do: "consume", cat: "呪い", n, then: [then].flat() }),
};
// 第16a弾:リメイク
export const E16 = {
  stellaReveal: (n = 4) => ({ do: "stellaReveal", n }),
  grantAssassin: () => ({ do: "grantAssassin" }),
  handBuff: (p, kw) => ({ do: "handBuff", p, ...(kw ? { kw } : {}) }),
  tuckUnder: () => ({ do: "tuckUnder" }),
  eachBounceOwn: () => ({ do: "eachBounceOwn" }),
  renken: (card) => ({ do: "renken", card }),
  millBoth: (n) => ({ do: "millBoth", n }),
  willOfBalance: () => ({ do: "willOfBalance" }),
  nudge13: (n = 1) => ({ do: "nudge13", n }),
  codePick: (groups) => ({ do: "codePick", groups }),
  analysisDraw: () => ({ do: "analysisDraw" }),
  copyEmulate: () => ({ do: "copyEmulate" }),
  emulatesPump: (p, t, kw) => ({ do: "emulatesPump", p, t, ...(kw ? { kw } : {}) }),
  counterUpTo: (plus = 2) => ({ do: "counterUpTo", tg: 0, plus }),
  prison: () => ({ do: "prison" }),
  handExile: () => ({ do: "handExile" }),
  analyzerReduce: () => ({ do: "analyzerReduce" }),
};
export const sympathy = () => ({ a: "affinity", filter: { orig11: true }, sympathy: true });
export const constellation = (need, back) => ({ a: "constellation", need, back: { ...back, text: cardText(back) } });
export const evolve = (cost, colors, higher = false) => ({ a: "evolve", cost, colors, ...(higher ? { higher } : {}) });
export const assassin = () => ({ a: "assassin" });
export const inheritIntrigue = () => ({ a: "inheritIntrigue" });
export const paidChoice = () => ({ a: "paidChoice" });
export const faithCost = (faith, n, cost) => ({ a: "faithCost", faith, n, cost });
export const freeOnIntrigue = () => ({ a: "freeOnIntrigue" });
export const anyNumber = (vaultName) => ({ a: "anyNumber", vaultName });
export const analyzer = (card, n = 5) => ({ a: "analyzer", card, n });
/** 陰謀 ― ターン終了時に */
export const intrigueEnd = (effects, targets) => ({ a: "trigger", on: "anyEndStep", effects: [effects].flat(), ...(targets ? { targets: [targets].flat() } : {}), if: "intrigue" });

/** 均衡払い(混成 白/黒):白で払えば w、黒で払えば b。ライフ13なら両方(ライフの増減は起きない) */
export function balancePayText(name, w, b) {
  const t = (list) => list.map((x) => effectText(x, name, {}, [])).join("");
  return `均衡払い ― 白:${t(w)} 黒:${t(b)}`;
}

// 第15弾:アイドル
export const E15 = {
  audition: (cards, n = 1) => ({ do: "audition", n, cards }),
  backstage: () => ({ a: "backstage" }),
  /** 資産運用 N:《黄金》をN個使ってもよい。そうしたなら then */
  invest: (n, then) => ({ do: "invest", n, then: [then].flat() }),
  lessonDuel: () => ({ do: "lessonDuel", tg: 0 }),
};
const GENRE_JA = { Da: "ダンス", Vo: "ボーカル", Vi: "ビジュアル" };
const NEED_JA = { creature: "クリーチャー・カード", spell: "インスタントかソーサリーのカード", perm: "エンチャントかアーティファクトのカード" };
const FLIP_JA = {
  duelWin: "これを装備しているクリーチャーが決闘に勝ったとき",
  counterBounce: "あなたが呪文を打ち消すか、対戦相手のパーマネントを手札に戻したとき",
  gold: "あなたがそのターンに《黄金》を1つ以上生成しているとき",
  hitPlayer: "これを装備しているクリーチャーがプレイヤーに戦闘ダメージを与えたとき",
  secondDraw: "あなたがそのターンに2枚以上のカードを引いているとき",
  gain6: "あなたがそのターンに合計6点以上のライフを得ているとき",
};
/** レッスン:秘蔵庫の両面の装備品。プロデュースでつけ、条件で裏返ってアイドルになる */
export const idolLesson = (id, name, cost, rar, genre, need, flip, buff, back, abilities = [], extra = {}) => ({
  ...equipment(id, name, cost, rar, "{2}", buff, [{ a: "idolLesson", genre, need, flip }, ...abilities], extra),
  subtype: "装備品・レッスン",
  back: { ...back, text: cardText(back) },
});

// 第14弾:狐火と百鬼
const genDesc = (c) => c.short ? `《${c.short}》` : `《${c.name}》(${c.cost} ${c.type}${c.subtype ? `─${c.subtype}` : ""}:${(c.text ?? []).join(" ")}${c.back ? ` / 裏面《${c.back.name}》${c.back.power}/${c.back.toughness}:${(c.back.text ?? []).join(" ")}` : ""})`;
export const E14 = {
  genLib: (card, n = 1) => ({ do: "genLib", card, n }),
  foxInari: (card) => ({ do: "foxInari", card }),
  millExceptSub: (sub) => ({ do: "millExceptSub", sub }),
  foxWipe: (card, base = 5) => ({ do: "foxWipe", card, base }),
  minamoBlessing: (card, n = 5) => ({ do: "minamoBlessing", card, n }),
  handToMana: (orElse) => ({ do: "handToMana", ...(orElse ? { orElse: [orElse].flat() } : {}) }),
  selfToMana: () => ({ do: "selfToMana" }),
  awakenYakou: () => ({ do: "awakenYakou" }),
  rasetsuTurn: () => ({ do: "rasetsuTurn" }),
  handAllToMana: () => ({ do: "handAllToMana" }),
  topIfSub: (sub) => ({ do: "topIfSub", sub }),
  look2: () => ({ do: "dig", n: 1, plus: 1, max: 1, grave: true }),
  look3: () => ({ do: "dig", n: 1, plus: 2, max: 1, grave: true }),
};
/** 開顕:コストが0以下まで軽減されているなら、裏面で唱えてもよい */
export const kaiken = () => ({ a: "kaiken" });
/** 百鬼顕現 N */
export const hyakki = (n, then, targets) => ({ a: "hyakki", n, ...(then ? { then: [then].flat() } : {}), ...(targets ? { targets: [targets].flat() } : {}) });
/** 両面カード:表に裏面をつける(裏面の文章も作る) */
export const withBack = (front, back) => ({ ...front, back: { ...back, text: cardText(back) } });
/** 生成専用のカード(文章をつけておく) */
export const genCard = (c) => ({ ...c, text: cardText(c), ...(c.back ? { back: { ...c.back, text: cardText(c.back) } } : {}) });
export const legend = (c) => ({ ...c, type: `伝説の${c.type}` });

export const iff = (cond, e) => ({ ...e, if: cond });
export const unless = (cond, e) => ({ ...e, unless: cond });
export const may = (e) => ({ ...e, may: true });

// ---------------------------------------------------------------- 文章生成
const COLOR_JA = { W: "白", U: "青", B: "黒", R: "赤", G: "緑", C: "無色" };
const applauseName = (cat) => (cat === "呪い" ? "ファラオの呪い" : `喝采【${cat}】`);

function signed(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}
function ptText(p, t) {
  return `${signed(p)}/${signed(t)}`;
}
function kwList(kws) {
  return kws.join("と");
}

/** 絞り込みの言葉。ctx = creature / permanent / card / spell */
export function filterPhrase(f = {}, ctx = "creature") {
  const adj = [];
  if (f.name) adj.push(`「${f.name}」と名のついた`);
  if (f.names) return f.names.map((n) => `《${n}》`).join("か");
  if (f.color) adj.push(`${COLOR_JA[f.color]}の`);
  if (f.mv !== undefined) adj.push(`マナ総量が${f.mv}の`);
  if (f.minMV !== undefined) adj.push(`マナ総量が${f.minMV}以上の`);
  if (f.maxMV !== undefined) adj.push(`マナ総量が${f.maxMV}以下の`);
  if (f.maxPower !== undefined) adj.push(`パワーが${f.maxPower}以下の`);
  if (f.minPower !== undefined) adj.push(`パワーが${f.minPower}以上の`);
  if (f.minToughness !== undefined) adj.push(`タフネスが${f.minToughness}以上の`);
  if (f.orig11) adj.push("元々1/1の");
  let noun;
  if (f.sub) noun = ctx === "spell" ? `${f.sub}呪文` : ctx === "card" ? `${f.sub}・カード` : f.sub;
  else if (f.type) noun = ctx === "spell" ? `${f.type}呪文` : ctx === "card" ? `${f.type}・カード` : f.type;
  else if (f.spell) noun = ctx === "card" ? "インスタントかソーサリー・カード" : "インスタントかソーサリーである呪文";
  else noun = { creature: "クリーチャー", permanent: "パーマネント", card: "カード", spell: "呪文" }[ctx];
  return adj.join("") + noun;
}

const COUNT_TEXT = {
  under: "このカードの下に重なっているカードの枚数",
  mana: "あなたのマナゾーンにあるカードの枚数",
  creatures: "あなたがコントロールするクリーチャーの数",
  oppCreatures: "対戦相手がコントロールするクリーチャーの数",
  graveyard: "あなたの墓地にあるカードの枚数",
  hand: "あなたの手札の枚数",
  colorsInMana: "あなたのマナゾーンにあるカードの色の数",
  burned: "燃焼した枚数",
  crests: "あなたのマナゾーンにある紋章を持つカードの枚数",
  colorlessMana: "あなたのマナゾーンにある欠色のカード(裏向きを含む)の枚数",
  graveyardCreatures: "あなたの墓地にあるクリーチャー・カードの枚数",
  gold: "あなたの場にある《黄金》の数",
  myGrave: "あなたの墓地のカードの枚数",
  orig11: "あなたの元々1/1のクリーチャーの数",
  analysisGrave: "あなたの墓地の《分析対象》の数",
  facetCount: "あなたのファセットシャイン・クリーチャーの数",
  facetPower: "これ以外のあなたのファセットシャイン・クリーチャーのパワーの合計",
};
const PER_TEXT = {
  under: "このカードの下に重なっているカード1枚につき",
  mana: "あなたのマナゾーンにあるカード1枚につき",
  creatures: "あなたがコントロールするクリーチャー1体につき",
  oppCreatures: "対戦相手がコントロールするクリーチャー1体につき",
  graveyard: "あなたの墓地にあるカード1枚につき",
  hand: "あなたの手札1枚につき",
  colorsInMana: "あなたのマナゾーンにあるカードの色1色につき",
  crests: "あなたのマナゾーンにある紋章を持つカード1枚につき",
  colorlessMana: "あなたのマナゾーンにある欠色のカード1枚につき",
  graveyardCreatures: "あなたの墓地にあるクリーチャー・カード1枚につき",
  gold: "あなたの場にある《黄金》1つにつき",
  myGrave: "あなたの墓地のカード1枚につき",
  orig11: "あなたの元々1/1のクリーチャー1体につき",
  facetCount: "あなたのファセットシャイン・クリーチャー1体につき",
};
function countText(n) {
  if (n.count === "applause") return `あなたの${applauseName(n.cat)}の数`;
  if (n.count === "primary") return `原色(あなたのマナゾーンにある${COLOR_JA[n.color]}の単色カードの枚数)`;
  if (n.count === "perm") return `あなたがコントロールする${filterPhrase(n.filter, "permanent")}の数`;
  return COUNT_TEXT[n.count];
}
function perText(n) {
  if (n.count === "applause") return `あなたの${applauseName(n.cat)}1につき`;
  if (n.count === "primary") return `あなたのマナゾーンにある${COLOR_JA[n.color]}の単色カード1枚につき`;
  if (n.count === "perm") return `あなたがコントロールする${filterPhrase(n.filter, "permanent")}1${unitOf(n.filter)}につき`;
  return PER_TEXT[n.count];
}

/** 効果文の中の数。数えるものは X にして、文末に説明を足す */
function amountText(n, notes) {
  if (n === "X") return "X";
  if (typeof n === "number") return String(n);
  const note = `Xは${countText(n)}に等しい。`;
  if (!notes.includes(note)) notes.push(note);
  return "X";
}

export function condLabel(c) {
  if (typeof c === "object") {
    if ("armed" in c) return `マナ武装 ${c.n}(${COLOR_JA[c.armed]})`;
    if ("applause" in c) return `${applauseName(c.applause)} ${c.n}`;
    if ("primary" in c) return `原色 ${c.n}(${COLOR_JA[c.primary]})`;
    if ("navy" in c) return `水軍 ${c.navy}`;
    if ("gather" in c) return `集結 ${c.gather}`;
    if ("under" in c) return c.below !== undefined ? `重なり ${c.under}〜${c.below - 1}` : `重なり ${c.under}`;
    if ("charges" in c) return `水量 ${c.charges}`;
    return null;
  }
  return (
    {
      underdog: "替天行道",
      bloom: "開花",
      fullBloom: "満開",
      threshold: "深淵",
      abyss: "奈落",
      hellbent: "背水",
      highlander: "孤高",
      metalcraft: "機巧",
      ferocious: "獰猛",
      oppTurn: "伏兵",
      intrigue: "陰謀",
      life13: "ライフ13",
      void: "虚空",
      raid: "強襲",
      chain: "連唱",
      vaultEmpty: "金庫破り",
      pureColor: "純色",
      hegemonyWei: "覇業【魏】",
      hegemonyWu: "覇業【呉】",
      hegemonyShu: "覇業【蜀】",
      vacuum: "真空",
      groupVoDa: "グループ活動 Vo+Da",
      groupVoVi: "グループ活動 Vo+Vi",
      groupDaVi: "グループ活動 Da+Vi",
      groupAll: "グループ活動 Vo+Da+Vi",
    }[c] ?? null
  );
}

/** 条件の前置き(効果に付けるとき) */
/** 数える単位(クリーチャーは「体」) */
function unitOf(f = {}) {
  const creatureSub = f.sub && !["装備品", "オーラ"].includes(f.sub);
  return creatureSub || (f.type && f.type.includes("クリーチャー")) ? "体" : "つ";
}

function condPrefix(c) {
  const label = condLabel(c);
  if (label) return `${label} ― `;
  if (typeof c === "object" && "oppHand" in c) return `対戦相手の手札が${c.oppHand}枚以上なら、`;
  if (typeof c === "object" && "manaMV" in c) return `あなたのマナゾーンにあるカードのマナ総量の合計が${c.manaMV}以上なら、`;
  if (typeof c === "object") return `あなたが${filterPhrase(c.control, "permanent")}を${c.n}${unitOf(c.control)}以上コントロールしているなら、`;
  if (typeof c === "object" && "lineage" in c) return `${c.lineage.map((n) => `《${n}》`).join("か")}があなたの戦場か墓地にあるなら、`;
  return { summoned: "召喚して出たなら、", paidR: "赤で払ったなら、", paidB: "黒で払ったなら、", paidW: "白で払ったなら、", paidWnot13: "白で払ったなら(ライフが13でないとき)、", paidBnot13: "黒で払ったなら(ライフが13でないとき)、", paidWor13: "白で払ったかライフが13なら、", paidBor13: "黒で払ったかライフが13なら、", oppNot13: "対戦相手のライフが13でないなら、", kaiken: "開顕で唱えられたなら、", questDone: "このゲームであなたが任務を達成したなら、", pioneeredGame: "このゲームであなたが開拓進化をしたなら、", buriedInMana: "あなたのマナゾーンに埋蔵を持つカードがあるなら、", burned: "燃焼したなら、", kicked: "追加払いしたなら、", fewerMana: "あなたのマナゾーンのカードが対戦相手より少ないなら、", notMoreMana: "あなたのマナゾーンのカードが対戦相手の枚数以下なら、" }[c];
}

/** 条件の前置き(常在能力に付けるとき) */
function condWhile(c) {
  const label = condLabel(c);
  if (label) return `${label} ― `;
  if (typeof c === "object") return `あなたが${filterPhrase(c.control, "permanent")}を${c.n}${unitOf(c.control)}以上コントロールしているかぎり、`;
  return { questDone: "このゲームであなたが任務を達成しているかぎり、", fewerMana: "あなたのマナゾーンのカードが対戦相手より少ないかぎり、", kicked: "追加払いしたなら、" }[c] ?? "";
}

/** 零式の条件(〜なら) */
function condPlain(c) {
  if (typeof c === "object") {
    if ("armed" in c) return `あなたのマナゾーンに${COLOR_JA[c.armed]}のカードが${c.n}枚以上ある`;
    if ("applause" in c) return `あなたの${applauseName(c.applause)}が${c.n}以上ある`;
    if ("lineage" in c) return `${c.lineage.map((n) => `《${n}》`).join("か")}があなたの戦場か墓地にある`;
    if ("primary" in c) return `あなたのマナゾーンに${COLOR_JA[c.primary]}の単色カードが${c.n}枚以上ある`;
    if ("manaMV" in c) return `あなたのマナゾーンにあるカードのマナ総量の合計が${c.manaMV}以上である`;
    if ("navy" in c) return `あなたのマナゾーンに青のカードが${c.navy}枚以上ある`;
    if ("oppHand" in c) return `対戦相手の手札が${c.oppHand}枚以上ある`;
    if ("gather" in c) return `このゲームであなたの戦場に出た、名前の違う好漢が${c.gather}人以上いる`;
    if ("under" in c) return `このカードの下に${c.under}枚以上${c.below !== undefined ? `${c.below - 1}枚以下` : ""}重なっている`;
    if ("charges" in c) return `このカードの水量が${c.charges}以上ある`;
    if ("anyName" in c) return `あなたが${c.anyName.map((n) => `《${n}》`).join("か")}をコントロールしている`;
    return `あなたが${filterPhrase(c.control, "permanent")}を${c.n}${unitOf(c.control)}以上コントロールしている`;
  }
  return {
    bloom: "あなたのマナゾーンにカードが7枚以上ある",
    fullBloom: "あなたのマナゾーンにカードが10枚以上ある",
    abyss: "あなたの墓地にカードが12枚以上ある",
    oppTurn: "対戦相手のターンである",
    void: "あなたのマナゾーンのカードの半分以上が欠色である",
    raid: "このターン、あなたがクリーチャー2体以上で攻撃した",
    chain: "このターン、あなたがインスタントかソーサリーを2つ以上唱えた",
    vaultEmpty: "あなたの秘蔵庫にカードがない",
    pureColor: "あなたのマナゾーンのカードがすべて同じ1色である(すべて欠色でもよい)",
    kaiken: "これが開顕で唱えられた",
    pioneeredGame: "このゲームであなたが開拓進化をした",
    hegemonyWei: "あなたの手札が対戦相手より多い",
    hegemonyWu: "あなたのマナゾーンのカードが対戦相手より多い",
    hegemonyShu: "戦場でパワーが最も高いクリーチャーをあなたがコントロールしている",
    buriedInMana: "あなたのマナゾーンに埋蔵を持つカードがある",
    vacuum: "あなたのマナゾーンのカードがすべて欠色である",
    underdog: "対戦相手のライフかクリーチャーの数があなたより多い",
    intrigue: "このターン、対戦相手がカードを捨てたか、対戦相手のクリーチャーが戦場を離れた",
    life13: "あなたのライフがちょうど13である",
    oppNot13: "対戦相手のライフが13でない",
    paidW: "白で払った",
    paidB: "黒で払った",
    paidR: "赤で払った",
    paidWor13: "白で払ったか、あなたのライフが13である",
    paidBor13: "黒で払ったか、あなたのライフが13である",
    paidWnot13: "白で払い、あなたのライフが13でない",
    paidBnot13: "黒で払い、あなたのライフが13でない",
    threshold: "あなたの墓地にカードが7枚以上ある",
    hellbent: "あなたの手札がない",
    highlander: "あなたのデッキに同じ名前のカードが2枚以上入っていない",
    metalcraft: "あなたがアーティファクトを3つ以上コントロールしている",
    ferocious: "あなたがパワー4以上のクリーチャーをコントロールしている",
    fewerMana: "あなたのマナゾーンのカードが対戦相手より少ない",
    notMoreMana: "あなたのマナゾーンのカードが対戦相手の枚数以下である",
  }[c];
}

function targetText(spec) {
  switch (spec.t) {
    case "creature": {
      const parts = [];
      if (spec.who === "opp") parts.push("対戦相手がコントロールする");
      if (spec.who === "you") parts.push("あなたがコントロールする");
      if (spec.tapped) parts.push("タップ状態の");
      if (spec.attacking) parts.push("攻撃している");
      if (spec.inCombat) parts.push("攻撃かブロックしている");
      if (spec.minPower !== undefined) parts.push(`パワーが${spec.minPower}以上の`);
      if (spec.maxPower !== undefined) parts.push(`パワーが${spec.maxPower}以下の`);
      if (spec.flying) parts.push("飛行を持つ");
      const noun = spec.filter ? filterPhrase(spec.filter, "creature") : "クリーチャー";
      if (spec.nonColor) return `${parts.join("")}${COLOR_JA[spec.nonColor]}でない${noun}1体`;
      return `${parts.join("")}${noun}1体`;
    }
    case "any":
      return "クリーチャー1体かプレイヤー1人";
    case "player":
      return "対戦相手1人";
    case "spell":
      if (spec.noncreature) return "クリーチャーでない呪文1つ";
      if (spec.maxMV !== undefined) return `マナ総量が${spec.maxMV}以下の呪文1つ`;
      return "呪文1つ";
    case "permanent": {
      const who = spec.who === "opp" ? "対戦相手がコントロールする" : spec.who === "you" ? "あなたがコントロールする" : "";
      return `${who}${spec.types.join("か")}1つ`;
    }
    case "graveyard":
      if (spec.filter) return `あなたの墓地にある${filterPhrase(spec.filter, "card")}1枚`;
      return spec.cardType ? `あなたの墓地にある${spec.cardType}・カード1枚` : "あなたの墓地にあるカード1枚";
  }
}

function tokenText(e, notes) {
  const kws = e.kw?.length ? `${e.kw.join("、")}を持つ` : "";
  const pt = typeof e.p === "object" ? "X/X" : `${e.p}/${e.t}`;
  if (typeof e.p === "object") amountText(e.p, notes);
  const n = amountText(e.n, notes);
  const kind = e.artifact ? "アーティファクト・クリーチャー" : "クリーチャー";
  const spawn = e.spawn ? "それは「このクリーチャーを生け贄に捧げる:{C}を加える。」を持つ。" : "";
  return `${kws}${pt}の${COLOR_JA[e.color]}の${e.sub}・${kind}・トークンを${n}体生成する。${spawn}`;
}

/** 効果1つの文章 */
function effectText(e, name, abil, notes) {
  const it = (i = 0) => (abil.targets && abil.targets.length > 1 ? (i === 0 ? "前者" : "後者") : "それ");
  const a = (n) => amountText(n, notes);
  const m = e.may;
  switch (e.do) {
    case "damage":
      if (e.to === "opp") return `${name}は対戦相手に${a(e.n)}点のダメージを与える。`;
      return `${name}は${it(e.tg)}に${a(e.n)}点のダメージを与える。`;
    case "damageAll":
      if (e.who === "opp")
        return `${name}は対戦相手がコントロールする各クリーチャー${e.players ? "と対戦相手" : ""}にそれぞれ${a(e.n)}点のダメージを与える。`;
      return `${name}は各クリーチャー${e.players ? "と各プレイヤー" : ""}にそれぞれ${a(e.n)}点のダメージを与える。`;
    case "destroy":
      return `${it(e.tg)}を破壊${m ? "してもよい" : "する"}。`;
    case "destroyAll": {
      const f = { ...(e.filter ?? {}), ...(e.maxPower !== undefined ? { maxPower: e.maxPower } : {}) };
      if (!Object.keys(f).length) return e.who === "opp" ? "対戦相手がコントロールするクリーチャーをすべて破壊する。" : "すべてのクリーチャーを破壊する。";
      return `${e.who === "opp" ? "対戦相手がコントロールする" : ""}${e.untapped ? "アンタップ状態の" : ""}${filterPhrase(f, "creature")}${f.sub || f.type ? "" : ""}をすべて破壊する。`;
    }
    case "exile":
      return `${it(e.tg)}を追放する。`;
    case "bounce":
      return `${it(e.tg)}を持ち主の手札に戻す。`;
    case "bounceAll":
      return e.who === "opp" ? "対戦相手のクリーチャーをすべて持ち主の手札に戻す。" : "すべてのクリーチャーを持ち主の手札に戻す。";
    case "tuck":
      return `${it(e.tg)}を持ち主のライブラリーの一番上に置く。`;
    case "tap":
      return `${it(e.tg)}をタップする。${e.freeze ? "それは、そのコントローラーの次のアンタップ・ステップにアンタップしない。" : ""}`;
    case "untap":
      return e.all ? "あなたがコントロールするクリーチャーをすべてアンタップする。" : `${it(e.tg)}をアンタップする。`;
    case "tapAll":
      return "対戦相手がコントロールするクリーチャーをすべてタップする。";
    case "pump": {
      const who = e.self ? name : it(e.tg);
      const kws = e.kw?.length ? `、${kwList(e.kw)}を得る` : "";
      if (e.p === 0 && e.t === 0) return `ターン終了時まで、${who}は${kwList(e.kw)}を得る。`;
      const pt = typeof e.p === "object" ? `+${a(e.p)}/+${a(e.t)}` : ptText(e.p, e.t);
      return `ターン終了時まで、${who}は${pt}の修整を受け${kws}${kws ? "。" : "る。"}`;
    }
    case "pumpAll": {
      const who = e.who === "all" ? `すべての${filterPhrase(e.filter, "creature")}` : e.who === "opp" ? `対戦相手がコントロールする${filterPhrase(e.filter, "creature")}` : `あなたがコントロールする${filterPhrase(e.filter, "creature")}`;
      const kws = e.kw?.length ? `、${kwList(e.kw)}を得る` : "";
      if (e.p === 0 && e.t === 0) return `ターン終了時まで、${who}は${kwList(e.kw)}を得る。`;
      return `ターン終了時まで、${who}は${ptText(e.p, e.t)}の修整を受け${kws}${kws ? "。" : "る。"}`;
    }
    case "buffSelf":
      return `${name}は${ptText(e.p, e.t)}の修整を受ける。`;
    case "counters":
      return `${e.self ? name : it(e.tg)}の上に+1/+1カウンターを${a(e.n)}個置く。`;
    case "countersAll":
      return `あなたがコントロールする各${filterPhrase(e.filter, "creature")}の上に+1/+1カウンターを${e.n}個置く。`;
    case "draw":
      return `カードを${a(e.n)}枚引く。`;
    case "discard":
      return e.who === "opp" ? `対戦相手は手札を${e.n}枚捨てる。` : `カードを${e.n}枚捨てる。`;
    case "gainLife":
      return `あなたは${a(e.n)}点のライフを得る。`;
    case "loseLife":
      return e.who === "opp" ? `対戦相手は${a(e.n)}点のライフを失う。` : `あなたは${a(e.n)}点のライフを失う。`;
    case "token":
      return tokenText(e, notes);
    case "counter":
      return `${it(e.tg)}を打ち消す。`;
    case "returnCard": {
      const to = { hand: "あなたの手札に戻", battlefield: "戦場に戻", mana: "あなたのマナゾーンに置" }[e.to];
      return m ? `${it(e.tg)}を${to}${e.to === "mana" ? "いてもよい" : "してもよい"}。` : `${it(e.tg)}を${to}${e.to === "mana" ? "く" : "す"}。`;
    }
    case "rampTop":
      return `あなたのライブラリーの一番上のカード${e.n > 1 ? `${e.n}枚` : ""}を${e.tapped ? "タップ状態で" : ""}あなたのマナゾーンに置く。`;
    case "extraCharge":
      return `このターン、あなたは追加で${e.n}回チャージを行ってもよい。`;
    case "reclaim":
      if (e.then?.length) return `還元を行ってもよい。そうしたなら、${e.then.map((x) => effectText(x, name, abil, notes)).join("")}`;
      return "還元を行う。";
    case "erode":
      return `侵食 ${e.n}。`;
    case "sacrifice":
      return `対戦相手はクリーチャー${e.n ?? 1}体を生け贄に捧げる。`;
    case "fight":
      return "それらはそれぞれ、自身のパワーに等しいダメージを互いに与える。";
    case "bite":
      return "前者は後者に自身のパワーに等しいダメージを与える。";
    case "duel": {
      const me = e.self ? name : it(e.tg[0]);
      const foe = e.self ? it(e.tg[0]) : it(e.tg[1]);
      const win = (e.win ?? []).map((x) => effectText(x, name, abil, notes)).join("");
      return `${me}は${foe}と決闘する。${win ? `${me}が勝ったなら、${win}` : ""}`;
    }
    case "lookTop":
      return "あなたのライブラリーの一番上のカードを見る。そのカードをライブラリーの一番下に置いてもよい。";
    case "addMana":
      return `${e.mana}を加える。`;
    case "tutor": {
      const to = { hand: "公開して手札に加える", battlefield: "戦場に出す", mana: "あなたのマナゾーンに置く" }[e.to];
      return `あなたのライブラリーから${filterPhrase(e.filter, "card")}を1枚探し、${to}。その後ライブラリーを切り直す。`;
    }
    case "plunder":
      return `略奪 ${e.n}。`;
    case "veil":
      return `虚化 ${e.n}。`;
    case "ingest":
      return `嚥下 ${e.n}。`;
    case "veilOpp":
      if (e.all) return "対戦相手のマナゾーンにある表向きのカードをすべて裏向きにする。";
      return `対戦相手のマナゾーンにある${e.crest ? "紋章を持つ" : "表向きの"}カードを${e.n}枚選び、裏向きにする。`;
    case "applause":
      return `あなたの${applauseName(e.cat)}を${e.n}増やす。`;
    case "seek":
      return `あなたのライブラリーの一番上から${e.n}枚を見る。その中から${filterPhrase(e.filter, "card")}を1枚まで公開して手札に加え、残りを${e.rest === "graveyard" ? "墓地に置く" : "好きな順番でライブラリーの一番下に置く"}。`;
    case "regrow":
      return `あなたの墓地から${filterPhrase(e.filter, "card")}を${e.n}枚まで選び、手札に戻す。`;
    case "selfToHand":
      return `${name}を墓地から手札に戻す。`;
    case "advance":
      return e.n ? `任務を${e.n}回進める。` : "任務を進める。";
    case "questTick":
      return "この任務に任務カウンターを1つ置く。";
    case "reanimateAll":
      return `あなたの墓地にある${filterPhrase(e.filter, "card")}をすべて戦場に戻す。`;
    case "applauseGain":
      return `${applauseName(e.cat)}は《${e.id}》${e.id === "不死の王墓" ? "(罠を発動したあと、ファラオの呪いを2消費すれば、その罠を裏向きのままにしてよい。そのターンには、もう発動できない)" : ""}を得る。`;
    case "consume":
      return `${applauseName(e.cat)}を${e.n}消費してもよい。そうしたなら、${e.then.map((x) => effectText(x, name, abil, notes)).join("")}`;
    case "curseSplit":
      return `X+Y+Zがあなたのファラオの呪いの値に等しくなるように、X・Y・Zをランダムに決める(呪いは消費しない)。${name}の上に+1/+1カウンターをX個置く。対戦相手はY点のライフを失い、あなたはY点のライフを得る。対戦相手のクリーチャー1体をランダムに選び、Z点のダメージを与える(いなければ対戦相手に与える)。`;
    case "setFromGrave":
      return `あなたの戦場にある表向きの罠と、あなたの墓地にある罠・カードから、合わせて${e.n}つまで選び、裏向きで仕掛け直す。`;
    case "blessing":
      return `あなたは加護《${e.id}》を得る。`;
    case "genLib":
      return `${genDesc(e.card)}を${amountText(e.n, notes)}枚生成し、あなたのライブラリーに加えて切り直す。`;
    case "foxInari":
      return `稲荷の紋章を持つ${genDesc(e.card)}を1枚生成し、あなたのマナゾーンのカード1枚の上に重ねて置く。`;
    case "millExceptSub":
      return `あなたのライブラリーにある、${e.sub}以外のカードをすべて墓地に置く。`;
    case "foxWipe":
      return `クリーチャー・アーティファクト・エンチャントから1つを選ぶ。対戦相手がコントロールするそれをすべて破壊する。その後、${e.base}から破壊した数を引いた枚数の${genDesc(e.card)}を生成し、あなたのライブラリーに加えて切り直す。`;
    case "minamoBlessing":
      return `あなたは加護《ミナモの加護》を得る。(カウント${e.n}。あなたが狐火をインスタントとして使うたびに1減る。0になったら、この加護を破壊し、《${e.card.name}》を1枚生成して速攻を与えて戦場に出す)`;
    case "handToMana":
      return `あなたは手札のクリーチャー1枚をマナゾーンに置いてもよい。${e.orElse ? `あなたの手札がないなら、代わりに${e.orElse.map((x) => effectText(x, name, abil, notes)).join("")}` : ""}`;
    case "selfToMana":
      return `${name}を墓地からマナゾーンに置${m ? "いてもよい" : "く"}。`;
    case "awakenYakou":
      return (m ? "あなたは次を行ってもよい。" : "") + "あなたの墓地にある百鬼顕現を持つカードは、すべて百鬼夜行を得る。(ターン終了時に、このターンにマナゾーンから墓地に置かれていたなら、それを戦場に出す。その後、あなたのクリーチャーは+2/+1の修整を受ける)";
    case "rasetsuTurn":
      return (m ? "あなたは次を行ってもよい。" : "") + "お互いのライブラリーの一番上のカードのマナ総量を比べる。あなたのほうが大きいなら、このターンのあとに追加のターンを得る。(この効果で追加のターンを得るのは1ゲームに1回)";
    case "handAllToMana":
      return "あなたの手札をすべてマナゾーンに置く。";
    case "audition":
      return e.n === 1 ? "オーディションを行う。" : `オーディションを${e.n}回行う。`;
    case "violettaEtb":
      return `${name}のパワーをXとする。ターン終了時まで、${name}と対戦相手のクリーチャーはすべて-X/+0の修整を受ける。その後、パワーが0以下のものをすべてタップし、その数だけ対戦相手にダメージを与える。その後、あなたの手札のクリーチャー1枚は、戦場に出たとき+1/+0と絆魂を得る。`;
    case "returnSelf":
      return `${name}を持ち主の手札に戻す。`;
    case "sacOwn":
      return "あなたのクリーチャー1体を生け贄に捧げる。";
    case "stellaReveal":
      return `あなたのライブラリーの上から${e.n}枚をめくる。その中の元々1/1のクリーチャー・カードをすべて戦場に出し、残りをライブラリーの一番下に置く。出した数をXとし、${name}の上に+1/+1カウンターをX個置く。`;
    case "grantAssassin":
      return "あなたの手札のクリーチャー1枚に刺客を与える(すでに刺客を持つなら、代わりに刺客を2溜める)。";
    case "handBuff":
      return `あなたの手札のクリーチャー1枚は、戦場に出たとき+${e.p}/+0${e.kw?.length ? `と${e.kw.join("・")}` : ""}を得る。`;
    case "tuckUnder":
      return `あなたの手札のエンチャント1枚を${name}の下に重ねる。`;
    case "eachBounceOwn":
      return "各プレイヤーは、自分のパーマネント1つを手札に戻す。";
    case "renken":
      return "次の3つを順に行う。(1)場のエンチャント1つを持ち主の手札に戻すか、《黄金》を2個生成する。(2)戻したカードのマナ総量以下の、対戦相手のパーマネント1つを破壊するか、《黄金》を1個生成する。(3)《黄金》を1個生成する。";
    case "millBoth":
      return `各プレイヤーは切削${e.n}。`;
    case "willOfBalance":
      return "あなたのライブラリーから、《均衡の意志》でないカードを無作為に1枚手札に加える。そうできないなら、あなたの墓地のカード1枚を手札に加える。";
    case "nudge13":
      return `調律 ${e.n}。`;
    case "codePick":
      return `${e.groups.map((g) => `Code: ${g.label}(${g.cards.map((c) => `《${c.name}》`).join("")})`).join("、")}からそれぞれ1枚を選び、手札に生成する。`;
    case "analysisDraw":
      return "あなたの墓地にある《分析対象》の数+1枚まで、カードを引く。";
    case "copyEmulate":
      return "あなたのエミュレート1体のコピーであるトークンを1体出す。";
    case "emulatesPump":
      return `ターン終了時まで、あなたのエミュレートはすべて+${e.p}/+${e.t}${e.kw?.length ? `の修整を受け、${e.kw.join("・")}を得る` : "の修整を受ける"}。`;
    case "counterUpTo":
      return `マナ総量がX+${e.plus}以下の呪文1つを打ち消す。`;
    case "prison":
      return "カードタイプを1つ選ぶ。対戦相手は、次の対戦相手のターンの終了時まで、そのタイプのカードを唱えられない。";
    case "handExile":
      return "対戦相手の手札を見て、その中から1枚を選んで追放する。";
    case "analyzerReduce":
      return "あなたのマナゾーンのマナの種類(白・青・黒・赤・緑・欠色)2つにつき、あなたの手札のカード1枚のコストを{1}少なくする(最大3)。6種類すべてがあるなら、これを召喚したときの能力をもう一度行う。";
    case "invest":
      return `資産運用 ${e.n} ― 《黄金》を${e.n}個使ってもよい。そうしたなら、${e.then.map((x) => effectText(x, name, abil, notes)).join("")}`;
    case "lessonDuel":
      return `これを装備しているクリーチャーは、${it(e.tg)}と決闘する。`;
    case "topIfSub":
      return `あなたのライブラリーの一番上を見る。それが${e.sub}なら、手札に加える。`;
    case "paidColorKw":
      return `${name}は、純色払いで支払った色に応じて、白なら警戒、青なら飛行、黒なら接死、赤なら速攻、緑ならトランプルを得る。`;
    case "perApplause":
      return `このゲームで得た喝采【${e.cat}】の累計${e.div}につき1回、次を行う:「${e.effects.map((x) => effectText(x, name, abil, notes)).join("")}」`;
    case "muster":
      return e.star === "天罡星" ? "天罡招集を行う。" : "地煞招集を行う。";
    case "dig": {
      const n = amountText(e.n, notes);
      if (e.grave) return `あなたのライブラリーの一番上から${typeof e.n === "number" ? e.n + e.plus : `${n}+${e.plus}`}枚を見て、そのうち${n}枚を手札に加え、残りを墓地に置く。`;
      return `あなたのライブラリーの一番上から${n}+${e.plus}枚を見て、そのうち${n}枚(最大${e.max}枚)を手札に加え、残りを好きな順番でライブラリーの一番下に置く。`;
    }
    case "volley":
      return `次を${amountText(e.n, notes)}回くり返す:「対戦相手のクリーチャーをランダムに1体選び、${e.dmg}点のダメージを与える。いなければ対戦相手に1点のダメージを与える。」`;
    case "shrink": {
      const n = amountText(e.n, notes);
      return `${it(e.tg)}は、ターン終了時まで-${n}/-${n}の修整を受ける。`;
    }
    case "fightSelf":
      return `${name}と${it(e.tg)}は格闘する。(それぞれが相手にパワーに等しいダメージを与える)`;
    case "shatter":
      return `対戦相手がコントロールする${e.maxMV !== undefined ? `マナ総量が${amountText(e.maxMV, notes)}以下の` : ""}パーマネントを${amountText(e.n, notes)}個${e.max ? `(最大${e.max}個)` : ""}まで選び、破壊する。`;
    case "washGrave":
      return "対戦相手の墓地にあるカードをすべて、好きな順番で持ち主のライブラリーの一番下に置く。";
    case "tuckUpTo":
      return `マナ総量が${amountText(e.n, notes)}以下の、対戦相手がコントロールするクリーチャー1体を選び、持ち主のライブラリーの一番下に置く。`;
    case "rotate":
      return e.tg === undefined
        ? `${name}の下に重なっているカード1枚を一番上にする。そのカードの「戦場に出たとき」の能力が誘発する。`
        : `${it(e.tg)}の下に重なっているカード1枚を一番上にする。そのカードの「戦場に出たとき」の能力が誘発する。`;
    case "yazi":
      return `${name}と下に重なっているカードに、龍生九子の9種(贔屓・螭吻・蒲牢・狴犴・饕餮・覇下・睚眦・狻猊・椒図)がすべてそろっているなら、${name}はトランプルと破壊不能を得る。このゲームで初めてなら、このターンのあとに追加の1ターンを得る。`;
    case "underToHand":
      return `${it(e.tg)}の下に重なっているカード1枚を選び、そのコピーを生成してあなたの手札に加える。そのコピーは手札にあるあいだ瞬速を持ち、唱えるためのコストは{${e.n}}少なくなる。`;
    case "dragonNow":
      return "龍生を行う。(秘蔵庫の九子1体の進化コストを払い、贔屓を含むあなたのクリーチャーの上に重ねて出す。このタイミングでも行える)";
    case "learn":
      return "献策を行う。(秘蔵庫の計略カード1枚を見せて手札に加えるか、手札を1枚捨ててカードを1枚引く)";
    case "callForest":
      return `あなたのライブラリーの一番上のカード${e.n}枚をあなたのマナゾーンに置く。その中からマナ総量${e.minMV}以上のクリーチャー・カード1枚を戦場に出してもよい。`;
    case "stomp":
      return "あなたがコントロールするクリーチャーのうちパワーが最も大きいもの1体は、対戦相手がコントロールするクリーチャーそれぞれに、そのパワーに等しいダメージを与える。";
    case "handBlast":
      return e.per
        ? `このゲームで得た喝采【${e.per.cat}】の累計${e.per.div}につき1回、次を行う(0回なら何もしない):あなたの手札をすべて捨て、捨てた枚数に等しい回数、対戦相手か対戦相手のクリーチャーをランダムに1つ選び、1点のダメージを与える。(2回目以降は最初に捨てた枚数を使う)`
        : "あなたの手札をすべて捨てる。捨てたカード1枚につき、対戦相手か対戦相手のクリーチャーをランダムに1つ選び、1点のダメージを与える。";
    case "heist":
      return `強盗 ${e.n}(あなたの秘蔵庫からカードを${e.n}枚選び、タップ状態でマナゾーンに置く${e.fallback ? `。秘蔵庫が空なら、代わりに《${e.fallback.name}》(${e.fallback.cost} ${e.fallback.type}:${(e.fallback.text ?? []).join(" ")})を手札に加える` : ""})。`;
    case "selfToMana":
      return `${name}をタップ状態であなたのマナゾーンに置く。`;
    case "addiction":
      return `手札を1枚捨てる。捨てられないなら、あなたは${e.n}点のライフを失う。`;
    case "createMana":
      return `《${e.card.name}》(${e.card.cost} ${e.card.type}:${(e.card.text ?? []).join(" ")})を${amountText(e.n, notes)}枚${e.max ? `(最大${e.max}枚)` : ""}${e.charges !== undefined ? `、水量${amountText(e.charges, notes)}で` : ""}生成し、${e.tapped ? "タップ状態で" : ""}あなたのマナゾーンに置く。${e.stay ? "" : "ターン終了時に、それらを墓地に置く。"}`;
    case "sacrificeThis":
      return `${name}を生け贄に捧げる。`;
    case "deplete":
      return `${name}の水量を1減らす。0になったら、${name}を墓地に置く。`;
    case "create": {
      const c = e.card;
      const pt = c.power !== undefined ? ` ${c.power}/${c.toughness}` : "";
      if (c.pile && c.cost === "{0}") return `《${c.name}》を${a(e.n)}個生成し、場に置く。`;
      return `《${c.name}》(${c.cost} ${c.type}${pt}:${c.text.join(" ") || "能力なし"})を${a(e.n)}枚あなたの手札に加える。`;
    }
    case "shuffleGraveyard":
      return "あなたの墓地にあるカードをすべてライブラリーに加え、ライブラリーを切り直す。";
    case "manifest":
      return `顕現 ${e.maxMV}。${e.haste ? "ターン終了時まで、そのクリーチャーは速攻を得る。" : ""}`;
    case "mill":
      return e.who === "opp"
        ? `対戦相手は自分のライブラリーの一番上から${a(e.n)}枚を墓地に置く。`
        : `あなたのライブラリーの一番上から${a(e.n)}枚をあなたの墓地に置く。`;
  }
  throw new Error(`文章を作れない効果: ${JSON.stringify(e)}`);
}

const sameCond = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** すべての効果に同じ条件が付いているなら、その条件(能力全体の前に出す) */
function sharedCond(abil) {
  const effs = abil.effects ?? [];
  if (!effs.length || effs.some((e) => !e.if || e.unless)) return null;
  return effs.every((e) => sameCond(e.if, effs[0].if)) ? effs[0].if : null;
}

function bodyText(abil, name, hoisted = null) {
  const notes = [];
  const targets = abil.targets?.length
    ? abil.targets.length === 2
      ? `${targetText(abil.targets[0])}と、${targetText(abil.targets[1])}を対象とする。`
      : `${targetText(abil.targets[0])}を対象とする。`
    : "";
  const effs = abil.effects;
  const body = effs
    .map((e, i) => {
      const t = effectText(e, name, abil, notes);
      if (e.if && !hoisted) {
        // 直前に「〜でないなら」の効果があれば、この効果はその代わり
        const prev = effs[i - 1];
        const instead = prev && prev.unless && sameCond(prev.unless, e.if) ? "代わりに、" : "";
        return condPrefix(e.if) + instead + t;
      }
      return t;
    })
    .join("");
  return targets + body + notes.join("");
}

const TRIGGER_PREFIX = {
  etb: (n) => `${n}が戦場に出たとき、`,
  dies: (n) => `${n}が死亡したとき、`,
  sacrificed: (n) => `${n}が生け贄に捧げられたとき、`,
  tapped: (n) => `${n}がタップされたとき、`,
  created: (n) => `${n}が生成されたとき、`,
  attacks: (n) => `${n}が攻撃するたび、`,
  charge: () => "チャージ時 ― ",
  upkeep: () => "あなたのアップキープの開始時に、",
  endStep: () => "あなたの終了ステップの開始時に、",
  castSpell: () => "あなたがインスタントかソーサリーである呪文を唱えるたび、",
  cast: (n, f) => `あなたが${filterPhrase(f, "spell")}を唱えるたび、`,
  allyDies: () => "あなたがコントロールするクリーチャーが死亡するたび、",
  allyEnter: (n, f) => `他の${filterPhrase(f, "permanent")}があなたのコントロールで戦場に出るたび、`,
  manaEnter: () => "鼓動 ― あなたのマナゾーンにカードが置かれるたび、",
  lifeGain: () => "あなたがライフを得るたび、",
  duelWin: () => "あなたが決闘に勝つたび、",
  castSelf: (n) => `あなたが${n}を唱えたとき、`,
  sacrifice: (n, f) => `あなたが${f ? filterPhrase(f, "permanent") : "パーマネント"}を生け贄に捧げるたび、`,
  discarded: () => "陶酔 ― ",
  discard: (n, f) => `あなたが${f ? filterPhrase(f, "card") : "カード"}を捨てるたび、`,
  toGraveyard: (n) => `${n}がどこからでも墓地に置かれたとき、`,
  uscita: () => "ウシータ ― ",
  secondDraw: () => "あなたが各ターンに2枚目のカードを引くたび、",
  oppAttack: () => "対戦相手がコントロールするクリーチャーが攻撃するたび、",
  allyAttacks: (n, f) => `あなたの${filterPhrase(f, "creature")}が攻撃するたび、`,
  allyBlocks: (n, f) => `あなたの${filterPhrase(f, "creature")}がブロックするたび、`,
  blocks: (n) => `${n}がブロックするたび、`,
  oppDies: () => "対戦相手のクリーチャーが死亡するたび、",
  questDone: () => "あなたが任務を達成するたび、",
  trapUse: () => "あなたが罠を発動するたび、",
  anyEndStep: () => "ターン終了時に、",
  equippedAttacks: () => "これを装備しているクリーチャーが攻撃するたび、",
  hitPlayer: (name) => `${name}がプレイヤーに戦闘ダメージを与えるたび、`,
  oppDiscard: () => "対戦相手がカードを1枚捨てるたび、",
};

function staticText(abil, name, card) {
  const st = abil.st;
  const kws = st.kw?.length ? kwList(st.kw) : "";
  const tail = (pt) => `${pt}の修整を受け${kws ? `、${kws}を持つ。` : "る。"}`;
  let body;
  switch (st.s) {
    case "anthem": {
      const noun = filterPhrase(st.filter, "creature");
      const who = st.others ? `あなたがコントロールする他の${noun}` : `あなたがコントロールする${noun}`;
      body = st.p === 0 && st.t === 0 ? `${who}は${kws}を持つ。` : `${who}は${tail(ptText(st.p, st.t))}`;
      break;
    }
    case "self":
      if (st.p === 0 && st.t === 0) body = `${name}は${kws}を持つ。`;
      else body = `${name}は${tail(ptText(st.p, st.t))}`;
      break;
    case "scale":
      body = `${name}は、${perText(st.per)}${ptText(st.p, st.t)}の修整を受ける。`;
      break;
    case "extraCharge":
      body = `あなたは各ターンに追加で${st.n}回チャージを行ってもよい。`;
      break;
    case "pacify":
      body = "エンチャントしているクリーチャーは攻撃もブロックもできない。";
      break;
    case "auraBuff": {
      const who = card.abilities.some((x) => x.a === "equip") ? "装備しているクリーチャー" : "エンチャントしているクリーチャー";
      body = st.p === 0 && st.t === 0 ? `${who}は${kws}を持つ。` : `${who}は${tail(ptText(st.p, st.t))}`;
      break;
    }
    case "discount":
      body = `あなたが唱える${filterPhrase(st.filter, "spell")}を唱えるためのコストは{${st.n}}少なくなる。`;
      break;
    case "dragonDiscount":
      body = `あなたが行う龍生の進化コストは{${st.n}}少なくなる。`;
      break;
    case "questDouble":
      body = "あなたが任務を進めるとき、代わりに2回進める。";
      break;
    case "stellaLord":
      body = "これが出たときに出した数をXとする。これ以外のあなたの元々1/1のクリーチャーは+X/+Xの修整を受ける。";
      break;
    case "rivraForm":
      body = `天秤の姿(信仰(${st.faith}))`;
      break;
    case "drawSort":
      body = "あなたがカードを引くたび、それがクリーチャーならマナゾーンに置いてもよい。クリーチャーでないなら、それを捨てる。";
      break;
    case "manaWard":
      body = "あなたのマナゾーンのカードは、対戦相手の効果を受けない。";
      break;
    case "foxBack":
      body = "あなたが狐火をインスタントとして使うたび、その裏面がクリーチャーなら、それを1枚生成し、速攻を与えて戦場に出す。";
      break;
    case "hyakkiDiscount":
      body = `あなたが行う百鬼顕現のコストは{${st.n}}少なくなる。`;
      break;
  }
  if (abil.if) return condWhile(abil.if) + body;
  return body;
}

function costSymbolsText(cost, name) {
  const parts = [];
  if (cost.mana) parts.push(cost.mana);
  if (cost.tap) parts.push("{T}");
  if (cost.life) parts.push(`${cost.life}点のライフを支払う`);
  if (cost.sac) parts.push(`${filterPhrase(cost.sac, "creature")}を1体生け贄に捧げる`);
  if (cost.sacSelf) parts.push(`${name}を生け贄に捧げる`);
  if (cost.applause) parts.push(`${applauseName(cost.applause.cat)}を${cost.applause.n}消費する`);
  if (cost.discard) parts.push(`手札を${cost.discard}枚捨てる`);
  return parts.join(", ");
}

function abilityText(abil, card) {
  const t = abilityTextBody(abil, card);
  return abil.from === "mana" && !abil.text ? `紋章 ― ${t}` : t;
}

function abilityTextBody(abil, card) {
  const name = card.name;
  if (abil.text) return abil.text;
  switch (abil.a) {
    case "burn":
      return abil.upTo ? `烈燃 ${abil.n}` : `燃焼 ${abil.n}`;
    case "dash":
      return `疾駆 ${abil.cost}`;
    case "release":
      return `マナ解放 ${abil.cost}`;
    case "kicker":
      return `追加払い ${abil.cost}`;
    case "flashback":
      return `再演 ${abil.cost}`;
    case "cycling":
      return `循環 ${abil.cost}`;
    case "equip":
      return `装備 ${abil.cost}`;
    case "entrata":
      if (abil.cat === "呪い") return `王の目覚め ${abil.n}(ソーサリーのタイミングで、ファラオの呪いを${abil.n}消費して、秘蔵庫からこのクリーチャーを戦場に出す)`;
      return `エントラータ ${abil.n}【${abil.cat}】`;
    case "trap": {
      const when = abil.on === "oppEnter" ? "対戦相手のクリーチャーが戦場に出たとき、" : abil.on === "oppDraw" ? "対戦相手がカードを引いたとき、" : "";
      const body = abil.on === "oppEnter" ? abil.effects.map((e) => effectText(e, name, { ...abil, targets: [{ t: "creature" }] }, [])).join("").replace(/それ/g, "そのクリーチャー") : bodyText(abil, name);
      return `罠 ― ${when}${body}\n仕掛け直し ${abil.cost}(表向きのこの罠を、裏向きに戻す。次のターンから、また発動できる)`;
    }
    case "quest":
      return `任務 ${abil.n} ― 任務カウンターが${abil.n}個になったら達成する:${bodyText({ effects: abil.reward }, name)}そのあと、${name}を墓地に置く。`;
    case "curtainCall":
      return `カーテンコール ${abil.n}【${abil.cat}】(あなたの《${abil.baseName}》の上に重ねる。喝采【${abil.cat}】を${abil.n}消費して、秘蔵庫からこのクリーチャーを出す。《${abil.baseName}》は秘蔵庫に戻る)${abil.ovation ? `\n大喝采 ${abil.ovation}(このゲームで得た喝采【${abil.cat}】が累計${abil.ovation}以上なら、あなたは秘蔵庫からこのクリーチャーを、コストを{${abil.cut}}少なくして唱えてもよい)` : ""}`;
    case "pioneer":
      return abil.grand ? `大開拓進化【${COLOR_JA[abil.color]}】${abil.n}(あなたの開拓者1体の上に重ねる。3枚以上)` : `開拓進化【${COLOR_JA[abil.color]}】${abil.n}`;
    case "assemble": {
      const cond = abil.cond === "attacked" ? "このターン、装備しているクリーチャーが攻撃したなら" : "装備しているクリーチャーに装備品が2つ以上ついているなら";
      return `組み立て【${COLOR_JA[abil.color]}】 / 武装進化 ― ${cond}、そのクリーチャーと${name}を《${abil.partnerName}》に武装進化してもよい。`;
    }
    case "constellation":
      return `星座 ${abil.need} ― ソーサリーのタイミングで、あなたの元々1/1のクリーチャー1体をこれの下に重ねてよい(コストなし)。重ねたクリーチャーの、そのときのパワーとタフネスの合計が${abil.need}以上になったら、これは裏返って《${abil.back.name}》(${abil.back.power}/${abil.back.toughness}${abil.back.text?.length ? `、${abil.back.text.join(" ")}` : ""})になる`;
    case "evolve":
      return `進化 ${abil.cost}(ソーサリーのタイミングで、あなたの場の${abil.colors.map((c) => ({ W: "白", U: "青", B: "黒", R: "赤", G: "緑" })[c]).join("か")}のエンチャント${abil.higher ? "(このカードの今のコストよりマナ総量が大きいもの)" : ""}の上に重ねて、${abil.cost}で出してもよい。そうしたなら、これは速攻を持つ。下のカードは一緒に戦場を離れる)`;
    case "assassin":
      return "刺客(あなたか対戦相手が、そのターンに初めて陰謀を満たすたび、これに刺客が1つ溜まる。手札にあるあいだ、溜まった数だけコストが{1}ずつ少なくなる。戦場では溜まった数だけ+1/+0)";
    case "inheritIntrigue":
      return "これは、下に重なっているカードの「陰謀 ― ターン終了時に」の能力を持つ。";
    case "paidChoice":
      return "";
    case "faithCost":
      return `信仰(${abil.faith})${abil.n} ― コスト${abil.cost}`;
    case "freeOnIntrigue":
      return "あなたの「陰謀 ― ターン終了時に」の能力が働くとき、あなたはこのカードを手札からコストを払わずに唱えてもよい。";
    case "anyNumber":
      return `同胞(${abil.vaultName})`;
    case "analyzer":
      return `ゲーム開始時に、これがあなたのデッキか秘蔵庫にあるなら、あなたのライブラリーに《分析対象》を${abil.n}枚生成する。\n信仰(アナライザー):あなたのターンの終了時に、ライブラリーに《分析対象》がなく、手札がちょうど13枚なら、信仰が1増える。信仰が3になったら、あなたはゲームに勝利する。`;
    case "backstage":
      return "裏方(プロデュースで、指定のタイプでなくてもこのカードを捨ててよい)";
    case "idolLesson":
      return `プロデュース ― ${NEED_JA[abil.need]}を1枚捨てる(このカードのコストを払い、秘蔵庫から出して、あなたのクリーチャー1体につける)\n裏返り ― ${FLIP_JA[abil.flip]}、これが${GENRE_JA[abil.genre]}の練習生(かその練習生がなったアイドル)についているなら、これは裏返ってそのクリーチャーに重なり、そのクリーチャーは裏面のアイドルになる。`;
    case "kaiken":
      return `開顕(この呪文を唱えるためのコストが0以下まで軽減されているなら、裏面《${card.back?.name ?? "?"}》として唱えてもよい)`;
    case "hyakki":
      return `百鬼顕現 {${abil.n}}(あなたの手札にほかのカードがないなら、ソーサリーのタイミングで、マナゾーンか手札から{${abil.n}}を払ってこのクリーチャーを戦場に出す。その後、支払いでタップしたマナゾーンのカードをすべて墓地に置く。このクリーチャーは+2/-2の修整を受けて速攻を得て、次の対戦相手のターンの終了時に墓地に置かれる)${abil.then?.length ? `そうしたとき、${bodyText({ effects: abil.then, targets: abil.targets }, name)}` : ""}`;
    case "pureCost":
      return "純色払い(このカードのコストは、すべて同じ1色のマナで支払わなければならない)";
    case "gem":
      return `宝石獣(秘蔵庫に入る。強盗でマナゾーンに置かれ、マナ解放で唱える。マナゾーンや戦場を離れると秘蔵庫に戻る)`;
    case "vaultCrack":
      return `金庫破り ― あなたの秘蔵庫にカードがないなら、マナ解放のコストは{${abil.n}}少なくなる。`;
    case "buried":
      return `埋蔵 ${abil.n}(マナゾーンにあるこのカードを開拓進化で墓地に置くとき、マナ総量に+${abil.n}して数える)`;
    case "evolveOnly":
      return `${name}は武装進化でのみ戦場に出る。`;
    case "releaseSummon":
      return `リリース召喚 ${abil.n}(${(abil.from ?? [{ type: "エンチャント" }]).map((f) => (Object.keys(f).length ? filterPhrase(f, "permanent") : "パーマネント")).join("か")})`;
    case "offering":
      return `奉納 ${abil.n}${abil.sub ? `(${abil.sub})` : ""}`;
    case "vaultCast":
      if (abil.label) return abil.label;
      return "秘蔵 ―(このカードは秘蔵庫に入れる。あなたは秘蔵庫からこのカードを唱えてもよい。戦場を離れたら、秘蔵庫には戻らない)";
    case "oneShot":
      return `${name}は、一度秘蔵庫から出たら、秘蔵庫には戻らない(戦場やマナゾーンを離れると墓地などへ行く)。`;
    case "anchor":
      return `${name}が戦場に出たとき、次の対戦相手のターンの終了時まで、${name}は戦場を離れない。そのターンの終了時に、${name}と、その下に重なっているカードをすべて、持ち主のマナゾーンに置く。`;
    case "blockOnly":
      return abil.maxToughness !== undefined
        ? `${name}は、元のパワーが${abil.maxPower}以下で元のタフネスが${abil.maxToughness}以下のクリーチャーしかブロックできない(修整は数えない)。`
        : `${name}は、元のパワーが${abil.maxPower}以下のクリーチャーしかブロックできない(修整は数えない)。`;
    case "pioneerOppBase":
      return `対戦相手がコントロールするクリーチャーが${abil.minOpp}体以上いるなら、元のパワーとタフネスの合計が${abil.maxSum}以下の対戦相手のクリーチャー1体も、${name}の開拓進化の素材にできる。`;
    case "dragon": {
      const a = abil.alt ?? {};
      const altTxt = a.mill ? `ライブラリーの上から${a.mill}枚を墓地に置く` : a.discard ? `手札を${a.discard}枚捨てる` : a.life ? `ライフを${a.life}点払う` : a.sacOther ? "ほかの自分のパーマネント1つを生け贄に捧げる" : a.tapCreatures ? `タップしていない自分のパーマネントを${a.tapCreatures}つタップする` : a.manaToGrave ? `自分のマナゾーンのカードを${a.manaToGrave}枚墓地に置く` : a.underToVault ? `重ねる先の下のカードを${a.underToVault}枚秘蔵庫に戻す` : "";
      const parts = ["龍生(秘蔵庫から、マナコストを払って、贔屓を含むあなたのクリーチャーの上に重ねて出す。ソーサリーのタイミングで、何回でも)"];
      if (altTxt) parts.push(`代わりの払い方 ― ${altTxt}。`);
      if (abil.selfReduce) parts.push("この進化コストは、重ねる先の重なりの枚数と、このターンに死亡したクリーチャー1体につき{1}少なくなる。");
      if (abil.ambush) parts.push("対戦相手のクリーチャーが攻撃しているか、対戦相手の呪文や能力がスタックにあるあいだ、インスタントのタイミングで龍生してもよい。");
      return parts.join("\n");
    }
    case "stackBonus":
      return `${name}は、下に重なっているカード1枚につき+1/+1の修整を受ける。`;
    case "lesson":
      return "計略(このカードは秘蔵庫に入れる。献策で手札に加えられる。使ったあとは墓地に置かれる)";
    case "navyAlways":
      return "覇業【呉】 ― あなたのカードの「水軍」は、条件をつねに満たしているものとして扱う。";
    case "costDown": {
      if (abil.lineage) return `系譜 ―${abil.lineage.map((n) => `《${n}》`).join("")}(${abil.lineage.map((n) => `《${n}》`).join("か")}があなたの戦場か墓地にあるなら、この呪文を唱えるためのコストは{${abil.n}}少なくなる)`;
      if (abil.en) return `縁 ―${abil.en.map((n) => `《${n}》`).join("")}(あなたが${abil.en.map((n) => `《${n}》`).join("か")}をコントロールしているなら、この呪文を唱えるためのコストは{${abil.n}}少なくなる)`;
      const amount = abil.per !== undefined ? `${perText(abil.per)}{${abil.mult ?? 1}}` : `{${abil.n}}`;
      const body = `この呪文を唱えるためのコストは${amount}少なくなる。`;
      if (abil.label) return `${abil.label} ― ${body}`;
      return abil.if ? condPrefix(abil.if) + body : body;
    }
    case "voidAffinity":
      return "虚食(この呪文を唱えるためのコストは、あなたのマナゾーンにある裏向きのカード1枚につき{1}少なくなる)";
    case "affinity":
      if (abil.sympathy) return "シンパシー:元々1/1のクリーチャー(この呪文を唱えるためのコストは、あなたの元々1/1のクリーチャー1体につき{1}少なくなる。ただし1より少なくはならない)";
      return `共鳴(${filterPhrase(abil.filter, "permanent")})(この呪文を唱えるためのコストは、あなたがコントロールする${filterPhrase(abil.filter, "permanent")}1つにつき{1}少なくなる)`;
    case "free":
      return `零式(${condPlain(abil.if)}なら、この呪文をマナを支払わずに唱えてもよい)`;
    case "spell":
      // 払った色で効果が変わる(混成マナ)
      if (abil.modes?.every((m) => m.pay)) {
        const sym = (card.cost.match(/\{[WUBRG]\/[WUBRG]\}/) ?? [""])[0];
        return abil.modes.map((m) => `${sym}を${COLOR_JA[m.pay]}で支払ったなら、${bodyText(m, name)}`).join("");
      }
      if (abil.modes) return `次から1つを選ぶ。${abil.modes.map((m, i) => `${"①②③④"[i]}${bodyText(m, name)}`).join("")}`;
      return bodyText(abil, name);
    case "trigger": {
      // 染色 ―:チャージしたとき、マナゾーンが純色なら
      if (abil.dye) return "染色 ― " + bodyText(abil, name, null) + (abil.oncePerTurn ? "(この能力は1ターンに1回だけ誘発する)" : "");
      const pre = TRIGGER_PREFIX[abil.on](name, abil.filter);
      const shared = abil.if ? null : sharedCond(abil);
      const body = bodyText(abil, name, shared);
      const cond = abil.if ?? shared;
      const onceText = abil.oncePerTurn ? "(この能力は1ターンに1回だけ誘発する)" : "";
      if (!cond) return pre + body + onceText;
      // 「孤高 ―」のような見出しは前に、「〜なら、」は誘発の後に置く
      return (condLabel(cond) ? condPrefix(cond) + pre + body : pre + condPrefix(cond) + body) + onceText;
    }
    case "static":
      return staticText(abil, name, card);
    case "activated":
      // ラストワード形式:生け贄に捧げるだけの起動型能力
      if (!abil.effects.length) return `${costSymbolsText(abil.cost, name)}。(いつでも行える。「生け贄に捧げられたとき」の能力が誘発する)`;
      return `${costSymbolsText(abil.cost, name)}:${bodyText(abil, name)}`;
    case "mana":
      if (abil.sacSelf) return `${name}を生け贄に捧げる:${abil.produce[0] === "any" ? "好きな色1色のマナ1つ" : abil.produce.join("か")}を加える。`;
      if (abil.produce[0] === "any") return "{T}:好きな色1色のマナ1つを加える。";
      return `{T}:${abil.produce.join("か")}を加える。`;
    case "enchant":
      return "エンチャント(クリーチャー)";
  }
  throw new Error(`文章を作れない能力: ${JSON.stringify(abil)}`);
}

export function cardText(card) {
  const lines = [];
  let kws = [];
  const flush = () => {
    if (kws.length) lines.push(kws.join("、"));
    kws = [];
  };
  for (const abil of card.abilities) {
    // 文章を空にした能力は、ほかの能力の文章にまとめて書いてある
    if (abil.text === "") continue;
    if (abil.a === "kw") {
      kws.push(abil.kw);
      continue;
    }
    flush();
    const t = abilityText(abil, card);
    if (t) lines.push(t);
  }
  flush();
  return lines;
}

/**
 * ラストワード形式(第12弾):自分自身を生け贄に捧げる起動型能力を、
 * 「生け贄に捧げる(コストだけ)」の起動型能力と「生け贄に捧げられたとき」の誘発に分ける。
 * 生け贄に捧げられれば(ほかのカードのコストでも)効果が起きる。破壊や死亡では起きない。
 * マナを出すだけのもの(《黄金》《札束》など)はそのまま。
 */
export function toLastWord(abilities) {
  const out = [];
  for (const ab of abilities ?? []) {
    if (ab.a === "activated" && ab.cost?.sacSelf && ab.effects?.length && !ab.effects.every((e) => e.do === "addMana")) {
      out.push({ a: "activated", cost: ab.cost, effects: [], ...(ab.text !== undefined ? { text: ab.text } : {}) });
      out.push({ a: "trigger", on: "sacrificed", effects: ab.effects, ...(ab.targets ? { targets: ab.targets } : {}), ...(ab.text !== undefined ? { text: "" } : {}) });
    } else out.push(ab);
  }
  return out;
}
