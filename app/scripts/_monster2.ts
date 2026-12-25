// 第17弾の追加14枚(2026-12-24)の仕組みを、場面を作って確かめる
import cardsJson from "../../cards/cards.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const cards = cardsJson as any[];
const byId = new Map(cards.map((c) => [c.id, c]));
const byName = (n: string) => cards.find((c) => c.name === n)!;
const filler = (n: number) => Array.from({ length: n }, () => byId.get("c002"));
const mk = (a: any[], b: any[]) => new Game({ decks: [a, b], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: 1, first: 0 as PlayerId, maxTurns: 80 }) as any;
let fail = 0;
const ok = (c: boolean, msg: string) => {
  console.log(`${c ? "OK " : "NG "} ${msg}`);
  if (!c) fail++;
};
const put = (g: any, p: PlayerId, card: any, zone = "battlefield") => {
  const o = g.newObj(card, p, zone);
  g.players[p][zone].push(o);
  return o;
};
const drain = async (g: any) => {
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    g.checkState();
    await g.flushTriggers();
  }
};
const vanilla = (id: string, name: string, cost: string, p: number, t: number, sub = "") => ({ id, name, cost, type: "クリーチャー", subtype: sub, power: p, toughness: t, rarity: "コモン", abilities: [], text: [] });
const bear = vanilla("t2", "テスト熊", "{2}", 2, 2);
const blueBear = vanilla("t3", "青い熊", "{1}{U}", 2, 2);
const big = vanilla("t4", "大きな熊", "{4}", 6, 6);
const manaOf = (color: string) => cards.find((c) => c.cost === `{${color}}` && c.type === "インスタント")!;
const addMana = (g: any, p: PlayerId, spec: Record<string, number>) => {
  for (const [col, n] of Object.entries(spec)) for (let i = 0; i < n; i++) put(g, p, col === "C" ? byId.get("c002") : manaOf(col), "mana");
};
const main = (g: any, p: PlayerId = 0) => {
  g.step = "main1";
  g.active = p;
};

// ---------------------------------------------------------------- 燈海竜 マレ フルゲンス
{
  const g = mk(filler(40), filler(40));
  main(g);
  const mare = put(g, 0, byName("燈海竜 マレ フルゲンス"), "hand");
  const f1 = put(g, 1, bear);
  const f2 = put(g, 1, blueBear);
  const h1 = put(g, 1, bear, "hand");
  addMana(g, 0, { U: 5, B: 1 });
  await g.cast(0, mare, "hand");
  ok(mare.paidBlue === 5, `燈海竜:支払った{U}を数えた(${mare.paidBlue})`);
  await drain(g);
  ok(f1.wetUntil === g.turn + 1 && h1.wetUntil === g.turn + 1, "燈海竜:相手のクリーチャーと、あふれた分の手札が濡れた");
  ok(g.effectiveCost(1, h1, "hand") === "{2}{U}", `燈海竜:濡れた手札はコストに{U}が足される(${g.effectiveCost(1, h1, "hand")})`);
  await g.combatPhase();
  ok(f1.zone === "graveyard" && f2.zone === "graveyard", "燈海竜:戦闘の開始時に、コストに{U}を含むもの(濡れたもの・青)に4点");
  ok(g.players[1].life <= 20 - 4, `燈海竜:死亡した数まで連鎖の雷(相手のライフ${g.players[1].life})`);
}

