// 指定した入れ替えでの勝率を測る:DECK=t-mono-w MODS='{"pc11":-3,"sf42":3}' PER=4 npx tsx scripts/_rate.ts
import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const byId = new Map((cardsJson as any[]).map((c) => [c.id, c]));
const all = (decksJson as any[]).filter((d) => !d.legacy);
const PER = Number(process.env.PER ?? 4);
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
const id = process.env.DECK!;
for (const mods of (process.env.MODS ?? "{}").split(";")) {
  const list: Record<string, number> = { ...all.find((d) => d.id === id).cards };
  for (const [k, v] of Object.entries(JSON.parse(mods) as Record<string, number>)) list[k] = (list[k] ?? 0) + v;
  for (const k in list) if (list[k] <= 0) delete list[k];
  const total = Object.values(list).reduce((a, b) => a + b, 0);
  let w = 0, n = 0;
  for (const [oi, o] of all.entries()) {
    if (o.id === id) continue;
    for (let i = 0; i < PER; i++) {
      const g: any = new Game({ decks: [expand(list), expand(o.cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: oi * 977 + i * 31 + 5, first: (i % 2) as PlayerId, maxTurns: 80 });
      try { if ((await g.run()) === 0) w++; n++; } catch {}
    }
  }
  console.log(`${id} ${mods} (${total}枚) → ${((w / n) * 100).toFixed(1)}%`);
}
