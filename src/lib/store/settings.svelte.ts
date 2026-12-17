import { applyMonochromeFilter } from "../ui/monochrome";
import { MONOCHROME_OFF, parseMonochrome } from "../domain/monochrome";
import { applyTheme, PEUSA_THEME, THEMES, type Mode, type Theme } from "../ui/themes";
import { readSavedThemes, themeOf, writeSavedThemes, type SavedTheme } from "../ui/customTheme";
import { parseSetAddress, type CustomEmoji } from "../domain/emojis";
import { peusaPartsOf, readPeusaCustom, type PeusaLevel, type PeusaPart } from "../domain/peusaParts";

/**
 * 見た目などの設定。ブラウザごとに保存する（Android 版の「見た目」の端末ごとの設定 AppearanceSettings と同じ項目と
 * 最初の値）。
 */

const STORAGE_KEY = "appearance";

export type TimeDisplay = "relative" | "absolute";
export const TEXT_SCALES = [0.9, 1, 1.15, 1.3] as const;
export type TextScale = (typeof TEXT_SCALES)[number];

/** ♡ボタンで送る 1 タップリアクション（Android 版の ReactionChoice）。content は「+」・絵文字・`:名前:`。 */
export interface OneTap {
  content: string;
  emoji?: CustomEmoji;
}

interface Saved {
  theme: string;
  mode: Mode;
  avatarPictures: boolean;
  clientTag: boolean;
  relayAuth: boolean;
  columns: boolean;
  timeDisplay: TimeDisplay;
  textScale: TextScale;
  compactPosts: boolean;
  ultraCompact: boolean;
  showAvatars: boolean;
  showClientTags: boolean;
  showStatuses: boolean;
  showReactions: boolean;
  showImages: boolean;
  showVideos: boolean;
  revealSensitive: boolean;
  autoEmbeds: boolean;
  profileInPager: boolean;
  hideMuted: boolean;
  readMarker: boolean;
  topicTools: boolean;
  peusaUnlocked: boolean;
  peusaMode: boolean;
  peusaLevel: PeusaLevel;
  peusaCustom: PeusaPart[];
  oneTap: OneTap;
  monochrome: string;
}

export type { PeusaLevel };

const DEFAULTS: Saved = {
  theme: "sky",
  mode: "system",
  avatarPictures: true,
  clientTag: true,
  relayAuth: false,
  columns: true,
  timeDisplay: "relative",
  textScale: 1,
  compactPosts: true,
  ultraCompact: false,
  showAvatars: true,
  showClientTags: true,
  showStatuses: true,
  showReactions: true,
  showImages: true,
  showVideos: true,
  revealSensitive: false,
  autoEmbeds: false,
  profileInPager: false,
  hideMuted: false,
  readMarker: true,
  topicTools: true,
  peusaUnlocked: false,
  peusaMode: false,
  peusaLevel: "medium",
  peusaCustom: readPeusaCustom(null),
  oneTap: { content: "+" },
  monochrome: MONOCHROME_OFF,
};

