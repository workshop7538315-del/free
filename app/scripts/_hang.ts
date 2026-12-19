// 終わらない対戦を再現してログの末尾を出す:A=t-hoshiyomi B=yk-kitsune SEED=38170 FIRST=0 npx tsx scripts/_hang.ts
import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const byId = new Map((cardsJson as any[]).map((c) => [c.id, c]));
const D = decksJson as any[];
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)));
const g: any = new Game({ decks: [expand(D.find((d) => d.id === process.env.A).cards), expand(D.find((d) => d.id === process.env.B).cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: Number(process.env.SEED), first: Number(process.env.FIRST ?? 0) as PlayerId, maxTurns: 80 });
let since = 0;
for (const P of [Game.prototype, CpuAgent.prototype] as any[]) for (const k of Object.getOwnPropertyNames(P)) {
  const d = Object.getOwnPropertyDescriptor(P, k);
  if (!d || typeof d.value !== "function" || k === "constructor") continue;
  const f = d.value;
  P[k] = function (...a: any[]) { if (++since > 3e6) { since = -1e12; const e = new Error("stuck in " + k); console.log(e.stack); throw e; } return f.apply(this, a); };
}
const pa = g.performAction.bind(g);
let shown = 0;
g.performAction = (pl: any, a: any) => { if (since > 5e5 && shown++ < 6) console.log("ACT", pl, JSON.stringify(a).slice(0, 300), "stack", g.stack.length); return pa(pl, a); };
const orig = g.addLog.bind(g);
let n = 0;
g.addLog = (...a: any[]) => { since = 0; if (++n > 20000) throw new Error("too many logs"); return orig(...a); };
const t0 = Date.now();
const dump = () => { const L = g.log.slice(-60); for (const l of L) console.log(typeof l === "string" ? l : l.text ?? JSON.stringify(l)); console.log("turn", g.turn, "logs", n, "ms", Date.now() - t0); };
g.run().then((w: any) => { console.log("winner", w); dump(); }).catch((e: any) => { console.log("ERR", String(e)); dump(); });
