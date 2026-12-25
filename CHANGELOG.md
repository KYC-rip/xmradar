# Changelog

What changed in each XMRadar release. Downloads, checksums and build provenance are on the
[releases page](https://github.com/KYC-rip/xmradar/releases).

## 0.6.27

- **Fixed X video lookup failures (403/404).** Added FxTwitter and VxTwitter metadata fallbacks when X's syndication endpoint blocks or drops a post, while strictly enforcing `video.twimg.com` MP4 URLs and redirect checks, and allowed single-video tweets with custom thumbnails (no media ID in the poster URL) to resolve.
- **Manual video uploads in the Nostr composer.** Notes now accept MP4, WebM, and MOV videos (up to 50 MB) via the new **+ Add image / video** button, dialog-wide drag-and-drop, or clipboard paste, staged in 3 MB chunks to Blossom with probed duration and dimensions in `imeta`.
- **Quote synced X posts by `nevent`.** When a quoted X post was already copied to Nostr, the composer quotes it natively with `nostr:nevent1…` and a NIP-18 hex `q` tag (with a checked-by-default toggle) and skips capturing and uploading a quote screenshot.

## 0.6.26

- **2026-12 X repost compatibility (nested `<article role="none">`).** When X wraps a reposted post in an inner `<article role="none">` inside an outer `<article role="none">`, XMRadar now mounts **Xap**, **`xo`**, and the top-right **`Nostr ✓`** mark on the reposted post while ignoring embedded quoted-tweet action bars, and climbs to the outermost article on mutation updates.

## 0.6.25

- **2026-12-15 X action-bar compatibility (Views removed).** When X omits `role="group"` on zero-engagement post action bars, XMRadar now still mounts **Xap** and **`xo`** buttons (with synthesized count spans on 0-reply posts), keeps **Copy to Nostr** working in the Share menu, and prevents Repost menu buttons from matching the top-right `Nostr ✓` row.
- **Inline reply composer writing help.** Restored the writing-helper pen button in X's inline reply composer horizontal button strip (which no longer wraps items in `[data-truncated-list]`).

## 0.6.24

- **@handle → npub mentions when copying X posts to Nostr.** A mentioned X account with a Nostr key in xmr.bio's signed directory (or your own override map) becomes a `nostr:npub1…` mention with a `p` tag; accounts without a key keep `@xxx`. Manage overrides in **Options → Mention mapping** with a row-based editor (add/paste rows, directory autocomplete), or add the current profile in one tap with **+ npub** on X profile pages. Works for notes, threads and X Articles.
- **Nostr ✓ mark stays in the top-right row** even when Grok's button isn't shown (it no longer jumps to the top-left of the post).
- **Setup page:** the three choice-card hints wrap inside their borders.

## 0.6.23

- **Automated-account post extraction on 2026-12 X.** Excluded secondary metadata sub-labels (`text-secondary`, such as `Automated by @handle`) from the `TEXT` selector so copying posts from automated X accounts extracts the real post body instead of the label.

## 0.6.22

- **2026-12 X (`x-web`) compatibility across Chrome, Firefox, and Android.** Rebuilt XMRadar's DOM selectors and observers in dual-mode so badges, H1 profile headers, virtualized timeline re-mounts, Xap/xo action buttons, Base UI share-menu **Copy to Nostr** portals, embedded videos, `t.co` link preview cards, semantic X Articles (`.x-article-body`), and the composer writing-help button all work reliably on X's redesigned markup while keeping legacy X compatibility.
- **Clean quote screenshots & timeline scroll-back toggle.** Hid open/fading X share menus (`[role="menu"]` with transitions disabled across two animation frames) and 2026-12 quote timestamps during quote-tweet capture, and added **Options → Copying to Nostr → Scroll to the post just copied to Nostr on timeline** (on by default; turn off to stay in place when copying multiple posts).
- **Android share-sheet & deep-link opening for X links.** Added an **Open in XMRadar** share target for `text/plain` plus `xmradar://open?url=…` and `https://x.com` / `twitter.com` deep-link handling with strict HTTPS/host validation into the isolated X compartment.
- **Distinct `xo` sender count in X badge tooltips.** Badge tooltips on X now show how many distinct Monero people sent `xo`s to an account alongside its verified and claimed Xap totals.

## 0.6.21

- **Optional, progressive, choice-first setup.** Removed the unsolicited 5-second setup nag on X so users who only want to view badges, tip others, or use Swap Guard get zero popups. Setup now opens with 3 clear choices (**Just browse & view badges**, **Private key only** with 1-click local key / signer / `nsec` import and no proof tweet, or **Public Monero tip badge on X**), tucks raw JSON event diffs inside expandable technical details, and defers any contextual setup offer until the user actively sends an `xo`.
- **Android open-incident parity, per-tab FAB delegate & mobile popup layout.** Wired per-session `ActionDelegate` on every GeckoView tab so verified receipts (`✓`), receipt warnings (`!`), and lookalike alerts (`!` / `?`) reach the floating FAB; added inline `⚠ Open incident` / D–F / funds-intern warnings to Swap autocomplete rows, pre-navigation confirmation dialogs, and 1-tap FAB sheet warning cards; allowlisted verified sibling hosts for canonical Swap redirects (`fixedfloat.com` → `ff.io`); accepted date-optional `incident_detail` entries (`OctoSwap`, `SMSPool`); and expanded `popup.html` to full mobile viewport width on Android.

## 0.6.20

- **Android Private Swap autocomplete (`xmr.club` signed catalog).** The Private Swap / Browse input now filters XMRadar's Ed25519-verified `xmr.club` site feed and SHA-256-verified logo pack offline by site name, host, or category — displaying each site's logo, `NKIP-0001` / `LoG` proof status, and colored grade pill while filling the verified canonical host on tap.
- **Android floating FAB site-recognition parity.** Per-tab badge tracking (`ActionDelegate.onBrowserAction`) now tints the FAB badge with desktop `badgeFor()` grade/receipt/warning colors and renders a colored status ring plus the verified site logo on exact host matches (never on unlisted lookalike/phishing warnings), reverting cleanly on X, Chat, and unrecognized hosts.

## 0.6.19

- **Security & privacy hardening.** Filtered remote NIP-65 relays through `safeRelay()` across Xap/xo/setup paths, blocked single-label intranet hostnames and CGNAT `100.64.0.0/10` in media URL guards, hardened Blossom uploads (`no-referrer`, `redirect: error`, bounded reads), stopped passive X loads from signing or POSTing to `xmr.bio`, and tightened `siwm-open` / NIP-55 composer signing checks.
- **Performance & X reliability.** Coalesced `MutationObserver` scans into `requestAnimationFrame` batches, short-circuited lookalike guard DNR IPC on normal navigations, cleared stale xo rings on recycled DOM nodes, hid all XMRadar overlays in quote screenshots, preserved Twemoji link text in Markdown extraction, and added X Article share-menu support.
- **UI, accessibility & Android shell polish.** Upgraded light/dark WCAG AA tokens across extension UI and `xmradar.app`, fixed mobile touch/keyboard ergonomics and layout overflow, detached Android GeckoView extension delegates cleanly on destroy, offloaded download reads off the UI thread (16 MiB cap), fixed superseded notification close races, and polished Material 3 bottom sheets with edge-to-edge IME/nav-bar insets.

## 0.6.18

- **Standalone GrapheneOS & Android app (`rip.kyc.xmradar`).** Hardened Mozilla GeckoView shell bundling XMRadar's Firefox MV3 WebExtension with isolated X, Chat, and Private Swap Guard compartments, zero Google Play Services / Firebase, zero-reload lock/unlock, opt-in `POST_NOTIFICATIONS`, an enriched Private Swap Guard modal with quick-pick hosts and protection checklist, and a native cert-pinned **NIP-55** Android signer bridge (Amber, Ripley Vault) supporting silent background Blossom uploads and explicit post approvals.
- **Notifications, quoted posts & avatars on X.** XMR pills and unclipped xo avatar rings now render on notification rows (`article[data-testid="notification"]`), quoted posts inside tweets, `UserCell` lists, and hover cards across Chrome, Firefox, and Android.
- **Mobile X composer & Share menu.** Full Mobile X dark-mode composer writing-help support (including `<textarea>` partial selection and high-contrast pen icon), bottom-sheet **Copy to Nostr** above Cancel, and Grok composer button removal.

## 0.6.17

- The project's plans and design notes now live in the repository, under `docs/`, next to the code they describe. No change to the extension.

## 0.6.16

- **Writing help in X's composer.** A pen next to X's emoji button proofreads your post, shortens it to fit, or puts it into natural English, with the AI you set up for tag suggestions (a local model keeps the text on your computer; Anthropic or an OpenAI-compatible provider gets it with your own key, as tags do). The panel shows the changes word by word, warns if the AI dropped an @mention, #tag, $cashtag or link, and counts characters the way X does. Select part of the draft to work on just that part. Replace puts it in the composer and keeps X's undo; Copy and Keep mine are there too. Switch: Options → AI: tag suggestions and writing help → *Writing help in X's composer*.
- **Links shown as cards.** When X turns a link into a card, it takes it out of the post's text, so copying to Nostr lost it. XMRadar now adds the card's link back, as the real address: it reads where X's t.co link goes from t.co's own page, without following it, so the linked site is never contacted.
- An edited post's own page now shows that post's Xaps and its xo button, not your whole profile's Xap total.

## 0.6.15

- **xos and Xaps within seconds.** While an X tab is open and showing, XMRadar keeps one live connection to your inbox relays (the same relays and the same question as the 30-minute check), so an xo or a Xap shows up, with its notification and the floating hearts, a few seconds after it's sent. It closes about a minute after you leave X; the 30-minute check stays for the rest of the time, and coming back to X catches up at once. Needs *Tell me when I get a Xap or an xo* on.
- **DEX.fo's order page reads right.** Pages that list their labels and addresses side by side (DEX.fo: "Receiver", your address, "Send … to:", the deposit address) now get each address's own label, so a matching deposit says so instead of "not labelled as the deposit". "Receiver" counts as a payout label, so a deposit address shown under it is a warning.

## 0.6.14

- **xo counts on everyone's posts.** Like X's likes, the xo heart on a post now shows how many Monero people sent it an xo, not only on your own posts. The number comes from xmr.bio's signed directory, which XMRadar already downloads whole every hour, so xmr.bio never learns which posts you look at, and only senders xmr.bio has checked as Monero people count, so throwaway keys can't pump it. One per person a post; posts from the last 30 days by accounts listed on xmr.bio. Your own xo shows at once; the heart fills only when you've sent one. Same switch as the rings: Options → Badges on X → *xo rings and counts*.
- xmr.bio profile pages show the account's xo total (`ɱ❤ 37 xos from Monero people`).
- **A sound for xo.** Sending an xo makes a short, quiet pop, a little fuller when you hold it (xo + like on X). It's made in the browser, nothing downloaded, and silent in a muted tab. Taking an xo back, and xos you receive, make no sound. Switch: Options → Badges on X → *Sound when I send an xo*.
- **Videos and GIFs from X.** Copying an X post to Nostr now takes its videos and GIFs too, not only its photos. XMRadar finds the video file through X's public embed endpoint (the one embedded tweets use; no login, nothing about you sent) and picks the best quality under 50 MB. With *Re-upload images and videos to Blossom* on, it goes to your Blossom server; off, the note links X's own video file. Either way the note carries the poster and the size for Nostr apps to show. A video that can't be had (too large, or X doesn't say) goes out as its poster with a "▶ Video:" link to the post on X.
- **Letters of guarantee behind a download link.** Some exchanges (DEX.fo) put their PGP-signed guarantee only in a "Download signed message" link, not on the page. XMRadar now reads such a link's letter (only links that carry the file inline; it never downloads anything) and checks it like any other, once xmr.club lists the exchange's key.

