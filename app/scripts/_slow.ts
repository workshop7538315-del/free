// 時間のかかる対戦を探す:DECK=t-hoshiyomi npx tsx scripts/_slow.ts
import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const byId = new Map((cardsJson as any[]).map((c) => [c.id, c]));
const all = (decksJson as any[]).filter((d) => !d.legacy);
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
const me = all.find((d) => d.id === process.env.DECK)!;
(async () => {
  for (const [oi, o] of all.entries()) {
    if (o.id === me.id) continue;
    for (let i = 0; i < 4; i++) {
    const t = Date.now(); process.stdout.write(o.id + ":" + i + " ");
    const g: any = new Game({ decks: [expand(me.cards), expand(o.cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: oi * 977 + i * 31 + 5, first: (i % 2) as PlayerId, maxTurns: 80 });
    let r: any; try { r = await g.run(); } catch (e: any) { r = "err " + String(e).slice(0, 60); }
    const ms = Date.now() - t;
    if (ms > 3000) console.log(o.id, i, ms + "ms", "turn", g.turn, r);
    }
  }
  console.log("done");
})();
