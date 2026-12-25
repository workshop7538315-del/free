/**
 * CPUの思考。エンジンからの質問に、簡単な評価関数で答える。
 */
import type { Card } from "../types";
import type { Amount, Applause, Effect, TargetSpec } from "./schema";
import { cardColors, colorPips, manaValue, parseCost, COLORS, type Color } from "../lib/mana";
import {
  hyakkiOf,
  idolLessonOf,
  matchFilter,
  abilitiesOf,
  burnAbility,
  abilityOf,
  hasCrest,
  crestActive,
  manaColors,
  isAura,
  isCreatureCard,
  isPermanentCard,
  isEquipment,
  isInstantCard,
  isExtraCard,
  dragonOf,
  NINE_SONS,
  APPLAUSE_CAP,
  BLESSING_ELDORADO,
  releaseAbility,
  spellAbility,
  trapOf,
  isTrapCard,
  questOf,
  BLESSING_SLOTS,
  type Action,
  type Agent,
  type BlockAnswer,
  type Decision,
  type Game,
  type Obj,
  type PlayerId,
  type TargetRef,
} from "./engine";

const KW_VALUE: Record<string, number> = {
  飛行: 1.5,
  接死: 1.5,
  絆魂: 1,
  先制攻撃: 1,
  トランプル: 0.6,
  呪禁: 1,
  威圧: 1,
  警戒: 0.4,
  速攻: 0.4,
  到達: 0.4,
  瞬速: 0.3,
  防衛: -1.5,
  天翔: 2.5,
  大威圧: 1.6,
  吸血: 1.2,
  鉄壁: 1,
  輪廻: 0.8,
  二段攻撃: 2,
  破壊不能: 2,
  不屈: 1,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class CpuAgent implements Agent {
  constructor(private delay = 0) {}

  async decide(g: Game, p: PlayerId, d: Decision): Promise<unknown> {
    const ans = this.think(g, p, d);
    const visible =
      (d.kind === "action" && (ans as Action).type !== "pass") ||
      (d.kind === "attackers" && (ans as number[]).length > 0) ||
      d.kind === "blockers";
    if (this.delay && visible) await sleep(this.delay);
    return ans;
  }

  private think(g: Game, p: PlayerId, d: Decision): unknown {
    switch (d.kind) {
      case "action":
        return chooseAction(g, p, d.options);
      case "target":
        return chooseTarget(g, p, d);
      case "yesno":
        return chooseYesNo(g, p, d);
      case "number":
        return chooseNumber(g, p, d);
      case "chooseCards":
        return chooseCards(g, p, d);
      case "attackers":
        return chooseOneAttacker(g, p, d.options);
      case "attackTarget":
        return chooseAttackTarget(g, p, d.attacker, d.options, d.player);
      case "blockers":
        return chooseBlocks(g, p, d.attackers, d.blockers);
      case "mode":
        return chooseMode(g, p, d);
      case "chooseSum":
        return chooseSum(g, p, d);
      case "payMana":
        return d.suggested;
      case "color": {
        const me = g.players[p];
        // 混成マナの色で効果が変わる(第16a弾):ライフを13に近づける色。白黒以外は、相手を妨害する黒・赤を優先
        if (d.prompt.includes("混成マナ")) {
          if (d.options.includes("W") && d.options.includes("B")) return me.life > 13 ? "B" : me.life < 13 ? "W" : d.options[0];
          if (d.options.includes("B") && d.options.includes("R")) return g.players[g.other(p)].hand.length > 0 ? "B" : "R";
        }
        // 出せるマナがいちばん多い色で払う(ほかの色を残す)
        const count = (c: string) => me.mana.filter((o) => !o.tapped && manaColors(o).includes(c as never)).length;
        return [...d.options].sort((a, b) => count(b) - count(a))[0];
      }
    }
  }
}

// ---------------------------------------------------------------- 評価
function creatureValue(g: Game, o: Obj): number {
  let v = g.power(o) * 1.3 + g.toughness(o) * 0.9;
  for (const k of g.keywords(o)) v += KW_VALUE[k] ?? 0;
  if (abilitiesOf(o.card).some((a) => a.a === "static" && a.st.s === "anthem")) v += 2;
  if (abilitiesOf(o.card).some((a) => a.a === "activated" || a.a === "mana")) v += 1;
  return Math.max(0.5, v);
}

function cardCreatureValue(c: Card): number {
  let v = (c.power ?? 0) * 1.3 + (c.toughness ?? 0) * 0.9;
  for (const a of abilitiesOf(c)) if (a.a === "kw") v += KW_VALUE[a.kw] ?? 0;
  return v;
}

/** 手札に残しておきたい度合い */
/** 陶酔(捨てられたとき)を持つか */
function hasDiscardTrigger(c: Card): boolean {
  return abilitiesOf(c).some((a) => a.a === "trigger" && a.on === "discarded");
}

function keepValue(g: Game, p: PlayerId, c: Card): number {
  const rarity = { コモン: 0, アンコモン: 0.5, レア: 1, 神話レア: 1.5 }[c.rarity] ?? 0;
  const mv = manaValue(c.cost);
  const mana = g.players[p].mana.length;
  let v = 2 + rarity + Math.min(mv, 6) * 0.4;
  if (isCreatureCard(c)) v += cardCreatureValue(c) * 0.15;
  // すぐには唱えられないカードはマナにしやすい
  if (mv > mana + 3) v -= 1.5;
  // チャージ時能力があるならマナに置く価値が高い
  if (abilitiesOf(c).some((a) => a.a === "trigger" && a.on === "charge")) v -= 1.2;
  if (releaseAbility(c)) v -= 0.8;
  if (abilityOf(c, "flashback")) v -= 0.4;
  // 紋章を持つカードは、マナゾーンに置くと働くのでマナにしたい
  if (hasCrest(c)) v -= 1.6;
  // 装備品は自分のクリーチャーがいる・来るなら手札に残す
  if (abilityOf(c, "equip")) v += 1.2;
  // 罠は手札から仕掛けて使う
  if (isTrapCard(c)) v += 1.5;
  // 任務は早めに置きたい(人間がいれば進む)
  if (questOf(c)) v += 2;
  // 生け贄の起動型能力を持つものは、生け贄にするクリーチャーとの組み合わせで強い
  if (abilitiesOf(c).some((a) => a.a === "activated" && (a.cost.sac || a.cost.sacSelf))) v += 0.6;
  // 龍生九子のサポート(重なりを使う呪文)は、九子を使うデッキなら手札に残す
  if (g.players[p].extra.some((o) => dragonOf(o.card)) && spellAbility(c)?.effects.some((e) => e.do === "underToHand" || e.do === "rotate" || e.do === "dragonNow")) v += 2;
  // 龍生九子:土台の贔屓と、それを探すカードは手札に残す
  if ((c.name === "贔屓" || JSON.stringify(c.abilities).includes('"name":"贔屓"')) && needsBixi(g, p)) v += 3;
  return v;
}

/** 秘蔵庫に九子がいるのに、九子を重ねる土台(贔屓を含むクリーチャー)がまだない */
function needsBixi(g: Game, p: PlayerId): boolean {
  return g.players[p].extra.some((o) => dragonOf(o.card)) && g.dragonBases(p).length === 0;
}

/** まだ足りない色(手札の色マナ記号と、マナゾーンの色の差) */
/** マナゾーンがすべて同じ1色なら、その色 */
function pureColorOf(g: Game, p: PlayerId): Color | null {
  const mana = g.players[p].mana;
  if (!mana.length) return null;
  const first = manaColors(mana[0]);
  if (first.length !== 1) return null;
  return mana.every((m) => { const cs = manaColors(m); return cs.length === 1 && cs[0] === first[0]; }) ? first[0] : null;
}

function colorNeed(g: Game, p: PlayerId, except?: Obj): Record<Color | "C", number> {
  const need: Record<Color | "C", number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const o of g.players[p].hand) {
    if (o === except) continue;
    const pips = colorPips(o.card.cost);
    for (const c of COLORS) need[c] = Math.max(need[c], pips[c]);
    // {C}(欠色マナでしか払えない記号)
    need.C = Math.max(need.C, parseCost(o.card.cost).filter((s) => s.kind === "colorless").length);
  }
  for (const m of g.players[p].mana) {
    const cs = manaColors(m);
    for (const c of cs) need[c] -= 1;
    if (cs.length === 0) need.C -= 1;
  }
  return need;
}

function kills(g: Game, a: Obj, b: Obj, extraPower = 0): boolean {
  const pw = g.power(a) + extraPower;
  if (pw <= 0) return false;
  return g.hasKw(a, "接死") || pw >= g.toughness(b) - b.damage;
}

/** 決闘で先にダメージを与えられるか */
function duelFirst(g: Game, o: Obj): boolean {
  return g.hasKw(o, "先制攻撃") || g.hasKw(o, "二段攻撃");
}

function findObj(g: Game, r: TargetRef): Obj | undefined {
  return r.kind === "obj" ? g.find(r.uid) : undefined;
}

// ---------------------------------------------------------------- 行動
function chooseAction(g: Game, p: PlayerId, options: Action[]): Action {
  const pass: Action = { type: "pass" };
  if (options.length <= 1) return pass;
  const me = g.players[p];
  const myTurn = g.active === p;
  const main = (g.step === "main1" || g.step === "main2") && g.stack.length === 0 && myTurn;

  // 相手の呪文への対応
  const top = g.stack[g.stack.length - 1];
  if (top && top.controller !== p) {
    const counter = options.find((a) => a.type === "cast" && isCounter(g, a) && worthCountering(g, p, top));
    if (counter) return counter;
    // 封印の扉など、打ち消しの罠
    const trapCounter = options.find((a) => a.type === "trap" && a.mode === "flip" && trapOf(g.find(a.uid)!.card)?.effects.some((e) => e.do === "counter") && worthCountering(g, p, top));
    if (trapCounter) return trapCounter;
    // 狴犴:相手の悪事に割り込んで重ねる
    let ambush: { a: Action; s: number } | null = null;
    for (const a of options) if (a.type === "summon" && a.via === "dragon") {
      const s = scoreDragon(g, p, a.uid, a.base);
      if (s > 3 && (!ambush || s > ambush.s)) ambush = { a, s };
    }
    if (ambush) return ambush.a;
    return pass;
  }
  if (top) return pass;

  // チャージ
  const charges = options.filter((a): a is Extract<Action, { type: "charge" }> => a.type === "charge");
  // 百鬼顕現を狙う:手札を空けるため、百鬼でないカードをチャージする
  if (main && charges.length > 0) {
    const hk = [...me.mana, ...me.hand].find((o) => hyakkiOf(o.card));
    if (hk) {
      const others = me.hand.filter((o) => o !== hk);
      const n = manaValue(g.hyakkiCost(p, hk));
      const untapped = me.mana.filter((o) => !o.tapped && o.coveredBy === undefined && !o.inari && o !== hk).length;
      if (others.length === 1 && untapped + 1 >= n) {
        const c = charges.find((a) => a.uid === others[0].uid);
        if (c) return c;
      }
    }
  }
  if (main && charges.length > 0 && (me.mana.length < 7 || me.hand.length >= 4)) {
    const need = colorNeed(g, p);
    let best: { a: Action; s: number } | null = null;
    for (const a of charges) {
      const o = me.hand.find((x) => x.uid === a.uid)!;
      let s = keepValue(g, p, o.card);
      for (const c of cardColors(o.card.cost)) if (need[c] > 0) s -= 1.2;
      if (cardColors(o.card.cost).length === 0 && need.C > 0) s -= 1.2;
      if (cardColors(o.card.cost).length >= 2) s += 0.6; // タップ状態で置かれる
      // 狐火のインスタントは、稲荷の紋章で軽くなるので手札に残す(第14弾)
      if (o.card.type === "インスタント" && (o.card.subtype ?? "").split("・").includes("狐火")) s += 2.5;
      // 今すぐ唱えたいカードは残す(原色などのコスト軽減を反映した実際のコストで見る)
      const eff = manaValue(g.effectiveCost(p, o, "hand") ?? o.card.cost);
      if (eff <= me.mana.length + 1 && manaValue(o.card.cost) >= 1) s += 0.8;
      // 軽減で大きく安くなったカード(原色の巨体など)は、もうすぐ唱えられるなら残す
      if (manaValue(o.card.cost) - eff >= 3 && eff <= me.mana.length + 2) s += 2;
      // 単色デッキ:マナゾーンが純色なら、それを崩すカード(別の色・多色・欠色)はマナにしない
      // (手札に別の色を必要とするカードがあるなら、純色にこだわらない:多色デッキが色を集められなくなるため)
      const pureNow = pureColorOf(g, p);
      if (pureNow && !COLORS.some((c) => c !== pureNow && need[c] > 0)) {
        const cs = cardColors(o.card.cost);
        if (!(cs.length === 1 && cs[0] === pureNow)) s += 2.5;
      }
      if (!best || s < best.s) best = { a, s };
    }
    // 2回目以降のチャージ(追加チャージ)は、手札を使い切らないように、マナにしてよいカードだけにする
    const extra = me.chargesUsed >= 1;
    const maxMV = Math.max(0, ...me.hand.map((o) => manaValue(o.card.cost)));
    if (best && extra && !(best.s < 2.3 || (me.hand.length >= 5 && me.mana.length < maxMV))) best = null;
    if (best) return best.a;
  }

  // 唱える・起動する
  let best: { a: Action; s: number } | null = null;
  for (const a of options) {
    let s = -Infinity;
    if (a.type === "cast") s = scoreCast(g, p, a, main);
    else if (a.type === "activate") s = scoreActivate(g, p, a);
    else if (a.type === "equip") s = main && g.step === "main1" && g.find(a.uid)?.attachedTo == null ? 2.2 : -1;
    else if (a.type === "cycle") s = scoreCycle(g, p, a.uid);
    else if (a.type === "trap") s = scoreTrap(g, p, a, main);
    // 百鬼顕現:呼べるなら呼ぶ(マナ総量100の大型)
    else if (a.type === "hyakki") s = main ? scoreHyakki(g, p, a.uid) : -1;
    // 進化(第16a弾):ふつうに唱えるより軽く、速攻で出せる
    else if (a.type === "evolve") s = main ? 8.5 : -1;
    // 星座:重ねて要求値に届くなら
    else if (a.type === "constellate") s = main ? scoreConstellate(g, p, a.uid, a.mat) : -1;
    // プロデュース:担当が合う練習生(まだその担当のレッスンをつけていない)がいるなら
    else if (a.type === "produce") s = main ? scoreProduce(g, p, a.uid) : -1;
    else if (a.type === "summon")
      s =
        a.via === "entrata" ? scoreEntrata(g, p, a.uid)
        : a.via === "pioneer" ? scorePioneer(g, p, a.uid)
        : a.via === "assemble" ? scoreAssemble(g, p, a.uid)
        : a.via === "evolve" ? scoreEvolve(g, p, a.uid)
        : a.via === "curtain" ? scoreCurtain(g, p, a.uid)
        : a.via === "dragon" ? scoreDragon(g, p, a.uid, a.base)
        : scoreSummon(g, p, a.uid);
    if (s > 0 && (!best || s > best.s)) best = { a, s };
  }
  return best?.a ?? pass;
}

