// 第17弾(大いなる竜たち)の仕組みを、場面を作って確かめる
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
const one = { id: "t1", name: "テスト兵", cost: "{1}", type: "クリーチャー", power: 1, toughness: 1, rarity: "コモン", abilities: [], text: [] };
const bear = { id: "t2", name: "テスト熊", cost: "{2}", type: "クリーチャー", power: 2, toughness: 2, rarity: "コモン", abilities: [], text: [] };
const manaOf = (color: string) => cards.find((c) => c.cost === `{${color}}` && c.type === "インスタント")!;
const addMana = (g: any, p: PlayerId, spec: Record<string, number>) => {
  for (const [col, n] of Object.entries(spec)) for (let i = 0; i < n; i++) put(g, p, col === "C" ? byId.get("c002") : manaOf(col), "mana");
};
const draw2 = byId.get("u007");

// ---------------------------------------------------------------- 赤冠龍 チチルウェイ・歌えや踊れ!・果敢
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const chi = put(g, 0, byName("赤冠龍 チチルウェイ"), "hand");
  const ones = [put(g, 0, one), put(g, 0, one), put(g, 0, one)];
  ones[0].sick = true;
  ok(g.effectiveCost(0, chi, "hand") === "{2}{R}", `チチルウェイ:元々のパワー1を3体タップすると{3}軽い(${g.effectiveCost(0, chi, "hand")})`);
  addMana(g, 0, { R: 3 });
  await g.cast(0, chi, "hand");
  ok(ones.every((o) => o.tapped), "チチルウェイ:召喚酔いのものも含めてタップした");
  await drain(g);
  ok(chi.zone === "battlefield", "チチルウェイが戦場に出た");
  for (const o of ones) o.tapped = false;
  for (const m of g.players[0].mana) m.tapped = false;
  const sing = put(g, 0, byName("歌えや踊れ！"), "hand");
  ok(g.effectiveCost(0, sing, "hand") === "{R}", `歌えや踊れ!:チチルウェイで{2}軽い(${g.effectiveCost(0, sing, "hand")})`);
  const foe = put(g, 1, bear);
  foe.perm.push({ p: 0, t: 20, kw: [] });
  const life = g.players[1].life;
  await g.cast(0, sing, "hand");
  await drain(g);
  const dealt = life - g.players[1].life + foe.damage;
  ok(dealt === 4, `歌えや踊れ!:本体1回とコピー3回で4点(${dealt})`);
  ok(g.power(ones[0]) === 5 && g.power(chi) === 10, `果敢:唱えた本体とコピー3回で+4/+4(${g.power(ones[0])}、チチルウェイ${g.power(chi)})`);
}

// ---------------------------------------------------------------- 耽読竜 リベル ウォルクリス
{
  const g = mk(filler(40), filler(40));
  const lib = g.players[0].library;
  // 自分のライブラリーの上3枚のうち1枚がインスタント
  lib.unshift(g.newObj(draw2, 0, "library"));
  const opp = g.players[1].library;
  opp.splice(5, 0, g.newObj(draw2, 1, "library"));
  const liber = g.newObj(byName("耽読竜 リベル ウォルクリス"), 0, "limbo");
  g.enterBattlefield(liber, 0, false, 3);
  liber.x = 3;
  await drain(g);
  ok(g.players[0].graveyard.length === 3, `リベル:自分のライブラリーを3枚切削(${g.players[0].graveyard.length})`);
  ok(g.players[1].graveyard.length === 41, `リベル:相手はインスタントかソーサリーが3枚離れるまで(1枚しかないので全部)切削(${g.players[1].graveyard.length})`);
  ok(liber.counters === 2, `リベル:インスタントが墓地に2枚置かれ、+1/+1カウンター2個(${liber.counters})`);
}

// ---------------------------------------------------------------- 耽美竜 パピリオニッサ キュアネア
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const papi = put(g, 0, byName("耽美竜 パピリオニッサ キュアネア"), "hand");
  for (let i = 0; i < 3; i++) put(g, 0, draw2, "graveyard");
  ok(g.effectiveCost(0, papi, "hand") === "{3}{U}{U}", `パピリオニッサ:墓地のインスタント3枚で{3}軽い(${g.effectiveCost(0, papi, "hand")})`);
  addMana(g, 0, { U: 5 });
  await g.cast(0, papi, "hand");
  ok(g.players[0].exile.length === 3, "パピリオニッサ:3枚を追放した");
  const hand0 = g.players[0].hand.length;
  await drain(g);
  ok(papi.zone === "battlefield" && papi.counters === 3, `パピリオニッサ:+1/+1カウンター3個で出た(${papi.counters})`);
  ok(g.players[0].hand.length === hand0 + 2, `パピリオニッサ:出たとき、追放した${draw2.name}をタダで唱えた`);
  ok(g.players[0].exile.length === 2 && g.players[0].library.at(-1).card.id === draw2.id, "唱えたカードはライブラリーの一番下へ");
}

