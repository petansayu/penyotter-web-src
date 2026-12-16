import { isHex64, type Event } from "../nostr/events";
import { reactionDisplay } from "./emojis";
import { repostTarget } from "./reposts";
import { parent } from "./threads";

/**
 * 返信・リポスト・リアクションの数と、削除の依頼（Android 版の InteractionCounts・ReactionSync・NoteDeletion、
 * 技術資料 5.2・8.1）。
 */

export interface Counts {
  replies: number;
  reposts: number;
  reactions: number;
  /** 取得が完了したか。完了していなければ「≥N」と出す。 */
  complete: boolean;
  /** リアクションを絵文字ごとに、送った人の多い順（`tallyReactions`）。 */
  tallies: ReactionTally[];
}

/** 見せ方（隠しメッセージは除く）。 */
export type ReactionFace = { type: "like" } | { type: "image"; url: string; shortcode: string } | { type: "text"; text: string };

/**
 * 投稿についたリアクションの 1 種類（Android 版の ReactionTally）。見える文字（隠しメッセージを除き、空は「+」）と
 * カスタム絵文字の画像の組ごとに、送った人（authors）とリアクション（ids）。人で数える。
 */
export interface ReactionTally {
  key: string;
  face: ReactionFace;
  authors: string[];
  ids: string[];
  /** いちばん早いリアクションの時刻（同じ人数のときの並び）。 */
  first: number;
}

function faceOf(reaction: Event): ReactionFace {
  const shown = reactionDisplay(reaction);
  if (shown.type === "image") return { type: "image", url: shown.url, shortcode: shown.shortcode };
  if (shown.type === "text") return { type: "text", text: shown.text };
  return { type: "like" };
}

export function faceKey(face: ReactionFace): string {
  if (face.type === "image") return `:${face.shortcode}:\u0000${face.url}`;
  return face.type === "text" ? face.text : "+";
}

/** そのリアクションと同じものを送るときの content と絵文字。 */
export function faceContent(face: ReactionFace): { content: string; emoji?: { shortcode: string; url: string } } {
  if (face.type === "image") return { content: `:${face.shortcode}:`, emoji: { shortcode: face.shortcode, url: face.url } };
  return { content: face.type === "text" ? face.text : "+" };
}

/** 1 つの投稿への kind 7（取り消しは除いたもの）を、絵文字ごとに人数の多い順で。 */
export function tallyReactions(reactions: Iterable<Event>): ReactionTally[] {
  const byKey = new Map<string, ReactionTally>();
  const seen = new Set<string>();
  for (const event of [...reactions].sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))) {
    if (event.kind !== 7 || seen.has(event.id)) continue;
    seen.add(event.id);
    const face = faceOf(event);
    const key = faceKey(face);
    const tally = byKey.get(key) ?? { key, face, authors: [], ids: [], first: event.created_at };
    if (!tally.authors.includes(event.pubkey)) tally.authors.push(event.pubkey);
    tally.ids.push(event.id);
    byKey.set(key, tally);
  }
  return [...byKey.values()].sort((a, b) => b.authors.length - a.authors.length || a.first - b.first || (a.key < b.key ? -1 : 1));
}

/**
 * 自分のリアクションを、この画面が知っている今のもの（own、投稿ごとに 1 つ）に合わせる。送ったばかりのものは足し、
 * 取り消した・別の絵文字に替えたものは引く。
 */
export function withOwnReaction(tallies: ReactionTally[], me: string | null, own: Event | undefined): ReactionTally[] {
  if (!me) return tallies;
  const ownKey = own ? faceKey(faceOf(own)) : null;
  const result = tallies.map((tally) => {
    const has = tally.authors.includes(me);
    if (tally.key === ownKey && !has) return { ...tally, authors: [...tally.authors, me] };
    if (tally.key !== ownKey && has) return { ...tally, authors: tally.authors.filter((author) => author !== me) };
    return tally;
  }).filter((tally) => tally.authors.length > 0);
  if (own && ownKey && !result.some((tally) => tally.key === ownKey)) result.push({ key: ownKey, face: faceOf(own), authors: [me], ids: [own.id], first: Number.MAX_SAFE_INTEGER });
  return result;
}

/** kind 7 のリアクション先（最後の `e`）。 */
export function reactionTarget(event: Event): string | null {
  if (event.kind !== 7) return null;
  for (let i = event.tags.length - 1; i >= 0; i--) {
    const tag = event.tags[i];
    if (tag.length >= 2 && tag[0] === "e" && isHex64(tag[1])) return tag[1];
  }
  return null;
}

/** リアクション・リポスト（それ自体にもリアクション・リポストできる。NIP-25・NIP-18）。 */
export const INTERACTION_KINDS = [6, 7, 16];
export const isInteraction = (kind: number) => INTERACTION_KINDS.includes(kind);

