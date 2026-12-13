// 第17弾の竜を、色の合う既存スターターに入れたときの勝率の変化を見る
//   CARDS="mh01:2,mh03:2" HOSTS="t-mono-w,op-warden" PER=3 npx tsx scripts/_dragons.ts
import cardsJson from "../../cards/cards.json";
import decksJson from "../../cards/decks.json";
import { Game, type PlayerId } from "../src/game/engine";
import { CpuAgent } from "../src/game/ai";
const cards = cardsJson as any[];
const byId = new Map(cards.map((c) => [c.id, c]));
const decks = (decksJson as any[]).filter((d) => !d.legacy);
const expand = (l: Record<string, number>) => Object.entries(l).flatMap(([id, n]) => Array.from({ length: n }, () => byId.get(id)!));
const add = Object.fromEntries((process.env.CARDS ?? "").split(",").filter(Boolean).map((s) => s.split(":")).map(([id, n]) => [id, Number(n ?? 2)]));
const hosts = (process.env.HOSTS ?? "").split(",").filter(Boolean);
const PER = Number(process.env.PER ?? 3);
const errors: string[] = [];

/** 追加する枚数だけ、枚数の多いカードから1枚ずつ抜く */
function modify(list: Record<string, number>): Record<string, number> {
  const out = { ...list };
  let need = Object.values(add).reduce((s, n) => s + n, 0);
  while (need > 0) {
    const [id] = Object.entries(out).filter(([k]) => !(k in add)).sort((a, b) => b[1] - a[1])[0];
    out[id]--;
    if (out[id] <= 0) delete out[id];
    need--;
  }
  for (const [id, n] of Object.entries(add)) out[id] = (out[id] ?? 0) + n;
  return out;
}

async function rate(list: Record<string, number>, tag: string) {
  let w = 0, n = 0;
  const used = new Set<string>();
  for (const [oi, o] of decks.entries()) {
    for (let i = 0; i < PER; i++) {
      const g: any = new Game({ decks: [expand(list), expand(o.cards)], names: ["A", "B"], agents: [new CpuAgent(), new CpuAgent()], seed: (oi * 1000 + i) * 53 + 7, first: (i % 2) as PlayerId, maxTurns: 80 });
      try {
        const r = await g.run();
        n++;
        if (r === 0) w++;
        for (const id of Object.keys(add)) if (g.usedCards.has(id)) used.add(id);
      } catch (e) {
        errors.push(`${tag} vs ${o.id}: ${(e as Error).stack?.split("\n").slice(0, 4).join(" / ")}`);
      }
    }
  }
  return { rate: (w / Math.max(1, n)) * 100, n, used };
}

for (const h of hosts) {
  const d = decks.find((x) => x.id === h);
  if (!d) throw new Error("ない: " + h);
  const base = await rate(d.cards, `${h}(元)`);
  const mod = await rate(modify(d.cards), `${h}(竜入り)`);
  console.log(`${h}: ${base.rate.toFixed(1)}% → ${mod.rate.toFixed(1)}%(${mod.rate - base.rate >= 0 ? "+" : ""}${(mod.rate - base.rate).toFixed(1)})  使った:${[...mod.used].map((id) => byId.get(id).name).join("、") || "なし"}`);
}
if (errors.length) {
  console.log(`エラー ${errors.length}件`);
  for (const e of errors.slice(0, 5)) console.log("  " + e);
}