// ---------------------------------------------------------------- 霊龍 ウソラワタリ・ミタマオクリ
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const uso = put(g, 0, byName("霊龍 ウソラワタリ"), "hand");
  g.players[0].ownKills = 2;
  ok(g.effectiveCost(0, uso, "hand") === "{4}{W}{W}", `ウソラワタリ:自分のカードで死亡した2枚ぶん{4}軽い(${g.effectiveCost(0, uso, "hand")})`);
  addMana(g, 0, { W: 6 });
  await g.cast(0, uso, "hand");
  await drain(g);
  const copies = () => g.players[1].library.filter((o: any) => o.card.id === "mh01c").length;
  ok(copies() === 2, `ウソラワタリ:出たとき、相手のライブラリーにコピー2枚(${copies()})`);
  // 相手がコピーを引くと、こちらの戦場に出る
  const c0 = g.players[1].library.find((o: any) => o.card.id === "mh01c");
  g.players[1].library.splice(g.players[1].library.indexOf(c0), 1);
  g.players[1].library.unshift(c0);
  g.draw(1, 1);
  g.checkState();
  ok(c0.zone === "battlefield" && c0.controller === 0 && g.players[1].hand.length === 0, "コピーを引いた相手は乗っ取られ、こちらの戦場にコピーが出た(代わりは引かない)");
  await drain(g);
  ok(copies() === 1, `コピーは出たときには生成しない(${copies()})`);
  g.die(c0);
  await drain(g);
  ok(copies() === 3, `コピーが死亡すると、また2枚(${copies()})`);
  // 自分のカードで死亡させた数
  const before = g.players[0].ownKills;
  g.curCtl = 0;
  g.die(uso);
  g.curCtl = undefined;
  ok(g.players[0].ownKills === before + 1, "自分のカードで死亡したウソラワタリを数えた");
  await drain(g);
  ok(copies() === 5, `元のウソラワタリが死亡して2枚(${copies()})`);
  // ミタマオクリ
  const mit = put(g, 0, byName("ミタマオクリ"), "hand");
  addMana(g, 0, { W: 3 });
  for (const m of g.players[0].mana) m.tapped = false;
  const kills = g.players[0].ownKills;
  await g.cast(0, mit, "hand");
  await drain(g);
  ok(copies() === 13, `ミタマオクリ:ウソラワタリとそのコピーが出て死亡し、2×4=8枚(${copies()})`);
  ok(g.players[0].ownKills === kills + 1 && uso.zone === "graveyard", `ミタマオクリ:死なせた分を数え(トークンは数えない)、ウソラワタリは墓地に戻った(${g.players[0].ownKills - kills})`);
}

// ---------------------------------------------------------------- 晨鐘竜 カンパナ アウロラエ
{
  const g = mk(filler(40), filler(40));
  const cam = g.newObj(byName("晨鐘竜 カンパナ アウロラエ"), 0, "limbo");
  const small = put(g, 1, bear);
  const big = put(g, 1, bear);
  big.perm.push({ p: 3, t: 3, kw: [] });
  g.enterBattlefield(cam, 0);
  await drain(g);
  ok(g.players[0].life === 23 && cam.bells === 1, `鐘1:3点回復(${g.players[0].life})`);
  g.pendingTriggers.push({ obj: cam, ability: cam.card.abilities.find((a: any) => a.on === "upkeep"), controller: 0 });
  await drain(g);
  ok(cam.bells === 2 && [small, big].some((o) => o.tapped && o.freeze), "鐘2:相手のクリーチャーをタップし、アンタップさせない");
  g.pendingTriggers.push({ obj: cam, ability: cam.card.abilities.find((a: any) => a.on === "upkeep"), controller: 0 });
  await drain(g);
  ok(cam.bells === 0 && big.zone === "exile" && small.zone === "battlefield", "鐘3:鐘カウンターを取り除き、パワー最大の相手を追放");
  ok(g.players[0].removedCounters === 3, `取り除いた鐘カウンターを数えた(${g.players[0].removedCounters})`);
}

