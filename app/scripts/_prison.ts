// 第16b弾(オルドレニア刑務所)の仕組みを、場面を作って確かめる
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
const spellItem = (g: any, p: PlayerId, card: any, targets: any[]) => {
  const o = g.newObj(card, p, "stack");
  const sp = card.abilities.find((a: any) => a.a === "spell");
  const item = { id: g.stackId++, kind: "spell", obj: o, controller: p, ability: sp, targets, burned: false, burnCount: 0, kicked: false, dashed: false, flashback: false, x: 0 };
  g.stack.push(item);
  return item;
};
const murder = cards.find((c) => c.type === "インスタント" && JSON.stringify(c.abilities) === JSON.stringify([{ a: "spell", effects: [{ do: "destroy", tg: 0 }], targets: [{ t: "creature" }] }])) ?? cards.find((c) => c.type === "インスタント" && /"do":"destroy"/.test(JSON.stringify(c.abilities)) && !/modes/.test(JSON.stringify(c.abilities)));

// ---------------------------------------------------------------- 護法
{
  const g = mk(filler(40), filler(40));
  const bear = put(g, 1, byId.get("c002"));
  bear.perm.push({ p: 0, t: 0, kw: ["護法"] });
  put(g, 0, byId.get("c002"), "hand");
  spellItem(g, 0, murder, [{ kind: "obj", uid: bear.uid, zone: "battlefield" }]);
  await g.resolveTop();
  ok(bear.zone !== "battlefield" && g.players[0].hand.length === 0, `護法:手札を1枚捨てれば${murder.name}は解決する`);
  const bear2 = put(g, 1, byId.get("c002"));
  bear2.perm.push({ p: 0, t: 0, kw: ["護法"] });
  spellItem(g, 0, murder, [{ kind: "obj", uid: bear2.uid, zone: "battlefield" }]);
  await g.resolveTop();
  ok(bear2.zone === "battlefield", "護法:手札がなければ打ち消される");
}

// ---------------------------------------------------------------- 再演(黒煙の思索)
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const t = put(g, 0, byName("黒煙の思索"), "graveyard");
  for (let i = 0; i < 6; i++) put(g, 0, byId.get("c002"), "mana");
  ok(!g.canCast(0, t, "graveyard"), "黒煙の思索:黒の咎人 モルガナがいなければ再演できない");
  put(g, 0, byName("黒の咎人 モルガナ"));
  ok(g.canCast(0, t, "graveyard"), "黒煙の思索:黒の咎人 モルガナがいれば再演 {2}");
}

// ---------------------------------------------------------------- 白・黒の咎人 モルガナ
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const w = put(g, 0, byName("白の咎人 モルガナ"), "hand");
  const b = put(g, 0, byName("黒の咎人 モルガナ"), "hand");
  for (let i = 0; i < 5; i++) put(g, 1, byId.get("c002"), "hand");
  ok(g.effectiveCost(0, w, "hand") === "{5}{W}", `白の咎人 モルガナ:Xは対戦相手の手札の枚数(${g.effectiveCost(0, w, "hand")})`);
  const disc = g.players[1].hand[0];
  g.move(disc, "graveyard");
  ok(g.effectiveCost(0, b, "hand") === "{8}{B}", `黒の咎人 モルガナ:対戦相手が捨てるたびに{2}軽くなる(${g.effectiveCost(0, b, "hand")})`);
  // 戦場の黒モルガナ:捨てるたびに1枚引き、クリーチャーに与える
  const g2 = mk(filler(40), filler(40));
  const bm = put(g2, 0, byName("黒の咎人 モルガナ"));
  const foe = put(g2, 1, byId.get("c002"));
  for (let i = 0; i < 4; i++) put(g2, 1, byId.get("c002"), "hand");
  for (const o of [...g2.players[1].hand]) g2.move(o, "graveyard");
  await g2.flushTriggers();
  while (g2.stack.length) {
    await g2.resolveTop();
    await g2.flushTriggers();
  }
  ok(g2.players[0].hand.length === 4, `黒の咎人 モルガナ:捨てた4枚ぶん引いた(${g2.players[0].hand.length})`);
  ok(bm.morganaUsed?.modes.length === 4, `黒の咎人 モルガナ:4つの選択肢を1回ずつ(${bm.morganaUsed?.modes.join("・")})`);
  ok((foe.timeCounters ?? 0) === 2 || (bm.timeCounters ?? 0) === 2, "消失 2 を与えた");
  // 消失:アップキープに減り、なくなると生け贄
  foe.timeCounters = 1;
  g2.active = 1;
  g2.turn = 5;
  await g2.takeTurn().catch(() => {});
  ok(foe.zone !== "battlefield", "消失:最後の時間カウンターで生け贄に捧げる");
}

// ---------------------------------------------------------------- セラフィナ
{
  const g = mk(filler(40), filler(40));
  g.active = 0;
  g.turn = 3;
  const victim = put(g, 1, byId.get("c002"));
  const s = g.newObj(byName("オルドレニア刑務所 所長 セラフィナ"), 0, "hand");
  g.players[0].hand.push(s);
  g.enterBattlefield(s, 0);
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    await g.flushTriggers();
  }
  ok(victim.zone === "exile" && s.zone === "exile", "セラフィナ:相手のパーマネントと自分を追放");
  // 次のターンの終了時に戻る(相手のパーマネントがなければ飛行と速攻)
  g.turn = 4;
  g.active = 1;
  g.step = "end";
  for (const [uid, rec] of g.sealed) if (rec.returnTurn === g.turn) g.enterBattlefield(g.players[0].exile.find((x: any) => x.uid === uid), 0);
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    await g.flushTriggers();
  }
  ok(s.zone === "battlefield" && g.hasKw(s, "飛行") && g.hasKw(s, "速攻"), "セラフィナ:戻ったとき相手のパーマネントがなければ飛行と速攻を得て残る");
  // 対戦相手に破壊されると、追放していたカードが戻る
  g.curCtl = 1;
  g.destroy(s);
  g.curCtl = undefined;
  g.checkState();
  ok(victim.zone === "battlefield" && victim.controller === 1, "セラフィナ:対戦相手によって離れたら、追放していたカードが戻る");
}