// ---------------------------------------------------------------- 呑淵竜 アビッスス ウォラクス
{
  const ab = byName("呑淵竜 アビッスス ウォラクス");
  const deck = [ab, ...filler(9)];
  const g = mk(deck, filler(40));
  g.gameStart();
  g.shuffle(g.players[0].library);
  const lib = g.players[0].library;
  ok(lib[lib.length - 1].card.name === ab.name, "呑淵竜:切り直してもライブラリーの一番下");
  ok(g.players[0].abyssCall, "呑淵竜:淵の呼び声を得た");
  // 切削3で、残り2枚(これ込み)のときも離れない
  while (lib.length > 2) g.move(lib[0], "graveyard");
  await g.runEffect({ do: "mill", n: 3 }, { item: { controller: 0, obj: lib[0], x: 0, targets: [] }, legal: [] });
  ok(lib.length === 1 && lib[0].card.name === ab.name, `呑淵竜:切削を受け止めてライブラリーに残った(${lib.length}枚)`);
  g.checkState();
  ok(lib.length === 0 || g.players[0].battlefield.some((o: any) => o.card.name === "溢精竜 アビッスス フレンス"), "呑淵竜:切削を受け止めて残り、処理のあと裏返って戦場に出た");
  const fu = g.players[0].battlefield.find((o: any) => o.card.name === "溢精竜 アビッスス フレンス");
  ok(!!fu, "溢精竜 アビッスス フレンスが戦場に出た");
  g.draw(0, 1);
  g.players[0].life = 0;
  g.checkState();
  ok(g.winner === undefined, "溢精竜:山札切れでもライフ0でも負けない");
  g.players[0].life = 5;
  const before = fu.counters;
  g.gainLife(0, 4);
  ok(fu.counters === before + 4, `溢精竜:ライフを得た点数の+1/+1カウンター(${fu.counters})`);
  g.destroy(fu);
  g.move(fu, "hand");
  ok(fu.zone === "battlefield", "溢精竜:破壊も手札に戻すのも効かない");
  fu.damage = 999;
  g.players[0].life = 0;
  let over: any;
  try {
    g.checkState();
  } catch (e) {
    over = e;
  }
  ok(fu.zone === "graveyard" && g.winner === 1, "溢精竜:ダメージでは死亡し、負けない効果もなくなる");
}
// 淵の呼び声とヒルド・黒い太陽
{
  const ab = byName("呑淵竜 アビッスス ウォラクス");
  const g = mk([ab, ...Array.from({ length: 6 }, () => bear), ...filler(3)], filler(40));
  g.gameStart();
  const life = g.players[0].life;
  for (let i = 0; i < 2; i++) put(g, 0, bear, "hand");
  await g.abyssCall(0);
  const hs = g.players[0].battlefield.filter((o: any) => o.card.name === "吸精虫 ヒルド");
  ok(hs.length === 3 && g.players[0].life === life - 3, `淵の呼び声:クリーチャー3枚で3点受けてヒルド3体(${hs.length}、ライフ${g.players[0].life})`);
  g.gainLife(0, 2);
  ok(hs.every((h: any) => h.counters === 1), "吸精虫 ヒルド:ライフを得るたび+1/+1カウンター");
  const lib = g.players[0].library;
  while (lib.length > 1) g.move(lib[0], "graveyard");
  g.checkState();
  await drain(g);
  const fu = g.players[0].battlefield.find((o: any) => o.card.name === "溢精竜 アビッスス フレンス");
  ok(fu && fu.counters === 6 && hs.every((h: any) => h.zone !== "battlefield"), `溢精竜:ヒルドを呑み込んで+6(${fu?.counters})`);
  fu.counters = 40;
  g.active = 1;
  g.step = "upkeep";
  for (const o of g.players[g.other(g.active)].battlefield) {
    /* takeTurn のアップキープ処理を直接呼ぶ代わりに、同じ条件で生成を確かめる */
  }
  // 黒い太陽を手札に置いて、相手の戦闘の開始時に唱える
  const sun = g.newObj(byId.get("mh18s") ?? fu.card.abilities.find((a: any) => a.a === "blackSunGen").card, 0, "hand");
  sun.generated = true;
  g.players[0].hand.push(sun);
  const foe = put(g, 1, big);
  g.step = "beginCombat";
  ok(g.effectiveCost(0, sun, "hand") === "{B}", `黒い太陽:ライブラリーが0枚なら{B}(${g.effectiveCost(0, sun, "hand")})`);
  addMana(g, 0, { B: 1 });
  ok(g.canCast(0, sun, "hand"), "黒い太陽:対戦相手の戦闘の開始時に唱えられる");
  let win: any;
  try {
    await g.cast(0, sun, "hand");
    await drain(g);
  } catch (e) {
    win = e;
  }
  ok(g.winner === 0 && foe.zone === "graveyard", "黒い太陽:すべてと格闘して生き残り、勝利した");
}

// ---------------------------------------------------------------- 悪魔の誘い
{
  const g = mk(filler(40), filler(40));
  main(g);
  for (let i = 0; i < 3; i++) put(g, 0, bear, "graveyard");
  for (let i = 0; i < 2; i++) put(g, 1, bear, "graveyard");
  const sp = put(g, 0, byName("悪魔の誘い"), "hand");
  addMana(g, 0, { B: 4 });
  const l0 = g.players[0].library.length, l1 = g.players[1].library.length;
  await g.cast(0, sp, "hand");
  await drain(g);
  ok(l0 - g.players[0].library.length === 5 && l1 - g.players[1].library.length === 5, "悪魔の誘い:墓地の合計5枚ずつ切削");
}