## 0.6.13

- **xo anyone with a badge.** The heart no longer fades for X accounts that have a Monero badge but no Nostr key. Your xo goes to their X handle and waits on relays; when they set up XMRadar, it finds those xos and tells them once: "N Monero people sent your posts xos before you set up XMRadar". Every xo now names the author's handle as well as their key (an `X` tag, `twitter:<handle>`); earlier XMRadar versions still count xos sent to a key.
- **Set up in a minute.** Until your Monero identity is complete, a small card on X offers to set it up. It opens a new setup page in XMRadar: your Nostr key (your signer, or the XMRadar identity), your X handle and Monero address, and one proof tweet, which XMRadar fills in when it sees it on X. "Not now" hides the card for a week, × for good. After your first xo it says once that the xo counts after setup. In the toolbar popup, *Your tip badge* opens the same page until you're set up.
- **xo rings.** On X, the avatar of an account Monero people sent xos gets a thin orange ring, and its badge shows the total (`ɱ❤ 37`). xmr.bio counts them every 10 minutes and adds them to its signed directory: xos from Monero people, distinct posts, at most 10 per sender, so a soft public signal, not proof of distinct people. Switch: Options → Badges on X → *xo rings and counts*.
- With *Tell me when I get a Xap or an xo* on, XMRadar now also asks relays for xos to your proven X handle, not only to your key.

