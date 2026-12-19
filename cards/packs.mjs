// パック(第n弾)の一覧。パックの情報とカードの所属はここで一元管理する。
//
//   kind:  "新規展開"(新しいアーキタイプ・キーワード・シナジー)
//          "既存カード強化"(再録・強化版・リメイク・サポート)
//   words: パックのテーマとなる3つの単語(デザインの起点)
//   sets:  このパックで初めて収録されるカード(各カードの pack になる)
//   reprints: 再録するカードのID(カードは変えず、packs にこのパックが加わる)
//
// 強化パックの新規カードは、lib.mjs の basedOn(card, 元のID, "強化版" | "リメイク" | "サポート") で元カードとの関係を記録する。
import { CORE } from "./sets/core.mjs";
import { HUMANS } from "./sets/humans.mjs";
import { ENCHANTMENTS } from "./sets/enchantments.mjs";
import { THREE } from "./sets/three.mjs";
import { HIGHLANDER } from "./sets/highlander.mjs";
import { HOSHIYOMI } from "./sets/hoshiyomi.mjs";
import { TEKKI } from "./sets/tekki.mjs";
import { GRAVEYARD } from "./sets/graveyard.mjs";
import { ARISTOCRATS } from "./sets/aristocrats.mjs";
import { LIFEGAIN } from "./sets/lifegain.mjs";
import { COUNTERS } from "./sets/counters.mjs";
import { SPELLS } from "./sets/spells.mjs";
import { EQUIPMENT } from "./sets/equipment.mjs";
import { HEARTBEAT } from "./sets/heartbeat.mjs";
import { ARMED } from "./sets/armed.mjs";
import { TRIBAL } from "./sets/tribal.mjs";
import { MISC } from "./sets/misc.mjs";
import { ADVANCED } from "./sets/advanced.mjs";
import { AWAKENING } from "./sets/p4-awakening.mjs";
import { REKINDLE, REKINDLE_REPRINTS } from "./sets/p5-rekindle.mjs";
import { COURT } from "./sets/p6-court.mjs";
import { VOIDS } from "./sets/p7-void.mjs";
import { BEACON, BEACON_REPRINTS } from "./sets/p8-beacon.mjs";
import { GATE } from "./sets/p9-gate.mjs";
import { COMMEDIA } from "./sets/p95-commedia.mjs";
import { ELDORADO } from "./sets/p95-eldorado.mjs";
import { BLACK_MARKET } from "./sets/p10-blackmarket.mjs";
import { HEROES } from "./sets/p11-heroes.mjs";
import { PRIMARIES } from "./sets/p115-primaries.mjs";
import { SANGOKU, SANGOKU12 } from "./sets/sg-sangoku.mjs";
import { SUIKODEN } from "./sets/sh-suikoden.mjs";
import { KYUSHI } from "./sets/ry-kyushi.mjs";
import { EGYPT } from "./sets/eg-egypt.mjs";
import { PACK14 } from "./sets/yk-kitsune.mjs";
import { PACK15 } from "./sets/sf-stella.mjs";
import { PACK16A } from "./sets/ra-remake.mjs";
import { PACK16B } from "./sets/op-prison.mjs";
import { PACK17 } from "./sets/mh-monster.mjs";