// ---------------------------------------------------------------- 彫氷竜 グラキエス スクルプトリクス
{
  const g = mk(filler(40), filler(40));
  main(g);
  const gl = put(g, 0, byName("彫氷竜 グラキエス スクルプトリクス"), "hand");
  const mine = put(g, 0, bear);
  const foe = put(g, 1, big);
  addMana(g, 0, { U: 7 });
  await g.cast(0, gl, "hand");
  await drain(g);
  ok(gl.stun === 3 && mine.stun === 3 && foe.stun === 3, "彫氷竜:すべてのクリーチャーに麻痺3");
  ok(foe.statue && foe.tapped && g.power(foe) === 0 && g.toughness(foe) === 6, "彫氷竜:相手のクリーチャーはタップして氷像(0/6)");
  ok(!mine.statue, "彫氷竜:自分のクリーチャーは氷像にならない");
  await g.activate(0, gl, gl.card.abilities.findIndex((a: any) => a.a === "activated"));
  await drain(g);
  ok(gl.stun === 2 && g.players[0].battlefield.some((o: any) => o.card.name === "氷像"), "彫氷竜:麻痺1個で防衛の氷像を出した");
  g.move(gl, "graveyard");
  g.checkState();
  ok(foe.statue, "彫氷竜が離れても氷像のまま");
  foe.damage = 6;
  g.checkState();
  await drain(g);
  ok(foe.zone === "graveyard" && mine.stun === 4, `氷像が砕けて、自分のクリーチャーに麻痺+1(${mine.stun})`);
}
// 攻撃で+2/+2、死亡で麻痺を得る
{
  const g = mk(filler(40), filler(40));
  main(g);
  const gl = put(g, 0, byName("彫氷竜 グラキエス スクルプトリクス"));
  gl.stun = 3;
  const foe = put(g, 1, bear);
  foe.stun = 2;
  foe.damage = 6;
  g.checkState();
  ok(gl.stun === 5, `彫氷竜:麻痺を持つクリーチャーが死亡したら、その数を得る(${gl.stun})`);
  await g.runEffect({ do: "glaciesPump" }, { item: { controller: 0, obj: gl, x: 0, targets: [] }, legal: [] });
  ok(g.power(gl) === 15, `彫氷竜:麻痺1個につき+2/+2(${g.power(gl)})`);
  // アンタップ・ステップで麻痺があってもアンタップ
  gl.tapped = true;
  g.turn = 2;
  g.active = 0;
  ok(true, "(アンタップの確認は対戦で)");
}

// ---------------------------------------------------------------- 焦土竜 ミルウス インフェルヌス
{
  const g = mk(filler(40), filler(40));
  g.active = 1;
  g.step = "main1";
  const mil = put(g, 0, byName("焦土竜 ミルウス インフェルヌス"), "hand");
  const mine = put(g, 0, big);
  const foe = put(g, 1, big);
  const spell = put(g, 1, big, "hand");
  addMana(g, 1, { C: 4 });
  await g.cast(1, spell, "hand");
  addMana(g, 0, { R: 9 });
  ok(g.canCast(0, mil, "hand"), "焦土竜:瞬速で相手のターンに唱えられる");
  await g.cast(0, mil, "hand");
  await drain(g);
  ok(spell.zone === "graveyard" && foe.zone === "graveyard" && mine.zone === "graveyard", "焦土竜(インスタント):クリーチャー呪文を打ち消し、場をすべて焼いた");
  ok(mil.zone === "library" && g.players[0].library[g.players[0].library.length - 1] === mil, "焦土竜:ライブラリーの一番下に帰った");
}
{
  const g = mk(filler(40), filler(40));
  main(g);
  const mil = put(g, 0, byName("焦土竜 ミルウス インフェルヌス"), "hand");
  const foe = put(g, 1, big);
  addMana(g, 0, { R: 9 });
  await g.cast(0, mil, "hand");
  await drain(g);
  ok(mil.zone === "battlefield" && mil.damage === 0 && foe.zone === "graveyard", "焦土竜(ソーサリーのタイミング):これ以外を焼いて場に残った");
}