function readOneTap(raw: unknown): OneTap {
  if (typeof raw !== "object" || raw === null) return DEFAULTS.oneTap;
  const value = raw as Record<string, unknown>;
  const content = typeof value.content === "string" ? value.content : "";
  if (!content || content.length > 32 || /\s/.test(content)) return DEFAULTS.oneTap;
  const emoji = value.emoji as Record<string, unknown> | undefined;
  if (/^:[A-Za-z0-9_-]+:$/.test(content)) {
    const shortcode = content.slice(1, -1);
    if (emoji && emoji.shortcode === shortcode && typeof emoji.url === "string" && emoji.url.startsWith("https://")) return { content, emoji: { shortcode, url: emoji.url, ...(typeof emoji.set === "string" && parseSetAddress(emoji.set) ? { set: emoji.set } : {}) } };
    return DEFAULTS.oneTap;
  }
  return { content };
}

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Record<keyof Saved, unknown>>;
    const flag = (key: keyof Saved) => (typeof saved[key] === "boolean" ? (saved[key] as boolean) : (DEFAULTS[key] as boolean));
    return {
      theme: THEMES.some((theme) => theme.id === saved.theme) || (typeof saved.theme === "string" && saved.theme.startsWith("custom:")) ? (saved.theme as string) : DEFAULTS.theme,
      mode: saved.mode === "light" || saved.mode === "dark" ? saved.mode : "system",
      avatarPictures: flag("avatarPictures"),
      clientTag: flag("clientTag"),
      relayAuth: flag("relayAuth"),
      columns: flag("columns"),
      timeDisplay: saved.timeDisplay === "absolute" ? "absolute" : "relative",
      textScale: TEXT_SCALES.includes(saved.textScale as TextScale) ? (saved.textScale as TextScale) : 1,
      compactPosts: flag("compactPosts"),
      ultraCompact: flag("ultraCompact"),
      showAvatars: flag("showAvatars"),
      showClientTags: flag("showClientTags"),
      showStatuses: flag("showStatuses"),
      showReactions: flag("showReactions"),
      showImages: flag("showImages"),
      showVideos: flag("showVideos"),
      revealSensitive: flag("revealSensitive"),
      autoEmbeds: flag("autoEmbeds"),
      profileInPager: flag("profileInPager"),
      hideMuted: flag("hideMuted"),
      readMarker: flag("readMarker"),
      topicTools: flag("topicTools"),
      peusaUnlocked: flag("peusaUnlocked"),
      peusaMode: flag("peusaMode"),
      peusaLevel: saved.peusaLevel === "weak" || saved.peusaLevel === "strong" || saved.peusaLevel === "custom" ? saved.peusaLevel : "medium",
      peusaCustom: readPeusaCustom(saved.peusaCustom),
      oneTap: readOneTap(saved.oneTap),
      monochrome: parseMonochrome(saved.monochrome) === null ? MONOCHROME_OFF : (saved.monochrome as string),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

class Settings {
  theme = $state(DEFAULTS.theme);
  mode = $state<Mode>(DEFAULTS.mode);
  /** アイコン画像を読み込む。オフなら全員オリジナルアバター。 */
  avatarPictures = $state(true);
  /** 投稿にクライアントタグ（["client", "ぺにょったー", …]）を付ける。 */
  clientTag = $state(true);
  /** 認証（NIP-42）を求めるリレーに答える。最初はオフ（利用者が選んだ方式、2026-10-21）。 */
  relayAuth = $state(false);
  /** 横長の画面では、画面を縦の列（カラム）に並べる。 */
  columns = $state(true);
  /** 投稿時刻を「◯分前」で出すか、日時で出すか。 */
  timeDisplay = $state<TimeDisplay>("relative");
  /** 文字の大きさ（小・標準・大・特大）。 */
  textScale = $state<TextScale>(1);
  /** 投稿の間隔を詰める。 */
  compactPosts = $state(true);
  /** 超コンパクトモード: 一覧の投稿を名前・時刻・本文（と返信先・引用カード）だけにし、操作は長押しのシートから（Android 版の ultraCompact）。 */
  ultraCompact = $state(false);
  showAvatars = $state(true);
  /** 投稿元のクライアント名を、時刻の左に出す。 */
  showClientTags = $state(true);
  /** ステータス（kind 30315）を名前の下に出す。 */
  showStatuses = $state(true);
  /** 投稿についたリアクションを、絵文字ごとの人数で投稿の下に並べる（Android 版の showReactions）。 */
  showReactions = $state(true);
  /** 投稿の画像を出す（オフなら、押すと出す）。 */
  showImages = $state(true);
  showVideos = $state(true);
  /** 注意書き付きの投稿を、たたまずに出す。 */
  revealSensitive = $state(false);
  /** 埋め込み（YouTube・X など）を押さなくても読み込む（Web 版だけ。最初はオフ）。 */
  autoEmbeds = $state(false);
  /** 自分のプロフィールを左右のスワイプに入れる（Android 版の profileInPager、最初はオフ）。 */
  profileInPager = $state(false);
  /**
   * ミュートした人・投稿を、引用カード・返信元・投稿の詳細の返信元でも完全に隠す（Android 版の hideMuted）。最初は
   * オフで、「ミュートしているユーザーの投稿」の札を置く。タイムライン・通知・検索・返信一覧ではどちらでも隠す。
   */
  hideMuted = $state(false);
  /** ホームの「ここまで読みました」の線と「前回の続きから」（Android 版の readMarker）。 */
  readMarker = $state(true);
  /** 話題を追う道具（いまの話題・直前の流れ・たぶんこの流れ。Android 版の topicTools）。 */
  topicTools = $state(true);
  /** スーパーぺぇうさモード（「このアプリについて」のアイコンを 5 回押すと見つかる。Android 版と同じ）。 */
  peusaUnlocked = $state(false);
  peusaMode = $state(false);
  /** スーパーぺぇうさモードの強さ（弱：アイコンはそのまま、中：みんなのアイコン、強：アプリのアイコンも。Android 版の peusaLevel）。 */
  peusaLevel = $state<PeusaLevel>("medium");
  /** かすたむで選んだ部品（Android 版の peusaCustom。まだ選んでいなければ中と同じ）。 */
  peusaCustom = $state<PeusaPart[]>(DEFAULTS.peusaCustom);
  /** いま出す部品（モードがオフなら空）。 */
  get peusaParts(): Set<PeusaPart> {
    return this.peusaMode ? peusaPartsOf(this.peusaLevel, this.peusaCustom) : new Set();
  }
  oneTap = $state<OneTap>(DEFAULTS.oneTap);
  /** 画面全体を 1 色で見せる（"off"・"gray"・"#RRGGBB"、Android 版の monochrome）。 */
  monochrome = $state<string>(DEFAULTS.monochrome);
  /** じぶんで作ったカラーテーマ（このブラウザに保存）。 */
  savedThemes = $state<SavedTheme[]>(readSavedThemes());
  private systemDark = $state(false);

  /** 今のテーマ（じぶんで作ったものは custom:<ID>。消えていたら「そら」）。 */
  get currentTheme(): Theme {
    if (this.theme.startsWith("custom:")) {
      const saved = this.savedThemes.find((t) => `custom:${t.id}` === this.theme);
      if (saved) return themeOf(saved);
    }
    return THEMES.find((theme) => theme.id === this.theme) ?? THEMES[1];
  }

  /** じぶんで作ったテーマを保存し直す。 */
  setSavedThemes(themes: SavedTheme[]) {
    this.savedThemes = themes;
    writeSavedThemes(themes);
  }

  constructor() {
    Object.assign(this, read());
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    this.systemDark = query.matches;
    query.addEventListener("change", (event) => (this.systemDark = event.matches));
  }

  get dark() {
    return this.mode === "dark" || (this.mode === "system" && this.systemDark);
  }

  private snapshot(): Saved {
    return {
      theme: this.theme,
      mode: this.mode,
      avatarPictures: this.avatarPictures,
      clientTag: this.clientTag,
      relayAuth: this.relayAuth,
      columns: this.columns,
      timeDisplay: this.timeDisplay,
      textScale: this.textScale,
      compactPosts: this.compactPosts,
      ultraCompact: this.ultraCompact,
      showAvatars: this.showAvatars,
      showClientTags: this.showClientTags,
      showStatuses: this.showStatuses,
      showReactions: this.showReactions,
      showImages: this.showImages,
      showVideos: this.showVideos,
      revealSensitive: this.revealSensitive,
      autoEmbeds: this.autoEmbeds,
      profileInPager: this.profileInPager,
      hideMuted: this.hideMuted,
      readMarker: this.readMarker,
      topicTools: this.topicTools,
      peusaUnlocked: this.peusaUnlocked,
      peusaMode: this.peusaMode,
      peusaLevel: this.peusaLevel,
      peusaCustom: this.peusaCustom,
      oneTap: this.oneTap,
      monochrome: this.monochrome,
    };
  }

  /** 変わるたびにテーマと文字の大きさを当て直して保存する。App から $effect で呼ぶ。 */
  apply() {
    const saved = this.snapshot();
    applyTheme(this.peusaParts.has("theme") ? PEUSA_THEME : this.currentTheme, this.dark);
    document.documentElement.style.fontSize = `${15 * this.textScale}px`;
    document.documentElement.classList.toggle("compact-posts", this.compactPosts);
    applyMonochromeFilter(parseMonochrome(this.monochrome));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // 保存できなくてもこの間は使える
    }
  }
}

export const settings = new Settings();
