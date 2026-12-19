// デュエマ式の戦闘(1体ずつ攻撃・タップしているクリーチャーへの攻撃・ブロッカー)を確かめる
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

// 1) 1体ずつ攻撃し、タップしているクリーチャーに攻撃できる。お互いにダメージ
{
  const a = cr("x1", "攻め手", 3, 3);
  const b = cr("x2", "二番手", 2, 2);
  const tgt = cr("x3", "寝ている相手", 2, 2);
  let g: any;
  const s0 = new Script({ attackers: [[0], [0], []], attackTarget: [0] });
  const s1 = new Script({});
  g = mk(s0, s1);
  const A = put(g, 0, a);
  const B = put(g, 0, b);
  const T = put(g, 1, tgt);
  T.tapped = true;
  (s0 as any).answers.attackers = [[A.uid], [B.uid], []];
  (s0 as any).answers.attackTarget = [T.uid, -1];
  const life = g.players[1].life;
  await g.combatPhase();
  ok(T.zone === "graveyard" && A.damage === 2, `攻め手(3/3)が寝ている相手(2/2)に攻撃して倒し、2点受けた(${T.zone}, ${A.damage})`);
  ok(g.players[1].life === life - 2, `二番手はプレイヤーに攻撃して2点(${life}→${g.players[1].life})`);
  ok(A.tapped && B.tapped, "攻撃したクリーチャーはタップする");
}

// 2) ブロックできるのはブロッカーだけ。ブロックしたブロッカーはタップする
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
  ok(wall.tapped && g.players[1].life === life && A.damage === 0 && wall.damage === 3, "壁がブロックしてタップし、ダメージは通らない");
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