/** リアクション・リポストの先（最後の `e`。Android 版の Interactions.target）。 */
export function interactionTarget(event: Event): string | null {
  if (!isInteraction(event.kind)) return null;
  for (let i = event.tags.length - 1; i >= 0; i--) {
    const tag = event.tags[i];
    if (tag.length >= 2 && tag[0] === "e" && isHex64(tag[1])) return tag[1];
  }
  return null;
}

/** targets へのリアクション・リポストを、先ごとに古い順で（作者本人が kind 5 で取り消したものは除く）。 */
export function interactionsByTarget(events: Iterable<Event>, targets: Set<string>, keys: Set<string>): Map<string, Event[]> {
  const result = new Map<string, Event[]>();
  for (const event of [...events].sort((a, b) => a.created_at - b.created_at)) {
    const target = interactionTarget(event);
    if (!target || !targets.has(target) || deletedBy(keys, event)) continue;
    result.set(target, [...(result.get(target) ?? []), event]);
  }
  return result;
}

/**
 * kind 5 で、その作者本人が削除を依頼したイベントの ID（`作者:ID` の組）。削除の依頼として扱うのは、
 * イベントの作者本人の kind 5 だけ（ほかの人の kind 5 は無視する）。
 */
export function deletionKeys(events: Iterable<Event>): Set<string> {
  const keys = new Set<string>();
  for (const event of events) {
    if (event.kind !== 5) continue;
    for (const tag of event.tags) if (tag.length >= 2 && tag[0] === "e" && isHex64(tag[1])) keys.add(`${event.pubkey}:${tag[1]}`);
  }
  return keys;
}

export const deletedBy = (keys: Set<string>, event: Event) => keys.has(`${event.pubkey}:${event.id}`);

/**
 * 数を数える。返信は NIP-10・NIP-22 の親がその投稿のものだけ、リポストは kind 6・16、リアクションは kind 7。
 * 本人が kind 5 で取り消したものは数えない。同じイベントは 1 つと数える。
 */
export function countInteractions(targets: Iterable<string>, events: Iterable<Event>, complete: boolean): Map<string, Counts> {
  const unique = new Map<string, Event>();
  for (const event of events) unique.set(event.id, event);
  const removed = deletionKeys(unique.values());
  const result = new Map<string, Counts>();
  const reactionsTo = new Map<string, Event[]>();
  for (const target of targets) {
    result.set(target, { replies: 0, reposts: 0, reactions: 0, complete, tallies: [] });
    reactionsTo.set(target, []);
  }
  for (const event of unique.values()) {
    if (deletedBy(removed, event)) continue;
    let counts: Counts | undefined;
    if (event.kind === 1 || event.kind === 1111) {
      const to = parent(event);
      if (to && (counts = result.get(to))) counts.replies++;
    } else if (event.kind === 6 || event.kind === 16) {
      if ((counts = result.get(repostTarget(event) ?? ""))) counts.reposts++;
    } else if (event.kind === 7) {
      if ((counts = result.get(reactionTarget(event) ?? ""))) {
        counts.reactions++;
        reactionsTo.get(reactionTarget(event)!)!.push(event);
      }
    }
  }
  for (const [target, reactions] of reactionsTo) result.get(target)!.tallies = tallyReactions(reactions);
  return result;
}

/** 数の短い書き方（Android 版の InteractionCounts.compact）。0 は空。 */
export function compact(value: number): string {
  if (value <= 0) return "";
  if (value < 1_000) return String(value);
  if (value < 10_000) return `${Math.floor(value / 1_000)}.${Math.floor(value / 100) % 10}K`;
  if (value < 1_000_000) return `${Math.floor(value / 1_000)}K`;
  if (value < 10_000_000) return `${Math.floor(value / 1_000_000)}.${Math.floor(value / 100_000) % 10}M`;
  return `${Math.floor(value / 1_000_000)}M`;
}

/**
 * 自分がした（ほかの端末でしたものも含む）リアクションとリポストを、投稿 ID ごとに新しいもの 1 つずつ拾う。
 * 本人が kind 5 で取り消したものは除き、その ID は removed に入れる（Android 版の ReactionSync.active）。
 */
export function ownActions(events: Iterable<Event>, me: string): { reactions: Map<string, Event>; reposts: Map<string, Event>; removed: Set<string> } {
  const unique = new Map<string, Event>();
  for (const event of events) if (event.pubkey === me) unique.set(event.id, event);
  const removed = new Set<string>();
  for (const key of deletionKeys(unique.values())) removed.add(key.slice(key.indexOf(":") + 1));
  const reactions = new Map<string, Event>();
  const reposts = new Map<string, Event>();
  for (const event of unique.values()) {
    if (removed.has(event.id)) continue;
    const target = event.kind === 7 ? reactionTarget(event) : event.kind === 6 || event.kind === 16 ? repostTarget(event) : null;
    if (!target) continue;
    const map = event.kind === 7 ? reactions : reposts;
    const current = map.get(target);
    if (!current || event.created_at > current.created_at) map.set(target, event);
  }
  return { reactions, reposts, removed };
}