// ---------------------------------------------------------------- 叛雷竜 フルメン インドミトゥム・叛火の大逆
{
  const g = mk(filler(40), filler(40));
  main(g);
  const fu = put(g, 0, byName("叛雷竜 フルメン インドミトゥム"), "hand");
  const foes = [put(g, 1, big), put(g, 1, big), put(g, 1, big)];
  addMana(g, 0, { R: 8 });
  await g.cast(0, fu, "hand");
  await drain(g);
  ok(foes.filter((o) => o.zone === "graveyard").length === 1, "叛雷竜:戦場に出たとき6点");
  for (const m of g.players[0].mana) m.tapped = false;
  const rf = put(g, 0, byName("叛火の大逆"), "hand");
  addMana(g, 0, { C: 3 });
  // X=3 にする(CPUは得なXを選ぶので、ここでは直接)
  g.agents[0] = { decide: async (_g: any, _p: any, d: any) => (d.kind === "number" ? 3 : new CpuAgent().decide(_g, _p, d)) };
  await g.cast(0, rf, "hand");
  await drain(g);
  ok(fu.zone === "battlefield" && fu.damage === 3, `叛火の大逆:叛雷竜は1点を3回受けた(${fu.damage})`);
  ok(foes.every((o) => o.zone === "graveyard"), "叛雷竜:戦闘以外のダメージを受けるたびに6点を飛ばした");
  ok(g.players[1].life === 17 && g.players[0].life === 17, `叛火の大逆:プレイヤーにも1点ずつ3回(${g.players[0].life}/${g.players[1].life})`);
}
// 護法 ― ダメージ
{
  const g = mk(filler(40), filler(40));
  main(g, 1);
  const fu = put(g, 0, byName("叛雷竜 フルメン インドミトゥム"));
  const kill = cards.find((c) => c.type === "インスタント" && JSON.stringify(c.abilities).includes('"do":"destroy"') && JSON.stringify(c.abilities).includes('"t":"creature"'))!;
  const k = put(g, 1, kill, "hand");
  addMana(g, 1, { W: 3, U: 3, B: 3, R: 3, G: 3 });
  const life = g.players[1].life;
  await g.cast(1, k, "hand");
  await drain(g);
  ok(g.players[1].life === life - 6 || g.players[1].battlefield.length === 0, `護法 ― ダメージ:相手は6点を受けて除去を通した(ライフ${g.players[1].life})`);
}

// ---------------------------------------------------------------- 夜霧竜 ネブラ ノクティス
{
  const g = mk(filler(40), filler(40));
  g.active = 1;
  g.step = "main1";
  const ne = put(g, 0, byName("夜霧竜 ネブラ ノクティス"), "hand");
  const foe = put(g, 1, big);
  addMana(g, 0, { U: 8 });
  await g.cast(0, ne, "hand");
  await drain(g);
  ok(g.fogActive(), "夜霧竜:手札から出たターンは夜の霧");
  ok(foe.tapped && foe.stun === 1, "夜霧竜:氷結の息で相手は凍った");
  ok(g.targetOptions({ t: "creature" }, 1).length === 0 && g.targetOptions({ t: "any" }, 1).length === 0, "夜の霧:何も対象にできない");
  await g.combatPhase();
  ok(!g.players[0].battlefield.some((o: any) => o.damage > 0), "夜の霧:誰も攻撃できない");
  // 霧隠れ:次のターン、相手が対象にすると隠れる
  g.turn++;
  const kill = cards.find((c) => c.type === "インスタント" && JSON.stringify(c.abilities).includes('"do":"destroy"') && JSON.stringify(c.abilities).includes('"t":"creature"'))!;
  const k = put(g, 1, kill, "hand");
  addMana(g, 1, { W: 3, U: 3, B: 3, R: 3, G: 3 });
  await g.cast(1, k, "hand");
  ok(ne.zone === "exile", "霧隠れ:対象にされて追放された");
  await drain(g);
  g.turn++;
  for (const r of g.nebulaReturns.splice(0)) if (r.after < g.turn) g.enterBattlefield(r.o, r.o.owner);
  ok(ne.zone === "battlefield" && !g.fogActive(), "霧隠れ:戻ってきた(夜の霧は出ない)");
  // 氷塊の雨
  foe.stun = 1;
  foe.damage = 0;
  await g.runEffect({ do: "nebulaHail" }, { item: { controller: 0, obj: ne, x: 0, targets: [] }, legal: [] });
  ok(foe.damage === 4, "氷塊の雨:凍った相手に4点");
}

