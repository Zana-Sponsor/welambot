import { type Attachment, type ChatMessage, GraphError, type Graph, type GraphInstagramAccount, type GraphPage, type GraphPost, type GraphTokenInfo, type MetaPlatform, type PrivateMessage, type QuickReply } from '../src/graph.ts'

/*
 * A fake Meta that records every call, for the Facebook and Instagram tests: a person with one page, an
 * Instagram business sharing one account, their posts and reels, and failures to queue for any call.
 */

export const PAGE_FB = '1001'
export const POST = `${PAGE_FB}_5001`
export const IG_ACCOUNT = '17841400000000001'
export const IG_MEDIA = '17900000000000001'
export const IG_REEL = '17900000000000002'
/** The app the tests run as (helpers.ts FACEBOOK_OFF). */
export const APP_ID = '1873196597026505'

export type Call = { name: string; args: unknown[] }

export class FakeGraph implements Graph {
  calls: Call[] = []
  person = { id: 'fbu_1', name: 'Shilan Ahmad' }
  pageList: GraphPage[] = [
    { id: PAGE_FB, name: 'Shilan Shop', username: 'shilanshop', link: 'https://www.facebook.com/shilanshop', accessToken: 'PAGE-TOKEN-1001', tasks: ['MODERATE', 'MESSAGING', 'CREATE_CONTENT'] },
  ]
  postList: GraphPost[] = [
    { id: POST, message: 'New dresses for winter', createdAt: '2026-11-27T09:00:00+0000', image: 'https://scontent.example/p.jpg', link: 'https://www.facebook.com/shilanshop/posts/5001', reel: false },
    { id: `${PAGE_FB}_5002`, message: 'A short reel', createdAt: '2026-11-26T09:00:00+0000', image: null, link: 'https://www.facebook.com/reel/5002', reel: true },
  ]
  /** Instagram: what the business's token is (this app's, working, with these permissions). */
  token: GraphTokenInfo = { appId: APP_ID, valid: true, scopes: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages', 'instagram_manage_engagement'] }
  accounts: GraphInstagramAccount[] = [{ id: IG_ACCOUNT, username: 'shilan.style', name: 'Shilan Style' }]
  media: GraphPost[] = [
    { id: IG_MEDIA, message: 'Winter coats', createdAt: '2026-11-27T10:00:00+0000', image: 'https://cdninstagram.example/m1.jpg', link: 'https://www.instagram.com/p/AAA/', reel: false },
    { id: IG_REEL, message: 'Try-on reel', createdAt: '2026-11-26T10:00:00+0000', image: 'https://cdninstagram.example/r1.jpg', link: 'https://www.instagram.com/reel/BBB/', reel: true },
  ]
  /** The commenter's id the private reply's answer names (null: Meta does not say). */
  recipientId: string | null = 'psid_77'
  /** The next call of that name fails with this error. */
  failures = new Map<string, GraphError[]>()

  private record(name: string, ...args: unknown[]) {
    this.calls.push({ name, args })
    const queue = this.failures.get(name)
    const failure = queue?.shift()
    if (failure) throw failure
  }
  named(name: string) {
    return this.calls.filter((entry) => entry.name === name)
  }
  fail(name: string, ...errors: GraphError[]) {
    this.failures.set(name, [...(this.failures.get(name) ?? []), ...errors])
  }

  async exchangeCode(code: string, redirectUri: string) {
    this.record('exchangeCode', code, redirectUri)
    return code.startsWith('IG-') ? 'BUSINESS-TOKEN' : 'SHORT-USER-TOKEN'
  }
  async longLived(token: string) {
    this.record('longLived', token)
    return 'LONG-USER-TOKEN'
  }
  async me(token: string) {
    this.record('me', token)
    return this.person
  }
  async pages(token: string) {
    this.record('pages', token)
    return this.pageList
  }
  async businesses(token: string) {
    this.record('businesses', token)
    return [{ id: 'biz_1', name: 'Shilan Trading' }]
  }
  /** What Facebook says about a comment (by default: written by psid_77, a private reply may go). */
  commentInfo = new Map<string, { fromId: string | null; canReplyPrivately: boolean | null }>()
  async comment(commentId: string, token: string) {
    this.record('comment', commentId, token)
    return this.commentInfo.get(commentId) ?? { fromId: 'psid_77', canReplyPrivately: true }
  }
  async subscribePage(pageId: string, token: string, fields: readonly string[]) {
    this.record('subscribePage', pageId, token, [...fields])
  }
  async subscribeApp(callbackUrl: string, verify: string, object: 'page' | 'instagram', fields: readonly string[]) {
    this.record('subscribeApp', callbackUrl, verify, object, [...fields])
  }
  async posts(pageId: string, token: string, limit: number) {
    this.record('posts', pageId, token, limit)
    return this.postList
  }
  /** Each post's or reel's video file (none: it has no video). */
  videos = new Map<string, string>([
    [`${PAGE_FB}_5002`, 'https://video.xx.fbcdn.net/v/5002.mp4'],
    [IG_REEL, 'https://scontent.cdninstagram.com/v/r1.mp4'],
  ])
  async video(postId: string, token: string, platform: MetaPlatform) {
    this.record('video', postId, token, platform)
    return this.videos.get(postId) ?? null
  }
  async reply(commentId: string, token: string, message: string) {
    this.record('reply', commentId, token, message)
    return `${commentId}_r`
  }
  async like(commentId: string, token: string) {
    this.record('like', commentId, token)
  }
  async privateReply(senderId: string, token: string, commentId: string, message: PrivateMessage) {
    this.record('privateReply', senderId, token, commentId, structuredClone(message))
    return { recipientId: this.recipientId }
  }
  async sendImages(platform: MetaPlatform, senderId: string, token: string, recipientId: string, urls: readonly string[]) {
    this.record('sendImages', platform, senderId, token, recipientId, [...urls])
  }
  async sendAttachment(platform: MetaPlatform, senderId: string, token: string, recipientId: string, attachment: Attachment, quickReplies?: readonly QuickReply[]) {
    this.record('sendAttachment', platform, senderId, token, recipientId, structuredClone(attachment), quickReplies ? structuredClone([...quickReplies]) : undefined)
  }
  async sendMessage(senderId: string, token: string, recipientId: string, message: ChatMessage, platform: MetaPlatform = 'facebook') {
    this.record('sendMessage', senderId, token, recipientId, structuredClone(message), platform)
  }
  async picture(personId: string) {
    this.record('picture', personId)
    return personId === 'silhouette' ? null : `https://scontent.example/${personId}.jpg`
  }

  // Instagram
  async tokenInfo(token: string) {
    this.record('tokenInfo', token)
    return this.token
  }
  async integrationUser(token: string) {
    this.record('integrationUser', token)
    return { id: 'sysu_1', businessId: 'biz_1' }
  }
  async instagramAccounts(token: string) {
    this.record('instagramAccounts', token)
    return this.accounts.map((account) => ({ ...account }))
  }
  async instagramPicture(accountId: string, token: string) {
    this.record('instagramPicture', accountId, token)
    return `https://cdninstagram.example/${accountId}.jpg`
  }
  async subscribeInstagram(accountId: string, token: string, fields: readonly string[]) {
    this.record('subscribeInstagram', accountId, token, [...fields])
  }
  async instagramMedia(accountId: string, token: string, limit: number) {
    this.record('instagramMedia', accountId, token, limit)
    return this.media
  }
  /** What Instagram says about a comment (by default: written by igsid_5). */
  instagramCommentInfo = new Map<string, { fromId: string | null; canReplyPrivately: boolean | null }>()
  async instagramComment(commentId: string, token: string) {
    this.record('instagramComment', commentId, token)
    return this.instagramCommentInfo.get(commentId) ?? { fromId: 'igsid_5', canReplyPrivately: null }
  }
  async instagramReply(commentId: string, token: string, message: string) {
    this.record('instagramReply', commentId, token, message)
    return `${commentId}9`
  }
  async instagramLike(accountId: string, token: string, commentId: string) {
    this.record('instagramLike', accountId, token, commentId)
  }
}

export { GraphError }
