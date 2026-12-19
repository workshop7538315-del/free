// 1体ずつの戦闘(遊戯王式の攻撃先・タップ中は反撃なし・ブロッカー)を確かめる
import cardsJson from "../../cards/cards.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const cards = cardsJson as any[];
const byId = new Map(cards.map((c) => [c.id, c]));
const filler = (n: number) => Array.from({ length: n }, () => byId.get("c002"));
let fail = 0;
const ok = (c: boolean, msg: string) => {
  console.log(`${c ? "OK " : "NG "} ${msg}`);
  if (!c) fail++;
};
const cr = (id: string, name: string, p: number, t: number, kw: string[] = []) => ({ id, name, cost: "{1}", type: "クリーチャー", power: p, toughness: t, rarity: "コモン", abilities: kw.map((k) => ({ a: "kw", kw: k })), text: [] });

/** 答えを順に返すエージェント(なければ CPU に任せる) */
class Script extends CpuAgent {
  constructor(private answers: Partial<Record<string, unknown[]>>) {
    super();
  }
  async decide(g: any, p: PlayerId, d: any) {
    const q = this.answers[d.kind];
    if (q && q.length) return q.shift();
    if (d.kind === "action") return { type: "pass" };
    return super.decide(g, p, d);
  }
}
const mk = (a0: Script, a1: Script) => {
  const g: any = new Game({ decks: [filler(40), filler(40)], names: ["A", "B"], agents: [a0, a1], seed: 3, first: 0 as PlayerId, maxTurns: 80 });
  g.active = 0;
  g.step = "main1";
  return g;
};
const put = (g: any, p: PlayerId, card: any) => {
  const o = g.newObj(card, p, "battlefield");
  g.players[p].battlefield.push(o);
  return o;
};

// 1) 1体ずつ攻撃。攻撃先は相手のどのクリーチャーでも。直接攻撃は場がガラ空きのときだけ
{
  const s0 = new Script({});
  const g = mk(s0, new Script({}));
  const A = put(g, 0, cr("x1", "攻め手", 3, 3));
  const B = put(g, 0, cr("x2", "二番手", 2, 2));
  const T = put(g, 1, cr("x3", "相手", 2, 2));
  ok(!g.canAttackDirectly(A) && g.attackableFoes(A).includes(T), "相手の場にクリーチャーがいると直接攻撃できない(アンタップでも攻撃先にできる)");
  (s0 as any).answers.attackers = [[A.uid], [B.uid], []];
  (s0 as any).answers.attackTarget = [T.uid];
  const life = g.players[1].life;
  await g.combatPhase();
  ok(T.zone === "graveyard" && A.damage === 2, `攻め手(3/3)が相手(2/2)に攻撃して倒し、2点受けた(${T.zone}, ${A.damage})`);
  ok(g.players[1].life === life - 2, `場がガラ空きになったので、二番手は直接攻撃して2点(${life}→${g.players[1].life})`);
  ok(A.tapped && B.tapped, "攻撃したクリーチャーはタップする");
}

// 1b) 飛行・威圧・トランプル
{
  const g = mk(new Script({}), new Script({}));
  const F = put(g, 0, cr("x9", "鳥", 2, 2, ["飛行"]));
  const M = put(g, 0, cr("x10", "威圧の獣", 4, 4, ["威圧"]));
  const wall = put(g, 1, cr("x11", "小兵", 3, 3));
  ok(g.canAttackDirectly(F), "飛行:相手に飛行・到達がいなければ直接攻撃できる");
  ok(g.canAttackDirectly(M), "威圧:相手が全員これよりパワーが低ければ直接攻撃できる");
  wall.perm.push({ p: 1, t: 0, kw: ["到達"] });
  ok(!g.canAttackDirectly(F) && !g.canAttackDirectly(M), "相手に到達がいると飛行は直接攻撃できず、パワーが同じなら威圧もできない");
  const s0 = new Script({});
  const g2 = mk(s0, new Script({}));
  const Tr = put(g2, 0, cr("x12", "踏みつぶし", 6, 6, ["トランプル"]));
  const small = put(g2, 1, cr("x13", "小物", 1, 2));
  (s0 as any).answers.attackers = [[Tr.uid], []];
  (s0 as any).answers.attackTarget = [small.uid];
  const life = g2.players[1].life;
  await g2.combatPhase();
  ok(small.zone === "graveyard" && g2.players[1].life === life - 4, `トランプル:倒した超過分(6-2=4)がプレイヤーに届く(${life}→${g2.players[1].life})`);
}

