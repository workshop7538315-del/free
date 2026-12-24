import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Action, BlockAnswer, Decision, Game, Obj, Player, PlayerId, TargetRef } from "../../game/engine";
import { STEP_NAMES, abilitiesOf, isCreatureCard, manaColors, releaseAbility, trapOf, questOf, applauseName, BLESSING_TEXT, APPLAUSE_RULE, APPLAUSE_CAP, idolLessonOf } from "../../game/engine";
import type { HumanAgent } from "../../game/human";
import { cardColors, manaValue } from "../../lib/mana";
import { useIsMobile, useMotion } from "../../lib/motion";
import { ManaCost } from "../ManaCost";
import { findPayment } from "../../game/payment";
import { getBattleSettings, setBattlePlaying } from "../../lib/battleSettings";
import { RulesText } from "../CardTile";
import { CardTip } from "../CardTip";
import type { Card } from "../../types";
import { copyText, deckText, logText, resultLine, type DeckInfo } from "../../lib/battleLog";

// 自分と相手。オンライン対戦で後攻側の部屋に入った人は 1 が自分になる(BattleBoard の me で切り替える)
let ME: PlayerId = 0;
let CPU: PlayerId = 1;

// ---------------------------------------------------------------- 演出
/** 演出を出してよいか。対戦開始直後(初期配置)と、動きを減らす設定では出さない */
const FxContext = createContext(false);
const CURTAIN_MS = 3800;
const DYING_MS = 600;
const FLOAT_MS = 1000;
const DOT_COLORS = ["W", "U", "B", "R", "G"];
const LONG_PRESS_MS = 500;
const SHEET_CLOSE_MS = 200;

/** 長押し(約0.5秒)を拾う。長押しのあとのクリックは無視する */
function useLongPress(onLongPress: (() => void) | undefined) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  if (!onLongPress) return { handlers: {}, consumed: () => false };
  return {
    handlers: {
      onPointerDown: () => {
        fired.current = false;
        clear();
        timer.current = window.setTimeout(() => {
          fired.current = true;
          onLongPress();
        }, LONG_PRESS_MS);
      },
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    },
    /** 直前が長押しだったか(だったらクリックとして扱わない) */
    consumed: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
  };
}

/** スマホの下から出るシートの中身 */
type SheetContent = { kind: "card"; uid: number } | { kind: "graves" } | { kind: "log" } | { kind: "menu" } | { kind: "info"; text: string } | { kind: "extra" };