// ---------------------------------------------------------------- 虚竜 セミソムヌス・目覚まし時計
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const semi = put(g, 0, byName("虚竜 セミソムヌス"), "hand");
  addMana(g, 0, { C: 3 });
  await g.cast(0, semi, "hand");
  await drain(g);
  ok(semi.zone === "battlefield" && semi.tapped && semi.stun === 99, "セミソムヌス:タップ状態で麻痺カウンター99個");
  ok(g.targetOptions({ t: "creature" }, 0).every((r: any) => r.uid !== semi.uid) && g.targetOptions({ t: "creature" }, 1).some((r: any) => r.uid === semi.uid), "コントローラーのカードの対象にならない(相手からはなる)");
  g.sacrifice(semi, 0);
  ok(semi.zone === "battlefield", "コントローラーは生け贄にできない");
  // 相手のターン:コントロールが移り、アンタップの代わりに麻痺が1個減る
  g.active = 1;
  g.turn = 2;
  const t = g.takeTurn().catch(() => {});
  await t;
  ok(semi.zone !== "battlefield" || semi.controller === 1, `相手のターンの最初に相手のものになった(${semi.controller})`);
  ok(semi.zone !== "battlefield" || (semi.stun ?? 0) <= 98, `アンタップの代わりに麻痺カウンターが減った(${semi.stun})`);
  const logs = g.log.map((l: any) => l.text).filter((t: string) => t.includes("寝返り"));
  ok(logs.length === 1, `ターン終了時に無作為の効果:${logs[0]}`);
  // 目覚まし時計
  const g2 = mk(filler(40), filler(40));
  g2.step = "main1";
  g2.active = 0;
  const s2 = g2.newObj(byName("虚竜 セミソムヌス"), 0, "limbo");
  g2.enterBattlefield(s2, 0);
  await drain(g2);
  const clock = put(g2, 0, byName("目覚まし時計"), "hand");
  ok(g2.effectiveCost(0, clock, "hand") === "{20}", "目覚まし時計:最初は{20}");
  g2.players[0].removedCounters = 16;
  g2.players[1].removedCounters = 16;
  ok(g2.effectiveCost(0, clock, "hand") === "{4}", `取り除かれたカウンター16個で{16}軽い(${g2.effectiveCost(0, clock, "hand")})`);
  addMana(g2, 0, { C: 4 });
  await g2.cast(0, clock, "hand");
  ok(g2.players[0].removedCounters === 0 && g2.players[1].removedCounters === 16, "唱えたプレイヤーの数だけ0に戻る");
  await drain(g2);
  ok(!s2.tapped && !s2.stun && g2.power(s2) === 20, `セミソムヌスが目を覚まし、20/20(${g2.power(s2)})`);
  ok(g2.players[0].removedCounters === 0, "目覚まし時計で取り除いたものは数えない");
  g2.active = 0;
  g2.players[0].hand.length = 0;
  // クリンナップでカウンターが戻る(ターン全体を回す代わりに、記録を戻す処理を確かめる)
  ok(g2.alarmRestore.length === 1 && g2.alarmRestore[0].stun === 99, "取り除いたカウンターはターン終了時に戻す予定");
}

// ---------------------------------------------------------------- 誘花竜 フロース フラックス
{
  const g = mk(filler(40), filler(40));
  g.step = "main2";
  g.active = 0;
  const flos = put(g, 0, byName("誘花竜 フロース フラックス"));
  const foe = put(g, 1, bear);
  const idx = flos.card.abilities.findIndex((a: any) => a.a === "activated");
  await g.activate(0, flos, idx);
  await drain(g);
  ok(foe.zone === "under" && flos.under?.length === 1, "フロース フラックス:格闘で倒した相手を下に重ねた");
  ok(g.hasKw(flos, "接死") && g.power(flos) === 3, `下に1枚で接死(+1/+1はつかない:${g.power(flos)}/${g.toughness(flos)})`);
  // 5枚で2枚を残して追放し、トークンのコピー
  for (let i = 0; i < 4; i++) {
    const x = put(g, 1, bear, "graveyard");
    g.putUnder(flos, x);
  }
  await g.flosCheck(flos);
  const toks = g.players[0].battlefield.filter((o: any) => o.token && o.card.id === "mh14");
  ok(flos.under.length === 2 && toks.length === 1, `5枚で2枚を残してトークンのコピー(下${flos.under.length}枚、トークン${toks.length})`);
}