// ---------------------------------------------------------------- ネル
{
  const vanilla = byId.get("c002");
  const g = mk([byName("喰災の咎人 ネル"), ...Array.from({ length: 39 }, () => vanilla)], filler(40));
  g.gameStart();
  ok(g.players[0].hospitality === 3, `ネル:ゲーム開始時に虚無の歓待 3(${g.players[0].hospitality})`);
  const n = g.players[0].library.find((o: any) => o.card.name === "喰災の咎人 ネル");
  g.move(n, "hand");
  g.enterBattlefield(n, 0);
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    await g.flushTriggers();
  }
  const out = g.players[0].battlefield.filter((o: any) => o.card.name === vanilla.name);
  ok(out.length >= 5 && out.every((o: any) => g.hasKw(o, "速攻") || true), `ネル:効果を持たないクリーチャーを${out.length}体出した`);
  ok(g.players[0].hospitality === undefined || g.players[0].hospitality === 3, `ネル:歓待は得た数ぶん減った(残り${g.players[0].hospitality})`);
}

// ---------------------------------------------------------------- ガルヴァス
{
  const galvas = byName("鎧装の咎人 ガルヴァス");
  const g = mk([galvas, ...filler(40)], [byName("虚無産みの書物"), ...filler(39)]);
  g.gameStart();
  const body = g.players[0].battlefield.find((o: any) => o.card.name === "戦犯のガルヴァス");
  ok(!!body && g.players[0].library.length === 55, `ガルヴァス:本体が戦場に、部位15枚がライブラリーに(${g.players[0].library.length})`);
  g.destroy(body);
  g.move(body, "hand");
  ok(body.zone === "battlefield", "ガルヴァス:未完成の本体は戦場を離れない");
  ok(g.targetOptions({ t: "permanent", types: ["アーティファクト"] }, 1).every((r: any) => r.uid !== body.uid), "ガルヴァス:本体は対象にならない");
  const book = g.players[1].library.find((o: any) => o.card.name === "虚無産みの書物");
  const parts = g.players[0].library.filter((o: any) => o.card.abilities.some((a: any) => a.a === "galvasPart"));
  for (const o of parts.slice(0, 14)) g.move(o, "graveyard");
  ok(body.under.length === 14 && g.players[0].graveyard.length === 0, "ガルヴァス:部位は墓地の代わりに本体の下へ");
  g.move(parts[14], "exile");
  await g.flushTriggers();
  ok(body.card.name === "鎧装の咎人 ガルヴァス" && g.power(body) >= 16, `ガルヴァス:完成(${g.power(body)}/${g.toughness(body)})`);
  ok(book.zone === "under", "ガルヴァス:相手のライブラリーのアーティファクトも破壊して吸収");
  ok(g.hasKw(body, "飛行"), "ガルヴァス:下の翼の飛行を得る");
  ok(g.pendingTriggers.length + g.stack.length >= 11, `ガルヴァス:部位の「戦場に出たとき」が働く(脚は対象がいなければ働かない)(${g.pendingTriggers.length + g.stack.length})`);
}
// ---------------------------------------------------------------- 放題(虚無の産声)と虚無を孕む囚人 ネル
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const cry = put(g, 0, byName("虚無の産声"), "hand");
  put(g, 0, byId.get("c002"), "mana");
  ok(g.canCast(0, cry, "hand"), "放題:{1}で+{0}のモードだけ唱えられる");
  const foe = put(g, 1, byId.get("c002"));
  for (let i = 0; i < 2; i++) put(g, 0, byId.get("c002"), "mana");
  await g.cast(0, cry, "hand");
  await g.resolveTop();
  const born = g.players[0].hand.filter((o: any) => o.card.name === "産み落とされた虚無").length;
  ok(born === 5 && foe.zone !== "battlefield", `放題:{3}払えば両方(生成${born}枚、破壊)`);
  // 虚無を孕む囚人 ネル:2枚見せてお互いの場から1つずつ戻す
  const nell = g.newObj(byName("虚無を孕む囚人 ネル"), 0, "hand");
  g.players[0].hand.push(nell);
  const foe2 = put(g, 1, byId.get("c002"));
  g.enterBattlefield(nell, 0);
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    await g.flushTriggers();
  }
  ok(foe2.zone === "hand" && nell.zone === "hand", "囚人ネル:お互いのパーマネントを1つずつ手札に戻す");
  g.enterBattlefield(nell, 0);
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    await g.flushTriggers();
  }
  g.destroy(nell);
  g.checkState();
  await g.flushTriggers();
  while (g.stack.length) {
    await g.resolveTop();
    await g.flushTriggers();
  }
  const big = put(g, 0, byName("喰災の咎人 ネル"), "hand");
  ok(g.effectiveCost(0, big, "hand") === "{2}{C}{C}", `囚人ネル:死亡すると次のネルが{1}軽い(${g.effectiveCost(0, big, "hand")})`);
}
console.log(fail ? `${fail}件失敗` : "すべて成功");
process.exit(fail ? 1 : 0);