// ---------------------------------------------------------------- 星座(第16a弾)
function scoreConstellate(g: Game, p: PlayerId, uid: number, mat: number): number {
  const o = g.find(uid);
  const m = g.find(mat);
  const c = o && (o.card.abilities?.find((a) => a.a === "constellation") as { need: number } | undefined);
  if (!o || !m || !c) return -1;
  const v = (x: Obj) => Math.max(0, g.power(x)) + Math.max(0, g.toughness(x));
  const rest = c.need - (o.starSum ?? 0);
  if (v(m) >= rest) return 9;
  // 手持ちの元々1/1で届くなら、少しずつ重ねる(召喚酔いのものから)
  const pool = g.creatures(p).filter((x) => x !== o && x.card.power === 1 && x.card.toughness === 1 && x.card.type.includes("クリーチャー"));
  const total = pool.reduce((s, x) => s + v(x), 0);
  if (total >= rest) return m.sick ? 6 : 5;
  return -1;
}

// ---------------------------------------------------------------- プロデュース(第15弾)
/** まだ裏返っていないレッスンで、その条件のもの(担当が合うクリーチャーについている) */
function pendingFlip(g: Game, p: PlayerId, flip: string): boolean {
  const me = g.players[p];
  return me.battlefield.some((e) => {
    const l = idolLessonOf(e.card);
    if (!l || l.flip !== flip || e.attachedTo === null || e.attachedTo === undefined) return false;
    const c = g.find(e.attachedTo);
    return !!c && c.genre === l.genre;
  });
}

function scoreProduce(g: Game, p: PlayerId, uid: number): number {
  const me = g.players[p];
  const o = g.find(uid);
  const l = o && idolLessonOf(o.card);
  if (!o || !l) return -1;
  const wearing = (c: Obj) => me.battlefield.some((e) => e.attachedTo === c.uid && idolLessonOf(e.card));
  const fit = g.creatures(p).filter((c) => c.genre === l.genre && !wearing(c));
  if (!fit.length) return -1;
  // 基本のレッスン(裏面がファセット・シャイン)を先に。アイドルになった練習生に2枚目
  const basic = o.card.back?.song === "ファセット・シャイン";
  const hasIdol = fit.some((c) => c.isIdol);
  return basic && !hasIdol ? 8 : !basic && hasIdol ? 7.5 : 5;
}

// ---------------------------------------------------------------- 百鬼顕現(第14弾)
/** 金剛羅刹(百鬼夜行を与える)は、マナゾーンの百鬼を支払いで墓地に落として、まとめて呼び戻せる */
function scoreHyakki(g: Game, p: PlayerId, uid: number): number {
  const me = g.players[p];
  const o = g.find(uid);
  if (!o) return -1;
  const yakou = (x: Obj) => !!hyakkiOf(x.card)?.then?.some((e) => e.do === "awakenYakou");
  const onField = (x: Obj) => me.battlefield.some((b) => b.card.name === x.card.name);
  const fodder = me.mana.filter((m) => m !== o && hyakkiOf(m.card) && !yakou(m) && !onField(m)).length;
  if (yakou(o)) return 9 + fodder * 2;
  // 金剛羅刹を呼べるなら、ほかの百鬼はマナに残しておく(羅刹の支払いで墓地に落とす)
  if (me.mana.concat(me.hand).some((x) => x !== o && yakou(x) && !onField(x) && g.canHyakki(p, x))) return -1;
  return onField(o) ? 1 : 9;
}

// ---------------------------------------------------------------- 罠(第13弾)
/** 罠の効果の価値(実際に選べる対象で見る) */
function trapValue(g: Game, p: PlayerId, o: Obj): number {
  const tr = trapOf(o.card);
  if (!tr) return 0;
  const spec = tr.targets?.[0];
  const opts = spec ? g.targetOptions(spec, p).map((r) => findObj(g, r)).filter((x): x is Obj => !!x && x.controller !== p && isCreatureCard(x.card)) : [];
  const best = Math.max(0, ...opts.map((x) => creatureValue(g, x)));
  const inCombat = !!g.combat && (g.step === "block" || g.step === "attack");
  let v = 0;
  for (const e of tr.effects) {
    switch (e.do) {
      case "destroy":
        v += best >= 2 ? best + 1 : 0;
        break;
      case "tuck":
        v += best >= 3 ? best * 0.9 : 0;
        break;
      case "damage": {
        const dmg = typeof e.n === "number" ? e.n : 3;
        v += Math.max(0, ...opts.filter((x) => g.toughness(x) - x.damage <= dmg && !g.hasKw(x, "破壊不能")).map((x) => creatureValue(g, x) + 0.5));
        break;
      }
      case "tap": {
        // 相手の終了ステップに止めれば、次の相手のターンに動けない。自分のメイン1ならブロッカーを止める
        const oppEnd = g.step === "end" && g.active !== p;
        const myMain1 = g.step === "main1" && g.active === p && g.creatures(p).some((x) => g.canAttack(x));
        v += oppEnd || myMain1 ? best * 0.6 : 0;
        break;
      }
      case "counter":
        v += 0;
        break;
      default:
        v += effectValue(g, p, e, tr.targets ?? [], inCombat);
    }
  }
  return v;
}

function scoreTrap(g: Game, p: PlayerId, a: Extract<Action, { type: "trap" }>, main: boolean): number {
  const o = g.find(a.uid);
  const tr = o && trapOf(o.card);
  if (!o || !tr) return -1;
  if (a.mode === "set") {
    // 仕掛けておけば次のターンから使える。クリーチャーより少し後に
    if (!main) return -1;
    return 2.6 + manaValue(o.card.cost) * 0.15;
  }
  const myTurn = g.active === p;
  if (a.mode === "reset") {
    // 表向きの罠を仕掛け直す:マナが余る相手の終了ステップか、自分のメイン2に
    const lateMain = g.step === "main2" && myTurn && g.stack.length === 0;
    const oppEnd = g.step === "end" && !myTurn;
    return oppEnd || lateMain ? 2.2 + manaValue(o.card.cost) * 0.3 : -1;
  }
  if (tr.effects.some((e) => e.do === "counter")) return -1;
  const oppEnd = g.step === "end" && !myTurn;
  const defending = !myTurn && !!g.combat && (g.step === "attack" || g.step === "block");
  const v = trapValue(g, p, o);
  // 対象を取らない罠(トークン・全体弱化)は、守るときか相手の終了ステップに
  const noTarget = !tr.targets?.length;
  if (noTarget && !(defending || oppEnd)) return -1;
  return v >= 2.5 ? v + 1 : -1;
}

function scoreCycle(g: Game, p: PlayerId, uid: number): number {
  const o = g.find(uid);
  if (!o) return -1;
  const me = g.players[p];
  const late = (g.step === "main2" && g.active === p) || (g.step === "end" && g.active !== p);
  if (!late) return -1;
  const tooBig = manaValue(o.card.cost) > me.mana.length + 2;
  return tooBig || me.hand.length >= 5 ? 0.9 : -1;
}

function isCounter(g: Game, a: Action): boolean {
  if (a.type !== "cast") return false;
  const o = g.find(a.uid);
  return !!o && !!spellAbility(o.card)?.effects.some((e) => e.do === "counter");
}

function worthCountering(g: Game, p: PlayerId, item: Game["stack"][number]): boolean {
  if (item.kind !== "spell") return false;
  const mv = manaValue(item.obj.card.cost) + item.x;
  if (mv >= 4) return true;
  if (mv >= 2 && isCreatureCard(item.obj.card)) return true;
  // 自分のクリーチャーを狙う除去
  return item.targets.some((t) => {
    const o = findObj(g, t);
    return !!o && o.controller === p && creatureValue(g, o) >= 3;
  });
}