// ---------------------------------------------------------------- 黒煙竜 カリビアン-ティーチ
{
  const g = mk(filler(40), filler(40));
  const teach = g.newObj(byName("黒煙竜 カリビアン-ティーチ"), 0, "limbo");
  g.enterBattlefield(teach, 0);
  await drain(g);
  const carib = g.players[0].battlefield.filter((o: any) => o.card.name === "油骸兵 カリビアン");
  ok(carib.length === 2 && carib.every((o: any) => o.generated), "ティーチ:出たとき、カリビアンを2枚生成して戦場に出した");
  g.dealDamage(null, teach, 10);
  g.destroy(teach);
  g.checkState();
  ok(teach.zone === "battlefield" && teach.damage === 0, "戦闘以外のダメージを受けず、戦闘以外では破壊されない");
  const foe = put(g, 1, bear);
  foe.perm.push({ p: 0, t: 5, kw: [] });
  teach.temp.push({ p: 2, t: 0, kw: [] });
  const life = [g.players[0].life, g.players[1].life];
  teach.perm.push({ p: 0, t: -20, kw: [] });
  g.checkState();
  await drain(g);
  ok(teach.zone === "graveyard", "-X/-X なら死亡する");
  ok(g.players[1].life <= life[1] - 8 && foe.zone === "graveyard", `死亡したとき、パワー8の爆発。巻き込まれたカリビアンの4点も飛ぶ(相手のライフ${life[1]}→${g.players[1].life})`);
  ok(g.players[0].life === life[0] - 8, `爆発は自分にも当たる(自分のライフ${life[0]}→${g.players[0].life})`);
}

// ---------------------------------------------------------------- 夜襲竜 ナイトウィッチ
{
  const g = mk(filler(40), filler(40));
  g.active = 1;
  g.step = "main1";
  const nw = put(g, 0, byName("夜襲竜 ナイトウィッチ"), "hand");
  for (let i = 0; i < 3; i++) put(g, 1, bear);
  ok(g.effectiveCost(0, nw, "hand") === "{2}{B}{R}", `ナイトウィッチ:相手のターンに相手のクリーチャー3体で{3}軽い(${g.effectiveCost(0, nw, "hand")})`);
  addMana(g, 0, { B: 2, R: 2 });
  await g.cast(0, nw, "hand");
  await drain(g);
  ok(g.creatures(1).length === 0, "出たとき、相手のクリーチャーに4点ずつ");
  ok(nw.nightTurn === g.turn, "相手のターンに唱えた印");
}

// ---------------------------------------------------------------- 岩殻竜 サクスム テラエ・偉大なる無垢の蓮華
{
  const g = mk(filler(40), filler(40));
  g.step = "main1";
  g.active = 0;
  const sax = put(g, 0, byName("岩殻竜 サクスム テラエ"), "hand");
  const lotus = put(g, 0, byName("偉大なる無垢の蓮華"), "hand");
  const foe = put(g, 1, bear);
  addMana(g, 0, { G: 6 });
  addMana(g, 1, { C: 4 });
  await g.cast(0, lotus, "hand");
  await drain(g);
  ok(foe.zone === "graveyard", "蓮華:手札のドラゴンが相手と格闘した");
  const tremor = g.players[0].battlefield.find((o: any) => o.card.name === "震律竜 トレモル テラエ");
  ok(!!tremor && sax.zone === "battlefield", "蓮華で破壊されたサクスム テラエは裏返って戦場に戻った");
  ok(g.players[1].mana.every((m: any) => m.tapped), "震律竜:出たとき、お互いのマナをタップした");
  // 相手の最初の呪文が解決したとき
  for (const m of g.players[1].mana) m.tapped = false;
  const lotus2 = put(g, 0, byName("偉大なる無垢の蓮華"), "hand");
  void lotus2;
  g.active = 1;
  const spell = put(g, 1, byName("目覚まし時計"), "hand");
  void spell;
  const bear2 = put(g, 1, { ...bear, cost: "{1}" }, "hand");
  g.players[1].castThisTurn = 0;
  await g.cast(1, bear2, "hand");
  await g.resolveTop();
  const it = g.lastResolved;
  g.lastResolved = undefined;
  await g.afterSpellResolved(it);
  await drain(g);
  ok(g.players[1].mana.every((m: any) => m.tapped), "震律竜:相手のこのターン最初の呪文が解決したとき、お互いのマナをタップ");
  // 裏面が死亡したら表で墓地へ(もう裏返らない)
  g.die(sax);
  await drain(g);
  ok(sax.zone === "graveyard" && sax.card.name === "岩殻竜 サクスム テラエ", "裏面が死亡すると、表に戻って墓地へ");
  // 代わりのコスト
  const tapped = g.players[0].mana.filter((m: any) => m.tapped).length + g.players[1].mana.filter((m: any) => m.tapped).length;
  ok(g.lotusAltCost() === (tapped >= 5 ? "{G}{G}" : `{${5 - tapped}}{G}{G}`), `蓮華の代わりのコスト:タップしているマナ${tapped}枚で${g.lotusAltCost()}`);
}

console.log(fail ? `\n${fail}件失敗` : "\nすべて成功");
process.exit(fail ? 1 : 0);