/** 後で片付ける用のタイマー。再描画では止めず、画面から外れるときだけまとめて止める */
function useLater() {
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  return (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
}

/** 出た瞬間だけ fx-enter を付ける。アニメーションが終わったら外す(アンタップなどで再生し直さない) */
function useEnter(): [string, (e: React.AnimationEvent) => void] {
  const fx = useContext(FxContext);
  const [entering, setEntering] = useState(fx);
  return [entering ? "fx-enter" : "", (e) => e.target === e.currentTarget && /^fx-(pop|flip-in|dive|rise|jump)$/.test(e.animationName) && setEntering(false)];
}

type Props = {
  game: Game;
  human: HumanAgent;
  result: PlayerId | null | undefined;
  onRematch: () => void;
  onExit: () => void;
  /** ログと一緒にコピーするデッキ */
  decks?: { mine: DeckInfo; cpu: DeckInfo };
  /** 自分のプレイヤー番号(オンライン対戦) */
  me?: PlayerId;
  /** 盤面の上に出すお知らせ(相手の切断など) */
  notice?: string;
  /** 結果画面の「もう一度」ボタン。null なら出さない */
  rematchLabel?: string | null;
  rematchDisabled?: boolean;
  /** 「対戦をやめる」の確認文と、結果画面の戻るボタン */
  exitConfirm?: string;
  exitLabel?: string;
};

export function BattleBoard({ game: g, human, result, onRematch, onExit, decks, me: meId = 0, notice, rematchLabel = "もう一度対戦する", rematchDisabled, exitConfirm = "対戦をやめてデッキ選択に戻りますか?", exitLabel = "デッキを選び直す" }: Props) {
  ME = meId;
  CPU = (1 - meId) as PlayerId;
  // 結果の画面を閉じて、盤面とログを見られるようにする
  const [showResult, setShowResult] = useState(true);
  // 勝敗の幕:結果ダイアログの前に出す。引き分けと、動きを減らす設定では出さない
  const [curtain, setCurtain] = useState<"win" | "lose" | null>(null);
  const motion = useMotion();
  const mobile = useIsMobile();
  // 対戦中かどうか(画面上部で「デッキを組む」に移るときの確認に使う)
  useEffect(() => {
    setBattlePlaying(result === undefined);
    return () => setBattlePlaying(false);
  }, [result]);
  useEffect(() => {
    if (result === undefined) {
      setCurtain(null);
      return;
    }
    setShowResult(true);
    if (result === null || !motion) return;
    setCurtain(result === ME ? "win" : "lose");
    const t = window.setTimeout(() => setCurtain(null), CURTAIN_MS);
    return () => window.clearTimeout(t);
  }, [result]);
  // 対戦開始直後は、初期配置が一斉に動かないよう演出を切っておく
  const [fxOn, setFxOn] = useState(false);
  useEffect(() => {
    if (!motion) return;
    const t = window.setTimeout(() => setFxOn(true), 400);
    return () => window.clearTimeout(t);
  }, [g, motion]);

  // スマホの詳細シート。閉じるときは少し下がってから消す
  const [sheet, setSheet] = useState<SheetContent | null>(null);
  const [closing, setClosing] = useState(false);
  const openSheet = (c: SheetContent) => {
    setClosing(false);
    setSheet(c);
  };
  const closeSheet = () => {
    if (!sheet) return;
    if (!motion) {
      setSheet(null);
      return;
    }
    setClosing(true);
    window.setTimeout(() => {
      setSheet(null);
      setClosing(false);
    }, SHEET_CLOSE_MS);
  };
  // パソコン:カードにマウスを乗せたら全文のツールチップ
  const [hover, setHover] = useState<{ o: Obj; x: number; y: number } | null>(null);
  const canHover = !mobile && typeof window !== "undefined" && !!window.matchMedia?.("(hover: hover)").matches;
  const hoverOn = canHover
    ? (o: Obj, e: React.MouseEvent) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setHover({ o, x: r.right + 8 + 280 > window.innerWidth ? r.left - 288 : r.right + 8, y: Math.min(r.top, window.innerHeight - 220) });
      }
    : undefined;
  const hoverOff = () => setHover(null);
  const pending = human.pending;
  const d = pending?.decision ?? null;
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<Obj | null>(null);
  const [attackSel, setAttackSel] = useState<number[]>([]);
  const [blocks, setBlocks] = useState<BlockAnswer>({});
  const [blocker, setBlocker] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [num, setNum] = useState(0);
  // スマホ:手札を開いている(画面下の「手札」ボタン)
  const [handOpen, setHandOpen] = useState(false);

  // 質問が変わったら選択状態を戻す
  useEffect(() => {
    setAttackSel(d?.kind === "attackers" ? [] : []);
    setBlocks({});
    setBlocker(null);
    setChosen([]);
    if (d?.kind === "number") setNum(d.max);
    if (d?.kind !== "action") setSelected(null);
    // スマホ:手札のカードを選ぶ場面では、手札を自動で開く
    if (mobile && d && (d.kind === "chooseCards" || d.kind === "chooseSum") && d.options.some((u) => g.find(u)?.zone === "hand")) setHandOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  const answer = (a: unknown) => {
    setSelected(null);
    pending?.answer(a);
  };
  /** 長押し:スマホで、選ぶ場面でも詳細シートを開く */
  const onLong = mobile
    ? (o: Obj) => {
        setDetail(o);
        openSheet({ kind: "card", uid: o.uid });
      }
    : undefined;

  // ---------------------------------------------------------------- 盤面のクリック
  const actionsFor = (uid: number): Action[] => (d?.kind === "action" ? d.options.filter((a) => a.type !== "pass" && a.uid === uid) : []);
  const targetRefFor = (o: Obj): TargetRef | undefined =>
    d?.kind === "target" ? d.options.find((r) => r.kind === "obj" && r.uid === o.uid) : undefined;

  const onCard = (o: Obj) => {
    setDetail(o);
    setHover(null);
    // スマホ:選ぶ場面でなければ、タップで詳細シート(できることのボタンつき)
    if (mobile && (!d || d.kind === "action" || d.kind === "yesno" || d.kind === "number" || d.kind === "mode" || d.kind === "color")) {
      if (d?.kind === "action") setSelected(actionsFor(o.uid).length ? o.uid : null);
      openSheet({ kind: "card", uid: o.uid });
      return;
    }
    pick(o);
  };

  /** 選ぶ場面でのクリック(場・手札共通) */
  const pick = (o: Obj) => {
    if (!d) return;
    switch (d.kind) {
      case "action":
        setSelected(actionsFor(o.uid).length ? o.uid : null);
        break;
      case "target": {
        const r = targetRefFor(o);
        if (r) answer(r);
        break;
      }
      // デュエマ式:攻撃するクリーチャーは1体ずつ。選んだらすぐ攻撃先を選ぶ
      case "attackers":
        if (d.options.includes(o.uid)) answer([o.uid]);
        break;
      case "attackTarget":
        if (d.options.includes(o.uid)) answer(o.uid);
        break;
      case "blockers":
        if (d.blockers.includes(o.uid)) setBlocker((b) => (b === o.uid ? null : o.uid));
        else if (d.attackers.includes(o.uid) && blocker !== null) {
          const next: BlockAnswer = {};
          // 鉄壁を持つクリーチャーは何体でもブロックできる
          const wall = g.find(blocker) && g.hasKw(g.find(blocker)!, "鉄壁");
          for (const [a, bs] of Object.entries(blocks)) next[Number(a)] = wall ? bs : bs.filter((b) => b !== blocker);
          next[o.uid] = [...(next[o.uid] ?? []).filter((b) => b !== blocker), blocker];
          setBlocks(next);
          setBlocker(null);
        }
        break;
      case "chooseCards":
        if (d.options.includes(o.uid))
          setChosen((s) => (s.includes(o.uid) ? s.filter((x) => x !== o.uid) : s.length < d.count ? [...s, o.uid] : s));
        break;
      case "chooseSum":
        if (d.options.includes(o.uid)) setChosen((s) => (s.includes(o.uid) ? s.filter((x) => x !== o.uid) : [...s, o.uid]));
        break;
    }
  };

  const onPlayer = (id: PlayerId) => {
    if (d?.kind === "attackTarget") {
      if (id === CPU && d.player) answer(-1);
      return;
    }
    if (d?.kind !== "target") return;
    const r = d.options.find((x) => x.kind === "player" && x.id === id);
    if (r) answer(r);
  };

  /** カードの強調表示 */
  const markOf = (o: Obj): string => {
    if (!d) return "";
    switch (d.kind) {
      case "action":
        return selected === o.uid ? "is-selected" : actionsFor(o.uid).length ? "is-actionable" : "";
      case "target":
        return targetRefFor(o) ? "is-targetable" : "";
      case "attackers":
        return d.options.includes(o.uid) ? "is-actionable" : "";
      case "attackTarget":
        return d.attacker === o.uid ? "is-selected" : d.options.includes(o.uid) ? "is-targetable" : "";
      case "blockers":
        if (blocker === o.uid) return "is-selected";
        if (d.blockers.includes(o.uid)) return Object.values(blocks).some((bs) => bs.includes(o.uid)) ? "is-assigned" : "is-actionable";
        if (d.attackers.includes(o.uid)) return blocker !== null ? "is-targetable" : "";
        return "";
      case "chooseCards":
      case "chooseSum":
        return chosen.includes(o.uid) ? "is-selected" : d.options.includes(o.uid) ? "is-actionable" : "";
      default:
        return "";
    }
  };

  const me = g.players[ME];
  const cpu = g.players[CPU];
  const playerTargetable = (id: PlayerId) => (d?.kind === "attackTarget" && d.player && id === CPU) || (d?.kind === "target" && d.options.some((r) => r.kind === "player" && r.id === id));
  // 手札の扇:中央からの位置(--t)と、枚数に応じた重なり(--ov)
  const fan = (i: number, n: number) => ({ "--t": i - (n - 1) / 2 } as React.CSSProperties);
  const fanStyle = (n: number, big = false) => {
    // 画面の幅に収まるように重ねる(PCは右の欄のぶんを引く)
    const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
    const avail = mobile ? vw - 32 : Math.min(vw - 420, 900);
    const card = mobile ? (big ? 104 : 72) : 112;
    const ov = n <= 1 ? 0 : Math.max(-6, (n * card - avail) / (n - 1)) + 8;
    return { "--ov": `${Math.round(ov)}px` } as React.CSSProperties;
  };
  const handSel = selected !== null && me.hand.some((o) => o.uid === selected) ? g.find(selected) : detail && detail.zone === "hand" ? detail : null;

  return (
    <FxContext.Provider value={fxOn}>
    <div className={`battle ${mobile ? "is-mobile" : ""}`}>
      <div className="battle-main">
        {notice && (
          <p className="battle-notice" role="status">
            {notice}
          </p>
        )}
        <PlayerBar g={g} p={cpu} targetable={playerTargetable(CPU)} onClick={() => onPlayer(CPU)} onOpen={openSheet} />
        <ManaRow p={cpu} markOf={markOf} onCard={onCard} onLong={onLong} hidden />
        <Field g={g} p={cpu} markOf={markOf} onCard={onCard} onLong={onLong} hoverOn={hoverOn} hoverOff={hoverOff} label="相手の場" />

        <Center
          g={g}
          d={d}
          selected={selected}
          attackSel={attackSel}
          blocks={blocks}
          blocker={blocker}
          chosen={chosen}
          num={num}
          setNum={setNum}
          setChosen={setChosen}
          answer={answer}
          onPickAll={() => d?.kind === "attackers" && setAttackSel(d.options)}
          onInfo={(text) => openSheet({ kind: "info", text })}
          onLong={onLong}
          hoverOn={hoverOn}
          hoverOff={hoverOff}
        />

        <Field g={g} p={me} markOf={markOf} onCard={onCard} onLong={onLong} hoverOn={hoverOn} hoverOff={hoverOff} label="あなたの場" />
        <ManaRow p={me} markOf={markOf} onCard={onCard} onLong={onLong} />
        {mobile ? (
          <div className="hand-toggle-row">
            <button type="button" className="btn btn-primary hand-toggle" onClick={() => setHandOpen(true)} aria-expanded={handOpen}>
              手札 {me.hand.length}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <path d="M6 15l6-6 6 6" />
              </svg>
            </button>
          </div>
        ) : (
          <section className="hand" aria-label="あなたの手札">
            <h3 className="zone-label">手札 {me.hand.length}枚</h3>
            <div className="hand-cards hand-fan" style={fanStyle(me.hand.length)}>
              {me.hand.map((o, i) => (
                <span key={o.uid} className="fan-slot" style={fan(i, me.hand.length)}>
                  <MiniCard g={g} o={o} mark={markOf(o)} onClick={() => onCard(o)} onLong={onLong} hoverOn={hoverOn} hoverOff={hoverOff} inHand />
                </span>
              ))}
            </div>
          </section>
        )}
        {me.extra.length > 0 && !mobile && (
          <section className="hand extra-zone" aria-label="あなたの秘蔵庫">
            <h3 className="zone-label">
              秘蔵庫 {me.extra.length}枚<span className="zone-hint">(リリース召喚・エントラータ・開拓進化・組み立て・龍生・プロデュース・アラワレルで出す)</span>
            </h3>
            <div className="hand-cards">
              {me.extra.map((o) => (
                <MiniCard key={o.uid} g={g} o={o} mark={markOf(o)} onClick={() => onCard(o)} hoverOn={hoverOn} hoverOff={hoverOff} inHand />
              ))}
            </div>
          </section>
        )}
        <PlayerBar g={g} p={me} targetable={playerTargetable(ME)} onClick={() => onPlayer(ME)} onOpen={openSheet} />
      </div>

      <aside className="battle-side">
        <CardDetail g={g} o={detail} />
        <Graveyards g={g} onCard={onCard} />
        <Log g={g} decks={decks} />
        {result === undefined ? (
          <button type="button" className="btn btn-quiet" onClick={() => window.confirm(exitConfirm) && onExit()}>
            対戦をやめる
          </button>
        ) : (
          <button type="button" className="btn btn-quiet" onClick={onExit}>
            {exitLabel}
          </button>
        )}
      </aside>

      {result !== undefined && !showResult && (
        <div className="result-bar" role="status">
          <strong className={result === ME ? "is-win" : ""}>{result === ME ? "勝利" : result === CPU ? "敗北" : "引き分け"}</strong>
          <span>対戦後の盤面を表示しています。カードを選ぶと詳しい内容が出ます。</span>
          <span className="result-bar-actions">
            <button type="button" className="btn" onClick={() => setShowResult(true)}>
              結果を表示
            </button>
            {rematchLabel && (
              <button type="button" className="btn btn-primary" onClick={onRematch} disabled={rematchDisabled}>
                {rematchLabel}
              </button>
            )}
          </span>
        </div>
      )}

      {mobile && handOpen && (
        <div className="hand-overlay" role="dialog" aria-label="あなたの手札">
          <button type="button" className="hand-overlay-bg" aria-label="手札を閉じる" onClick={() => setHandOpen(false)} />
          <div className="hand-overlay-body">
            <div className="hand-overlay-head">
              <strong>手札 {me.hand.length}枚</strong>
              <button type="button" className="btn btn-quiet" onClick={() => setHandOpen(false)}>
                閉じる
              </button>
            </div>
            {d && d.kind !== "action" && (
              <Center g={g} d={d} selected={selected} attackSel={attackSel} blocks={blocks} blocker={blocker} chosen={chosen} num={num} setNum={setNum} setChosen={setChosen} answer={answer} onPickAll={() => {}} onInfo={(text) => openSheet({ kind: "info", text })} onLong={onLong} />
            )}
            {handSel && (
              <div className="hand-pick">
                <CardDetail g={g} o={handSel} />
                {actionsFor(handSel.uid).length > 0 && (
                  <div className="sheet-actions">
                    {actionsFor(handSel.uid).map((a, i) => (
                      <button
                        key={i}
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          answer(a);
                          setHandOpen(false);
                        }}
                      >
                        {actionLabel(g, a)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="hand-cards hand-fan is-big" style={fanStyle(me.hand.length, true)}>
              {me.hand.map((o, i) => (
                <span key={o.uid} className="fan-slot" style={fan(i, me.hand.length)}>
                  <MiniCard
                    g={g}
                    o={o}
                    mark={handSel?.uid === o.uid ? "is-selected" : markOf(o)}
                    onClick={() => {
                      setDetail(o);
                      if (!d || d.kind === "action") setSelected(actionsFor(o.uid).length ? o.uid : null);
                      else pick(o);
                    }}
                    inHand
                  />
                </span>
              ))}
            </div>
            {me.hand.length === 0 && <p className="hint">手札はありません。</p>}
          </div>
        </div>
      )}

      {hover && <HoverTip g={g} o={hover.o} x={hover.x} y={hover.y} />}

      {sheet && (
        <BottomSheet closing={closing} onClose={closeSheet} label={sheetLabel(g, sheet)}>
          {sheet.kind === "card" && (() => {
            const o = g.find(sheet.uid);
            if (!o) return <p className="hint">このカードはもう見えないところへ移りました。</p>;
            const acts = actionsFor(o.uid);
            return (
              <>
                <CardDetail g={g} o={o} />
                {acts.length > 0 && (
                  <div className="sheet-actions">
                    {acts.map((a, i) => (
                      <button
                        key={i}
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          answer(a);
                          closeSheet();
                        }}
                      >
                        {actionLabel(g, a)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
          {sheet.kind === "graves" && <Graveyards g={g} onCard={onCard} open />}
          {sheet.kind === "log" && <Log g={g} decks={decks} />}
          {sheet.kind === "info" && <p className="sheet-info">{sheet.text}</p>}
          {sheet.kind === "extra" && (
            <div className="hand-cards sheet-cards">
              {me.extra.map((o) => (
                <MiniCard key={o.uid} g={g} o={o} mark={markOf(o)} onClick={() => onCard(o)} onLong={onLong} inHand />
              ))}
            </div>
          )}
          {sheet.kind === "menu" && (
            <div className="sheet-menu">
              {result === undefined ? (
                <button type="button" className="btn" onClick={() => window.confirm(exitConfirm) && onExit()}>
                  対戦をやめる
                </button>
              ) : (
                <>
                  {rematchLabel && (
                    <button type="button" className="btn btn-primary" onClick={onRematch} disabled={rematchDisabled}>
                      {rematchLabel}
                    </button>
                  )}
                  <button type="button" className="btn" onClick={onExit}>
                    {exitLabel}
                  </button>
                </>
              )}
              <CopyButtons g={g} decks={decks} />
            </div>
          )}
        </BottomSheet>
      )}

      {curtain && <Curtain kind={curtain} onSkip={() => setCurtain(null)} />}

      {result !== undefined && showResult && !curtain && (
        <div className="result" role="dialog" aria-labelledby="result-title">
          <div className="result-box">
            <h2 id="result-title" className={`result-title ${result === ME ? "is-win" : ""}`}>
              {result === ME ? "勝利" : result === CPU ? "敗北" : "引き分け"}
            </h2>
            <p>
              {Math.max(g.players[0].turnCount, g.players[1].turnCount)}ターン目で決着しました。あなたのライフ {me.life}、相手のライフ {cpu.life}。
            </p>
            <div className="result-actions">
              {rematchLabel && (
                <button type="button" className="btn btn-primary" onClick={onRematch} disabled={rematchDisabled}>
                  {rematchLabel}
                </button>
              )}
              <button type="button" className="btn" onClick={() => setShowResult(false)}>
                盤面とログを見る
              </button>
              <button type="button" className="btn" onClick={onExit}>
                {exitLabel}
              </button>
            </div>
            <CopyButtons g={g} decks={decks} />
          </div>
        </div>
      )}
    </div>
    </FxContext.Provider>
  );
}

function sheetLabel(g: Game, s: SheetContent): string {
  switch (s.kind) {
    case "card":
      return g.find(s.uid)?.card.name ?? "カード";
    case "graves":
      return "墓地";
    case "log":
      return "ログ";
    case "menu":
      return "メニュー";
    case "info":
      return "案内";
    case "extra":
      return "秘蔵庫";
  }
}

/** 画面下から起き上がる詳細シート(スマホ)。外をタップすると閉じる */
function BottomSheet({ closing, onClose, label, children }: { closing: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="ui-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div className={`ui-sheet ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label={label}>
        <div className="sheet-head">
          <strong>{label}</strong>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        </div>
        {children}
      </div>
    </>
  );
}

/** パソコンで、カードにマウスを乗せたときの全文 */
function HoverTip({ g, o, x, y }: { g: Game; o: Obj; x: number; y: number }) {
  return (
    <div className="battle-tip" style={{ left: Math.max(8, x), top: Math.max(8, y) }} role="tooltip">
      <CardDetail g={g} o={o} />
    </div>
  );
}

/** 勝敗の幕。クリックで飛ばせる */
function Curtain({ kind, onSkip }: { kind: "win" | "lose"; onSkip: () => void }) {
  return (
    <div className={`fx-curtain is-${kind}`} onClick={onSkip} role="presentation" aria-hidden="true">
      {kind === "win" ? (
        <div className="fx-curtain-panels">
          <div />
          <div />
        </div>
      ) : (
        <div className="fx-shutter" />
      )}
      {kind === "win" &&
        Array.from({ length: 12 }, (_, k) => {
          const a = (k / 12) * 2 * Math.PI;
          return (
            <span
              key={k}
              className="fx-dot"
              style={{ "--x": `${Math.cos(a) * 110}px`, "--y": `${Math.sin(a) * 60}px`, background: `var(--mana-${DOT_COLORS[k % 5]})` } as React.CSSProperties}
            />
          );
        })}
      <span className="fx-curtain-text">{kind === "win" ? "勝利" : "敗北"}</span>
    </div>
  );
}

// ---------------------------------------------------------------- プレイヤー情報
function PlayerBar({ g, p, targetable, onClick, onOpen }: { g: Game; p: Player; targetable: boolean; onClick: () => void; onOpen: (c: SheetContent) => void }) {
  const isTurn = g.active === p.id;
  // ライフが減ったら、差分を浮かせて数字を跳ねさせる(回復は演出なし)
  const fx = useContext(FxContext);
  const later = useLater();
  const prevLife = useRef(p.life);
  const [hits, setHits] = useState<{ id: number; n: number }[]>([]);
  // 数字を跳ねさせる回数(key にして毎回再生する)と、赤くしている間かどうか
  const [hitKey, setHitKey] = useState(0);
  const [hitting, setHitting] = useState(false);
  useEffect(() => {
    const diff = p.life - prevLife.current;
    prevLife.current = p.life;
    if (diff >= 0 || !fx) return;
    const id = Date.now() + Math.random();
    setHits((h) => [...h, { id, n: diff }]);
    setHitKey((k) => k + 1);
    setHitting(true);
    later(() => setHits((h) => h.filter((x) => x.id !== id)), FLOAT_MS);
    later(() => setHitting(false), 500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.life, fx]);
  return (
    <div className={`player-bar ${p.id === ME ? "is-me" : "is-cpu"} ${isTurn ? "is-turn" : ""}`}>
      <button type="button" className={`life ${targetable ? "is-targetable" : ""}`} onClick={onClick} disabled={!targetable} aria-label={`${p.name}のライフ ${p.life}`}>
        <span key={hitKey} className={`life-n ${hitting ? "is-hit" : ""}`}>
          {p.life}
        </span>
        <span className="life-label">ライフ</span>
        {hits.map((h) => (
          <span key={h.id} className="life-float" aria-hidden="true">
            {h.n}
          </span>
        ))}
      </button>
      <span className="player-name">{p.name}</span>
      <span className="player-stats">
        {p.id === CPU && <span>手札 {p.hand.length}</span>}
        <span>山札 {p.library.length}</span>
        <span>墓地 {p.graveyard.length}</span>
        {p.extra.length > 0 && <span>秘蔵庫 {p.extra.length}</span>}
        {p.blessings.map((b) => (
          <button key={b} type="button" className="applause" title={`加護《${b}》:${BLESSING_TEXT[b] ?? ""}(加護の枠を1つ使う)`} onClick={() => onOpen({ kind: "info", text: `加護《${b}》\n${BLESSING_TEXT[b] ?? ""}\n(加護の枠を1つ使う。カードが場を離れても残る)` })}>
            加護《{b}》{b === "ミナモの加護" && p.minamoCount !== undefined ? ` 残り${p.minamoCount}` : ""}{b === "虚無の歓待" && p.hospitality !== undefined ? ` 残り${p.hospitality}${p.hospitalityBuff ? `(+1/+1カウンター${p.hospitalityBuff})` : ""}` : ""}
          </button>
        ))}
        {Object.entries(p.faith ?? {}).map(([name, n]) => (
          <button
            key={`faith-${name}`}
            type="button"
            className="applause"
            title={`信仰(${name}):${n}`}
            onClick={() =>
              onOpen({
                kind: "info",
                text:
                  name === "リーヴラ"
                    ? `信仰(リーヴラ) ${n}\nライフが13に近づくように回復するか、ダメージを受けるたびに1増える(13を行きすぎたら増えない)。5以上で《均衡の裁定者 リーヴラ》のコストが{B}になる。`
                    : `信仰(アナライザー) ${n}/3\nあなたのターンの終了時に、ライブラリーに《分析対象》がなく、手札がちょうど13枚なら1増える。3になったら勝利する。`,
              })
            }
          >
            信仰({name}) {n}
          </button>
        ))}
        {Object.entries(p.applause).map(([cat, n]) => {
          const c = cat as keyof typeof APPLAUSE_RULE;
          const total = p.applauseTotal[c] ?? 0;
          const turn = p.applauseThisTurn[c] ?? 0;
          const cap = APPLAUSE_CAP[c];
          const gains = cat === "呪い" ? p.applauseGains.map((x) => `\n《${x}》:${BLESSING_TEXT[x] ?? ""}`).join("") : "";
          const info = `${applauseName(cat)}:いま${n}(このゲームの累計${total})\n溜まる条件:${APPLAUSE_RULE[c] ?? ""}${cap < 99 ? `\nこのターンに行動で溜めた分:${turn}/${cap}` : ""}\n加護の枠を1つ使う。${gains ? `\n\n得ている能力:${gains}` : ""}`;
          return (
            <button key={cat} type="button" className="applause" title={info} onClick={() => onOpen({ kind: "info", text: info })}>
              {applauseName(cat)}
              {n}
              {cat === "呪い" && p.applauseGains.map((x) => `《${x}》`).join("")}
              <small>(累計{total})</small>
            </button>
          );
        })}
        {p.pool.length > 0 && <span>浮きマナ {p.pool.join("")}</span>}
      </span>
      {isTurn && <span className="turn-flag">{STEP_NAMES[g.step]}</span>}
      {/* スマホ:墓地・ログ・メニューは上のバーのアイコンから、秘蔵庫は自分のバーから */}
      {p.id === CPU ? (
        <span className="bar-icons">
          <button type="button" className="bar-icon" aria-label="墓地を見る" onClick={() => onOpen({ kind: "graves" })}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 17V8a5 5 0 0 1 10 0v9zM3 17h14M10 7v5M8 9h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" className="bar-icon" aria-label="ログを見る" onClick={() => onOpen({ kind: "log" })}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 3h10v14H5zM8 7h4M8 10h4M8 13h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" className="bar-icon" aria-label="メニュー" onClick={() => onOpen({ kind: "menu" })}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4 10h.01M10 10h.01M16 10h.01" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </button>
        </span>
      ) : (
        p.extra.length > 0 && (
          <span className="bar-icons">
            <button type="button" className="bar-icon bar-icon-text" onClick={() => onOpen({ kind: "extra" })}>
              秘蔵庫 {p.extra.length}
            </button>
          </span>
        )
      )}
    </div>
  );
}

// ---------------------------------------------------------------- マナゾーン
function ManaRow({ p, markOf, onCard, onLong, hidden = false }: { p: Player; markOf: (o: Obj) => string; onCard: (o: Obj) => void; onLong?: (o: Obj) => void; hidden?: boolean }) {
  const untapped = p.mana.filter((o) => !o.tapped).length;
  return (
    <section className="mana-row" aria-label={`${p.name}のマナゾーン`}>
      <h3 className="zone-label">
        マナ {untapped}/{p.mana.length}
      </h3>
      <div className="mana-chips">
        {p.mana.length === 0 && <span className="zone-empty">まだありません</span>}
        {p.mana.map((o) => {
          const cs = manaColors(o);
          const bg = cs.length === 0 ? "var(--mana-C)" : cs.length === 1 ? `var(--mana-${cs[0]})` : `linear-gradient(90deg, ${cs.map((c) => `var(--mana-${c})`).join(",")})`;
          // 裏向きのカード:相手のものは名前を見せない
          const secret = o.faceDown && hidden;
          const secretNo = secret ? p.mana.filter((q) => q.faceDown).indexOf(o) + 1 : 0;
          const under = o.covers !== undefined ? p.mana.find((q) => q.uid === o.covers) : undefined;
          const label = o.faceDown
            ? secret ? `裏向き${secretNo}` : `裏:${o.card.name}`
            : o.inari ? `稲荷の狐火${under ? `(${under.card.name}の上)` : ""}`
            : `${o.coveredBy !== undefined ? "[狐火の下]" : ""}${o.card.name}${o.charges !== undefined ? `(水量${o.charges})` : ""}`;
          return (
            <ManaChip
              key={o.uid}
              className={`mana-chip ${o.tapped ? "is-tapped" : ""} ${o.faceDown ? "is-facedown" : ""} ${markOf(o)} ${!o.faceDown && releaseAbility(o.card) ? "has-release" : ""}`}
              onClick={() => onCard(o)}
              title={o.faceDown ? `${secret ? "裏向きのカード" : o.card.name}(裏向き:欠色のマナを出す。能力は働かない)` : o.inari ? "稲荷の紋章を持つ狐火:マナ総量5以上のインスタントのコストが{2}少なくなる。マナは出せない。下のカードの紋章を得る" : o.coveredBy !== undefined ? `${o.card.name}(狐火が重なっている:マナを出せず、能力も働かない)` : o.card.name}
              bg={bg}
              label={label}
            />
          );
        })}
      </div>
      {/* スマホ:名前を出さず、色の丸を1行に並べる(使用済みは薄く) */}
      <div className="mana-dots">
        {p.mana.map((o) => {
          const cs = o.faceDown ? [] : manaColors(o);
          const bg = cs.length === 0 ? "var(--mana-C)" : cs.length === 1 ? `var(--mana-${cs[0]})` : `conic-gradient(${cs.map((c, i) => `var(--mana-${c}) ${(i / cs.length) * 100}% ${((i + 1) / cs.length) * 100}%`).join(",")})`;
          const name = o.faceDown && hidden ? "裏向きのカード" : `${o.card.name}${o.charges !== undefined ? `(水量${o.charges})` : ""}`;
          return <ManaDot key={o.uid} className={`mana-dot ${o.tapped ? "is-tapped" : ""} ${markOf(o)}`} bg={bg} label={`${name}${o.tapped ? "(使用済み)" : ""}`} onClick={() => onCard(o)} onLong={onLong ? () => onLong(o) : undefined} />;
        })}
      </div>
    </section>
  );
}

function ManaDot({ className, bg, label, onClick, onLong }: { className: string; bg: string; label: string; onClick: () => void; onLong?: () => void }) {
  const [enter, onAnimationEnd] = useEnter();
  const lp = useLongPress(onLong);
  return (
    <button type="button" className={`${className} ${enter}`} aria-label={label} title={label} onClick={() => !lp.consumed() && onClick()} onAnimationEnd={onAnimationEnd} {...lp.handlers}>
      <span className="mana-dot-pip" style={{ background: bg }} />
    </button>
  );
}

function ManaChip({ className, onClick, title, bg, label }: { className: string; onClick: () => void; title: string; bg: string; label: string }) {
  const [enter, onAnimationEnd] = useEnter();
  return (
    <button type="button" className={`${className} ${enter}`} onClick={onClick} title={title} onAnimationEnd={onAnimationEnd}>
      <span className="mana-chip-color" style={{ background: bg }} />
      <span className="mana-chip-name">{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------- 場
type HoverFns = { hoverOn?: (o: Obj, e: React.MouseEvent) => void; hoverOff?: () => void };

function Field({ g, p, markOf, onCard, onLong, hoverOn, hoverOff, label }: { g: Game; p: Player; markOf: (o: Obj) => string; onCard: (o: Obj) => void; onLong?: (o: Obj) => void; label: string } & HoverFns) {
  const hosts = p.battlefield.filter((o) => o.attachedTo === null);
  // 場から消えたカードは、少しのあいだ「残像」として倒れて消える演出を見せる
  const fx = useContext(FxContext);
  const later = useLater();
  const prev = useRef<Obj[]>(hosts);
  const [ghosts, setGhosts] = useState<{ o: Obj; at: number }[]>([]);
  const ids = hosts.map((o) => o.uid).join(",");
  useEffect(() => {
    const before = prev.current;
    prev.current = hosts;
    if (!fx) return;
    const now = new Set(hosts.map((o) => o.uid));
    const gone = before.flatMap((o, i) => (now.has(o.uid) ? [] : [{ o, at: i }]));
    if (!gone.length) return;
    setGhosts((gs) => [...gs.filter((x) => !now.has(x.o.uid)), ...gone]);
    later(() => setGhosts((gs) => gs.filter((x) => !gone.some((y) => y.o.uid === x.o.uid))), DYING_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, fx]);
  const shown: { o: Obj; dying: boolean }[] = hosts.map((o) => ({ o, dying: false }));
  for (const gh of [...ghosts].sort((a, b) => a.at - b.at)) if (!hosts.some((o) => o.uid === gh.o.uid)) shown.splice(Math.min(gh.at, shown.length), 0, { o: gh.o, dying: true });
  return (
    <section className={`field ${p.id === ME ? "is-me" : "is-cpu"}`} aria-label={label}>
      {shown.length === 0 && <span className="zone-empty">{label}にはまだ何もありません</span>}
      {shown.map(({ o, dying }) =>
        dying ? (
          <MiniCard key={`dying-${o.uid}`} g={g} o={o} mark="is-dying" onClick={() => {}} />
        ) : (
          <MiniCard key={o.uid} g={g} o={o} mark={markOf(o)} onClick={() => onCard(o)} onLong={onLong} hoverOn={hoverOn} hoverOff={hoverOff} />
        ),
      )}
    </section>
  );
}

/** 場・手札のカード:名前(2行まで)・コスト・パワー/タフネス(なければタイプ)だけ。全文は詳細で */
function MiniCard({
  g,
  o,
  mark,
  onClick,
  onLong,
  hoverOn,
  hoverOff,
  inHand = false,
}: { g: Game; o: Obj; mark: string; onClick: () => void; onLong?: (o: Obj) => void; inHand?: boolean } & HoverFns) {
  const [enter, onAnimationEnd] = useEnter();
  const lp = useLongPress(onLong ? () => onLong(o) : undefined);
  const dying = mark === "is-dying";
  const cs = o.tokenColors ?? o.card.colorIndicator ?? cardColors(o.card.cost);
  // 枠は background-image に重ねるので、単色でもグラデーションの形にする
  const one = (c: string) => `linear-gradient(var(--mana-${c}), var(--mana-${c}))`;
  const frame = cs.length === 0 ? one("C") : cs.length === 1 ? one(cs[0]) : `linear-gradient(135deg, ${cs.map((c) => `var(--mana-${c})`).join(",")})`;
  const creature = isCreatureCard(o.card);
  const onField = o.zone === "battlefield";
  // 裏向きの罠:相手のものは中身を見せない
  const faceDownTrap = onField && !!o.faceDown;
  const secret = faceDownTrap && o.controller !== ME;
  const q = onField ? questOf(o.card) : undefined;
  const pw = onField ? g.power(o) : o.card.power;
  const tg = onField ? g.toughness(o) : o.card.toughness;
  const attacking = !!g.combat?.attackers.includes(o.uid);
  const blocking = !!g.combat && Object.values(g.combat.blocks).some((bs) => bs.includes(o.uid));
  const sick = onField && o.sick && creature && !g.hasKw(o, "速攻");
  const buffed = onField && creature && (pw !== o.card.power || tg !== o.card.toughness);
  const state = [o.tapped && "タップ", attacking && "攻撃中", blocking && "ブロック中", sick && "召喚酔い", o.token && "トークン"].filter(Boolean).join("・");
  return (
    <button
      type="button"
      className={`mini ${o.tapped && !dying ? "is-tapped" : ""} ${attacking ? "is-attacking" : ""} ${blocking ? "is-blocking" : ""} ${sick ? "is-sick" : ""} ${mark} ${inHand ? "in-hand" : `${dying ? "" : enter} ${o.card.rarity === "神話レア" ? "is-mythic" : ""} ${creature ? "is-creature" : ""} ${creature && manaValue(o.card.cost) >= 5 ? "is-big" : ""}`}`}
      style={{ "--frame": frame } as React.CSSProperties}
      onClick={() => !lp.consumed() && onClick()}
      onAnimationEnd={onAnimationEnd}
      onMouseEnter={hoverOn && !dying ? (e) => hoverOn(o, e) : undefined}
      onMouseLeave={hoverOff}
      tabIndex={dying ? -1 : undefined}
      aria-hidden={dying || undefined}
      aria-label={secret ? "裏向きの罠" : `${o.card.name}${faceDownTrap ? "(裏向きの罠)" : ""}${creature ? ` ${pw}/${onField && o.damage > 0 ? (tg ?? 0) - o.damage : tg}` : ""}${state ? `(${state})` : ""}`}
      {...(dying ? {} : lp.handlers)}
    >
      <span className="mini-head">
        <span className="mini-name">{secret ? "裏向きの罠" : o.card.name}</span>
        {o.card.cost && !secret && <ManaCost cost={o.card.cost} size="sm" />}
      </span>
      <span className="mini-foot">
        {faceDownTrap && (
          <span className="mini-under" title={secret ? "裏向きの罠。相手は中身を見られない" : (o.setTurn ?? -1) < g.turn ? "裏向き:コストなしで発動できる" : "裏向き:次のターンから発動できる"}>
            裏{!secret && (o.setTurn ?? -1) >= g.turn ? "(次から)" : ""}
          </span>
        )}
        {q && (
          <span className="mini-under" title={`任務カウンター ${o.quest ?? 0}/${q.n}`}>
            任務{o.quest ?? 0}/{q.n}
          </span>
        )}
        {onField && (o.pile ?? 1) > 1 && (
          <span className="mini-under" title={`${o.card.name}が${o.pile}個重なっている(1つずつ使える)`}>
            ×{o.pile}
          </span>
        )}
        {onField && (o.timeCounters ?? 0) > 0 && (
          <span className="mini-under" title={`消失:時間カウンター${o.timeCounters}個(コントローラーのアップキープに1つ減り、なくなると生け贄に捧げる)`}>
            時{o.timeCounters}
          </span>
        )}
        {onField && (o.stun ?? 0) > 0 && (
          <span className="mini-under" title={`麻痺カウンター${o.stun}個(アンタップするとき、代わりに1個取り除く)`}>
            麻痺{o.stun}
          </span>
        )}
        {onField && o.statue && (
          <span className="mini-under" title="氷像(0/6。能力を持たない。アンタップすると元に戻る)">
            氷像
          </span>
        )}
        {onField && (o.wetUntil ?? -1) >= g.turn && (
          <span className="mini-under" title="濡れている(コストに{U}が足される)">
            濡れ
          </span>
        )}
        {onField && (o.hatch ?? 0) > 0 && (
          <span className="mini-under" title={`孵化カウンター${o.hatch}個`}>
            孵化{o.hatch}
          </span>
        )}
        {onField && (o.gainedColors?.length ?? 0) > 0 && (
          <span className="mini-under" title={`得た色:${o.gainedColors!.join("")}`}>
            色{g.colorsOf(o).join("")}
          </span>
        )}
        {onField && (o.bells ?? 0) > 0 && (
          <span className="mini-under" title={`鐘カウンター${o.bells}個(3個で鳴り終わる)`}>
            鐘{o.bells}
          </span>
        )}
        {onField && g.galvasIncomplete(o) ? (
          <span className="mini-under" title={`ガルヴァスの部位 ${g.galvasProgress(o).n}/${g.galvasProgress(o).need}`}>
            部位{g.galvasProgress(o).n}/{g.galvasProgress(o).need}
          </span>
        ) : (
          onField &&
          (o.under?.length ?? 0) > 0 && (
            <span className="mini-under" title={`下に${o.under!.length}枚重なっている`}>
              重{o.under!.length}
            </span>
          )
        )}
        {creature ? (
          <span className={`mini-pt ${buffed ? "is-buffed" : ""} ${o.damage > 0 ? "is-damaged" : ""}`}>
            {pw}/{onField && o.damage > 0 ? `${(tg ?? 0) - o.damage}` : tg}
          </span>
        ) : (
          <span className="mini-type">{secret ? "罠" : o.card.type}</span>
        )}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- 中央(進行と操作)
type CenterProps = {
  g: Game;
  d: Decision | null;
  selected: number | null;
  attackSel: number[];
  blocks: BlockAnswer;
  blocker: number | null;
  chosen: number[];
  num: number;
  setNum: (n: number) => void;
  setChosen: (f: (s: number[]) => number[]) => void;
  answer: (a: unknown) => void;
  onPickAll: () => void;
  /** スマホ:案内文の全文をシートで出す */
  onInfo: (text: string) => void;
  /** カードの詳細(招集などで、場にないカードを選ぶとき) */
  onLong?: (o: Obj) => void;
} & HoverFns;

function Center(props: CenterProps) {
  const { g } = props;
  const promptRef = useRef<HTMLDivElement>(null);
  const phase = g.turn > 0 ? `${g.active === ME ? "あなた" : "相手"}のターン${g.players[g.active].turnCount}・${STEP_NAMES[g.step]}` : "対戦の準備";
  return (
    <section className="center" aria-live="polite">
      <div className="center-status">
        {/* フェーズが変わるたびに、帯が横切って文字が切り替わる */}
        <span key={phase} className="center-turn ui-phase">
          <span className="ui-phase-text">{phase}</span>
        </span>
        {g.active === ME && (g.step === "main1" || g.step === "main2") && (
          <span className="center-charge">
            チャージ 残り{Math.max(0, g.chargesAllowed(ME) - g.players[ME].chargesUsed)}回
          </span>
        )}
      </div>
      {g.stack.length > 0 && (
        <ol className="stack" aria-label="スタック(上から解決)">
          {[...g.stack].reverse().map((s) => (
            <li key={s.id} className={s.controller === ME ? "is-me" : "is-cpu"}>
              <strong>
                <CardTip card={s.obj.card} className="stack-name" />
              </strong>
              {s.kind !== "spell" && "の能力"}({s.controller === ME ? "あなた" : "相手"})
              {s.targets.length > 0 && ` → ${s.targets.map((t) => g.describeRef(t)).join("、")}`}
            </li>
          ))}
        </ol>
      )}
      <div className="prompt" ref={promptRef}>
        <Prompt {...props} />
        <button
          type="button"
          className="prompt-info"
          aria-label="案内の全文を見る"
          onClick={() => props.onInfo([...(promptRef.current?.querySelectorAll(".prompt-text") ?? [])].map((x) => x.textContent ?? "").join("\n"))}
        >
          i
        </button>
      </div>
    </section>
  );
}

function Prompt({ g, d, selected, blocks, blocker, chosen, num, setNum, setChosen, answer, onLong, hoverOn, hoverOff }: Omit<CenterProps, "onInfo">) {
  if (g.winner !== undefined) return <p className="prompt-text">対戦が終わりました。</p>;
  if (!d) {
    return <p className="prompt-text prompt-wait">{g.waitingFor === CPU ? "相手が考えています…" : "処理しています…"}</p>;
  }
  switch (d.kind) {
    case "action": {
      const o = selected !== null ? g.find(selected) : undefined;
      const acts = o ? d.options.filter((a) => a.type !== "pass" && a.uid === o.uid) : [];
      const mainOwn = (g.step === "main1" || g.step === "main2") && g.active === ME && g.stack.length === 0;
      const passLabel = mainOwn ? (g.step === "main1" ? "戦闘へ進む" : "ターンを終了する") : g.stack.length ? "対応しない" : "何もしない";
      const top = g.stack[g.stack.length - 1];
      return (
        <>
          <p className="prompt-text">
            {top && top.controller !== ME
              ? `相手が${top.obj.card.name}を使おうとしています。対応しますか?`
              : mainOwn
                ? "手札やマナゾーンのカードを選ぶと、できることが表示されます。"
                : "使えるカードがあります。使うならカードを選んでください。"}
          </p>
          {o && acts.length > 0 && (
            <div className="prompt-actions prompt-card-actions">
              <span className="prompt-card">
                <CardTip card={o.card} className="prompt-card-name" />
              </span>
              {acts.map((a, i) => (
                <button key={i} type="button" className="btn btn-primary" onClick={() => answer(a)}>
                  {actionLabel(g, a)}
                </button>
              ))}
            </div>
          )}
          <div className="prompt-actions">
            <button type="button" className="btn" onClick={() => answer({ type: "pass" })}>
              {passLabel}
            </button>
          </div>
        </>
      );
    }
    case "target":
      return (
        <>
          <p className="prompt-text">{d.prompt}。光っているカードかプレイヤーを選んでください。</p>
          <div className="prompt-actions">
            {d.options.map((r, i) => (
              <button key={i} type="button" className="btn" onClick={() => answer(r)}>
                {refLabel(g, r)}
              </button>
            ))}
          </div>
        </>
      );
    case "yesno":
      if (d.reason === "mulligan")
        return (
          <>
            <p className="prompt-text">最初の手札です。この手札で始めますか?(引き直すと、その後1枚をライブラリーの一番下に置きます)</p>
            <div className="prompt-actions">
              <button type="button" className="btn btn-primary" onClick={() => answer(true)}>
                この手札で始める
              </button>
              <button type="button" className="btn" onClick={() => answer(false)}>
                引き直す
              </button>
            </div>
          </>
        );
      return (
        <>
          <p className="prompt-text">{d.prompt}</p>
          <div className="prompt-actions">
            <button type="button" className="btn btn-primary" onClick={() => answer(true)}>
              はい
            </button>
            <button type="button" className="btn" onClick={() => answer(false)}>
              いいえ
            </button>
          </div>
        </>
      );
    case "number":
      return (
        <>
          <p className="prompt-text">{d.prompt}</p>
          <div className="prompt-actions">
            <input type="range" min={d.min} max={d.max} value={num} onChange={(e) => setNum(Number(e.target.value))} aria-label="Xの値" />
            <strong className="prompt-num">X = {num}</strong>
            <button type="button" className="btn btn-primary" onClick={() => answer(num)}>
              決定
            </button>
          </div>
        </>
      );
    case "chooseCards": {
      // 場にないカード(招集の候補、ライブラリーの上、重なりの下、秘蔵庫の九子)は、カードの形で見せる
      const asCards = ["muster", "dig", "rotate", "dragon", "underToVault", "underToHand", "tutor", "seek", "regrow", "setTrap"].includes(d.reason);
      const toggle = (u: number) => setChosen((s) => (s.includes(u) ? s.filter((x) => x !== u) : s.length < d.count ? [...s, u] : s));
      return (
        <>
          <p className="prompt-text">
            {d.prompt}({chosen.length}/{d.count})
          </p>
          {asCards && (
            <div className="prompt-cards">
              {d.options.map((u) => {
                const o = g.find(u);
                return o ? <MiniCard key={u} g={g} o={o} mark={chosen.includes(u) ? "is-selected" : "is-actionable"} onClick={() => toggle(u)} onLong={onLong} hoverOn={hoverOn} hoverOff={hoverOff} inHand /> : null;
              })}
            </div>
          )}
          {!asCards && (
          <div className="prompt-actions">
            {d.options.map((u) => {
              const o = g.find(u);
              if (!o) return null;
              const on = chosen.includes(u);
              // 相手の裏向きのカードは名前が見えないので番号で区別する
              const hiddenNo =
                o.zone === "mana" && o.faceDown && o.controller !== ME
                  ? d.options.filter((x) => { const q = g.find(x); return q?.zone === "mana" && q.faceDown && q.controller !== ME; }).indexOf(u) + 1
                  : 0;
              return (
                <button
                  key={u}
                  type="button"
                  className={`btn ${on ? "btn-on" : ""}`}
                  aria-pressed={on}
                  onClick={() => setChosen((s) => (s.includes(u) ? s.filter((x) => x !== u) : s.length < d.count ? [...s, u] : s))}
                >
                  {o.zone === "battlefield" && o.faceDown && o.controller !== ME ? "裏向きの罠" : o.zone === "mana" && o.faceDown ? (o.controller === ME ? `裏:${o.card.name}` : `裏向きのカード${hiddenNo}`) : o.card.name}
                  {o.zone === "mana" && o.tapped ? "(タップ)" : ""}
                </button>
              );
            })}
          </div>
          )}
          <div className="prompt-actions">
            <button type="button" className="btn btn-primary" disabled={chosen.length !== d.count} onClick={() => answer(chosen)}>
              決定
            </button>
          </div>
        </>
      );
    }
    case "mode":
      return (
        <>
          <p className="prompt-text">{d.prompt}</p>
          <div className="prompt-actions">
            {d.options.map((label, i) => (
              <button key={i} type="button" className="btn btn-primary" onClick={() => answer(i)}>
                {label}
              </button>
            ))}
          </div>
        </>
      );
    case "color":
      return (
        <>
          <p className="prompt-text">{d.prompt}</p>
          <div className="prompt-actions">
            {d.options.map((c) => (
              <button key={c} type="button" className="btn btn-primary" onClick={() => answer(c)}>
                {({ W: "白", U: "青", B: "黒", R: "赤", G: "緑" } as Record<string, string>)[c]}で支払う
              </button>
            ))}
          </div>
        </>
      );
    case "payMana":
      return <PayManaPrompt key={`${d.cost}-${d.suggested.join(",")}-${g.log.length}`} d={d} answer={answer} />;
    case "chooseSum": {
      const sum = d.options.reduce((s, u, i) => s + (chosen.includes(u) ? d.values[i] : 0), 0);
      return (
        <>
          <p className="prompt-text">
            {d.prompt}(合計 {sum}/{d.min}{d.minCount ? `、${chosen.length}/${d.minCount}枚` : ""})
          </p>
          <div className="prompt-actions">
            {d.options.map((u, i) => {
              const o = g.find(u);
              if (!o) return null;
              const on = chosen.includes(u);
              return (
                <button
                  key={u}
                  type="button"
                  className={`btn ${on ? "btn-on" : ""}`}
                  aria-pressed={on}
                  onClick={() => setChosen((s) => (s.includes(u) ? s.filter((x) => x !== u) : [...s, u]))}
                >
                  {o.card.name}({d.values[i]})
                </button>
              );
            })}
          </div>
          <div className="prompt-actions">
            <button type="button" className="btn btn-primary" disabled={sum < d.min || chosen.length < (d.minCount ?? 0)} onClick={() => answer(chosen)}>
              {d.confirm ?? "リリースして召喚する"}
            </button>
          </div>
        </>
      );
    }
    case "attackers":
      return (
        <>
          <p className="prompt-text">攻撃するクリーチャーを1体、場から選んでください。(1体ずつ攻撃します)</p>
          <div className="prompt-actions">
            <button type="button" className="btn btn-quiet" onClick={() => answer([])}>
              攻撃を終える
            </button>
          </div>
        </>
      );
    case "attackTarget":
      return (
        <>
          <p className="prompt-text">
            {g.find(d.attacker)?.card.name}の攻撃先を、相手のクリーチャーから選んでください。
            {d.player ? "相手プレイヤーにも直接攻撃できます。" : "相手の場にクリーチャーがいるので、直接攻撃はできません。"}
          </p>
          {d.player && (
            <div className="prompt-actions">
              <button type="button" className="btn btn-primary" onClick={() => answer(-1)}>
                相手プレイヤーに直接攻撃
              </button>
            </div>
          )}
        </>
      );
    case "blockers": {
      const assigned = Object.entries(blocks).filter(([, bs]) => bs.length);
      return (
        <>
          <p className="prompt-text">
            {blocker === null
              ? "ブロックに使う自分のクリーチャーを選び、次にブロックする相手のクリーチャーを選んでください。"
              : `${g.find(blocker)?.card.name}でブロックする相手のクリーチャーを選んでください。`}
          </p>
          {assigned.length > 0 && (
            <ul className="block-list">
              {assigned.map(([a, bs]) => (
                <li key={a}>
                  {g.find(Number(a))?.card.name} ← {bs.map((b) => g.find(b)?.card.name).join("、")}
                  {g.find(Number(a)) && bs.length < g.minBlockers(g.find(Number(a))!) && `(${g.minBlockers(g.find(Number(a))!)}体以上必要)`}
                </li>
              ))}
            </ul>
          )}
          <div className="prompt-actions">
            <button type="button" className="btn btn-primary" onClick={() => answer(blocks)} disabled={assigned.length === 0}>
              ブロックを確定する
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => answer({})}>
              ブロックしない
            </button>
          </div>
        </>
      );
    }
  }
}

function actionLabel(g: Game, a: Action): string {
  switch (a.type) {
    case "charge":
      return "チャージ(マナにする)";
    case "cast": {
      if (a.from === "mana") return "マナ解放で唱える";
      if (a.from === "graveyard") return "再演で唱える";
      if (a.from === "dash") return "疾駆で唱える(速攻、終了時に手札へ)";
      if (a.from === "exile") return "追放領域から唱える";
      if (a.from === "extra") {
        const o = g.find(a.uid);
        return o && abilitiesOf(o.card).some((ab) => ab.a === "vaultCast") ? "秘蔵庫から唱える" : "大喝采に応えて秘蔵庫から唱える(コスト軽減)";
      }
      const o = g.find(a.uid);
      if (!o || o.card.cost === "" || g.effectiveCost(ME, o, "hand") !== "") return "唱える";
      // 零式を持ち、その条件を満たしているときだけ「零式」。コスト軽減で0になっただけなら「コスト0」
      const free = abilitiesOf(o.card).find((ab) => ab.a === "free");
      return free && free.a === "free" && g.cond(free.if, ME) ? "零式で唱える(コストなし)" : "唱える(コスト0)";
    }
    case "cycle":
      return "循環(捨てて1枚引く)";
    case "summon": {
      if (a.via === "pioneer") {
        const o = g.find(a.uid);
        const pi = o ? abilitiesOf(o.card).find((ab) => ab.a === "pioneer") : undefined;
        return pi && pi.a === "pioneer" ? `${pi.grand ? "大開拓進化" : "開拓進化"}【${({ W: "白", U: "青", B: "黒", R: "赤", G: "緑" } as Record<string, string>)[pi.color]}】(マナ総量${pi.n}を墓地へ)` : "開拓進化";
      }
      if (a.via === "assemble") return "組み立てる(コストを払い、クリーチャーをタップしてつける)";
      if (a.via === "evolve") return "武装進化する";
      if (a.via === "dragon") {
        const o = g.find(a.uid);
        const base = a.base !== undefined ? g.find(a.base) : undefined;
        if (!o || !base) return "龍生(重ねる)";
        const cost = g.dragonCost(ME, o, base);
        const alt = g.altText(o);
        return `龍生:${base.card.name}の上に重ねる(${cost || "{0}"}${alt ? `か「${alt}」` : ""})`;
      }
      if (a.via === "curtain") {
        const o = g.find(a.uid);
        const cc = o ? abilitiesOf(o.card).find((ab) => ab.a === "curtainCall") : undefined;
        return cc && cc.a === "curtainCall" ? `カーテンコール(喝采【${cc.cat}】を${cc.n}消費し、化身の上に重ねて登場)` : "カーテンコール";
      }
      if (a.via !== "entrata") return "リリース召喚する";
      const o = g.find(a.uid);
      const en = o ? abilitiesOf(o.card).find((ab) => ab.a === "entrata") : undefined;
      if (en && en.a === "entrata" && en.cat === "呪い") return `王の目覚め(ファラオの呪いを${en.n}消費して登場)`;
      return en && en.a === "entrata" ? `エントラータ(喝采【${en.cat}】を${en.n}消費して登場)` : "エントラータ";
    }
    case "trap": {
      const o = g.find(a.uid);
      const tr = o ? trapOf(o.card) : undefined;
      if (a.mode === "set") return o ? `罠を仕掛ける(${g.trapSetCost(ME, o) || "{0}"}・裏向き)` : "罠を仕掛ける";
      if (a.mode === "flip") return "罠を発動する(コストなし)";
      return `裏向きに仕掛け直す(${tr?.cost ?? ""})`;
    }
    case "evolve": {
      const o = g.find(a.uid);
      const b = g.find(a.base);
      return o && b ? `進化:${b.card.name}の上に重ねて出す(${g.evolveCost(o)}・速攻)` : "進化";
    }
    case "constellate": {
      const o = g.find(a.uid);
      const m = g.find(a.mat);
      const need = (o?.card.abilities?.find((x) => x.a === "constellation") as { need: number } | undefined)?.need ?? 0;
      return o && m ? `${m.card.name}を${o.card.name}の下に重ねる(${o.starSum ?? 0}/${need})` : "星座";
    }
    case "produce": {
      const o = g.find(a.uid);
      const l = o && idolLessonOf(o.card);
      return o && l ? `プロデュース(${o.card.cost}+${{ creature: "クリーチャー", spell: "インスタントかソーサリー", perm: "エンチャントかアーティファクト" }[l.need]}を1枚捨てる)` : "プロデュース";
    }
    case "hyakki": {
      const o = g.find(a.uid);
      return o ? `百鬼顕現(${g.hyakkiCost(ME, o)}・払ったマナゾーンのカードは墓地へ)` : "百鬼顕現";
    }
    case "equip":
      return "装備する";
    case "activate": {
      const o = g.find(a.uid);
      const ab = o ? abilitiesOf(o.card)[a.index] : undefined;
      if (ab && ab.a === "activated")
        return `能力を起動(${[ab.cost.mana, ab.cost.tap ? "タップ" : "", ab.cost.sac ? "生け贄" : "", ab.cost.sacSelf ? "これを生け贄" : "", ab.cost.life ? `ライフ${ab.cost.life}` : "", ab.cost.applause ? `${applauseName(ab.cost.applause.cat)}${ab.cost.applause.n}` : "", ab.cost.discard ? `手札${ab.cost.discard}枚を捨てる` : ""]
          .filter(Boolean)
          .join("、")})`;
      return "能力を起動";
    }
    default:
      return "パス";
  }
}

function refLabel(g: Game, r: TargetRef): string {
  if (r.kind === "player") return r.id === ME ? "あなた" : "相手";
  if (r.kind === "stack") return `呪文:${g.describeRef(r)}`;
  const o = g.find(r.uid);
  if (!o) return "?";
  const owner = o.controller === ME ? "自分" : "相手";
  if (o.zone === "graveyard") return `墓地:${o.card.name}`;
  if (o.zone === "battlefield" && o.faceDown && o.controller !== ME) return "相手の裏向きの罠";
  return `${owner}の${o.card.name}${isCreatureCard(o.card) ? `(${g.power(o)}/${g.toughness(o) - o.damage})` : ""}`;
}

// ---------------------------------------------------------------- 横の欄
function CardDetail({ g, o }: { g: Game; o: Obj | null }) {
  if (!o) return <section className="detail detail-empty">カードを選ぶと、ここに詳しい内容が出ます。</section>;
  const c = o.card;
  const onField = o.zone === "battlefield";
  if (o.zone === "battlefield" && o.faceDown) {
    const mine = o.controller === ME;
    return (
      <section className="detail" aria-label="カードの詳細">
        <header className="detail-head">
          <h3 className="detail-name">裏向きの罠{mine ? `(${c.name})` : ""}</h3>
        </header>
        <p className="detail-text">
          {mine
            ? `${(o.setTurn ?? -1) < g.turn ? "いま" : "次のターンから"}、インスタントのタイミングでコストなしで表向きにして発動できる。`
            : "裏向きで仕掛けられた罠です。相手は、インスタントのタイミングでコストなしで表向きにして発動できます。"}
        </p>
        {mine && (
          <div className="detail-text">
            {c.text.map((t, i) => (
              <p key={i}>
                <RulesText text={t} />
              </p>
            ))}
          </div>
        )}
      </section>
    );
  }
  if (o.zone === "mana" && o.faceDown) {
    const mine = o.controller === 0;
    return (
      <section className="detail" aria-label="カードの詳細">
        <header className="detail-head">
          <h3 className="detail-name">裏向きのカード{mine ? `(${c.name})` : ""}</h3>
        </header>
        <p className="detail-text">マナゾーンで裏向きになっているカードです。名前・色・能力を持たない欠色のカードとして扱い、欠色マナを1つ出します。マナゾーンを離れると表向きに戻ります。</p>
      </section>
    );
  }
  return (
    <section className="detail" aria-label="カードの詳細">
      <header className="detail-head">
        <h3 className="detail-name">{c.name}</h3>
        {c.cost && <ManaCost cost={c.cost} />}
      </header>
      <p className="detail-type">
        {c.type}
        {c.subtype && ` ― ${c.subtype}`}
        <span className="detail-rarity">{c.rarity}</span>
      </p>
      <div className="detail-text">
        {c.text.length === 0 ? <p className="card-vanilla">(能力なし)</p> : c.text.map((t, i) => <p key={i}><RulesText text={t} /></p>)}
      </div>
      {isCreatureCard(c) && (
        <p className="detail-pt">
          {onField ? `${g.power(o)}/${g.toughness(o)}` : `${c.power}/${c.toughness}`}
          {onField && o.damage > 0 && <span className="detail-damage">(ダメージ {o.damage})</span>}
        </p>
      )}
      {onField && (o.idolStack?.length ?? 0) > 0 && (
        <p className="detail-under">
          下に重なったアイドルの面(能力が加わる):
          {o.idolStack!.map((c, i) => (
            <span key={i}>
              {i > 0 && "、"}
              <CardTip card={c} className="under-name" />
            </span>
          ))}
        </p>
      )}
      {onField && (o.under?.length ?? 0) > 0 && (
        <p className="detail-under">
          下に重なっているカード({o.under!.length}枚{g.underBonus(o) > 0 ? "、1枚につき+1/+1" : ""}):
          {o.under!.map((u, i) => (
            <span key={u.uid}>
              {i > 0 && "、"}
              <CardTip card={u.card} className="under-name" />
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** 対戦に出てくるカード(名前→カード)。ログのカード名にツールチップをつけるのに使う */
function gameCards(g: Game): Map<string, Card> {
  const map = new Map<string, Card>();
  const add = (c?: Card) => {
    if (!c || map.has(c.name)) return;
    map.set(c.name, c);
    if (c.back) add(c.back);
  };
  for (const p of g.players)
    for (const o of [...p.library, ...p.hand, ...p.battlefield, ...p.graveyard, ...p.mana, ...p.extra, ...(p.exile ?? [])]) {
      add(o.card);
      if (o.front) add(o.front);
      for (const u of o.under ?? []) add(u.card);
      for (const c of o.idolStack ?? []) add(c);
    }
  for (const s of g.stack) add(s.obj.card);
  return map;
}

/** 文中のカード名をツールチップつきにする */
function LinkedText({ text, cards, re }: { text: string; cards: Map<string, Card>; re: RegExp | null }) {
  if (!re) return <>{text}</>;
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) => {
        const c = i % 2 === 1 ? cards.get(part) : undefined;
        return c ? <CardTip key={i} card={c} className="log-card" /> : <span key={i}>{part}</span>;
      })}
    </>
  );
}

function Graveyards({ g, onCard, open = false }: { g: Game; onCard: (o: Obj) => void; open?: boolean }) {
  return (
    <details className="graves" open={open || undefined}>
      <summary>墓地を見る</summary>
      {[ME, CPU].map((id) => (
        <div key={id}>
          <h4>{id === ME ? "あなた" : "相手"}の墓地</h4>
          {g.players[id].graveyard.length === 0 ? (
            <p className="hint">なし</p>
          ) : (
            <ul>
              {g.players[id].graveyard.map((o) => (
                <li key={o.uid}>
                  <button type="button" className="link" onClick={() => onCard(o)}>
                    {o.card.name}
                    {id === ME && o.card.abilities?.some((a) => a.a === "flashback") && "(再演できる)"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {g.players[ME].exile.some((o) => o.exileCast) && (
        <div>
          <h4>追放領域から唱えられるカード</h4>
          <ul>
            {g.players[ME].exile
              .filter((o) => o.exileCast)
              .map((o) => (
                <li key={o.uid}>
                  <button type="button" className="link" onClick={() => onCard(o)}>
                    {o.card.name}
                    {o.exileCast!.cut ? `(コスト{${o.exileCast!.cut}}軽減)` : ""}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </details>
  );
}

/** ログのコピー:ログのみ / ログと双方のデッキ */
function CopyButtons({ g, decks }: { g: Game; decks?: { mine: DeckInfo; cpu: DeckInfo } }) {
  const [done, setDone] = useState<string | null>(null);
  const copy = async (withDecks: boolean) => {
    const parts = [resultLine(g, ME)];
    if (withDecks && decks) parts.push(deckText("あなたのデッキ", decks.mine), deckText("相手のデッキ", decks.cpu));
    parts.push(`# ログ(${g.log.length}行)\n${logText(g.log)}`);
    const ok = await copyText(parts.join("\n\n"));
    setDone(ok ? (withDecks ? "ログとデッキをコピーしました" : "ログをコピーしました") : "コピーできませんでした");
    window.setTimeout(() => setDone(null), 2500);
  };
  return (
    <div className="log-copy">
      <button type="button" className="btn btn-small" onClick={() => copy(false)}>
        ログをコピー
      </button>
      {decks && (
        <button type="button" className="btn btn-small" onClick={() => copy(true)}>
          ログとデッキをコピー
        </button>
      )}
      <span className="log-copy-status" aria-live="polite">
        {done}
      </span>
    </div>
  );
}

function Log({ g, decks }: { g: Game; decks?: { mine: DeckInfo; cpu: DeckInfo } }) {
  const ref = useRef<HTMLOListElement>(null);
  const cards = gameCards(g);
  const names = [...cards.keys()].filter((n) => n.length >= 2).sort((a, b) => b.length - a.length);
  const re = names.length ? new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`) : null;
  const last = g.log[g.log.length - 1]?.id;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  return (
    <section className="log" aria-label="ログ">
      <h3 className="zone-label">ログ</h3>
      <CopyButtons g={g} decks={decks} />
      <ol ref={ref}>
        {g.log.slice(-120).map((l) => (
          <li key={l.id} className={l.player === ME ? "is-me" : l.player === CPU ? "is-cpu" : "is-sys"}>
            <LinkedText text={l.text} cards={cards} re={re} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** マナの支払い:使うマナ源を選ぶ(逐一オートかセルフチェック:おまかせを選んだ状態から、完全セルフ:何も選ばない状態から) */
function PayManaPrompt({ d, answer }: { d: Extract<Decision, { kind: "payMana" }>; answer: (a: unknown) => void }) {
  const self = getBattleSettings().payMode === "self";
  const [sel, setSel] = useState<string[]>(() => (self ? [] : d.suggested));
  const units = d.units.filter((u) => sel.includes(u.tapGroup));
  const ok = !!findPayment(d.cost, d.x, units);
  const used = ok ? new Set(sel) : null;
  return (
    <>
      <p className="prompt-text">
        <ManaCost cost={d.cost} size="sm" />
        {d.x ? `(X=${d.x})` : ""}を払うマナを選んでください({ok ? "払えます" : "まだ足りません"})
      </p>
      <div className="prompt-actions pay-sources">
        {d.sources.map((s) => {
          const on = sel.includes(s.group);
          return (
            <button
              key={s.group}
              type="button"
              className={`btn ${on ? "btn-on" : ""}`}
              aria-pressed={on}
              title={s.colors.length > 1 ? "どれか1色を出せる" : undefined}
              onClick={() => setSel((x) => (x.includes(s.group) ? x.filter((y) => y !== s.group) : [...x, s.group]))}
            >
              <ManaCost cost={s.colors.map((c) => `{${c}}`).join("")} size="sm" /> {s.label}
            </button>
          );
        })}
      </div>
      <div className="prompt-actions">
        <button type="button" className="btn btn-primary" disabled={!ok} onClick={() => answer([...(used ?? [])])}>
          このマナで払う
        </button>
        {!self && (
          <button type="button" className="btn" onClick={() => answer(d.suggested)}>
            おまかせで払う
          </button>
        )}
        <button type="button" className="btn" onClick={() => setSel([])}>
          選び直す
        </button>
      </div>
    </>
  );
}
