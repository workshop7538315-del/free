import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const byId = new Map((cardsJson as any[]).map((c) => [c.id, c]));
const all = (decksJson as any[]).filter((d) => !d.legacy);
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
const me = all.find((d) => d.id === process.env.DECK)!;
let stats: any[] = [];
for (const [oi, o] of all.entries()) {
  if (o.id === me.id || oi % 3) continue;
  const g: any = new Game({ decks: [expand(me.cards), expand(o.cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: oi * 7 + 1, first: (oi % 2) as PlayerId, maxTurns: 80 });
  let r: any; try { r = await g.run(); } catch (e) { r = "err"; }
  const p = g.players;
  const crt = (i: number) => g.objects ? "" : "";
  stats.push(`${o.id.padEnd(16)} win=${r} turn=${g.turn} life ${p[0].life}/${p[1].life} lib ${p[0].library?.length ?? "?"}/${p[1].library?.length ?? "?"}`);
}
console.log(stats.join("\n"));