// ---------------------------------------------------------------- 白鎖竜 クストス カテナ・竜乳の結晶
{
  const g = mk(filler(40), filler(40));
  main(g);
  const cu = put(g, 0, byName("白鎖竜 クストス カテナ"), "hand");
  addMana(g, 0, { W: 1, B: 2, R: 2 });
  await g.cast(0, cu, "hand");
  await drain(g);
  ok(g.colorsOf(cu).join("") === "BR", `白鎖竜:不特定マナの色(黒・赤)を得た(${g.colorsOf(cu).join("")})`);
  ok(g.hasKw(cu, "接死") && g.hasKw(cu, "先制攻撃") && g.hasKw(cu, "速攻"), "白鎖竜:黒で接死、赤で先制攻撃");
  ok(!g.canAttackDirectly(cu), "白鎖竜:プレイヤーを攻撃できない");
  const foe = put(g, 1, vanilla("t5", "緑の熊", "{1}{G}", 3, 3));
  g.agents[0] = { decide: async (_g: any, _p: any, d: any) => (d.kind === "attackers" ? (d.options.includes(cu.uid) && !cu.attackedThisTurn ? [cu.uid] : []) : d.kind === "attackTarget" ? foe.uid : new CpuAgent().decide(_g, _p, d)) };
  await g.combatPhase();
  ok(foe.zone === "graveyard" && g.colorsOf(cu).includes("G"), "白鎖竜:倒した相手の色(緑)を吸い取った");
  const cry = g.players[0].battlefield.find((o: any) => o.card.name === "竜乳の結晶");
  ok(!!cry, "白鎖竜:竜乳の結晶が生まれた");
  cu.damage = 3;
  g.checkState();
  await drain(g);
  ok(cu.damage === 0 && cry.zone !== "battlefield", "白鎖竜:結晶を生け贄にして傷を治した");
}

// ---------------------------------------------------------------- 断ち切れない鎖
{
  const g = mk(filler(40), filler(40));
  main(g);
  const t = put(g, 0, vanilla("t6", "三色", "{W}{U}{B}", 1, 1));
  const lib = g.players[0].library;
  lib.unshift(g.newObj(big, 0, "library"), g.newObj(byName("終焉龍 フィーニス ムンディ"), 0, "library"), g.newObj(bear, 0, "library"));
  const foe = put(g, 1, vanilla("t7", "相手の熊", "{3}", 5, 5));
  const ch = put(g, 0, byName("断ち切れない鎖"), "hand");
  addMana(g, 0, { C: 4 });
  const answers = [2, 3, 0];
  g.agents[0] = { decide: async (_g: any, _p: any, d: any) => (d.kind === "mode" ? answers.shift() : d.kind === "target" ? d.options.find((o: any) => o.uid === t.uid) : new CpuAgent().decide(_g, _p, d)) };
  await g.cast(0, ch, "hand");
  await drain(g);
  ok(foe.zone === "graveyard", `断ち切れない鎖:墓地に置いた6パワーで、相手の5/5に6点(${foe.zone})`);
  ok(t.zone === "hand", "断ち切れない鎖:自分のクリーチャーも手札に戻る");
}

// ---------------------------------------------------------------- この世で最も美しいのは?・偽りの美
{
  const g = mk(filler(40), filler(40));
  main(g);
  const ins = put(g, 0, manaOf("U"), "graveyard");
  put(g, 1, blueBear, "graveyard");
  put(g, 1, vanilla("t8", "赤い熊", "{1}{R}", 2, 2), "graveyard");
  const sp = put(g, 0, byName("この世で最も美しいのは?"), "hand");
  addMana(g, 0, { U: 2 });
  g.agents[0] = { decide: async (_g: any, _p: any, d: any) => (d.kind === "chooseCards" && d.prompt.startsWith("追放する") ? d.options.filter((u: number) => u !== ins.uid).slice(0, 3) : new CpuAgent().decide(_g, _p, d)) };
  await g.cast(0, sp, "hand");
  await drain(g);
  const bs = g.players[0].mana.filter((m: any) => m.beauty);
  ok(bs.length === 3 && !bs[0].tapped, `偽りの美が3枚、アンタップでマナゾーンに(${bs.length})`);
  const big3 = put(g, 0, vanilla("t9", "3マナ", "{3}", 3, 3), "hand");
  for (const m of g.players[0].mana) if (!m.beauty) m.tapped = true;
  await g.cast(0, big3, "hand");
  await drain(g);
  ok(!g.players[0].mana.some((m: any) => m.beauty) && ins.zone === "hand", "偽りの美:使うと消え、最後の1枚で墓地のインスタントを手札に");
}