export const PACKS = [
  {
    id: "p1",
    number: 1,
    name: "始まりの大地",
    kind: "新規展開",
    words: ["大地", "マナ", "始まり"],
    theme: "5色と欠色・多色の基本カード。チャージ、燃焼、マナ解放、還元、侵食、開花など、マナゾーンを中心にした基本の仕組み。",
    sets: [CORE],
  },
  {
    id: "p2",
    number: 2,
    name: "十五の旗印",
    kind: "新規展開",
    words: ["旗印", "部族", "戦略"],
    theme: "15のアーキタイプ(人間、エンチャント、マナ総量3、孤高、「星詠み」、「鉄機」、墓地、生け贄、ライフ、カウンター、呪文、装備、鼓動、マナ武装、部族)。",
    sets: [HUMANS, ENCHANTMENTS, THREE, HIGHLANDER, HOSHIYOMI, TEKKI, GRAVEYARD, ARISTOCRATS, LIFEGAIN, COUNTERS, SPELLS, EQUIPMENT, HEARTBEAT, ARMED, TRIBAL, MISC],
  },
  {
    id: "p3",
    number: 3,
    name: "変異の兆し",
    kind: "新規展開",
    words: ["変異", "派生", "強化"],
    theme: "既存キーワードの強化版・派生版(天翔、大威圧、吸血、疾駆、鉄壁、輪廻、烈燃、略奪、満開、奈落、伏兵)。",
    sets: [ADVANCED],
  },
  {
    id: "p4",
    number: 4,
    name: "紋章の目覚め",
    kind: "新規展開",
    words: ["大地", "刻印", "目覚め"],
    theme: "マナゾーンに眠る力が目を覚ます。新キーワード「紋章」(マナゾーンにあるあいだ働く能力)と「顕現」(マナゾーンからクリーチャーを戦場に出す)。どのカードをマナにするかが、そのまま戦略になる。",
    sets: [AWAKENING],
  },
  {
    id: "p5",
    number: 5,
    name: "再燃の炎",
    kind: "既存カード強化",
    words: ["再燃", "鍛錬", "継承"],
    theme: "消えかけた炎を再び燃やす。総当たり戦で苦戦した赤系・装備・生け贄・呪文・エルフ・鉄機を、再録・強化版・リメイク・サポートで立て直す。",
    sets: [REKINDLE],
    reprints: REKINDLE_REPRINTS,
  },
  {
    id: "p6",
    number: 6,
    name: "宮廷の暗闘",
    kind: "新規展開",
    words: ["貴族", "陰謀", "決闘"],
    theme: "表では貴族が剣を抜いて決闘し、裏では陰謀が相手の手札と戦力を削る。新キーワード「決闘」(自分と相手のクリーチャーが互いにパワー分のダメージを与え合う)と「陰謀」(このターン相手がカードを捨てたかクリーチャーを失ったなら有効)、新しい種族「貴族」。",
    sets: [COURT],
  },
  {
    id: "p7",
    number: 7,
    name: "虚無の胎動",
    kind: "新規展開",
    words: ["虚無", "裏向き", "欠色"],
    theme: "すべて欠色のパック。色を奪い(略奪)、色を捨て(虚化)、何もないところから力を得る(虚空・真空)。新しい種族・呪文の種類「虚無」は、欠色マナでなければ唱えられない。",
    sets: [VOIDS],
  },
  {
    id: "p8",
    number: 8,
    name: "逆襲の烽火",
    kind: "既存カード強化",
    words: ["底力", "継戦", "反撃"],
    theme: "劣勢のデッキが烽火を上げる。総当たり戦で苦戦した装備・呪文・生け贄・赤白・緑系・エルフ・カウンターに、そのデッキでしか働かない手札補充のエンジンと飛行への答えを配る。新しい条件「強襲」(このターン2体以上で攻撃した)と「連唱」(このターン呪文を2つ以上唱えた)、手札にカードを加える「生成」、効果を選ぶモード呪文。",
    sets: [BEACON],
    reprints: BEACON_REPRINTS,
  },
  {
    id: "p9",
    number: 9,
    name: "秘蔵の門",
    kind: "新規展開",
    words: ["奉納", "リリース", "秘蔵"],
    theme: "メインのデッキとは別に、8枚の「秘蔵庫」を持つ。軽いエンチャントや「奉納」を持つクリーチャーで手札とマナを整え、それらを生け贄に捧げて(リリース召喚)、秘蔵庫の神獣・祖霊・機神をコストを支払わずに呼び出す。捧げずに残せば、ドローやマナを生み続ける。",
    sets: [GATE],
  },
  {
    id: "p95a",
    number: 9.5,
    name: "仮面劇場の狂宴",
    kind: "新規展開",
    words: ["仮面", "演劇", "狂気"],
    theme: "イタリアの即興仮面劇(コンメディア・デッラルテ)が舞台。劇団にいるのは観客の喝采で力を得るとても弱い神々で、狂気・悲劇・喜劇の3派閥の座長(ニコ・デリーリオ、オッタヴィア・ラ・クリマ、レオーネ・ジョコンド)は互いをひどく嫌っている。秘蔵庫の役者は座長の化身、メインのクリーチャーは座長が生み出した眷属。青・黒・赤だけのパック。呪文を唱えると喝采【狂気】、生け贄に捧げると喝采【悲劇】、大勢で攻撃すると喝采【喜劇】が溜まり、喝采を消費して秘蔵庫の役者を登場させる(エントラータ)。",
    sets: [COMMEDIA],
  },
  {
    id: "p95b",
    number: 9.5,
    name: "黄金郷の発明家",
    kind: "新規展開",
    words: ["開拓", "発明", "黄金郷"],
    theme: "白・赤・緑と欠色だけのパック。緑は戦場とマナゾーンのカードを墓地に置いて秘蔵庫の開拓者を出し(開拓進化【緑】)、切り札の大開拓者エル・ドラードは加護《黄金郷への道》をもたらす。白赤はクリーチャーをタップして秘蔵庫の発明品を組み立て、条件を満たすと合体先と武装進化する。報酬は好きな色のマナになる《黄金》。",
    sets: [ELDORADO],
  },
  {
    id: "p10",
    number: 10,
    name: "闇市の大強盗",
    kind: "新規展開",
    words: ["快楽", "強盗", "闇市"],
    theme: "港町の裏街・灰燭街が舞台。青・赤・緑だけのパック。赤緑の強盗団「鉄爪団」は自分の金庫(秘蔵庫)から宝石を盗み出してマナに換え(強盗)、宝石獣をマナ解放で目覚めさせる。青赤の密売組織「夢花会」の架空の薬は、捨てられたときに効く(陶酔)。常用者とキセルが捨てる手段で、常用者は依存に苦しむ。",
    sets: [BLACK_MARKET],
  },
  {
    id: "p11",
    number: 11,
    name: "英雄の継承",
    kind: "既存カード強化",
    words: ["英雄", "継承", "物語"],
    theme: "第8弾以前のアーキタイプのスターター28デッキに、名前のある英雄(エース)と、その関連カード2枚ずつを配る。多色デッキのカードはすべて多色。単色デッキには、次の弾の単色強化につながる「純色」を入れた。決闘のロザリンドと陰謀のヴィオレッタは宮廷の宿敵で、2人の混成カードは払った色で効果が変わる。同じ1色のマナで払う「純色払い」の欠色カードも4枚。",
    sets: [HEROES],
    reprints: [],
  },
  {
    id: "p115",
    number: 11.5,
    name: "原色の守護者",
    kind: "新規展開",
    words: ["原色", "守護", "濁り"],
    theme: "色がまだ混ざっていなかった時代の、色ごとの守護者たちの物語。守護者同士の争いで赤は討たれ、黒は葬られた。生き残った白(癒す)・青(知る)・緑(育つ)の単色だけのパック。マナゾーンの同じ色の単色カードの枚数を数える「原色」と、チャージしたときマナゾーンが純色なら誘発する「染色」。白は回復、青はたくさん引く、緑はマナ総量11以上の巨体を原色と過去のカードの軽減で出す。",
    sets: [PRIMARIES],
  },
  {
    id: "sgk",
    number: 11.5,
    label: "スターター限定",
    name: "三国志",
    kind: "スターター限定",
    words: ["覇業", "献策", "縁"],
    theme: "パックには入らず、魏・呉・蜀の3つのスターターでだけ手に入るカード。共通の「覇業【勢力】」(相手より優位なら強くなる)と、魏の献策・計略(秘蔵庫の計略を手札に加える)、呉の水軍(マナゾーンの青のカードの枚数)、蜀の縁(仲間の武将がいればコストが軽くなる)。",
    sets: [SANGOKU],
  },
  {
    id: "p12",
    number: 12,
    name: "守護者の死骸から生まれいでたものたち",
    kind: "新規展開",
    words: ["招集", "集結", "龍生"],
    theme: "守護者の争いで倒れた赤と黒の守護者の死骸から、九匹の龍(龍生九子)が生まれた。長兄の贔屓が背負っていた石碑が崩れ、封じられていた百八の魔星が地上に散って梁山泊に集まる。主役は水滸伝の梁山泊(白青緑)。デッキの外から仲間を呼ぶ天罡招集・地煞招集、呼んだ数で強くなる集結、劣勢で働く替天行道。108人すべてがカードになり、デッキに入るのは33人で、残りは招集でだけ出てくる。サブの龍生九子(黒赤)は、秘蔵庫の九子を贔屓の上に重ねていくシルバーバレット。三国志にも魏・呉・蜀のカードを足した。",
    sets: [SUIKODEN, KYUSHI, SANGOKU12],
  },
  {
    id: "p13",
    number: 13,
    name: "砂に眠る王と九柱の神々",
    kind: "新規展開",
    words: ["系譜", "任務", "罠"],
    theme: "砂漠の王国エジプト。ヘリオポリスの九柱神(白青赤)は、親の神がいれば子の神が軽くなる系譜でつないでいく。王墓を守るメジャイの兵士(白黒緑)は、人間で条件を満たして任務の報酬を集める。ピラミッドの主ファラオ(青黒緑)は、裏向きの罠で相手に答え続けるコントロール。罠を発動するたびにファラオの呪いが溜まり、加護を重ねて長期戦を有利にしていく。呪いが満ちると、秘蔵庫から不死のファラオが目覚める。",
    sets: [EGYPT],
  },
  {
    id: "p14",
    number: 14,
    name: "狐火の社と百鬼夜行",
    kind: "新規展開",
    words: ["開顕", "百鬼顕現", "百鬼夜行"],
    theme: "稲荷の社に狐火が灯り、山からは百鬼の行列が降りてくる。狐火(欠色)は、狐火のインスタントで稲荷の紋章を持つ狐火をマナゾーンに重ね、ライブラリーに狐火を生成していく。紋章が重なって狐火のコストが0になれば、開顕で裏面の妖狐が現れる。《純白の妖狐 ミナモ》はライブラリーを狐火だけにして連鎖させる、決まれば勝ち・外せばライブラリー切れの大技。百鬼(黒緑)は、マナ総量100の百鬼を手札がないときに百鬼顕現で呼ぶクリーチャーだけのデッキ。支払ったマナゾーンのカードは墓地に置かれ、墓地に落ちた百鬼は百鬼夜行でターンの終わりに戻ってくる。",
    sets: [PACK14],
  },
  {
    id: "p15",
    number: 15,
    name: "Stella Facet",
    kind: "新規展開",
    words: ["オーディション", "プロデュース", "グループ活動"],
    theme: "韓国をモチーフにした、アイドルとソシャゲのパック。オーディションで練習生(トークン)を生み、プロデュースで秘蔵庫のレッスン(両面の装備品)をつける。レッスンの条件を満たすと、レッスンは裏返って練習生に重なり、練習生は名前のついたアイドル(ミニー・ハル・セラ)になる。アイドルの組み合わせでグループ活動が働き、3人そろえば切札《フィナーレ・シャイン》。",
    sets: [PACK15],
  },
  {
    id: "p16a",
    number: 16,
    label: "第16a弾",
    name: "変逸者たち",
    kind: "新規展開",
    words: ["シンパシー", "進化", "信仰"],
    theme: "第11弾の英雄の、別の時点・状態を描くリメイクの1つめ(第16a弾)。共通のテーマは「本来その色の得意なものとは少しずれたデッキ」。青緑は《星図の咎人 ステラ》と星の名前のクリーチャーで元々1/1の物量を、黒赤は《仮面の刺客 ロザリンド》《仮面の麗人 ヴィオレッタ》が手を組む宮廷の長期戦を、白黒は《均衡の裁定者 リーヴラ》でライフをちょうど13に保つ。単体の汎用カード《清貧の裁官 アナライザー》も入る。",
    sets: [PACK16A],
  },
  {
    id: "p16b",
    number: 16,
    label: "第16b弾",
    name: "オルドレニア刑務所",
    kind: "新規展開",
    words: ["虚無の歓待", "護法", "部位"],
    theme: "英雄リメイクの2つめ(第16b弾)のボーナスパック。天空に浮かぶ監獄オルドレニア刑務所の、所長と咎人たち。1人ごとに切札と少しのサポートが入る。白は追放と帰還をくり返す《オルドレニア刑務所 所長 セラフィナ》、欠色は効果を持たないクリーチャーで虚無の歓待を使う《喰災の咎人 ネル》、白黒は魂を白と黒の人形に分けられた《白の咎人 モルガナ》《黒の咎人 モルガナ》の手札破壊、赤は秘蔵庫からゲーム開始時に現れ、15の部位を集めて完成する《鎧装の咎人 ガルヴァス》。",
    sets: [PACK16B],
  },
  {
    id: "p17",
    number: 17,
    name: "大いなる竜たち",
    kind: "新規展開",
    words: ["果敢", "麻痺カウンター", "大型竜"],
    theme: "モンスターが主役のミニパック。アーキタイプではなく、色さえ合えばどのデッキにも入れられる、高レアの大型の竜たちと、竜に寄り添う少しの呪文。白は相手のライブラリーに怨霊を渡して乗っ取る《霊龍 ウソラワタリ》と夜明けの鐘を鳴らす《晨鐘竜 カンパナ アウロラエ》、青は墓地のインスタントとソーサリーを食べて育つ《耽読竜 リベル ウォルクリス》と追放した魔術を唱える《耽美竜 パピリオニッサ キュアネア》、赤は果敢を配る祭りの主《赤冠龍 チチルウェイ》、緑は死ぬと裏返ってお互いのマナを止める《岩殻竜 サクスム テラエ》。欠色の《虚竜 セミソムヌス》は10/10飛行が{3}で出るが、麻痺カウンター99個で眠ったまま、毎ターン持ち主が入れ替わる。",
    sets: [PACK17],
  },
];