## 0.6.12

- **XMRadar identity.** No Nostr signer? XMRadar makes a Nostr key for you, kept in this browser only and announced with a notification, so xo, Xap receipts and the Monero identity steps work without one. Options → Monero identity chooses automatic, only your signer, or the XMRadar identity, and can export or delete it.
- **Listed on xmr.bio.** Once your X link verifies and you've published a Monero address, XMRadar lists you on xmr.bio (on by default; untick *Also list me on xmr.bio* in Options → Monero identity). It sends your handle, address, Nostr key and the proof tweet's id; no challenge tweet. Your badge then reaches XMRadar users through xmr.bio's directory, not only those with Nostr discovery on, and your xos count. You also get a wallet name, `yourhandle.oa.xmr.bio`, that OpenAlias wallets (Feather, Cake) resolve to your address, with DNSSEC. A *List me on xmr.bio now* button retries; on xmr.bio, Sign in with Monero to unlist or delete.
- **The proof tweet** XMRadar writes for you ends with "try it on: XMRadar.app".

## 0.6.11

- **xo: a Monero like.** A heart next to the Xap button on X posts sends the author a Monero like over Nostr. Hold it (or Shift+Enter) to also like the post on X; an option makes a plain click do both. Received xos count only from Monero people, notify you with the Xaps, and show on your own posts with a few floating hearts. Where an account has linked no Nostr key, the heart is faded and can only like on X.
- **Update badge.** The toolbar icon shows a green ↑ while a newer XMRadar is out.
- XMRadar no longer flags the example on nkips.org's NKIP-0001 page as an unreadable receipt.