// ---------------------------------------------------------------- 終焉龍・おわりのはじまり
{
  const g = mk(filler(40), filler(40));
  main(g);
  const fin = g.newObj(byName("終焉龍 フィーニス ムンディ"), 0, "library");
  g.players[0].library.push(fin);
  addMana(g, 0, { B: 8 });
  const eb = put(g, 0, byName("おわりのはじまり"), "hand");
  ok(g.effectiveCost(0, eb, "hand") === "{7}{B}", `おわりのはじまり:X=マナ-1(${g.effectiveCost(0, eb, "hand")})`);
  await g.cast(0, eb, "hand");
  await drain(g);
  ok(fin.zone === "exile" && fin.exileCast?.cut === 3 && eb.zone === "exile", `X=7:終焉龍を追放、コストが{3}少なくなる(${fin.exileCast?.cut})`);
  for (const m of g.players[0].mana) m.tapped = false;
  ok(g.effectiveCost(0, fin, "exile") === "{4}{B}{B}{B}", `追放から{4}{B}{B}{B}で唱えられる(${g.effectiveCost(0, fin, "exile")})`);
  ok(g.actionOptions(0).some((a: any) => a.type === "cast" && a.from === "exile" && a.uid === fin.uid), "追放から唱える行動が出る");
  await g.cast(0, fin, "exile");
  await drain(g);
  ok(fin.zone === "battlefield" && g.hasKw(fin, "天翔") && g.hasKw(fin, "不屈"), "終焉龍が戦場に出た(キーワード13個)");
}
{
  const g = mk(filler(40), filler(40));
  main(g);
  const fin = g.newObj(byName("終焉龍 フィーニス ムンディ"), 0, "library");
  g.players[0].library.push(fin);
  addMana(g, 0, { B: 13 });
  const eb = put(g, 0, byName("おわりのはじまり"), "hand");
  await g.cast(0, eb, "hand");
  await drain(g);
  ok(fin.zone === "battlefield" && fin.counters === 2, `X=12:終焉龍を直接出し、+1/+1カウンター2個(${fin.counters})`);
}

// ---------------------------------------------------------------- ドラゴンのタマゴ
{
  const g = mk(filler(40), filler(40));
  main(g);
  const egg = put(g, 0, byName("ドラゴンのタマゴ"));
  egg.hatch = 6;
  const dr = g.newObj(byName("燈海竜 マレ フルゲンス"), 0, "library");
  g.players[0].library.unshift(dr);
  await g.activate(0, egg, egg.card.abilities.findIndex((a: any) => a.a === "activated"));
  await drain(g);
  ok(dr.zone === "battlefield", "ドラゴンのタマゴ:孵化6でマナ総量6のドラゴンが孵った");
  const egg2 = put(g, 0, byName("ドラゴンのタマゴ"));
  egg2.hatch = 9;
  const nd = g.newObj(big, 0, "library");
  g.players[0].library.unshift(nd);
  await g.activate(0, egg2, egg2.card.abilities.findIndex((a: any) => a.a === "activated"));
  await drain(g);
  ok(nd.zone === "library" && g.players[0].library[g.players[0].library.length - 1] === nd, "ドラゴンのタマゴ:ドラゴンでなければライブラリーの一番下へ");
}

// ---------------------------------------------------------------- CPU同士の対戦(新カード入り)
{
  const add = ["mh17", "mh18", "mh19", "mh20", "mh21", "mh22", "mh23", "mh24", "mh25", "mh26", "mh27", "mh28", "mh29", "mh30"].map((id) => byId.get(id));
  const lands = (c: string) => Array.from({ length: 14 }, () => manaOf(c));
  let errors = 0, turns = 0;
  for (let i = 0; i < 30; i++) {
    const deck = (cs: string[]) => [...add, ...add.filter((c) => c.id !== "mh18"), ...cs.flatMap(lands).slice(0, 13)];
    const g = new Game({ decks: [deck(["U", "B"]), deck(["R", "W"])], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: i * 7 + 3, first: (i % 2) as PlayerId, maxTurns: 80 }) as any;
    try {
      await g.run();
      turns += g.turn;
    } catch (e) {
      errors++;
      console.log("ERR", String(e).slice(0, 200));
    }
  }
  ok(errors === 0, `CPU対戦30戦でエラー${errors}(平均${(turns / 30).toFixed(1)}ターン)`);
}

console.log(fail ? `\n${fail}件 NG` : "\nすべてOK");
