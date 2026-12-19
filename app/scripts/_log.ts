// 1試合のログを出す:A=t-mono-w B=t-duel SEED=3 npx tsx scripts/_log.ts
import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const byId = new Map((cardsJson as any[]).map((c) => [c.id, c]));
const D = decksJson as any[];
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
const g: any = new Game({ decks: [expand(D.find((d) => d.id === process.env.A).cards), expand(D.find((d) => d.id === process.env.B).cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: Number(process.env.SEED ?? 1), first: 0, maxTurns: 80 });
g.run().then((w: any) => {
  for (const l of g.log) console.log(typeof l === "string" ? l : l.text ?? JSON.stringify(l));
  console.log("winner", w);
}).catch((e: any) => { for (const l of g.log) console.log(typeof l === "string" ? l : l.text ?? JSON.stringify(l)); console.log("end", e?.winner ?? e); });