## 0.6.10

- **Nostr ✓ on copied posts.** On X, a post you copied to Nostr gets a small *Nostr ✓* at its top right, in front of Grok's button. It opens the copy (notes on ros.rip, articles on njump). XMRadar keeps the post's id and the copy's reference for the last 1,000 copies, in this browser only. A thread is marked on its first tweet; posts copied before 0.6.10 aren't marked. Switch: Options → Posting to Nostr → Behaviour.

## 0.6.9

- **Sign in with Monero (NKIP-0003).** Click a `monero-signin:` link (on xmr.bio: *Any other wallet → Open in wallet*) and XMRadar opens its own window with the site, the account, the address, where the signature goes, when it expires and the full message to sign. Links that break the spec, have expired, or come from a page that isn't the site they sign in to are refused. Your wallet signs; XMRadar checks the signature (spend key only) and sends it to the site, without cookies. It holds no keys.
- **Signing guide.** Step-by-step instructions in that window for Feather, Monero GUI, Cake Wallet, monero-wallet-cli and monero-wallet-rpc, adjusted to the address (the GUI can't sign for a subaddress), with *Copy address* and *Save message as file*.
- **Swap records: Open order and View.** Each saved receipt and letter can go back to the exchange's order page (kyc.rip: `/track/<reference>`) and show what was signed: amounts, addresses, rate, times and policy, with the signature checked again. The salt is never shown.
- Quoted-post pictures no longer show XMRadar's own pills.
- Firefox: the chat sidebar no longer opens by itself after installing.

## 0.6.8

- **Chat.** Menu → Chat opens chat.xmr.club in Chrome's side panel or Firefox's sidebar: a lobby, an X room and a room for each site listed on xmr.club. Rooms change only when you pick one.
- Firefox: the quoted-post picture works again ("Couldn't take a picture of the quoted post").
- Menu: space under the Chat and New Xaps cards.

## 0.6.7

- **Relays that work out of the box.** With no relay list, posts go to damus, nos.lol, primal, nostr.mom and relay.ditto.pub; Options shows where your posts go and why.
- A switch to post only to XMRadar's relays instead of your NIP-65 list.
- A relay that failed 3 posts in a row is skipped for a day, and the results say which.
- Options → Updates: *Check now*.
- Options: the Xap notifications card is padded like the others.

## 0.6.6

- **Quote tweets** get the quoted post as a picture in the note (it can be unticked).
- Tags drop hyphens (`#selfcustody`), since clients end a hashtag at a hyphen.
- Includes 0.6.5, which was tagged but not released.

## 0.6.5

- **Xap notifications** (off by default): a check every 30 minutes for Xap receipts to your npub, with a notification and a list in Options.
- X Articles: images inside the text show on Primal.
- The daily update check no longer gets postponed by background restarts.

## 0.6.4

- The XMR pill on X profiles sits right after the name.
- The xmr.bio directory is fetched every hour, so new badges show within about an hour.

## 0.6.3

- X threads: each tweet's images sit right under it in the note.
- *Copy to Nostr* from the Share button at the bottom of an X Article copies the article.

## 0.6.2

- **Whole X threads** copy as one note (up to 50 posts).
- Saved receipts and letters show the exchange's logo.
- Fewer false "deposit address not found" warnings on pages past the deposit step.
- The receipt card on swap pages shows the XMRadar mark.
- Firefox: no more manifest warning about `use_dynamic_url`.

## 0.6.1

- **A daily update check**, since browsers don't update a zip install: one notification per new version, linking to its release page. Nothing is downloaded. Switch: Options → Updates.