// 1c) タップしているクリーチャーは、攻撃されても反撃しない
{
  const s0 = new Script({});
  const g = mk(s0, new Script({}));
  const A = put(g, 0, cr("x14", "攻め手", 2, 2));
  const T = put(g, 1, cr("x15", "疲れた大物", 5, 2));
  T.tapped = true;
  (s0 as any).answers.attackers = [[A.uid], []];
  (s0 as any).answers.attackTarget = [T.uid];
  await g.combatPhase();
  ok(T.zone === "graveyard" && A.zone === "battlefield" && A.damage === 0, `タップしている相手(5/2)は反撃せず、攻め手(2/2)は無傷(${A.zone}, ${A.damage})`);
  const s2 = new Script({});
  const g2 = mk(s2, new Script({}));
  const A2 = put(g2, 0, cr("x16", "攻め手", 2, 2));
  const U = put(g2, 1, cr("x17", "起きている大物", 5, 2));
  (s2 as any).answers.attackers = [[A2.uid], []];
  (s2 as any).answers.attackTarget = [U.uid];
  await g2.combatPhase();
  ok(U.zone === "graveyard" && A2.zone === "graveyard", "アンタップの相手は反撃する(相打ち)");
}

// 2) ブロックできるのはブロッカーだけ。ブロックしてもタップしない
{
  const s0 = new Script({});
  const s1 = new Script({});
  const g = mk(s0, s1);
  const A = put(g, 0, cr("x1", "攻め手", 3, 3));
  const plain = put(g, 1, cr("x4", "ふつうの兵", 5, 5));
  const wall = put(g, 1, cr("x5", "壁", 0, 6, ["ブロッカー"]));
  ok(!g.canBlock(plain, A) && g.canBlock(wall, A), "ブロッカーでないクリーチャーはブロックできない");
  const reach = put(g, 1, cr("x6", "弓兵", 1, 3, ["到達"]));
  ok(g.hasKw(reach, "ブロッカー"), "到達を持つクリーチャーはブロッカーも持つ");
  const flyer = put(g, 0, cr("x7", "鳥", 2, 2, ["飛行"]));
  ok(!g.canBlock(wall, flyer) && g.canBlock(reach, flyer), "飛行は飛行か到達のブロッカーしか止められない");
  (s0 as any).answers.attackers = [[A.uid], []];
  (s1 as any).answers.blockers = [{ [A.uid]: [wall.uid] }];
  const life = g.players[1].life;
  await g.combatPhase();
  ok(!wall.tapped && g.players[1].life === life && A.damage === 0 && wall.damage === 3, "壁がブロックしてもタップせず、ダメージは通らない");
}

// 3) 警戒は攻撃してもタップしないが、1回の戦闘で1回しか攻撃できない
{
  const s0 = new Script({});
  const g = mk(s0, new Script({}));
  const V = put(g, 0, cr("x8", "見張り", 2, 2, ["警戒"]));
  let asked = 0;
  (s0 as any).decide = async (_g: any, _p: any, d: any) => {
    if (d.kind === "attackers") {
      asked++;
      return d.options.includes(V.uid) ? [V.uid] : [];
    }
    return -1;
  };
  await g.combatPhase();
  ok(!V.tapped && asked === 1, `警戒:タップせず、2回目の攻撃はできない(候補に出た回数${asked})`);
}

// 4) CPU 同士で対戦して、エラーなく終わる
{
  const decks = (await import("../../cards/decks.json")).default as any[];
  const exp = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
  let errors = 0, done = 0, turns = 0;
  for (let i = 0; i < 60; i++) {
    const A = decks[(i * 7) % decks.length], B = decks[(i * 13 + 5) % decks.length];
    const g: any = new Game({ decks: [exp(A.cards), exp(B.cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: i * 31 + 1, first: (i % 2) as PlayerId, maxTurns: 80 });
    try {
      await g.run();
      done++;
      turns += g.turn;
    } catch (e) {
      errors++;
      if (errors < 3) console.log(String((e as Error).stack).split("\n").slice(0, 4).join(" / "));
    }
  }
  ok(errors === 0, `CPU同士 60戦:エラー${errors}件、平均${(turns / Math.max(1, done)).toFixed(1)}ターン`);
}

console.log(fail ? `\n${fail}件失敗` : "\nすべて成功");
process.exit(fail ? 1 : 0);