function scoreCast(g: Game, p: PlayerId, a: Extract<Action, { type: "cast" }>, main: boolean): number {
  const o = g.find(a.uid);
  if (!o) return -1;
  const c = o.card;
  const opp = g.other(p);
  const inCombat = !!g.combat && g.step === "block";
  const oppEnd = g.step === "end" && g.active !== p;
  if (isCreatureCard(c)) {
    if (!main && !(oppEnd || (g.step === "attack" && g.active !== p))) return -1;
    let v = 3 + cardCreatureValue(c) * 0.6 + manaValue(c.cost) * 0.3;
    if (abilitiesOf(c).some((x) => x.a === "trigger" && x.on === "etb")) v += 1.5;
    // 喰災の咎人 ネル:効果を持たないクリーチャーが5枚そろう見込みがなければ、手札が少ないときだけ
    if (abilitiesOf(c).some((x) => x.a === "trigger" && x.on === "etb" && x.effects.some((e) => e.do === "nellEtb"))) {
      const me = g.players[p];
      const vanilla = (x: Obj) => isCreatureCard(x.card) && abilitiesOf(x.card).length === 0;
      const handV = me.hand.filter(vanilla).length;
      const expect = handV + (me.library.length ? (5 * me.library.filter(vanilla).length) / me.library.length : 0);
      if (expect < 4.6 && me.hand.length > 2) return -1;
      v += expect >= 5 ? 4 : 0;
    }
    // 効果を持たないクリーチャーは、手札に喰災の咎人 ネルがあるなら、ネルの公開のために取っておく
    if (abilitiesOf(c).length === 0) {
      const me = g.players[p];
      const nell = me.hand.some((x) => abilitiesOf(x.card).some((a) => a.a === "trigger" && a.on === "etb" && a.effects.some((e) => e.do === "nellEtb")));
      const held = me.hand.filter((x) => isCreatureCard(x.card) && abilitiesOf(x.card).length === 0).length;
      if (nell && held <= 6 && !me.blessings.includes("虚無の歓待")) return -1;
    }
    // オルドレニア刑務所 所長 セラフィナ:追放できるパーマネントがあるときに出す
    if (abilitiesOf(c).some((x) => x.a === "trigger" && x.on === "etb" && x.effects.some((e) => e.do === "serafinaEtb"))) {
      const best = Math.max(0, ...g.players[opp].battlefield.map((x) => (isCreatureCard(x.card) ? creatureValue(g, x) : 1.5)));
      v += best;
    }
    // 白の咎人 モルガナ:対戦相手の手札が多いほど強い
    if (abilitiesOf(c).some((x) => x.a === "oppHandX")) v += g.players[opp].hand.length * 0.8;
    // 「出たとき、任務を進める」は、任務を先に置いてから
    const advancesOnly = abilitiesOf(c).some((x) => x.a === "trigger" && x.on === "etb" && x.effects.every((e) => e.do === "advance"));
    if (advancesOnly && !g.players[p].battlefield.some((x) => questOf(x.card))) v -= 1.2;
    // 呪いの値で強くなる(呪われたファラオ):呪いが溜まってから出す
    if (abilitiesOf(c).some((x) => x.a === "trigger" && x.on === "etb" && x.effects.some((e) => e.do === "curseSplit"))) {
      const curse = g.players[p].applause["呪い"] ?? 0;
      if (curse < 3 && g.players[p].mana.length < 7) return -1;
      v += curse * 0.5;
    }
    // 呪いを消費して加護を得る(不死のファラオ):消費できるまで待つ
    const consume = abilitiesOf(c).flatMap((x) => (x.a === "trigger" && x.on === "etb" ? x.effects : [])).find((e) => e.do === "consume");
    if (consume && consume.do === "consume") {
      const have = g.players[p].applause[consume.cat] ?? 0;
      if (have < consume.n && g.players[p].mana.length < 8) return -1;
      if (have >= consume.n) v += 4;
    }
    return v;
  }
  if (isAura(c)) {
    if (!main) return -1;
    if (auraIsHarmful(c)) {
      const best = Math.max(0, ...g.creatures(opp).filter((x) => g.canAttack(x) || !x.tapped).map((x) => creatureValue(g, x)));
      return best >= 3 ? best : -1;
    }
    return g.creatures(p).length ? 2.5 + manaValue(c.cost) * 0.3 : -1;
  }
  // 任務は早く置くほど進む
  if (questOf(c)) return main ? 4.2 - manaValue(c.cost) * 0.2 : -1;
  if (c.type === "エンチャント" || c.type === "アーティファクト") return main ? 2 + manaValue(c.cost) * 0.4 : -1;
  const sp = spellAbility(c);
  if (!sp) return -1;
  // インスタントは相手の終了ステップや戦闘中に使う方がよいものもある
  const evalMode = (effects: Effect[], targets: TargetSpec[]) => {
    let v = 0;
    for (const e of effects) v += effectValue(g, p, e, targets, inCombat);
    if (isInstantCard(c) && main && effects.some((e) => e.do === "counter")) return -1;
    if (effects.some((e) => (e.do === "pump" && (e.p as number) > 0) || (e.do === "pumpAll" && e.who !== "opp")) && !inCombat && !isCombatStart(g, p)) {
      // 戦闘外の強化は無駄が多い
      v -= 3;
    }
    return v;
  };
  if (isInstantCard(c) && !main && !oppEnd && !inCombat) return -1;
  // モード呪文は、いま選べるモードのうち一番よいもので評価する
  let v = sp.modes
    ? Math.max(-1, ...sp.modes.filter((m) => (m.targets ?? []).every((t) => g.targetOptions(t, p).length > 0)).map((m) => evalMode(m.effects, m.targets ?? [])))
    : evalMode(sp.effects, sp.targets ?? []);
  const b = burnAbility(c);
  if (b) v += 0.3;
  // 唱えると喝采【狂気】が溜まる
  if (v > 0 && applauseRoom(g, p, "狂気")) v += 0.6;
  return v > 0.8 ? v : -1;
}

/** 相手につけるオーラか(攻撃不能や、マイナス修整) */
function auraIsHarmful(c: Card): boolean {
  return abilitiesOf(c).some((a) => a.a === "static" && (a.st.s === "pacify" || (a.st.s === "auraBuff" && a.st.p + a.st.t < 0)));
}

function isCombatStart(g: Game, p: PlayerId) {
  return g.step === "main1" && g.active === p && g.creatures(p).filter((o) => g.canAttack(o)).length >= 2;
}

