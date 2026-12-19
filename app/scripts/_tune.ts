// スターターの勝率を 40〜60% に寄せるための入れ替え候補を探す(色の性格を崩さない範囲で)。
//   DECKS="t-mono-w,t-armed-g" PER=2 TRIES=8 ROUNDS=3 npx tsx scripts/_tune.ts
//   弱いデッキ:除去・バウンス・タップ・飛行・ブロッカー(同じ色)を足し、弱そうなカードを抜く
//   強いデッキ:枚数の多い強いカードを抜き、同じ色の標準的なカードを足す
import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const cards = cardsJson as any[];
const byId = new Map(cards.map((c) => [c.id, c]));
const all = (decksJson as any[]).filter((d) => !d.legacy);
const PER = Number(process.env.PER ?? 2);
const TRIES = Number(process.env.TRIES ?? 8);
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
const colorsOf = (cost: string) => [...new Set([...cost.matchAll(/\{([WUBRG])(?:\/[WUBRG])?\}/g)].map((m) => m[1]))];
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

async function rate(list: Record<string, number>, self: string) {
  let w = 0, n = 0;
  for (const [oi, o] of all.entries()) {
    if (o.id === self) continue;
    for (let i = 0; i < PER; i++) {
      const g: any = new Game({ decks: [expand(list), expand(o.cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: oi * 977 + i * 31 + 5, first: (i % 2) as PlayerId, maxTurns: 80 });
      try {
        if ((await g.run()) === 0) w++;
        n++;
      } catch {
        /* 数えない */
      }
    }
  }
  return w / Math.max(1, n);
}

const json = (c: any) => JSON.stringify(c.abilities);
const answer = (c: any) => /"do":"(destroy|exile|bounce|tuck|damage|tap|fight|bite|counter)"/.test(json(c)) && !c.type.includes("土地");
const defensive = (c: any) => c.type.includes("クリーチャー") && (c.abilities.some((a: any) => a.kw === "ブロッカー" || a.kw === "飛行"));

for (const id of (process.env.DECKS ?? "").split(",").filter(Boolean)) {
  const deck = all.find((d) => d.id === id);
  const cols: string[] = deck.colors;
  let list: Record<string, number> = { ...deck.cards };
  let cur = await rate(list, id);
  console.log(`\n== ${id} 元の勝率 ${(cur * 100).toFixed(1)}%`);
  const fits = (c: any) => {
    const cs = colorsOf(c.cost);
    if (!c.cost || c.rarity === "生成") return false;
    if (c.cost.includes("{C}") && cols.length > 0) return false;
    if (deck.pure && cs.length !== 1) return false;
    return cs.every((x) => cols.includes(x)) && (cols.length === 0 ? true : cs.length > 0);
  };
  const changes: Record<string, number> = {};
  for (let r = 0; r < ROUNDS && (cur < 0.42 || cur > 0.58); r++) {
    const weak = cur < 0.5;
    const pool = cards.filter((c) => fits(c) && (list[c.id] ?? 0) < 4 && !/releaseSummon|entrata|pioneer|assemble|evolveOnly|gem|curtainCall|vaultCast|lesson|dragon/.test(json(c)) && (weak ? answer(c) || defensive(c) : true));
    const inDeck = Object.keys(list);
    let best: { add: string; rem: string; k: number; v: number } | null = null;
    for (let t = 0; t < TRIES; t++) {
      const add = pool[Math.floor(rnd() * pool.length)];
      // 弱いデッキ:除去でも守りでもないカードを抜く/強いデッキ:枚数の多いカードを抜く
      const rems = weak ? inDeck.filter((x) => !answer(byId.get(x)) && !defensive(byId.get(x))) : [...inDeck].sort((a, b) => list[b] - list[a]).slice(0, 6);
      const rem = (rems.length ? rems : inDeck)[Math.floor(rnd() * (rems.length || inDeck.length))];
      if (!add || !rem || add.id === rem) continue;
      const k = Math.min(2, list[rem], 4 - (list[add.id] ?? 0));
      if (k <= 0) continue;
      const trial = { ...list, [rem]: list[rem] - k, [add.id]: (list[add.id] ?? 0) + k };
      if (trial[rem] === 0) delete trial[rem];
      const v = await rate(trial, id);
      const better = Math.abs(v - 0.5) < Math.abs((best?.v ?? cur) - 0.5);
      if (better) best = { add: add.id, rem, k, v };
    }
    if (!best) break;
    list = { ...list, [best.rem]: list[best.rem] - best.k, [best.add]: (list[best.add] ?? 0) + best.k };
    if (list[best.rem] === 0) delete list[best.rem];
    changes[best.rem] = (changes[best.rem] ?? 0) - best.k;
    changes[best.add] = (changes[best.add] ?? 0) + best.k;
    cur = best.v;
    console.log(`  -${best.k} ${byId.get(best.rem).name}  +${best.k} ${byId.get(best.add).name}  → ${(cur * 100).toFixed(1)}%`);
  }
  console.log(`RESULT ${id} ${(cur * 100).toFixed(1)} ${JSON.stringify(changes)}`);
}