/** 効果の価値の目安 */
function effectValue(g: Game, p: PlayerId, e: Effect, targets: TargetSpec[], inCombat: boolean): number {
  const opp = g.other(p);
  const me = g.players[p];
  const them = g.players[opp];
  const oppCreatures = g.creatures(opp);
  const myCreatures = g.creatures(p);
  const n = (x: unknown, fallback = 1) =>
    typeof x === "number" ? x : x === "X" ? g.maxX(p, "{X}") : typeof x === "object" && x
        ? (x as { count: string }).count === "burned"
          ? Math.max(1, Math.min(5, me.mana.length - 3))
          : g.count(x as Amount, p)
        : fallback;
  const bestKillable = (dmg: number) =>
    Math.max(0, ...oppCreatures.filter((o) => !g.hasKw(o, "呪禁") && g.toughness(o) - o.damage <= dmg).map((o) => creatureValue(g, o)));
  const bestOpp = Math.max(0, ...oppCreatures.filter((o) => !g.hasKw(o, "呪禁")).map((o) => creatureValue(g, o)));
  switch (e.do) {
    case "damage": {
      if (e.to === "opp") return them.life <= n(e.n) ? 50 : n(e.n) * 0.8;
      const dmg = n(e.n, 3);
      const spec = targets[e.tg ?? 0];
      if (spec?.t === "player") return them.life <= dmg ? 50 : dmg * 0.8;
      if (spec?.t === "any" && them.life <= dmg) return 50;
      const k = bestKillable(dmg);
      if (k > 0) return k + 0.5;
      return spec?.t === "any" ? dmg * 0.5 : 0;
    }
    case "damageAll": {
      const dmg = n(e.n, 2);
      const theirs = oppCreatures.filter((o) => g.toughness(o) <= dmg).reduce((s, o) => s + creatureValue(g, o), 0);
      const mine = e.who === "opp" ? 0 : myCreatures.filter((o) => g.toughness(o) <= dmg).reduce((s, o) => s + creatureValue(g, o), 0);
      return theirs - mine - 1;
    }
    case "destroy":
    case "exile": {
      const spec = targets[e.tg] as TargetSpec;
      if (spec.t === "permanent") return them.battlefield.some((o) => spec.types.some((t) => o.card.type.includes(t))) ? 3 : 0;
      return bestOpp >= 2.5 ? bestOpp + 1 : 0;
    }
    case "destroyAll": {
      const hit = (o: Obj) => (e.maxPower === undefined || g.power(o) <= e.maxPower) && (!e.untapped || !o.tapped) && matchFilter(o.card, e.filter, g.colorsOf(o)) && !g.hasKw(o, "破壊不能");
      const theirs = oppCreatures.filter(hit).reduce((s, o) => s + creatureValue(g, o), 0);
      const mine = e.who === "opp" ? 0 : myCreatures.filter(hit).reduce((s, o) => s + creatureValue(g, o), 0);
      return theirs - mine - (e.who === "opp" ? 1 : 4);
    }
    case "bounce":
    case "tuck":
      // レッスン(打ち消すか手札に戻す)を裏返せるなら、それだけで価値がある
      if (e.do === "bounce" && bestOpp > 0 && pendingFlip(g, p, "counterBounce")) return Math.max(5, bestOpp * 0.6);
      return bestOpp >= 4 ? bestOpp * 0.6 : 0;
    case "bounceAll": {
      const theirs = oppCreatures.reduce((s, o) => s + creatureValue(g, o), 0);
      const mine = e.who === "opp" ? 0 : myCreatures.reduce((s, o) => s + creatureValue(g, o), 0);
      return (theirs - mine) * 0.6 - 2;
    }
    case "tap":
      return inCombat ? 0 : bestOpp >= 4 && g.active === p ? 1.2 : 0.3;
    case "tapAll":
      return g.active === p && g.step === "main1" ? oppCreatures.length * 0.8 : 0;
    case "pump": {
      if (e.self) return 0.5;
      const pp = n(e.p, 0);
      const tt = n(e.t, 0);
      if (pp < 0 || tt < 0) return bestKillable(-tt);
      return inCombat ? 2 : 1;
    }
    case "pumpAll":
      if (e.who === "opp") {
        // 相手のクリーチャーだけを弱める:倒せる分と、戦闘中なら弱める分
        const dead = oppCreatures.filter((o) => g.toughness(o) - o.damage <= -e.t).reduce((s, o) => s + creatureValue(g, o), 0);
        return dead + (inCombat ? oppCreatures.length * 0.5 : 0) - 1;
      }
      if (e.who === "all") {
        const theirs = oppCreatures.filter((o) => g.toughness(o) <= -e.t).reduce((s, o) => s + creatureValue(g, o), 0);
        const mine = myCreatures.filter((o) => g.toughness(o) <= -e.t).reduce((s, o) => s + creatureValue(g, o), 0);
        return theirs - mine - 1;
      }
      return myCreatures.length * 0.8;
    case "counters":
      return myCreatures.length || e.self ? n(e.n) * 1.2 : 0;
    case "countersAll":
      return myCreatures.length * e.n * 1.1;
    case "draw":
      return n(e.n, 1) * 1.6;
    case "discard":
      return e.who === "opp" ? (them.hand.length ? 1.5 : 0) : -0.8 * e.n;
    case "gainLife":
      return n(e.n, 1) * (me.life < 8 ? 0.6 : 0.2);
    case "loseLife":
      if (e.who === "opp") return them.life <= n(e.n, 1) ? 50 : n(e.n, 1) * 0.6;
      return me.life <= n(e.n, 1) + 2 ? -50 : -0.3 * n(e.n, 1);
    case "token": {
      const pw = n(e.p, 1);
      const t = n(e.t, 1);
      return n(e.n, 1) * (pw * 1.2 + t * 0.8 + (e.kw?.length ?? 0) * 0.8);
    }
    case "counter":
      return 3;
    case "returnCard": {
      const cards = me.graveyard.filter((o) => isCreatureCard(o.card));
      if (e.to === "mana") return me.graveyard.length ? 1.2 : 0;
      return cards.length ? Math.max(...cards.map((o) => cardCreatureValue(o.card))) * (e.to === "battlefield" ? 1 : 0.6) : 0;
    }
    case "rampTop":
      return me.mana.length < 8 ? 1.8 * e.n : 0.3;
    case "extraCharge":
      return me.hand.length > 1 && me.mana.length < 7 ? 1 : 0.1;
    case "reclaim":
      return 0.8;
    case "erode":
      return Math.min(e.n, them.mana.length) * 1.6;
    case "sacrifice": {
      const vs = oppCreatures.map((o) => creatureValue(g, o)).sort((a, b) => a - b).slice(0, e.n ?? 1);
      return vs.length ? vs.reduce((a, b) => a + b, 0) + vs.length : 0;
    }
    case "fight":
    case "bite": {
      let best = 0;
      // 相手のクリーチャー同士(離間の計・駆虎呑狼の計など)
      const bothOpp = (targets[0] as { who?: string } | undefined)?.who === "opp";
      const attackers = bothOpp ? oppCreatures : myCreatures;
      for (const mine of attackers)
        for (const t of oppCreatures) {
          if (g.hasKw(t, "呪禁") || t === mine) continue;
          const kill = kills(g, mine, t);
          const die = e.do === "fight" && kills(g, t, mine);
          if (bothOpp) {
            if (kill || die) best = Math.max(best, (kill ? creatureValue(g, t) : 0) + (die ? creatureValue(g, mine) : 0));
          } else if (kill) best = Math.max(best, creatureValue(g, t) - (die ? creatureValue(g, mine) : 0));
        }
      return best;
    }
    case "duel": {
      const winValue = (e.win ?? []).reduce((sum, w) => sum + Math.max(0, effectValue(g, p, w, targets, inCombat)), 0);
      if (e.self) return oppCreatures.filter((t) => !g.hasKw(t, "呪禁")).length ? 1.2 + winValue * 0.5 : 0;
      let best = 0;
      for (const mine of myCreatures)
        for (const t of oppCreatures) {
          if (g.hasKw(t, "呪禁")) continue;
          if (!kills(g, mine, t)) continue;
          const die = kills(g, t, mine) && !(duelFirst(g, mine) && !duelFirst(g, t));
          best = Math.max(best, creatureValue(g, t) - (die ? creatureValue(g, mine) : 0) + (die ? 0 : winValue));
        }
      return best;
    }
    case "lookTop":
      return 0.3;
    case "untap":
      return e.all ? myCreatures.filter((o) => o.tapped).length * 0.6 : 0.4;
    case "tutor":
      // 贔屓を探す:九子を重ねる土台がなければ最優先
      if (e.filter.name === "贔屓" && needsBixi(g, p)) return 4.5;
      return e.to === "battlefield" ? 3 : e.to === "hand" ? 2 : 1.5;
    case "manifest": {
      const cands = me.mana.filter((o) => isCreatureCard(o.card) && manaValue(o.card.cost) <= e.maxMV);
      return cands.length ? Math.max(...cands.map((o) => cardCreatureValue(o.card))) * 0.8 + (e.haste ? 1 : 0) : 0;
    }
    case "plunder":
      return Math.min(e.n, them.mana.length) * 2.2;
    case "applause":
      return e.n * 0.6;
    case "perApplause": {
      const rounds = Math.floor((me.applauseTotal[e.cat] ?? 0) / e.div);
      return rounds * e.effects.reduce((s, x) => s + effectValue(g, p, x, targets, inCombat), 0);
    }
    case "handBlast": {
      // 手札の枚数ぶんのランダムなダメージ。とどめを刺せるなら最優先、手札が少ないなら損が小さい
      const n = me.hand.length * (e.per ? Math.floor((me.applauseTotal[e.per.cat] ?? 0) / e.per.div) : 1);
      if (n === 0) return -1;
      if (them.life <= n && g.creatures(g.other(p)).length === 0) return 50;
      return n * 1.2 - n * 0.9 + (them.life <= n * 2 ? 3 : 0) - (n <= 1 ? 1 : 0);
    }
    case "learn":
      return me.extra.some((o) => abilitiesOf(o.card).some((a) => a.a === "lesson")) ? 2.5 : 0.5;
    case "callForest":
      // マナが大きく増え、巨体が出ることもある
      return e.n * 1.2 + 3;
    case "stomp": {
      const mine = g.creatures(p);
      if (!mine.length) return -1;
      const pw = Math.max(...mine.map((o) => g.power(o)));
      return g.creatures(g.other(p)).filter((o) => g.toughness(o) - o.damage <= pw).reduce((v, o) => v + creatureValue(g, o), 0) - 1;
    }
    case "heist":
      return me.extra.length ? Math.min(e.n, me.extra.length) * 1.4 : 0.8;
    case "selfToMana":
      return 1;
    case "addiction":
      return me.hand.some((x) => hasDiscardTrigger(x.card)) ? 0.5 : -1.5;
    case "create":
      if (e.card.name === "黄金" && pendingFlip(g, p, "gold")) return 5;
      // 生成したカードの価値(軽い呪文やトークンを想定)
      return e.n * (0.9 + Math.min(manaValue(e.card.cost), 4) * 0.25);
    case "ingest":
      // 自分のマナが増える(相手の山札も減る)
      return Math.min(e.n, them.library.length) * (me.mana.length < 9 ? 1.4 : 0.5) + (them.library.length <= e.n ? 15 : 0);
    case "veilOpp": {
      const cands = them.mana.filter((o) => !o.faceDown && (!e.crest || crestActive(o)) && (manaColors(o).length > 0 || crestActive(o)));
      return (e.all ? cands.length : Math.min(e.n, cands.length)) * 0.8;
    }
    case "shuffleGraveyard":
      return 0;
    case "veil": {
      // 虚無のカード(欠色が多いと強くなる)があるときだけ得
      const voidCards = [...me.hand, ...me.battlefield].filter((o) => o.card.tags?.includes("虚無")).length;
      const colored = me.mana.filter((o) => manaColors(o).length > 0).length;
      // 相手のマナの色や紋章を消せる分も得
      const theirs = them.mana.filter((o) => manaColors(o).length > 0 || crestActive(o)).length;
      return (voidCards ? Math.min(e.n, colored) * 0.6 : 0) + Math.min(e.n, theirs) * 0.8;
    }
    case "mill":
      return e.who === "opp" ? n(e.n, 1) * (them.library.length <= n(e.n, 1) ? 20 : 0.35) : n(e.n, 1) * 0.2;
    case "createMana": {
      // 残るマナ(流れる水など)は、増えるマナの分だけ価値がある
      if (e.stay) return n(e.n) * 1.2;
      if (!(g.step === "main1" || g.step === "main2") || g.active !== p) return 0;
      const untapped = me.mana.filter((o) => !o.tapped).length - 1;
      const enables = me.hand.some((o) => {
        const mv = manaValue(o.card.cost);
        return !spellAbility(o.card)?.effects.some((x) => x.do === "addMana" || x.do === "createMana") && mv > untapped && mv <= untapped + n(e.n);
      });
      return enables ? 2.5 : 0;
    }
    case "sacrificeThis":
    case "deplete":
      return 0;
    case "addMana": {
      // 加えたマナで、今は唱えられない重いカードが唱えられるようになるなら使う
      if (!(g.step === "main1" || g.step === "main2") || g.active !== p) return 0;
      const untapped = me.mana.filter((o) => !o.tapped).length - 1;
      const extra = (e.mana.match(/\{/g) ?? []).length;
      const enables = me.hand.some((o) => {
        const mv = manaValue(o.card.cost);
        return !spellAbility(o.card)?.effects.some((x) => x.do === "addMana") && mv > untapped && mv <= untapped + extra;
      });
      return enables ? 2.5 : 0;
    }
    case "muster":
      return e.star === "天罡星" ? 5 : 3;
    case "dig":
      return 2;
    case "volley":
      return oppCreatures.length ? 2.5 : 1;
    case "shrink":
      return bestKillable(3);
    case "fightSelf":
      return bestKillable(3) * 0.8;
    case "shatter":
      return them.battlefield.some((o) => !isCreatureCard(o.card)) ? 3 : 0;
    case "washGrave":
      return them.graveyard.length * 0.1;
    case "tuckUpTo":
      return bestOpp * 0.6;
    case "rotate":
      return g.dragonBases(p).some((o) => (o.under ?? []).some((u) => dragonOf(u.card))) ? 3 : 0;
    case "underToHand":
      // 下のカードのコピーが1枚増える
      return g.creatures(p).some((o) => (o.under ?? []).some((u) => dragonOf(u.card))) ? 3 : 0;
    case "blessing": {
      const used = me.blessings.length + Object.keys(me.applause).length;
      return me.blessings.includes(e.id) || used >= BLESSING_SLOTS ? 0 : 4;
    }
    case "advance":
      return me.battlefield.some((o) => questOf(o.card)) ? 1.2 * (e.n ?? 1) : 0;
    case "seek":
      return 1.6;
    case "regrow":
      return Math.min(e.n, me.graveyard.filter((o) => matchFilter(o.card, e.filter)).length) * 1.8;
    case "selfToHand":
      return 1;
    case "reanimateAll":
      return me.graveyard.filter((o) => isCreatureCard(o.card) && matchFilter(o.card, e.filter)).reduce((s, o) => s + cardCreatureValue(o.card) * 0.5, 0);
    case "applauseGain":
      return me.applauseGains.includes(e.id) ? 0 : 4;
    case "consume":
      return (me.applause[e.cat] ?? 0) >= e.n ? e.then.reduce((s, x) => s + effectValue(g, p, x, targets, inCombat), 0) : 0;
    case "curseSplit":
      return (me.applause["呪い"] ?? 0) * 1.3;
    case "setFromGrave":
      return Math.min(e.n, me.graveyard.filter((o) => isTrapCard(o.card)).length) * 2;
    // 第15弾
    case "audition": {
      // 練習生は担当ごとに1体まで。出せないならドロー
      const have = new Set(g.creatures(p).filter((o) => o.genre && !o.isIdol).map((o) => o.genre));
      const room = Math.min(e.n, 3 - have.size);
      return room * (me.extra.some((o) => idolLessonOf(o.card)) ? 2.2 : 1.2) + (e.n - room) * 1;
    }
    case "lessonDuel":
      return 1;
    // 第14弾
    case "genLib":
      return n(e.n) * 0.9;
    case "foxInari":
      return 2.2;
    case "foxWipe": {
      const kinds = ["クリーチャー", "アーティファクト", "エンチャント"];
      return Math.max(...kinds.map((k) => them.battlefield.filter((o) => o.card.type.includes(k)).reduce((s, o) => s + (isCreatureCard(o.card) ? creatureValue(g, o) : 2), 0)));
    }
    case "minamoBlessing":
      return 3;
    case "handToMana":
      return me.hand.length ? 0.8 : 1;
    case "handAllToMana":
      return me.hand.length * 0.7;
    case "topIfSub":
      return 0.6;
    case "awakenYakou":
      return 2;
    case "rasetsuTurn":
      return me.rasetsuUsed ? 0 : 3;
    case "selfToMana":
      return 1;
    case "dragonNow": {
      const can = me.extra.some((o) => dragonOf(o.card) && g.dragonBases(p).some((b) => g.canDragon(p, o, b)));
      return can ? 3.5 : 0;
    }
    // ---------------------------------------------------------- 第16b弾
    case "hospitality": {
      const vs = me.hand.filter((o) => isCreatureCard(o.card) && abilitiesOf(o.card).length === 0).length;
      return 1.2 + Math.min(vs, (e.n as number) + 1) * 0.8;
    }
    case "pickSpells":
      return 1.6;
    case "peekDiscard":
      return them.hand.length ? 1.6 + Math.min(2, them.hand.length) * 0.2 : 0;
    case "galvasCrush": {
      const parts = me.battlefield.filter((o) => abilitiesOf(o.card).some((a) => a.a === "galvasPart"));
      const foes = them.battlefield.filter((o) => !g.hasKw(o, "破壊不能")).map((o) => (isCreatureCard(o.card) ? creatureValue(g, o) : o.token ? 0.4 : 1.5)).sort((a, b) => b - a);
      const k = Math.min(parts.length, foes.length);
      if (!k) return 0;
      const gain = foes.slice(0, k).reduce((s, x) => s + x, 0);
      const loss = parts.map((o) => creatureValue(g, o)).sort((a, b) => a - b).slice(0, k).reduce((s, x) => s + x, 0);
      // 部位は本体の下に重なって完成に近づくので、失う価値は小さめに見る
      return gain - loss * 0.4 + k * 0.3;
    }
    // ---------------------------------------------------------- 第17弾
    case "lotus": {
      // 手札のドラゴンを出して格闘させる(出たときの効果は残る)
      const dragons = me.hand.filter((o) => isCreatureCard(o.card) && (o.card.subtype ?? "").split("・").includes("ドラゴン"));
      if (!dragons.length) return 0;
      const best = Math.max(...dragons.map((o) => o.card.power ?? 0));
      return 2.5 + bestKillable(best) + (dragons.some((o) => abilitiesOf(o.card).some((a) => a.a === "trigger" && (a.on === "etb" || a.on === "dies"))) ? 2 : 0);
    }
    case "singDance": {
      const ones = myCreatures.filter((o) => o.card.power === 1).length;
      const prowess = myCreatures.filter((o) => g.hasKw(o, "果敢")).length;
      return (1 + ones) * 0.7 + prowess * (1 + ones) * 0.4;
    }
    case "engrossed":
      return 2.2;
    case "mitama": {
      const spirit = me.graveyard.some((o) => isCreatureCard(o.card) && (o.card.subtype ?? "").split("・").includes("スピリット"));
      const perm = me.graveyard.some((o) => isPermanentCard(o.card));
      return 1 + (perm ? 1.2 : 0) + (spirit ? 3 : 0);
    }
    case "alarm": {
      const total = (o: Obj) => o.counters + (o.stun ?? 0) + (o.bells ?? 0) + (o.timeCounters ?? 0);
      const best = Math.max(0, ...myCreatures.filter((o) => !o.sick && g.active === p && g.step === "main1").map((o) => Math.min(10, total(o)) + (o.tapped && (o.stun ?? 0) > 0 ? g.power(o) : 0)));
      return best >= 3 ? best : 0;
    }
    case "flosFight": {
      const pw = Math.max(0, ...myCreatures.filter((o) => abilitiesOf(o.card).some((a) => a.a === "flos")).map((o) => g.power(o)));
      return bestKillable(pw);
    }
    // ---------------------------------------------------------- 第17弾の追加
    case "devilMill": {
      const total = me.graveyard.length + them.graveyard.length;
      const myLib = me.library.filter((o) => !g.isAbyss(o)).length;
      // 呑淵竜を早く呼び出す/相手の山札を尽きさせる。自分の山札が尽きるのは避ける
      if (me.library.some((o) => g.isAbyss(o))) return total >= 4 ? 6 : 1;
      if (them.library.length <= total) return 8;
      return myLib - total < 8 ? -5 : 0.5;
    }
    case "mirrorBeauty":
      return me.graveyard.length + them.graveyard.length >= 0 ? 2.4 : 1;
    case "rebelFire": {
      const x = Math.max(0, g.maxX(p, "{X}{R}{R}"));
      return rebelValue(g, p, x);
    }
    case "chainLook":
      return 2.2;
    case "endBegin":
      return me.library.some((o) => o.card.name === "終焉龍 フィーニス ムンディ") ? 6 + me.mana.length * 0.3 : 0;
    case "blackSun":
      return myCreatures.some((o) => abilitiesOf(o.card).some((a) => a.a === "abyssNoLose")) ? 100 : 0;
    case "selfPowerDmg": {
      const src = myCreatures.find((o) => abilitiesOf(o.card).some((a) => a.a === "wardDamage"));
      return bestKillable(src ? g.power(src) : 6);
    }
    case "eggHatch": {
      const egg = me.battlefield.find((o) => abilitiesOf(o.card).some((a) => a.a === "dragonEgg"));
      return (egg?.hatch ?? 0) >= 7 ? 3 : 0;
    }
  }
  return 0;
}

// ---------------------------------------------------------------- 龍生(第12弾)
/** 九子 o を base の上に重ねたときの「出たとき」の価値(シルバーバレット) */
function dragonEtbValue(g: Game, p: PlayerId, o: Obj, x: number): number {
  const opp = g.other(p);
  const them = g.players[opp];
  const oppC = g.creatures(opp);
  const name = o.card.name;
  const val = (c: Obj) => creatureValue(g, c);
  if (name.includes("螭吻")) return Math.min(x, 3) * 1.2 + (g.players[p].hand.length <= 2 ? 1 : 0);
  if (name.includes("狻猊")) {
    const small = oppC.filter((c) => g.toughness(c) - c.damage <= 2).length;
    return Math.min(x, small) * 2 + Math.max(0, x - oppC.length) * 0.6 + (them.life <= x ? 50 : 0);
  }
  if (name.includes("狴犴")) return Math.max(0, ...oppC.filter((c) => !g.hasKw(c, "呪禁") && g.toughness(c) - c.damage <= x).map(val));
  if (name.includes("饕餮")) {
    const pw = (o.card.power ?? 5) + x + x;
    return 1 + Math.max(0, ...oppC.filter((c) => !g.hasKw(c, "呪禁") && g.toughness(c) - c.damage <= pw).map(val));
  }
  if (name.includes("蒲牢")) {
    // 何でも x 個まで破壊:価値の高い順に x 個
    const vals = them.battlefield.filter((c) => manaValue(c.card.cost) <= x).map((c) => (isCreatureCard(c.card) ? val(c) : 1.5 + manaValue(c.card.cost) * 0.4)).sort((a, b) => b - a);
    return vals.slice(0, Math.min(x, 2)).reduce((s, v) => s + v, 0);
  }
  if (name.includes("覇下")) return 1 + x * 0.4 + (g.players[p].graveyard.some((c) => isInstantCard(c.card) || c.card.type === "ソーサリー") ? 1 : 0);
  if (name.includes("椒図")) return 2;
  if (name.includes("睚眦")) return x * 0.8 + 2;
  return 1;
}

function scoreDragon(g: Game, p: PlayerId, uid: number, baseUid?: number): number {
  const o = g.find(uid);
  const base = baseUid !== undefined ? g.find(baseUid) : undefined;
  if (!o || !base) return -1;
  const x = (base.under?.length ?? 0) + 1;
  // 九子9種がそろう睚眦は最優先
  if (o.card.name.includes("睚眦")) {
    const names = g.stackNames(base);
    if (NINE_SONS.filter((n) => n !== "睚眦").every((n) => names.some((m) => m.includes(n)))) return 30;
  }
  const etb = dragonEtbValue(g, p, o, x);
  // 体が大きくなる分(新しい一番上のP/Tと、重なりの+1/+1)
  const grow = ((o.card.power ?? 0) + (o.card.toughness ?? 0) - (base.card.power ?? 0) - (base.card.toughness ?? 0)) * 0.15 + 0.6;
  // 1体に積みすぎると、除去1枚で崩れる。積むほど少し慎重に
  const risk = x >= 4 ? 0.3 * (x - 3) : 0;
  return etb + grow - risk;
}

/** 代わりの払い方を使うか */
function altIsCheap(g: Game, p: PlayerId, o: Obj | undefined): boolean {
  const a = o && dragonOf(o.card)?.alt;
  if (!a) return false;
  const me = g.players[p];
  if (a.mill) return me.library.length >= 15;
  if (a.discard) return me.hand.length >= 4 || me.hand.every((h) => manaValue(h.card.cost) > me.mana.length + 2);
  if (a.life) return me.life >= 12;
  if (a.sacOther) return me.battlefield.some((c) => c.token || c.generated || abilitiesOf(c.card).some((x) => x.a === "trigger" && x.on === "sacrificed") || (isCreatureCard(c.card) && creatureValue(g, c) < 2));
  if (a.tapCreatures) return g.step !== "main1";
  if (a.manaToGrave) return me.mana.length >= 7;
  return false;
}

function scoreActivate(g: Game, p: PlayerId, a: Extract<Action, { type: "activate" }>): number {
  const o = g.find(a.uid);
  if (!o) return -1;
  const ab = abilitiesOf(o.card)[a.index];
  if (!ab || ab.a !== "activated") return -1;
  const opp = g.other(p);
  const lateMain = g.step === "main2" && g.active === p && g.stack.length === 0;
  const oppEnd = g.step === "end" && g.active !== p;
  const inCombat = !!g.combat && g.step === "block";
  // ラストワード:生け贄に捧げるだけの能力は、「生け贄に捧げられたとき」の効果で評価する
  const lastWord = !ab.effects.length && ab.cost.sacSelf ? abilitiesOf(o.card).find((x) => x.a === "trigger" && x.on === "sacrificed") : undefined;
  const effects = lastWord && lastWord.a === "trigger" ? lastWord.effects : ab.effects;
  const targetSpecs = lastWord && lastWord.a === "trigger" ? lastWord.targets ?? [] : ab.targets ?? [];
  // 攻撃前に相手のブロッカーをタップする
  if (effects.some((e) => e.do === "tap")) {
    if (g.step === "main1" && g.active === p && g.creatures(p).some((x) => g.canAttack(x)) && g.creatures(opp).some((x) => !x.tapped)) return 1.5;
    return -1;
  }
  const pumps = effects.some((e) => e.do === "pump" || e.do === "pumpAll");
  if (pumps && !inCombat) return -1;
  if (!pumps && !(lateMain || oppEnd)) return -1;
  let value = 0;
  for (const e of effects) value += effectValue(g, p, e, targetSpecs, inCombat);
  let cost = 0;
  if (ab.cost.sac) {
    const opts = g.sacOptions(p, ab.cost);
    const cheapest = Math.min(...opts.map((x) => creatureValue(g, x) - (x.token ? 2 : 0)));
    cost += Math.max(0.5, cheapest);
  }
  if (ab.cost.sacSelf) cost += (isCreatureCard(o.card) ? creatureValue(g, o) : 1.5) * (isExtraCard(o.card) ? 0.3 : 1);
  // 生け贄に捧げると喝采【悲劇】が溜まる
  if ((ab.cost.sac || ab.cost.sacSelf) && applauseRoom(g, p, "悲劇")) value += 0.9;
  if (ab.cost.life) cost += ab.cost.life * (g.players[p].life < 8 ? 1 : 0.3);
  if (ab.cost.discard) {
    // 陶酔のカードがあれば、捨てること自体が得になる
    const hand = g.players[p].hand.filter((x) => x.uid !== o.uid);
    cost += hand.some((x) => hasDiscardTrigger(x.card)) ? -1 : 1.3 * ab.cost.discard;
  }
  if (ab.cost.applause) {
    // 秘蔵庫にその喝采で出せる役者がいるなら、喝采は取っておきたい
    const cat = ab.cost.applause.cat;
    const saving = g.players[p].extra.some((x) => abilitiesOf(x.card).some((b) => b.a === "entrata" && b.cat === cat));
    cost += ab.cost.applause.n * (saving ? 0.9 : 0.4);
  }
  const score = value - cost;
  return score > 0.5 ? score : -1;
}

// ---------------------------------------------------------------- 対象
function harmful(e: Effect | undefined, index: number): boolean {
  if (!e) return true;
  switch (e.do) {
    case "pump":
      return (typeof e.p === "number" && e.p < 0) || (typeof e.t === "number" && e.t < 0);
    case "counters":
    case "returnCard":
    case "untap":
      return false;
    case "fight":
    case "bite":
      return index === 1;
    case "duel":
      return e.self ? index === 0 : index === 1;
    default:
      return true;
  }
}

function chooseTarget(g: Game, p: PlayerId, d: Extract<Decision, { kind: "target" }>): TargetRef {
  const opp = g.other(p);
  const effect = d.effects.find((e) => ("tg" in e && (Array.isArray(e.tg) ? e.tg.includes(d.index) : e.tg === d.index)) || false);
  const bad = isEquipment(d.source.card) ? false : isAura(d.source.card) ? auraIsHarmful(d.source.card) : harmful(effect, d.index);
  const opts = d.options;

  // 呪文を対象にするなら相手の呪文
  const stackOpts = opts.filter((o) => o.kind === "stack");
  if (stackOpts.length) {
    const theirs = stackOpts.filter((o) => g.stack.find((s) => s.id === (o as { id: number }).id)?.controller !== p);
    return (theirs.length ? theirs : stackOpts)[theirs.length ? theirs.length - 1 : 0];
  }

  // 墓地のカード
  const gy = opts.filter((o) => o.kind === "obj" && findObj(g, o)?.zone === "graveyard");
  if (gy.length) {
    return [...gy].sort((a, b) => cardScore(findObj(g, b)!.card) - cardScore(findObj(g, a)!.card))[0];
  }

  const dmg = effect && effect.do === "damage" && typeof effect.n === "number" ? effect.n : effect && effect.do === "damage" ? 99 : 0;
  if (bad) {
    // ダメージで相手を倒せるなら相手プレイヤー
    const oppPlayer = opts.find((o) => o.kind === "player" && o.id === opp);
    if (oppPlayer && dmg && g.players[opp].life <= dmg) return oppPlayer;
    const theirs = opts
      .map((r) => ({ r, o: findObj(g, r) }))
      .filter((x) => x.o && x.o.controller !== p) as { r: TargetRef; o: Obj }[];
    if (theirs.length) {
      let pool = theirs;
      // すでに自分の呪文や能力が狙っている相手は、ほかに候補があれば避ける(同じ相手に重ねて不発にしない)
      const doomed = new Set(g.stack.filter((s) => s.controller === p).flatMap((s) => s.targets.filter((t) => t.kind === "obj").map((t) => (t as { uid: number }).uid)));
      if (pool.some((x) => !doomed.has(x.o.uid))) pool = pool.filter((x) => !doomed.has(x.o.uid));
      // 叛雷竜:これのパワー分のダメージ
      const selfDmg = effect?.do === "selfPowerDmg" ? Math.max(0, d.source.zone === "battlefield" ? g.power(d.source) : d.source.lastPower ?? 0) : 0;
      if (effect?.do === "damage" || selfDmg) {
        const killable = pool.filter((x) => g.toughness(x.o) - x.o.damage <= (selfDmg || dmg));
        if (killable.length) pool = killable;
        else if (oppPlayer && !selfDmg) return oppPlayer;
      }
      if (effect?.do === "pump") {
        const t = typeof effect.t === "number" ? -effect.t : 0;
        const killable = theirs.filter((x) => g.toughness(x.o) - x.o.damage <= t);
        if (killable.length) pool = killable;
      }
      if (effect?.do === "duel" || effect?.do === "fight" || effect?.do === "bite") {
        // 決闘・格闘:自分のクリーチャーが倒せて、できれば生き残れる相手を選ぶ
        const fighter =
          effect.do === "duel" && effect.self
            ? d.source
            : [...g.creatures(p)].sort((a, b) => g.power(b) - g.power(a))[0];
        if (fighter) {
          const killable = theirs.filter((x) => kills(g, fighter, x.o));
          const safe = killable.filter(
            (x) => effect.do === "bite" || !kills(g, x.o, fighter) || (effect.do === "duel" && duelFirst(g, fighter) && !duelFirst(g, x.o)),
          );
          if (safe.length) pool = safe;
          else if (killable.length) pool = killable;
        }
      }
      if (effect?.do === "tap") pool = pool.filter((x) => !x.o.tapped).length ? pool.filter((x) => !x.o.tapped) : pool;
      return [...pool].sort((a, b) => creatureValue(g, b.o) - creatureValue(g, a.o))[0].r;
    }
    if (oppPlayer) return oppPlayer;
    // 自分のものしかない:一番価値の低いもの
    const mine = opts.map((r) => ({ r, o: findObj(g, r) })).filter((x) => x.o) as { r: TargetRef; o: Obj }[];
    if (mine.length) return [...mine].sort((a, b) => creatureValue(g, a.o) - creatureValue(g, b.o))[0].r;
    return opts[0];
  }
  // 自分のクリーチャーを強化:戦闘中のものを優先
  const mine = opts.map((r) => ({ r, o: findObj(g, r) })).filter((x) => x.o && x.o.controller === p) as { r: TargetRef; o: Obj }[];
  if (mine.length) {
    const inCombat = (o: Obj) =>
      !!g.combat && (g.combat.attackers.includes(o.uid) || Object.values(g.combat.blocks).some((bs) => bs.includes(o.uid)));
    if (effect?.do === "fight" || effect?.do === "bite" || effect?.do === "duel") return [...mine].sort((a, b) => g.power(b.o) - g.power(a.o))[0].r;
    return [...mine].sort((a, b) => Number(inCombat(b.o)) - Number(inCombat(a.o)) || creatureValue(g, b.o) - creatureValue(g, a.o))[0].r;
  }
  return opts[0];
}

function cardScore(c: Card): number {
  return isCreatureCard(c) ? cardCreatureValue(c) + manaValue(c.cost) * 0.3 : manaValue(c.cost) * 0.5;
}

// ---------------------------------------------------------------- はい/いいえ
/** 数を決める(Xの値、烈燃の枚数) */
/** 叛火の大逆:X回の1点で、相手が失うものから自分が失うものを引いた値(叛雷竜がいれば、受けるたびに雷を飛ばす) */
function rebelValue(g: Game, p: PlayerId, x: number): number {
  if (x <= 0) return 0;
  const opp = g.other(p);
  const lost = (q: PlayerId) => g.creatures(q).filter((c) => !g.hasKw(c, "破壊不能") && g.toughness(c) - c.damage <= x).reduce((s, c) => s + creatureValue(g, c), 0);
  const fulmen = g.creatures(p).find((o) => abilitiesOf(o.card).some((a) => a.a === "wardDamage"));
  const shots = fulmen ? Math.min(x, g.toughness(fulmen) - fulmen.damage - 1) : 0;
  const fulmenBonus = fulmen ? shots * Math.max(0, ...g.creatures(opp).map((c) => creatureValue(g, c) * (g.toughness(c) <= g.power(fulmen) + x ? 1 : 0.3))) * 0.6 : 0;
  const life = g.players[opp].life <= x ? 50 : x * 0.3;
  return lost(opp) - lost(p) + fulmenBonus + life - (g.players[p].life <= x ? 100 : 0);
}

function chooseNumber(g: Game, p: PlayerId, d: Extract<Decision, { kind: "number" }>): number {
  // 叛火の大逆:いちばん得なX
  if (d.prompt.startsWith("叛火の大逆")) {
    let best = 0, bv = 0;
    for (let x = 1; x <= d.max; x++) {
      const v = rebelValue(g, p, x);
      if (v > bv) {
        bv = v;
        best = x;
      }
    }
    return Math.max(d.min, best);
  }
  if (d.reason !== "burn") return d.max;
  const me = g.players[p];
  const them = g.players[g.other(p)];
  // 相手のライフを削り切れるなら全部、そうでなければマナを3枚は残す
  const dealsToPlayer = d.obj && spellAbility(d.obj.card)?.targets?.some((t) => t.t === "any" || t.t === "player");
  if (dealsToPlayer && them.life <= d.max) return d.max;
  // 燃焼はマナを失うので控えめに:マナが7枚以上あるときだけ、6枚を残す分まで
  return Math.max(0, Math.min(d.max, me.mana.length - 6));
}

function chooseYesNo(g: Game, p: PlayerId, d: Extract<Decision, { kind: "yesno" }>): boolean {
  const me = g.players[p];
  switch (d.reason) {
    case "mulligan":
      return true;
    case "burn": {
      const n = d.obj ? burnAbility(d.obj.card)?.n ?? 1 : 1;
      return me.mana.length - n >= 4 || (g.players[g.other(p)].life <= 5 && me.mana.length - n >= 2);
    }
    case "reclaim":
      return me.mana.length >= 5;
    case "blessing":
      // 不死の王墓:罠を裏向きのまま使い回す
      if (d.prompt.includes("不死の王墓")) return true;
      // ライブラリーに余裕があれば、マナと戦場を減らさずに済む方を選ぶ
      return me.library.length >= 12;
    case "trap": {
      if (d.subject) {
        const v = creatureValue(g, d.subject);
        return v >= 3.2 || manaValue(d.subject.card.cost) >= 3;
      }
      // 相手がカードを引いたとき:発動はいつでも得
      return true;
    }
    case "kicker":
      return true;
    case "learn":
      return true;
    case "learnDiscard":
      // 手札に、マナにも使いにくい重いカードがあるなら入れ替える
      return me.hand.some((o) => manaValue(o.card.cost) > me.mana.length + 3);
    case "lookTop":
      return !!d.obj && manaValue(d.obj.card.cost) > me.mana.length + 3;
    case "may": {
      // 呑淵竜の淵の呼び声:ヒルドが出る(山札20枚以下)か、手札が余っているときだけ捨てる
      if (d.prompt.startsWith("淵の呼び声")) return me.library.length <= 20 || me.hand.length >= 5;
      // 全体ダメージ:相手が失うものが自分より大きいときだけ
      const m = d.prompt.match(/各クリーチャーに(\d+)点のダメージ/);
      if (m) {
        const n = Number(m[1]);
        const lost = (q: PlayerId) => g.creatures(q).filter((c) => g.toughness(c) - c.damage <= n && !g.hasKw(c, "破壊不能")).reduce((s, c) => s + creatureValue(g, c), 0);
        return lost(g.other(p)) > lost(p);
      }
      // 百々目:このターンにマナから墓地に落ちていて、金剛羅刹がいるなら、百鬼夜行で戻るので墓地に残す
      if (d.prompt.includes("墓地からマナゾーンに置く") && d.obj && d.obj.fromManaTurn === g.turn && g.creatures(p).some((c) => c.card.name.includes("金剛羅刹")))
        return false;
      // 開顕:純白の妖狐 ミナモ(ライブラリーを狐火だけにする)は、狐火の連鎖で勝ちきれそうなときだけ
      if (d.prompt.startsWith("開顕") && d.obj?.card.back) {
        const back = d.obj.card.back;
        if (abilitiesOf(back).some((a) => a.a === "trigger" && a.effects.some((e) => e.do === "millExceptSub"))) {
          const foxes = me.library.filter((o) => (o.card.subtype ?? "").split("・").includes("狐火")).length;
          return foxes * 3 + 3 >= g.players[g.other(p)].life || me.library.length <= foxes + 3;
        }
        return true;
      }
      // 偉大なる無垢の蓮華:手札にドラゴンがいるときだけ
      if (d.prompt.startsWith("偉大なる無垢の蓮華")) return me.hand.some((o) => isCreatureCard(o.card) && (o.card.subtype ?? "").split("・").includes("ドラゴン"));
      // 格闘:勝てて、自分が生き残る相手がいるときだけ
      if (d.prompt.includes("格闘") && d.obj) {
        const src = d.obj;
        const pw = g.power(src);
        const hp = g.toughness(src) - src.damage;
        return g.creatures(g.other(p)).some((c) => g.toughness(c) - c.damage <= pw && (g.power(c) < hp || creatureValue(g, c) > creatureValue(g, src)));
      }
      return true;
    }
    case "altCost":
      return altIsCheap(g, p, d.obj);
    case "ward": {
      // 護法 ― ダメージ(叛雷竜):自分自身で受けるのは、ライフに余裕があるときだけ。クリーチャーで受けられるなら受ける
      const m = d.prompt.match(/(\d+)点/);
      const n = m ? Number(m[1]) : 0;
      if (d.prompt.includes("自分自身が")) return me.life > n + 5 || g.creatures(p).length === 0;
      if (d.prompt.startsWith("護法 ― ダメージ")) return me.life > n + 5 || g.creatures(p).length > 0;
      return true;
    }
  }
  return true;
}

// ---------------------------------------------------------------- カードを選ぶ
function chooseCards(g: Game, p: PlayerId, d: Extract<Decision, { kind: "chooseCards" }>): number[] {
  const objs = d.options.map((u) => g.find(u)).filter((o): o is Obj => !!o);
  const me = g.players[p];
  let sorted: Obj[] = objs;
  switch (d.reason) {
    case "pioneerBase":
      // 相手のクリーチャーを素材にできるなら、価値の高い順にそれを使う(相手の場から取り除ける)。自分のものは価値の低い順
      sorted = [...objs].sort((a, b) => {
        const ao = a.controller !== p, bo = b.controller !== p;
        if (ao !== bo) return ao ? -1 : 1;
        return ao ? creatureValue(g, b) - creatureValue(g, a) : creatureValue(g, a) - creatureValue(g, b);
      });
      break;
    case "produceDiscard": {
      // プロデュース:レッスンを裏返すのに使うカード(手札に戻す・打ち消す・黄金・オーディション)は残す
      const helps = (c: Card) => abilitiesOf(c).some((a) => "effects" in a && (a.effects as Effect[]).some((e) => ["bounce", "counter", "audition"].includes(e.do) || (e.do === "create" && (e as { card: Card }).card.name === "黄金")));
      // 裏方のカードは、捨てるためにある
      const back = (c: Card) => abilitiesOf(c).some((a) => a.a === "backstage");
      const v = (c: Card) => keepValue(g, p, c) + (helps(c) && !back(c) ? 5 : 0) + (c.name === "フィナーレ・シャイン" ? 4 : 0) - (back(c) ? 3 : 0);
      sorted = [...objs].sort((a, b) => v(a.card) - v(b.card));
      break;
    }
    case "discard": {
      // 陶酔(捨てられたとき)を持つカードは、捨てると得をする
      const v = (c: Card) => keepValue(g, p, c) - (hasDiscardTrigger(c) ? 4 : 0);
      sorted = [...objs].sort((a, b) => v(a.card) - v(b.card));
      break;
    }
    case "heist": {
      // 宝石獣(マナ解放で出る)を優先してマナに置く。ほかは価値の低いものから
      const v = (o: Obj) => (abilitiesOf(o.card).some((a) => a.a === "gem") ? -10 + manaValue(o.card.cost) * 0.1 : cardCreatureValue(o.card));
      sorted = [...objs].sort((a, b) => v(a) - v(b));
      break;
    }
    case "bottom":
      sorted = [...objs].sort((a, b) => keepValue(g, p, a.card) - keepValue(g, p, b.card));
      break;
    case "burn": {
      const need = colorNeed(g, p);
      // 紋章を持つカードはマナゾーンに残す
      const score = (o: Obj) =>
        (o.tapped ? 0 : 10) + (crestActive(o) ? 30 : 0) + manaColors(o).reduce((s, c) => s + Math.max(0, need[c]), 0);
      sorted = [...objs].sort((a, b) => score(a) - score(b));
      break;
    }
    case "reclaim":
      sorted = [...objs].sort(
        (a, b) => cardScore(b.card) - (hasCrest(b.card) ? 6 : 0) - (cardScore(a.card) - (hasCrest(a.card) ? 6 : 0)) + (b.tapped ? 1 : 0) - (a.tapped ? 1 : 0),
      );
      break;
    case "erode":
      // 相手の紋章を優先して奪う・壊す
      sorted = [...objs].sort(
        (a, b) =>
          Number(crestActive(b)) - Number(crestActive(a)) ||
          Number(a.tapped) - Number(b.tapped) ||
          manaColors(b).length - manaColors(a).length,
      );
      break;
    case "veil": {
      // 使わない色のカードから裏向きにする。紋章やマナ解放を持つカードは残す
      const need = colorNeed(g, p);
      const score = (o: Obj) =>
        (crestActive(o) ? 30 : 0) +
        (releaseAbility(o.card) ? 10 : 0) +
        (manaColors(o).length === 0 ? 5 : 0) +
        manaColors(o).reduce((s, c) => s + Math.max(0, need[c]) * 3, 0);
      sorted = [...objs].sort((a, b) => score(a) - score(b));
      break;
    }
    case "sacrifice":
    case "sacCost": {
      // 生け贄に捧げると得をするもの(ラストワード)やトークンから
      const v = (o: Obj) => (isCreatureCard(o.card) ? creatureValue(g, o) : 1 + manaValue(o.card.cost) * 0.3) - (o.token || o.generated ? 2 : 0) - (abilitiesOf(o.card).some((x) => x.a === "trigger" && x.on === "sacrificed") ? 2.5 : 0);
      sorted = [...objs].sort((a, b) => v(a) - v(b));
      break;
    }
    case "tutor":
      sorted = [...objs].sort((a, b) => cardScore(b.card) - cardScore(a.card));
      break;
    case "muster":
      // 招集:いちばん強い好漢を呼ぶ
      sorted = [...objs].sort((a, b) => cardScore(b.card) + cardCreatureValue(b.card) - cardScore(a.card) - cardCreatureValue(a.card));
      break;
    case "dig":
      sorted = [...objs].sort((a, b) => keepValue(g, p, b.card) - keepValue(g, p, a.card));
      break;
    case "shatter":
    case "tuck":
      sorted = [...objs].sort((a, b) => manaValue(b.card.cost) + (isCreatureCard(b.card) ? creatureValue(g, b) : 0) - manaValue(a.card.cost) - (isCreatureCard(a.card) ? creatureValue(g, a) : 0));
      break;
    case "rotate": {
      // いちばん効く「出たとき」を持つ九子を上にする(椒図自身は選ばない)
      const top = objs[0] && g.players[p].battlefield.find((b) => (b.under ?? []).includes(objs[0]));
      const x = top?.under?.length ?? 1;
      sorted = [...objs].sort((a, b) => dragonEtbValue(g, p, b, x) - dragonEtbValue(g, p, a, x));
      break;
    }
    case "dragon": {
      const base = g.dragonBases(p)[0];
      const x = (base?.under?.length ?? 0) + 1;
      sorted = [...objs].sort((a, b) => dragonEtbValue(g, p, b, x) - dragonEtbValue(g, p, a, x));
      break;
    }
    case "dragonBase":
      sorted = [...objs].sort((a, b) => (b.under?.length ?? 0) - (a.under?.length ?? 0));
      break;
    case "altTap":
      // 攻撃に使わないもの(クリーチャー以外、価値の低いクリーチャー)からタップ
      sorted = [...objs].sort((a, b) => (isCreatureCard(a.card) ? creatureValue(g, a) : -1) - (isCreatureCard(b.card) ? creatureValue(g, b) : -1));
      break;
    case "manaToGrave":
      sorted = [...objs].sort((a, b) => Number(b.tapped) - Number(a.tapped) || keepValue(g, p, a.card) - keepValue(g, p, b.card));
      break;
    case "underToVault":
      sorted = [...objs].sort((a, b) => dragonEtbValue(g, p, a, 1) - dragonEtbValue(g, p, b, 1));
      break;
    case "quest": {
      // 達成に近い任務から
      const ratio = (o: Obj) => (o.quest ?? 0) / (questOf(o.card)?.n ?? 9);
      sorted = [...objs].sort((a, b) => ratio(b) - ratio(a));
      break;
    }
    case "setTrap":
    case "regrow":
    case "seek":
      sorted = [...objs].sort((a, b) => keepValue(g, p, b.card) + manaValue(b.card.cost) * 0.3 - keepValue(g, p, a.card) - manaValue(a.card.cost) * 0.3);
      break;
    case "underToHand":
      // コピーするのは体の大きい九子(土台がなければ贔屓)
      sorted = [...objs].sort((a, b) => (needsBixi(g, p) ? Number(b.card.name === "贔屓") - Number(a.card.name === "贔屓") : 0) || cardCreatureValue(b.card) - cardCreatureValue(a.card));
      break;
  }
  void me;
  return sorted.slice(0, d.count).map((o) => o.uid);
}

// ---------------------------------------------------------------- 攻撃とブロック
/** 1体の攻撃の見込み:攻撃先ごとの価値(プレイヤーは -1) */
function attackPlans(g: Game, p: PlayerId, a: Obj): { target: number; v: number }[] {
  const opp = g.other(p);
  const oppLife = g.players[opp].life;
  const pw = Math.max(0, g.power(a));
  // 割り込んでくるブロッカーのうち、一番いやなもの
  const blockers = g.creatures(opp).filter((b) => g.canBlock(b, a));
  const badBlock = blockers.some((b) => kills(g, b, a) && !kills(g, a, b));
  const blockedAtAll = blockers.length > 0;
  const plans: { target: number; v: number }[] = [];
  if (g.canAttackDirectly(a)) {
    let v = pw >= oppLife ? 100 : pw * (oppLife <= 8 ? 0.9 : 0.5);
    if (blockedAtAll) v = badBlock ? -creatureValue(g, a) : v * 0.3;
    plans.push({ target: -1, v });
  }
  for (const t of g.attackableFoes(a)) {
    const win = kills(g, a, t);
    // タップしているクリーチャーは反撃しない
    const lose = !t.tapped && kills(g, t, a);
    let v = !win ? (lose ? -creatureValue(g, a) : -0.5) : lose ? creatureValue(g, t) - creatureValue(g, a) : creatureValue(g, t) + 1;
    // トランプル:倒した超過分もプレイヤーに届く
    if (win && g.hasKw(a, "トランプル")) v += Math.max(0, pw - (g.toughness(t) - t.damage)) * 0.4;
    if (badBlock) v = Math.min(v, -creatureValue(g, a));
    plans.push({ target: t.uid, v });
  }
  return plans.sort((x, y) => y.v - x.v);
}

/** 遊戯王式:攻撃するクリーチャーを1体選ぶ(攻撃しないなら []) */
function chooseOneAttacker(g: Game, p: PlayerId, options: number[]): number[] {
  const cands = options.map((u) => g.find(u)).filter((o): o is Obj => !!o);
  let best: { a: Obj; v: number } | null = null;
  for (const a of cands) {
    const plan = attackPlans(g, p, a)[0];
    if (!plan) continue;
    // 攻撃するとタップする。価値の高いクリーチャーは少しだけ慎重に
    let v = plan.v - (g.hasKw(a, "警戒") ? 0 : 0.2);
    // 攻撃するとタップして、次の相手のターンに反撃なしで攻撃される。倒されそうなら、その分を差し引く
    if (!g.hasKw(a, "警戒") && plan.v < 100) {
      const t = plan.target >= 0 ? g.find(plan.target) : undefined;
      const diesNow = t ? !t.tapped && kills(g, t, a) : false;
      const hunters = g.creatures(g.other(p)).filter((c) => c.uid !== plan.target && !g.isPacified(c) && !g.hasKw(c, "防衛") && g.power(c) >= g.toughness(a));
      if (!diesNow && hunters.length > 0) v -= creatureValue(g, a) * 0.6;
    }
    if (v > 0.25 && (!best || v > best.v)) best = { a, v };
  }
  return best ? [best.a.uid] : [];
}

/** 攻撃先を選ぶ(相手のクリーチャーの uid か、プレイヤーなら -1) */
function chooseAttackTarget(g: Game, p: PlayerId, attacker: number, options: number[], player: boolean): number {
  const a = g.find(attacker);
  if (!a) return player ? -1 : options[0];
  const plan = attackPlans(g, p, a).find((x) => (x.target === -1 ? player : options.includes(x.target)));
  return plan ? plan.target : player ? -1 : options[0];
}

/** (旧)MTG式で、まとめて攻撃するクリーチャーを選ぶ。今は使っていない */
export function chooseAttackers(g: Game, p: PlayerId, options: number[]): number[] {
  const opp = g.other(p);
  const cands = options.map((u) => g.find(u)).filter((o): o is Obj => !!o);
  const blockers = g.creatures(opp).filter((b) => !b.tapped && !g.isPacified(b));
  const oppLife = g.players[opp].life;
  const myLife = g.players[p].life;

  // 全員で攻撃すれば勝てるか(ブロッカー1体につき最大の攻撃1体を止められると仮定)
  const powers = cands.map((o) => g.power(o)).sort((a, b) => b - a);
  const unblockedPower = powers.slice(blockers.length).reduce((s, x) => s + x, 0);
  if (unblockedPower >= oppLife) return cands.map((o) => o.uid);

  const oppPower = g.creatures(opp).reduce((s, o) => s + (g.hasKw(o, "防衛") ? 0 : g.power(o)), 0);
  const defensive = oppPower >= myLife - 2;

  const out: number[] = [];
  for (const a of cands) {
    const can = blockers.filter((b) => g.canBlock(b, a));
    if (can.length < g.minBlockers(a)) {
      out.push(a.uid);
      continue;
    }
    if (can.length === 0) {
      if (!defensive || g.hasKw(a, "警戒") || g.hasKw(a, "飛行")) out.push(a.uid);
      continue;
    }
    if (defensive && !g.hasKw(a, "警戒")) continue;
    const bad = can.some((b) => kills(g, b, a) && !kills(g, a, b));
    const trade = can.some((b) => kills(g, b, a) && kills(g, a, b) && creatureValue(g, b) < creatureValue(g, a) - 0.5);
    if (!bad && !trade) out.push(a.uid);
  }
  return out;
}

/** 攻撃クリーチャーが、このブロッカーたち(この順にダメージを割り振る)のうち倒すもの */
function killedByAttacker(g: Game, a: Obj, blockers: Obj[]): Obj[] {
  const deathtouch = g.hasKw(a, "接死");
  let rem = g.power(a) * (g.hasKw(a, "二段攻撃") ? 2 : 1);
  const killed: Obj[] = [];
  for (const b of blockers) {
    if (rem <= 0) break;
    const lethal = deathtouch ? 1 : Math.max(1, g.toughness(b) - b.damage);
    if (rem >= lethal) {
      if (!g.hasKw(b, "破壊不能") || deathtouch) killed.push(b);
      rem -= lethal;
    } else rem = 0;
  }
  return killed.filter((b) => !g.hasKw(b, "破壊不能"));
}

/** ブロッカーたちで攻撃クリーチャーを倒せるか(先制攻撃で先に倒されるものは数えない) */
function blockersKill(g: Game, a: Obj, blockers: Obj[]): boolean {
  if (g.hasKw(a, "破壊不能") || !blockers.length) return false;
  const firstStrike = g.hasKw(a, "先制攻撃") || g.hasKw(a, "二段攻撃");
  const dead = firstStrike ? killedByAttacker(g, a, blockers) : [];
  const dealing = blockers.filter((b) => !dead.includes(b) || g.hasKw(b, "先制攻撃") || g.hasKw(b, "二段攻撃"));
  if (dealing.some((b) => g.hasKw(b, "接死") && g.power(b) > 0)) return true;
  const total = dealing.reduce((s, b) => s + Math.max(0, g.power(b)) * (g.hasKw(b, "二段攻撃") ? 2 : 1), 0);
  return total >= g.toughness(a) - a.damage;
}

/** ブロックされたときに自分に届く戦闘ダメージ */
function damageThrough(g: Game, a: Obj, blockers: Obj[]): number {
  const mult = g.hasKw(a, "二段攻撃") ? 2 : 1;
  const pw = Math.max(0, g.power(a));
  const blocked = blockers.length >= g.minBlockers(a);
  if (!blocked) return pw * mult;
  if (!g.hasKw(a, "トランプル")) return 0;
  const deathtouch = g.hasKw(a, "接死");
  const absorb = blockers.reduce((s, b) => s + (deathtouch ? 1 : Math.max(0, g.toughness(b) - b.damage)), 0);
  return Math.max(0, pw - absorb) * mult;
}

/** 組み合わせ(size 個)を列挙する */
function combos<T>(xs: T[], size: number): T[][] {
  if (size === 0) return [[]];
  if (xs.length < size) return [];
  const [head, ...rest] = xs;
  return [...combos(rest, size - 1).map((c) => [head, ...c]), ...combos(rest, size)];
}

export function chooseBlocks(g: Game, p: PlayerId, attackerIds: number[], blockerIds: number[]): BlockAnswer {
  const attackers = attackerIds
    .map((u) => g.find(u))
    .filter((o): o is Obj => !!o)
    .sort((a, b) => creatureValue(g, b) - creatureValue(g, a));
  const free = blockerIds.map((u) => g.find(u)).filter((o): o is Obj => !!o);
  const myLife = g.players[p].life;
  const assign = new Map<Obj, Obj[]>();
  const value = (o: Obj) => creatureValue(g, o) - (o.token ? 1 : 0);
  // ブロッカーは価値の低い順に並べる(攻撃側のダメージは前から割り振られる)
  const ordered = (bs: Obj[]) => [...bs].sort((x, y) => value(x) - value(y));
  const take = (a: Obj, bs: Obj[]) => {
    assign.set(a, ordered([...(assign.get(a) ?? []), ...bs]));
    // 鉄壁は何体でもブロックできるので、残しておく
    for (const b of bs) if (!g.hasKw(b, "鉄壁")) free.splice(free.indexOf(b), 1);
  };
  const lost = (a: Obj, bs: Obj[]) => killedByAttacker(g, a, ordered(bs)).reduce((s, b) => s + value(b), 0);
  const totalThrough = () => attackers.reduce((s, a) => s + damageThrough(g, a, assign.get(a) ?? []), 0);

  // 1) 1体で得をするブロック:一方的に倒す、倒されない、価値の低いもので相打ち
  for (const a of attackers) {
    if (g.minBlockers(a) > 1) continue;
    const can = free.filter((b) => g.canBlock(b, a));
    const byValue = (xs: Obj[]) => [...xs].sort((x, y) => value(x) - value(y));
    const great = byValue(can.filter((b) => blockersKill(g, a, [b]) && !lost(a, [b])));
    const safe = byValue(can.filter((b) => !lost(a, [b]) && (!g.hasKw(a, "トランプル") || damageThrough(g, a, [b]) < g.power(a))));
    const trade = byValue(can.filter((b) => blockersKill(g, a, [b]) && value(b) <= value(a) + 0.3));
    const pick = great[0] ?? safe[0] ?? trade[0];
    if (pick) take(a, [pick]);
  }

  // 2) 複数体で囲んで倒す:倒せて、失うものより得るものが大きいとき
  for (const a of attackers) {
    if (assign.get(a)?.length) continue;
    const can = free.filter((b) => g.canBlock(b, a)).slice(0, 9);
    let best: { bs: Obj[]; net: number } | null = null;
    for (const size of [2, 3]) {
      if (size < g.minBlockers(a)) continue;
      for (const bs of combos(can, size)) {
        if (!blockersKill(g, a, bs)) continue;
        const net = value(a) - lost(a, bs) + damageThrough(g, a, []) * 0.15 - damageThrough(g, a, bs) * 0.15;
        if (net > 0.5 && (!best || net > best.net)) best = { bs, net };
      }
      if (best) break;
    }
    if (best) take(a, best.bs);
  }

  // 3) このままだと負けるなら、ダメージを一番減らせるように残りのブロッカーを足していく
  //    (トランプル相手には何体も重ねて受け止める)
  for (let guard = 0; guard < 20 && totalThrough() >= myLife && free.length; guard++) {
    let best: { a: Obj; bs: Obj[]; gain: number; cost: number } | null = null;
    for (const a of attackers) {
      const cur = assign.get(a) ?? [];
      const before = damageThrough(g, a, cur);
      if (before <= 0) continue;
      const can = free.filter((b) => g.canBlock(b, a) && !cur.includes(b));
      const need = Math.max(1, g.minBlockers(a) - cur.length);
      const options = need > 1 ? combos(can.slice(0, 8), need) : can.map((b) => [b]);
      for (const bs of options) {
        const gain = before - damageThrough(g, a, [...cur, ...bs]);
        if (gain <= 0) continue;
        const cost = bs.reduce((s, b) => s + value(b), 0);
        if (!best || gain > best.gain || (gain === best.gain && cost < best.cost)) best = { a, bs, gain, cost };
      }
    }
    if (!best) break;
    take(best.a, best.bs);
  }

  const out: BlockAnswer = {};
  for (const [a, bs] of assign) if (bs.length) out[a.uid] = bs.map((b) => b.uid);
  return out;
}

// ---------------------------------------------------------------- モード呪文・リリース召喚
function chooseMode(g: Game, p: PlayerId, d: Extract<Decision, { kind: "mode" }>): number {
  // 断ち切れない鎖:見たカードの置き場所(0 手札 / 1 マナ / 2 墓地 / 3 追放 / 4 ライブラリーの下)
  if (d.subject && d.prompt.startsWith("断ち切れない鎖")) {
    const c = d.subject.card;
    const opp = g.other(p);
    const pw = c.power ?? 0;
    if (isCreatureCard(c) && pw >= 4 && g.creatures(opp).some((o) => g.toughness(o) - o.damage <= pw)) return 2;
    const mv = manaValue(c.cost);
    const theirs = g.creatures(opp).filter((o) => manaValue(o.card.cost) <= mv).reduce((s, o) => s + creatureValue(g, o), 0);
    const mine = g.creatures(p).filter((o) => manaValue(o.card.cost) <= mv).reduce((s, o) => s + creatureValue(g, o), 0);
    if (theirs - mine >= 6) return 3;
    if (mv > g.players[p].mana.length + 2) return 1;
    return 0;
  }
  // 煌めく狐火:数の多いもの(選択肢の「(n)」)を選ぶ
  if (!d.modes.length && d.options?.length) {
    const nums = d.options.map((o) => Number((o.match(/\((\d+)\)/) ?? [0, 0])[1]));
    return nums.indexOf(Math.max(...nums));
  }
  let best = 0;
  let bestV = -Infinity;
  d.modes.forEach((m, i) => {
    const inCombat = !!g.combat && g.step === "block";
    let v = m.effects.reduce((s, e) => s + effectValue(g, p, e, m.targets ?? [], inCombat), 0);
    if (m.effects.some((e) => (e.do === "pump" && (e.p as number) > 0) || e.do === "pumpAll") && !inCombat && !isCombatStart(g, p)) v -= 3;
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  });
  return best;
}

/** リリースの素材として失う価値 */
function fodderWorth(g: Game, p: PlayerId, o: Obj): number {
  // マナゾーンのカード:マナが育っているほど手放しやすい
  if (o.zone === "mana") {
    const n = g.players[p].mana.length;
    const base = n >= 10 ? 0.4 : n >= 8 ? 1.0 : n >= 6 ? 2.0 : 3.5;
    // 埋蔵を持つカードは、開拓に使うために置いてある
    return abilitiesOf(o.card).some((a) => a.a === "buried") ? base * 0.5 : base;
  }
  if (o.token && !isCreatureCard(o.card)) return 0.3;
  if (isCreatureCard(o.card)) return creatureValue(g, o);
  // エンチャント:オーラや全体強化など、場で働いているものは少し高く見る
  const statics = abilitiesOf(o.card).filter((a) => a.a === "static" || a.a === "trigger").length;
  return 0.6 + statics * 0.8 + (o.attachedTo != null ? 0.8 : 0);
}

/** 合計が min 以上になる、失う価値のできるだけ小さい組み合わせ */
function pickFodder(g: Game, p: PlayerId, items: { o: Obj; value: number }[], min: number, minCount = 0): { o: Obj; value: number }[] {
  // 価値1あたりの損が小さい順に入れ、最後に余分なものを外す
  const sorted = [...items].sort((a, b) => fodderWorth(g, p, a.o) / Math.max(1, a.value) - fodderWorth(g, p, b.o) / Math.max(1, b.value));
  const picked: { o: Obj; value: number }[] = [];
  let sum = 0;
  for (const x of sorted) {
    if (sum >= min) break;
    picked.push(x);
    sum += x.value;
  }
  for (const x of [...picked].sort((a, b) => fodderWorth(g, p, b.o) - fodderWorth(g, p, a.o)))
    if (sum - x.value >= min && picked.length > minCount) {
      picked.splice(picked.indexOf(x), 1);
      sum -= x.value;
    }
  return picked;
}

function chooseSum(g: Game, p: PlayerId, d: Extract<Decision, { kind: "chooseSum" }>): number[] {
  const items = d.options.map((uid, i) => ({ o: g.find(uid)!, value: d.values[i] })).filter((x) => x.o);
  const picked = pickFodder(g, p, items, d.min, d.minCount ?? 0);
  // 枚数が足りなければ、価値の低いものを足す
  for (const x of [...items].sort((a, b) => fodderWorth(g, p, a.o) - fodderWorth(g, p, b.o)))
    if (picked.length < (d.minCount ?? 0) && !picked.includes(x)) picked.push(x);
  return picked.map((x) => x.o.uid);
}

/** 開拓進化の評価:出てくる体 − 素材のクリーチャー − 墓地に置くカード */
const me0Life = (g: Game, p: PlayerId) => g.players[p].life;

function scorePioneer(g: Game, p: PlayerId, uid: number): number {
  const o = g.players[p].extra.find((x) => x.uid === uid);
  const pi = o ? (abilitiesOf(o.card).find((a) => a.a === "pioneer") as { n: number; grand?: boolean } | undefined) : undefined;
  if (!o || !pi || !(g.step === "main1" || g.step === "main2")) return -1;
  const bases = g.pioneerBases(p, o);
  if (!bases.length) return -1;
  const oppBases = bases.filter((b) => b.controller !== p).sort((a, b) => creatureValue(g, b) - creatureValue(g, a));
  const base = oppBases[0] ?? [...bases].sort((a, b) => creatureValue(g, a) - creatureValue(g, b))[0];
  // 素材が相手のクリーチャーなら、失うのではなく相手から取り除ける(得)。自分のものなら下に重なって+1/+1になるだけ
  const baseCost = base.controller !== p ? -creatureValue(g, base) : creatureValue(g, base) - 1.5;
  const me = g.players[p];
  let gain = cardCreatureValue(o.card) + 2 + (pi.grand ? 6 : 0);
  // 壁(元のパワーが小さいものだけブロックできる):止められる相手のクリーチャーが多いほど、また押されているほど価値が高い
  const only = abilitiesOf(o.card).find((a) => a.a === "blockOnly") as { maxPower: number } | undefined;
  if (only) {
    const opp = g.creatures(g.other(p));
    const stoppable = opp.filter((x) => (x.card.power ?? 0) <= only.maxPower);
    const pressure = opp.reduce((s, x) => s + g.power(x), 0) >= me0Life(g, p) / 2 ? 1.5 : 1;
    gain = stoppable.reduce((s, x) => s + g.power(x), 0) * 2.5 * pressure - 2;
    // 一時的な壁のために、自分の大きいクリーチャーを素材にはしない
    if (!oppBases.length && Math.min(...bases.map((b) => creatureValue(g, b))) > 6) return -1;
  }
  // 加護があり、ライブラリーに余裕があれば、山札を削る(損はほぼない)
  if (me.blessings.includes(BLESSING_ELDORADO) && me.library.length >= 12) return gain - baseCost;
  const fodder = g.pioneerFodder(p, base);
  const picked = pickFodder(g, p, fodder, pi.n, pi.grand ? 3 : 1);
  if (picked.reduce((s, x) => s + x.value, 0) < pi.n) return -1;
  const loss = picked.reduce((s, x) => s + fodderWorth(g, p, x.o), 0);
  return gain - baseCost - loss;
}

function scoreAssemble(g: Game, p: PlayerId, uid: number): number {
  if (!(g.step === "main1")) return -1;
  return g.players[p].extra.some((x) => x.uid === uid) ? 3 : -1;
}

function scoreEvolve(g: Game, p: PlayerId, uid: number): number {
  const inv = g.find(uid);
  if (!inv || inv.attachedTo == null) return -1;
  const holder = g.find(inv.attachedTo);
  const partnerId = (abilitiesOf(inv.card).find((a) => a.a === "assemble") as { partner: string } | undefined)?.partner;
  const partner = g.players[p].extra.find((x) => x.card.id === partnerId);
  if (!holder || !partner) return -1;
  return cardCreatureValue(partner.card) - creatureValue(g, holder) + 1;
}

/** 行動でその喝采がまだ溜まるか(デッキに関係があり、このターンの上限に達していない) */
function applauseRoom(g: Game, p: PlayerId, cat: Applause): boolean {
  const pl = g.players[p];
  return pl.applause[cat] !== undefined && (pl.applauseThisTurn[cat] ?? 0) < APPLAUSE_CAP[cat];
}

function scoreCurtain(g: Game, p: PlayerId, uid: number): number {
  const o = g.players[p].extra.find((x) => x.uid === uid);
  const cc = o ? (abilitiesOf(o.card).find((a) => a.a === "curtainCall") as { base: string } | undefined) : undefined;
  const base = cc ? g.players[p].battlefield.find((x) => x.card.id === cc.base) : undefined;
  if (!o || !base || !(g.step === "main1" || g.step === "main2")) return -1;
  return cardCreatureValue(o.card) - creatureValue(g, base) + 3;
}

function scoreEntrata(g: Game, p: PlayerId, uid: number): number {
  const o = g.players[p].extra.find((x) => x.uid === uid);
  if (!o || !(g.step === "main1" || g.step === "main2")) return -1;
  const en = abilitiesOf(o.card).find((a) => a.a === "entrata") as { n: number } | undefined;
  if (!en) return -1;
  // 座長(カーテンコール)の土台になる化身は、早めに出しておく
  const base = g.players[p].extra.some((x) => abilitiesOf(x.card).some((a) => a.a === "curtainCall" && a.base === o.card.id)) ? 3 : 0;
  return cardCreatureValue(o.card) + 1.5 - en.n * 0.1 + base;
}

function scoreSummon(g: Game, p: PlayerId, uid: number): number {
  const o = g.players[p].extra.find((x) => x.uid === uid);
  if (!o || !(g.step === "main1" || g.step === "main2")) return -1;
  const r = abilitiesOf(o.card).find((a) => a.a === "releaseSummon") as { n: number } | undefined;
  if (!r) return -1;
  const picked = pickFodder(g, p, g.releaseFodder(p, o), r.n);
  const loss = picked.reduce((s, x) => s + fodderWorth(g, p, x.o), 0);
  const gain = cardCreatureValue(o.card) + 1;
  return gain - loss;
}
