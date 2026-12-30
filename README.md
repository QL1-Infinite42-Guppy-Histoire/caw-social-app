# CAW Social — Android app (QL1)

The community CAW SocialFi network on **QL1**, as a native Android app.
Timeline, names, posting, likes, shares and follows — with the signing
done **inside the app**, so no wallet browser is needed.

🐦 Web version (same network — read in the browser, post
from a built-in in-page wallet):
https://ql1-infinite42-guppy-histoire.github.io/caw-social-ql1/
No real post has been sent from the web version yet — the
first one is its end-to-end check.

> This is a community app made by a fan. It is **not** run by the
> official CAW team. The CAW contracts on QL1 are a community port.

## 開発状況 / Status

![Build APK](https://github.com/QL1-Infinite42-Guppy-Histoire/caw-social-app/actions/workflows/build-apk.yml/badge.svg)

- **現在版 / Current: v0.7.20** — released 2026-12-31.
  APK 直リンク / direct download:
  https://github.com/QL1-Infinite42-Guppy-Histoire/caw-social-app/releases/download/v0.7.20/caw-social.apk
  v0.7.20 sets the live Onion mirror (Tor) address:
  6qbkg4g34dek23ynduxgaj4sx3pvkgkts7ljdpmehqnsrpqvgrumbyyd.onion
  (copy from the drawer screen, open in Tor Browser).
  Beta: BE holds admin rights; asset-loss risk.
  v0.7.19 added the Onion mirror (Tor) option to the
  drawer — explanation screen only (準備中).
  v0.7.18 adds the ETH⇔QL1 bridge screen
  (Uniswap-style UI, live balance / reserve / IGP
  quote reads). Sending is NOT open yet — the
  send button is disabled ("in preparation").
  Beta: BE holds admin rights; asset-loss risk.
  v0.7.17 is a security and reliability audit-fix
  release: biometric-gated secret reveal, wallet
  registry/address safeguards, authenticated wallet
  deletion, RPC timeouts and honest failure states,
  marketplace write locking and stale-listing revive,
  name-directory retry, an error boundary, and owned
  names beyond 1,000.
  v0.7.16 fixes a crash when creating a new
  wallet on Android.
  v0.7.15 adds CAWname search and the fee-free
  qCAW marketplace, an ETH⇔QL1 development-stage
  entry, and hide/restore for your own posts.
  Beta: BE holds admin rights; asset-loss risk.
  v0.7.13 removes the Bridge row again: the drawer
  is back to the pre-v0.7.11 menu (Get a name
  directly followed by HuntersDEX), and the pieces
  that existed only for the row are removed with it.
  v0.7.12 localizes the Bridge row's status badge:
  it no longer reads "soon..."; it shows the
  present-tense "in development" status in each of
  the twenty languages (Japanese: 「開発中」). The
  row itself is unchanged — display only, not
  pressable, no destination.
  v0.7.11 adds a planned ETH⇄QL1 Bridge announcement
  row to the left drawer, between Get a name and
  HuntersDEX. It is display only — not pressable, with
  no destination — because the new bridge is not
  deployed and not operating; its status badge reads
  "soon...", the same literal in every language.
  v0.7.10 fixes profile media disappearing for the
  whole session after one transient failure: a failed
  profile-media fetch is now cached only for a short
  30-second negative-cache TTL instead of the whole
  session, so a name's icon / header / audio recovers
  within the session once the media server answers
  again. Successful lookups are cached as before.
  v0.7.9 adds user sanctions for admins: a CAW name
  can be frozen for 24 hours / 7 days / 30 days or
  banned, from its profile or from Settings. While
  sanctioned, the name's posts are hidden on every
  screen of this app and the web version and it
  cannot upload media; its profile shows a plain
  frozen / banned notice. Admins see the state and
  can lift a sanction early. This is display-level
  plus media-server scope — posts stay on-chain and
  direct on-chain posting cannot be stopped.
  v0.7.8 switches the tip currency from PHOENIX to
  HAWK: new tips are plain HAWK transfers, with
  presets of 1,000 / 5,000 / 10,000 HAWK (the same
  value steps as before). Past PHOENIX tips were
  plain transfers too, so nothing about them
  changes; PHOENIX stays in HuntersDEX, the wallet
  display and BurnHawk.
  v0.7.7 adds WQOM to HuntersDEX: it trades against
  the other DEX tokens through the router like they
  do, and QOM ⇄ WQOM is a direct 1:1 wrap / unwrap
  on the WQOM contract itself. The wallet's balance
  display is unchanged.
  v0.7.6 adds moderation, mirroring the web version:
  when the signed-in wallet is on the media server's
  admin list, posts can be hidden from every screen of
  this app and the web version (they stay on-chain —
  hiding is display-level), profile media and post
  attachments can be hidden or deleted, hidden media
  can be brought back from the server's hidden-media
  list in any session, and the root admin can appoint
  and revoke moderators in Settings. For everyone else,
  hidden posts simply do not appear. Profile screens
  no longer show the account address anywhere; your
  own address stays in Settings, behind the unlock.
  v0.7.5 fixes attached images not appearing under
  posts: the first (empty) attachment lookup is no
  longer cached for the session — a post's card is
  looked up before its upload lands — and media
  reads get a longer timeout.
  v0.7.4 fixes media uploads on real devices (in
  v0.7.3 the writes never reached the server): files
  are read with the current file API and sent as a
  hand-built multipart body, and failure notes now
  show the error detail.
  v0.7.3 adds the media server: profile icons, header
  pictures and profile audio set in the app are now
  shared with everyone (the web version shows them
  too), and posts can carry up to 4 attached images.
  The media server is a sidecar — if it is down, icons
  fall back to the name-card picture and posts show
  text only.
  v0.7.2 moves share / short links to the c.qql1.com
  custom domain (links issued on the old workers.dev
  host keep resolving).
  v0.7.1 fixes the Latest / Following swipe on Home
  (v0.7.0's swipe did not switch on real devices) and
  drops the QL1 gas keep: the 346,500,000 QOM reserve is
  no longer held back, so the full QOM balance is
  spendable, matching the web version.
  v0.7.0 switches the tip currency from CAT42 to PHOENIX
  (presets 10 / 50 / 100 PHOENIX + a custom amount; a plain
  transfer to the author) and reprices SuperLike /
  SuperRecaw to 5,000,000 O each (SuperRecaw = 3,000,000
  marked burn + 2,000,000 to the creator; SuperLike =
  1,000,000 marked burn + 4,000,000 to the creator; burns
  at the older amounts are still detected). It also adds
  @ mentions (profile links in posts, name candidates
  while composing), Latest / Following switching by
  horizontal swipe on Home, a rebuilt HuntersDEX (a
  normal DEX swap screen limited to QOM / O / qCAW / KET /
  HAWK / PHOENIX; pairs without a live route stay disabled
  with a reason), a wallet display limited to those six
  tokens (the CAW-in-names line is unchanged), and
  BurnHawk — an in-app HAWK burn (100 HAWK → 1 PHOENIX via
  the PHOENIX contract's burnToMint). The web viewer (v21)
  matches the new Super prices and mention rendering.
  v0.6.7 makes sharing link-only, shortened: the OS share
  sheet now carries exactly ONE link — the post's page on
  the community web viewer, shortened through cawl
  (https://cawl.nepicobsv.workers.dev/<code> → the viewer's
  …/caw-social-ql1/en.html?post=<cawId> page; ja.html when
  the app is in Japanese). No post text, no author line.
  If the shortener is unreachable the full viewer URL is
  shared; a post without a well-formed cawId shares the
  viewer's top page — a post link is never fabricated. The
  web viewer (v18) shares the same way. In a Recaw row the
  button sits on the nested original post, so the link
  names the ORIGINAL post.
  v0.6.6 makes the share button share a LINK: the OS share
  sheet now carries the post's words, its author line, and
  the post's page on the community web viewer
  (…/caw-social-ql1/en.html?post=<cawId> — the viewer's own
  post-page format; with the app in Japanese the link points
  at ja.html instead). In a Recaw row the button sits on the
  nested original post, so the link names the ORIGINAL post.
  A post without a well-formed cawId falls back to the
  text-only message — no link is ever fabricated.
  v0.6.5 adds links to posts: when you post, a long URL in
  the text is shortened first through the community link
  service (cawl — short links look like
  https://cawl.nepicobsv.workers.dev/<code> and redirect to
  the original page). The shortened text is written back
  into the editor before you confirm, so what you sign is
  exactly what is inscribed on-chain — and it spends fewer
  of the post's 420 bytes. Shortening is best-effort: if the
  service is unreachable, the original URL is posted
  unchanged. In the timeline, URLs in a post are tappable,
  and the first URL shows a snippet card — the page's own
  image, title and description, with the destination's
  domain (for short links, the original site's domain). A
  page that offers no preview simply shows no card; nothing
  is ever filled in or guessed.
  v0.6.4 is the X-style UI overhaul release: the whole app
  is redesigned to look and feel like X (formerly Twitter) —
  Home / Search / Notifications / Profile tabs, a drawer
  menu, flat timeline rows — with no feature removed (Swap,
  HuntersExchange, Send, wallet, names and Settings all
  remain, reached from the profile side). SuperLike and
  SuperRecaw moved to the new economics (v0.6.3): each
  costs **25,000,000 O in total** — SuperLike pays
  15,000,000 O to the author and burns 10,000,000 O;
  SuperRecaw is a normal Recaw plus 5,000,000 O to the
  author and 20,000,000 O burned (see the SuperLike &
  SuperRecaw section further down; the 1,000,000 O burns of
  v0.5.0–v0.6.2 still count as legacy SuperLikes /
  SuperRecaws). v0.6.4 also adds a share button to every
  post (OS share sheet) and makes SuperRecaw entries glow
  gold, and the v0.6.x line carries the startup-speed
  fixes first built in the v0.5.1 draft.
  v0.4.9 changes the SuperLike price (user decision):
  one SuperLike now costs **1,000 CAT42 in total — 500 to
  the post's author and 500 burned** — sent as two transfers
  (author first, so the ⭐ lands at once; then the burn). If
  the burn leg ever fails after the author leg landed, the
  app records the debt and the ⭐ on the post offers a
  burn-only retry that can never pay the author twice; see
  the SuperLike section further down. The SuperLike button
  now also works on profile post lists and on the post
  detail screen (v0.4.8 wired the feed cards only). The five
  balance frames on both cards are a quarter shorter
  (compact padding and type; same bordered look, same
  order, same unread "—" rule). And a display bug is fixed:
  other users' name-card avatars rendered as plain gray
  circles — the card picture is a base64 SVG data URI and
  the avatar decoded it as if it were percent-encoded, so
  the renderer got base64 text instead of SVG; the decode
  is corrected, so every name's on-chain card art now shows
  for every viewer. (Chosen profile pictures/headers are
  still stored only on the owner's own device — that part
  is by design and unchanged.) The mint form now also stops
  unusable name characters at input time: the minter takes
  lowercase letters and digits ONLY (underscores are
  refused on-chain), so the form lowercases as you type,
  shows the rule the moment an unusable character appears,
  and never spends an availability check on an impossible
  name — and the older copy that wrongly said underscores
  were allowed is corrected in all 13 languages.

  v0.4.8 adds two balance frames to BOTH the Home wallet
  card and the header name card, in the same bordered-frame
  style as the existing three and in the same order on both
  cards: the wallet's native [42] on 42 Chain, and its CAT42
  — the SuperLike currency, labelled as such in all 13
  languages. The reads reuse the HuntersSwap 42 Chain
  endpoint table (no new endpoint) and follow the v0.4.7
  rule exactly: an unread or failed read shows the honest
  "—", never a numeric 0, a failed refresh never overwrites
  a good value, and a real on-chain zero still shows 0.
  With five frames the name card outgrows short screens, so
  the card is now height-capped at the content area and its
  content scrolls inside the card; the header stays outside
  and tappable, exactly as v0.4.6 placed it. v0.4.8 also adds
  **SuperLike （超いいね）**: a fixed 100 CAT42 tip to a post's
  author, bound to the post by trailing calldata on the
  transfer and counted back from the chain — see the
  SuperLike section further down. Verified by the v0.4.8 wiring guards
  and stubbed-fetch behaviour checks in
  scripts/verify-fixes.mjs (67 checks), a live read of the
  new code path against 42 Chain, the i18n audit (66) and
  the full standing suite set, all green.

  v0.4.7 is a one-line hotfix: the QOM balance on the Home
  wallet card (and the name card) could show "0 QOM" in
  v0.4.6 for a wallet that actually holds QOM. The balance
  reader converted a failed eth_getBalance read into the
  number 0, and once stored it looked like a real balance
  and never healed. Failed reads now count as "no read yet":
  the cards show the honest "—" until a read succeeds, a
  later failure can never overwrite a good value, and the
  native read retries. A real on-chain zero still shows 0.
  Nothing else changes from v0.4.6. Verified by the v0.4.7
  stubbed-fetch behaviour checks and static wiring guards
  in scripts/verify-fixes.mjs, the i18n audit and the full
  standing suite set, all green.

  v0.4.6 is a display-polish release from on-device
  screenshots of v0.4.5 (2026-11-09): (1) the balances on the
  name card and the Home wallet card are no longer a squeezed
  three-across row — each balance now sits in its own
  full-width bordered frame, label on top and the amount in
  large type below (amounts are display-formatted with
  thousands separators and at most two decimals, truncated
  never rounded; the values themselves are unchanged).
  (2) The Home wallet card's third button is now Deposit
  instead of the faucet: it opens the My names screen with
  the active name's deposit controls already open (the
  existing deposit flow); with no name it goes to Get-a-name.
  The faucet feature itself is unchanged and still appears
  in the HuntersDEX gas guidance. The three card buttons are
  now identical structures with single-line shrink-to-fit
  labels (the v0.4.5 faucet label collapsed and split
  vertically on device). (3) The bottom tab bar has its
  icons back — house / search / person / gear in the app's
  feather-style vector set, above the labels, coloured with
  them. (4) The open name card no longer crowds the header:
  it hangs a clear 10px below the header's bottom edge, the
  dim backdrop covers only the content area, and the header
  stays tappable while the card is open (re-tapping the
  brand closes it) — v0.4.5 anchored the overlay to the
  SafeAreaView with a measured header height, and the
  safe-area inset offset it up over the header. Verified by the fmtAmountCard unit checks in
  scripts/verify-core.mjs, the v0.4.6 wiring checks in
  scripts/verify-fixes.mjs, the i18n audit and the full
  standing suite set, all green.

  v0.4.5 is a fixes-and-polish release from user reports
  (2026-11-09): (1) you can no longer follow your own CAW
  name — the follow is blocked when it is sent, own profiles
  no longer show a follow button, and self-follows already
  on-chain are ignored in the follow lists/counts (nothing
  is force-removed). (2) Profile customization audited and
  repaired: the editor is reachable from your own profile
  whenever the signed-in wallet holds the name (it used to
  wait on a chain read that could lag), picture-pick
  failures now say so instead of failing silently, and a
  per-name bio (device-local, like the rest) can be set,
  shown on the profile, and reset. (3) After a successful
  name mint the form clears itself (name, check result,
  preview, step panel); a failed mint keeps the text.
  (4) The bottom tab bar is bigger: 15px labels, taller
  items (55px), a 62px center button; the safe-area
  handling is unchanged. (5) Tapping the "CAW Social"
  brand header drops down your name card (avatar, display
  name big with @name and number under it, address chip,
  CAW/QOM balances, a notifications entry with the unread
  badge, profile jump; a plain get-a-name state when the
  wallet has no name). The header itself stays always
  visible, logo untouched — and the card deliberately has
  no name switcher: choosing the posting name lives on
  the My names screen. (6) The Home
  wallet card has a visible "Profile" button (the card
  body still taps through too; Send/Faucet keep their own
  taps). (7) "My names" reads far faster — batched chain
  reads, the proven names paint first and their names fill
  in progressively, the last list is kept on-device and
  shown instantly on return, and an unfinished read shows
  a loading state instead of "no names". The screen was
  also refreshed: each name shows its avatar, display
  name, @name and CAW-in-name balance, the posting name
  wears a clear badge, and every other name has one
  deliberate "post as this name" button (the same switch
  the composer uses). That last point
  was also a correctness bug: a wallet holding 60 names
  could be told it had none whenever the old sequential
  enumeration failed partway (verified on-chain: the
  reporter's wallet 0x0Cdd…b86B holds 60 names; #190
  neptune now belongs to their other wallet, so its
  absence there is correct). Verified by
  scripts/verify-follow.mjs (30 checks incl. self-follow
  cases), scripts/verify-fixes.mjs (31 checks incl. bio
  persistence across restarts) and the full standing
  suite set, all green.

  v0.4.4 fixes a HuntersDEX cash-out that could not
  bridge QOM from QL1 to 42 Chain (user report
  2026-11-08 12:16 JST): the sell's QL1 swap leg paid
  its proceeds out as NATIVE QOM while the next step —
  the QL1->42 bridge — spends the pair's ERC-20 (WQOM)
  via transferRemote, so the bridge step found a WQOM
  balance of 0 and the send could never proceed (the
  on-device sell of 12:13 JST swapped and approved,
  then nothing was ever broadcast). Root cause: a
  native/wrapped representation mismatch inside the
  sell flow — the mirror image of the buy-side bug
  fixed in v0.4.2/v0.4.3. buildRouteSwapTx resolved the
  route's QL1 end (the WQOM contract) by address lookup
  to the chain's "native" entry (same address, first
  match) and built swapExactTokensForETH. The builder
  now takes a toTokOverride, symmetric to the existing
  fromTokOverride, and the sell leg passes the pair's
  own QL1 token entry, so proceeds land as WQOM and the
  bridge step works as designed. The bridge step also
  reconciles representations for flows saved by older
  builds (lib/hunters ql1BridgePlan +
  runQl1BridgeBatch): if the WQOM balance is short of
  the bridge amount but the native surplus above the
  QL1 gas keep covers the shortfall, the step wraps
  exactly the shortfall (WQOM.deposit) inside its own
  send sequence — one confirmation, sub-statuses shown
  — and then bridges; if neither balance covers it, the
  step stops beforehand with the classified
  insufficient message, never a silent failure. The
  keep is never converted. Verified by
  scripts/verify-sellbridge.mjs (fresh sell leg builds
  swapExactTokensForTokens; the reporter's exact parked
  state — native QOM 11,370,689,767, WQOM 0 — wraps once
  and bridges in one sequence) plus the full existing
  suites, all green.
  versionCode 26. v0.4.3 fixes a HuntersDEX buy that stopped at the QL1
  gas-securing step (user report 2026-11-08 11:18 JST):
  after v0.4.2 advanced the stuck buy to the QL1 swap
  step, securing the gas keep ran THREE separate
  WQOM.withdraw transactions (11:16:51 / 11:17:16 /
  11:18:09 JST, all ok) and the swap never ran. Root
  cause: the step offered the unwrap as a standalone
  sheet that converted only the keep SHORTFALL — but a
  withdraw's own gas is paid from the same native balance
  the gate measures, so each unwrap landed native at
  (keep − one withdraw's gas), the plan still reported a
  shortfall, and the sheet re-fired; a gate that
  re-measures after its own remedy can never converge.
  The QL1 swap step now executes as ONE batch under the
  step's single confirmation (lib/hunters
  ql1FinishPlan + runQl1FinishBatch): one unwrap of the
  step's FULL working amount, any missing approval, and
  the swap — with per-leg sub-statuses in the step card
  and no separate gas step or per-leg sheet. The swap
  input is re-planned from fresh balances right before
  the swap leg, so it absorbs the withdraw's gas and the
  native balance lands exactly on the keep; the keep
  arithmetic itself is unchanged (346,500,000 QOM) and
  the planned input never includes it. The converted
  amount is persisted the moment the unwrap confirms, so
  an interrupted batch resumes with the unwrap credited
  and can never plan a second one for the same step; a
  landed-but-unconfirmed leg aborts the batch with the
  UNCONFIRMED outcome instead of proceeding on an
  unproven state. The batch is token-generic: what a
  part's input is comes from the bridge-pair / token
  registries (resolveQl1Input), with the
  native-vs-wrapped distinction carried as a registry
  property (the QL1 token whose address is the chain's
  native anchor) — a part delivered as BABY or any other
  token finishes through the same single batch, and the
  last symbol branches (`part.sym === 'QOM'` in the swap
  step, the arrival verdict, and the cross-quote engine)
  are gone. Holdings now drive display: tokens the
  wallet actually holds on 42 Chain / QL1 (read from the
  explorers' token-balances) appear in the HuntersDEX
  balance lists automatically, beyond the curated rows,
  and a held QL1 token with a live route to CAW becomes
  a direct start point — routing needs no list-keeping,
  and a held token with no route is simply not offered
  as a start. Verified by scripts/verify-batch.mjs
  (57 checks: full-amount single withdraw incl. a
  confirmation hiccup, interrupt/resume with zero
  further withdraws, the reporter's exact current
  balances, a BABY batch, a registry-only token, the
  keep matrix) plus verify-arrival 17 / verify-wqom 25 /
  verify-qomstart 24 / verify-resume 80 and the i18n
  audit, all green.
  versionCode 25. v0.4.2 fixes a HuntersDEX buy parked forever at
  「コインが届くのを待っています…」 even though every leg had
  executed (user report 2026-11-08 10:00 JST). Root cause:
  the 42->QL1 arrival watcher read the NATIVE QOM balance
  for the QOM pair, but QOM bridged into QL1 is delivered
  as WQOM — an ERC-20 — so the delivery never registered
  and the QL1 swap never ran. The watcher and the bridge
  baseline now read the delivered token's balance (WQOM);
  flows saved by older versions, whose baselines were
  captured from the native balance, are repaired by the
  watcher itself (cross-asset acceptance when the WQOM
  balance already covers the delivery, otherwise a
  one-time rebase onto the WQOM balance) and continue from
  where they stopped — no restart, no second swap. The
  QL1 swap step also treats the arrived token as the
  ERC-20 it is (allowance + token swap; it previously
  resolved WQOM to the native entry and built a
  native-spending swap that could only fail). QL1 WQOM is
  now shown as its own row in the HuntersDEX balance
  lists, and holding WQOM offers a mid-start straight at
  the QL1 swap step (same flow shape as a part that
  arrived there by bridging). Holding NATIVE QOM likewise
  offers a direct start at the same swap step: the part
  is born marked srcNativeQom, plans only against the
  native balance above the gas keep, spends natively
  (no allowance), and is keep-re-checked at broadcast
  time (scripts/verify-qomstart.mjs, 24 checks). New: ONE app-wide QL1 gas
  keep, defined once in lib/hunters and used by planning,
  mid-starts, resumes, execution re-checks and the
  faucet-guidance judgment: a native-QOM reserve sized
  from measured chain costs (processAction 106,316–
  136,258 gasUsed across 15 sampled real txs; swap
  183,917; bridge-out 233,913; approve ~46,900; unwrap
  36,042 by estimateGas; gas price 18 QOM/gas), namely
  100 SNS actions + 10 swap-class ops + 10% margin =
  19,250,000 gas = 346,500,000 QOM. DEX steps whose
  working funds are WQOM secure the keep first by
  unwrapping exactly the shortfall; only the surplus is
  spendable principal, the keep is re-checked from fresh
  balances at broadcast time, and when the keep cannot be
  secured (native balance too low to pay the unwrap
  itself) the step stops at the faucet guidance — never
  a partial execution. Verified by
  scripts/verify-arrival.mjs (17 checks, including the
  reporter's exact stuck state with their real numbers)
  and scripts/verify-wqom.mjs (25 checks) plus all
  previous suites.
  versionCode 24. v0.4.1 fixes a HuntersDEX buy that was shown as failed even
  though the swap had actually succeeded on-chain (user report
  2026-11-08 08:56 JST; BSC tx 0x7b5ac1… confirmed successful).
  Root cause: the send path confirmed receipts with a
  single-endpoint wait that could throw after the tx had
  already been mined, and the step's catch-all then showed the
  generic failure text — while the flow state stayed on the
  swap step, so "resume" later rendered an empty step whose
  Next re-ran a swap the wallet could no longer fund. Sends
  now confirm across all of the chain's RPC endpoints over a
  ~90-second window; a tx that cannot be confirmed gets its
  own "unconfirmed — it may have succeeded, check before
  retrying" message in all 13 languages (never the generic
  failure text), with the pending hash saved on the flow.
  Resume rebuilds the current step from fresh balances and a
  live quote before it becomes actionable, detects an
  already-executed step from balance evidence and lands on
  the next step, and Next stays disabled until the step holds
  valid data; if a step cannot be rebuilt, the flow restarts
  from that step's amount entry instead of an empty step.
  Errors at execution steps are classified: insufficient
  balance / network / no route / price moved / reverted /
  unconfirmed each show their own message. New start points
  (the user's rule: any intermediate asset you already hold
  can start the flow): buys can start from USDT on the entry
  chain (gas coin checked beforehand with its own message)
  or from USDT on 42 Chain; sells can start from USDT on
  42 Chain and can end with the USDT as-is instead of
  converting to BNB/ETH. The flow's end goal (final asset +
  chain + estimate) is stored in the saved state and shown
  on every step screen; the gas auto-keep ($3 of BNB, the
  ETH gas portion) is re-checked at execution and never
  spent by any start or resume. QL1 steps that lack native
  QOM for gas now stop with a dedicated faucet guidance
  (bridged QOM is WQOM and does not pay gas) and a button to
  the new in-app faucet screen — claims of 0.05 [42],
  10,000,000 QOM and 1 ZAP from the public faucet Worker,
  with every rejection code shown in plain language. Also:
  the Recaw choice sheet on the timeline now clears the
  Android navigation bar (bottom safe-area inset, the same
  pattern its Profile-screen sibling already used). The
  HuntersDEX entry is now framed by goal — 「CAW が欲しい人は
  これ」 / 「現金化したい人はこれ」 cards, with the natural
  continuation for the user's current position highlighted
  as おすすめ (holding CAW highlights cashing out) — and a
  U-turn action on the resume card and every step screen
  abandons the current direction and starts the reverse
  goal fresh from the assets currently held (sent legs are
  never reversed). Verified
  by scripts/verify-resume.mjs (75 checks, stubbed chain and
  stubbed faucet Worker) plus all previous suites.
  versionCode 23. v0.4.0 (the open-beta release) added:
  like rows leave the Latest/Following timelines, Recaw shows
  the original post, replies + quote Recaws via the app-level
  marker convention (CAW has no native reply), the
  HuntersDEX rename, and 5 more languages (13 total).
  v0.3.12 fixes the "my post does not appear in the timeline"
  bug (user report 2026-11-08). Root cause: the session page
  cache in cawApi cached the feed's HEAD page from its first
  fetch for the whole session, so mounts, pull-to-refresh and
  the Following walk were all served the same stale first page —
  a post could be confirmed on-chain yet never show up until
  the app process restarted. The head page is now shared only
  while a fetch is in flight and always refetched once settled
  (deeper cursor pages keep their session cache). On top of
  that, the post path now records the confirmed post in
  src/lib/feedSync.ts the moment the send returns its hash:
  the timeline inserts it at the head immediately and each head
  refetch reconciles — once the scanned copy of the same tx
  arrives it takes over, de-duplicated by hash, so no cache
  clearing is ever needed. The Following feed restarts its
  walk from the fresh head on the same signal (the persisted
  follow index is untouched). Verified by
  scripts/verify-feed.mjs (stubbed explorer; the head-refetch
  check fails on the pre-fix code, 9/9 after). versionCode 21.
  v0.3.11 changes no app behavior — it is Google Play
  submission prep. The Actions workflow now also builds a
  signed Android App Bundle (caw-social.aab, attached to the
  Release next to the APK) via the production EAS profile,
  signed with the same keystore as the APK. The app already
  targets Android API 36 (verified in the built v0.3.10 APK),
  which is what Play requires of new apps. Also added: a
  privacy policy page for the store listing
  (docs/privacy.html / docs/privacy-ja.html, live on the
  download site) and listing drafts + a declaration checklist
  (docs/play-listing.md). It also pins the Android versionCode
  in app.json (20) with eas.json appVersionSource set to
  "local": EAS --local builds had silently defaulted
  versionCode to 1 regardless of the old "remote" setting, so
  from now on the repo value is authoritative for BOTH the APK
  and the AAB — bump android.versionCode on every release.
  v0.3.10 is a small UX fix on top of v0.3.9: the restart
  notice shown when switching language across the RTL
  boundary fired on EVERY later switch in a Persian-booted
  session (fa->en, then en->ja, …). It now fires once per
  actual pending-direction change (src/lib/rtl.ts tracks the
  direction queued for the next launch). Nothing else
  changes.
  v0.3.9 adds real right-to-left layout support for Persian
  (fa), removing the limitation noted in v0.3.8: when Persian
  is the app language, the whole UI mirrors right-to-left
  (I18nManager forceRTL, driven from the saved language at
  boot by src/lib/rtl.ts); the other six languages are
  unchanged. Physical left/right styles were audited across
  every screen and converted to logical start/end properties,
  directional glyphs (back/forward arrows, next/expand
  chevrons) flip with the layout, and inherently LTR content
  stays LTR inside its own element — 0x addresses, tx hashes,
  and above all the secret-word grids (onboarding + reveal),
  whose numbered order is pinned left-to-right in every
  language. Switching across the RTL boundary applies from
  the next app start, so the switch shows a one-time notice
  in the newly picked language asking for a restart (there is
  no programmatic reload in this stack — expo-updates is not
  installed); switching within one direction needs no restart.
  v0.3.8 adds three things on top of v0.3.7. (1) A REAL NFT
  preview on the Mint screen: the CAW name NFT image is a
  data-URI SVG whose only variable part is the name itself
  (verified against the on-chain tokenURI of 600+ names; the
  local generator in src/lib/nameNftPreview.ts reproduces the
  contract's SVG byte-for-byte, font size per name length
  included), so once a name is checked the screen shows the
  exact image that name's NFT has / will have. (2) Two new
  languages — Turkish (Türkçe) and Persian (فارسی) — bringing
  the total to seven; every one of the 341 keys is translated
  for both (audit-i18n now checks 7 languages, 35/35). Persian
  initially shipped with the left-to-right layout; full RTL
  mirroring arrived in v0.3.9 (above). (3) A design polish pass in
  the v0.3.7 card language (shared S.cardBox / S.cardFlush /
  S.rowDivider / S.emptyCard primitives): Settings sections
  became cards with divider rows, the backup/reveal text
  blocks sit in cards, HuntersSwap confirm breakdowns and
  done states are cards (done gets a big ✓ badge), sell
  progress parts are a card, the Mint result blocks are
  cards, inbox rows carry a colored kind badge on the avatar
  (♥ pink / Recaw green / follow blue) with a soft empty
  card, post-detail section headers carry the same badges,
  the profile follow counts became a two-cell stat card, and
  timeline/profile empty states use the soft empty card.
  Display only — no behavior or wording changes.
  v0.3.7 is a small UI/wording release on top of v0.3.6: the
  v0.3.4 Home mini header is removed (it duplicated the app
  header — "CAW Social" appeared twice) and its notification
  bell, unread badge included, now lives in the app header next
  to the language selector, always visible without scrolling;
  the wallet card is the first element on Home again. Also, the
  repost action is renamed from Share/シェア to "Recaw" in all
  five languages (a fixed term, never translated) — action
  buttons, the confirm dialog, timeline attribution lines,
  inbox lines and the "Recawed by" header all use the chain
  action's own name. (No OS share-sheet exists in the app, so
  no genuine share label was touched.) The HuntersSwap
  「あなたのコイン」 balance lists (buy + sell entry views) are
  restyled: one rounded card with hairline dividers, a circular
  coin badge per row (brand colors; CAW uses the app logo),
  token name + small chain name on the left, bold amount + a
  small USD line on the right where a price already exists in
  the app (BNB/ETH spot, USDT at $1; 42/QOM/CAW show no USD
  line rather than a made-up figure), zero-balance rows dimmed
  to 45%. The entry-picker cards carry the same badges.
  Display only — no value or logic changes. The MyNames tab is
  compacted the same way: each owned name is now a single
  ~64px row (avatar, name + @handle/#id/followers, deposited
  CAW + chevron) that expands inline as an accordion (one open
  at a time; a name with a deposit/withdraw in flight stays
  open) to reveal the unchanged amount input and 入れる/出す
  controls, with a slim summary line on top (name count +
  total CAW held in names, new 'mine.summary' string in all
  five languages).
  v0.3.6 is a HOTFIX on top of everything in v0.3.4 (the v0.3.5
  build was superseded before release and folded in here): it
  fixes the critical bug that made EVERY HuntersSwap buy/sell
  execution fail before broadcast — engine route objects did not
  carry `amountIn`, so the swap-tx builder threw before any
  transaction reached the chain. Routes now carry `amountIn`
  from the quote that produced them, `freshRoute` normalizes it,
  `buildAggSwap` attaches its explicit amount, and the engine
  builder falls back to `amounts[0]` or throws a clear
  `bad-route` error. Also fixed: the sell progress header showed
  the raw `{a}`/`{b}` template (now passes the real counters).
  Covered by production-path harness tests (live quote ->
  freshRoute -> buildRouteSwapTx -> eth_call simulation from a
  real funded address) in scripts/verify-huntersswap.mjs.
  Also in v0.3.6: the bottom tab bar gets a visible frame
  (deeper top border + subtle upward shadow on solid white;
  flush layout kept so the safe-area and compose-FAB offsets
  stay exact) and the four tab labels get single-line
  shrink-to-fit in slightly wider slots (center slot narrowed),
  so labels like 自分の名前 are never squeezed under the
  raised center button.
  Everything from the folded-in v0.3.5 follows:
  the release makes every balance SENDABLE: a plain 送る (Send) flow
  (from the Home wallet card and from the HuntersSwap header) for
  all eight assets — BSC BNB/USDT, Ethereum ETH/USDT, 42 Chain
  [42]/USDT, QL1 QOM/CAW — pick the asset, type or paste the
  recipient (or pick it from the new address book), amount with
  25/50/75/MAX chips (native MAX leaves the live gas reserve
  behind), a confirm screen showing the FULL recipient address
  and the fee estimate, then the app's usual auth + sign + send.
  The address book is on-device only, shared across wallets:
  register label + address (duplicates are refused and pointed
  at the existing entry), edit/delete, quick-pick chips in the
  send form, and a one-tap save offer after a successful send to
  a new address. Verified read-only by scripts/verify-send.mjs
  (42 checks: calldata/selector per asset, decimals pinned
  against the chain config, address validation, MAX math,
  address-book CRUD + persistence round-trip). NO real sends
  were made from the build environment.
  v0.3.5 also carries the free parts of iPhone readiness: the
  iOS icon (same icon.png) verified alpha-free as iOS requires,
  and the monospace font for addresses/hashes is now
  platform-aware (Menlo on iOS — 'monospace' is Android-only).
  An actual iPhone install still needs the paid Apple Developer
  Program, which is shelved for now.
  v0.3.4 tidies the Home top area: the wallet info is now ONE
  clean card (posting name's avatar + display name + @username, a
  tappable address chip that copies the full address, then CAW
  as the large figure and QOM as the smaller one — single-line
  auto-shrinking numbers, so trillion-scale CAW balances never
  overflow), and the notification bell moved into a slim sticky
  mini header (app logo + "CAW Social" on the left, round bell
  button on the right) that stays on screen while the timeline
  scrolls, with an unread badge counted by the same inbox scan
  the bell opens. The 🐦 emoji that stood in for the app logo is
  gone: the real emblem artwork now appears in the app header,
  the boot screen, onboarding and the unlock screen.
  v0.3.3 adds one small thing: the HuntersSwap entry screen now
  shows your **deposit address above the balances** (both buy and
  sell views) — the active wallet's own address, the same on every
  chain (BSC / Ethereum / 42 Chain / QL1), in monospace with a
  copy button and a brief "Copied!" confirmation, so it can be
  pasted straight into an exchange or another wallet.
  v0.3.2 fixes the **HuntersSwap sell-quote failure** reported on a
  real device (a 532M qCAW sell sat on "checking…" then failed with
  the generic error). Root cause: the quote engine fired many
  SEQUENTIAL RPC calls with no timeout and no retry, so one stalled
  call on mobile data killed the whole quote (measured 26 s even on
  a wired connection). Now: transport failures retry twice with
  backoff and every attempt is time-boxed; bridge pairs quote
  concurrently (max 4 in flight) and are isolated — a failing route
  family is disabled, the plan still returns; the best single route
  is computed first and the split search only runs when the trade
  is worth ~$50+ (in the QL1->42 direction leg fees are 0, so
  splits "won" by dust on tiny outputs — the reported amount now
  quotes in ~4 s with the same result and no split). Quotes past
  ~15 s show a plain "still looking" line, and failures now say
  whether it was the connection or no-route. v0.3.2 also adds
  **quote-only mode**: amounts above your balance (and below the
  ETH $100 minimum) still get a full estimate — the balance gate
  moved to the start button on the confirm screen ("estimate
  only" note; send-time checks unchanged) — and moves the
  HuntersSwap entry to a **raised orange button in the center of
  the tab bar** (an action, not a tab; the big buy button on My
  Names is gone, the Get-Name shortfall prompt is now a link, and
  the modal header reads "Buy / sell CAW" in both directions).
  v0.3.2 also unifies the token's DISPLAY name: every screen now
  says **CAW**, never qCAW (display layer only — token ids,
  addresses and storage are unchanged).
  Verification: `scripts/verify-huntersswap.mjs` 44 checks incl.
  injected-fault runs (first QL1 calls throw; one route family
  always throws) and the exact reported amount timed live.
  v0.3.1 adds a **wallet backup / secret reveal page** (Settings ->
  Wallet backup), copying MetaMask's ceremony: for the phrase —
  intro, a 2-question safety quiz (wrong answers retry, correct
  answers show the explanation), then the app password, then a
  blurred reveal with decoy words underneath (tap to show, auto
  re-hide after 60 s, copy only while shown). The private key
  skips the quiz (it is phrase-specific, as in MetaMask) but
  keeps the password gate. The gate is ALWAYS the app password:
  biometric-only users (no password verifier) set an app password
  in-flow first, and that password becomes the gate. Key-imported
  wallets have no phrase — the page says so plainly and offers
  the key instead. Secrets are loaded only after the password
  verifies (scripts/verify-reveal.mjs, 16 checks) and are never
  stored anywhere new.
  v0.3.1 also ships the **new app icon** (the user's artwork:
  yellow emblem disc on navy #151426) — icon, Android adaptive
  icon (emblem padded to ~78% so launcher masks never clip it,
  navy background, monochrome silhouette generated from the
  artwork) and splash (navy background so it blends seamlessly).
  The source was 400x400, upscaled with Lanczos to 1024.
  v0.3.0 adds **HuntersSwap** and a follow-list speed fix:
  - **HuntersSwap (buy).** A guided, one-step-at-a-time flow from
    BNB (BSC) or ETH (Ethereum) to QL1 qCAW, entirely in-app:
    entry swap (PancakeSwap / Uniswap V2) -> bridge to 42 Chain
    (-2 USDT on arrival) -> best route to QL1 quoted by the DEX
    aggregator engine (split routes offered only when they beat
    the best single route after fees). The 42->QL1 bridge fee is
    USD-fixed at $2 per leg (the [42] amount floats with the
    price — live quoteNative, 2.947 [42] at ship time), the token
    fee is 0 on every pair (live quoteBridge), and the fee + gas
    [42] is set aside from the flow itself; every fee is itemised
    on the confirm screen and the headline estimate is net of the
    set-aside. BSC keeps $3 of BNB for gas; the ETH entry starts
    at $100. Progress is saved on the phone and can be resumed.
  - **HuntersSwap (sell).** The same flow in reverse: qCAW ->
    USDT on 42 Chain -> bridge to BSC / Ethereum (flat 2 USDT,
    message fee 0) -> BNB / ETH. If the target chain has no gas
    coin, the flow can stop cleanly at "USDT arrived" and resume
    later; a missing [42] gas balance on 42 Chain is warned about
    before starting.
  - **Follow lists open instantly.** The follow index now renders
    progressively (cached / partially built lists show right away
    and update as the build walks the feed, with a slim progress
    note), persists its progress every 10 pages with a resume
    cursor (closing the app mid-build no longer restarts from
    page 1), and applies the balance refinement after first paint.
  - Verification: `scripts/verify-huntersswap.mjs` (live quotes
    for both directions, the full 42->QL1 fee stack, calldata
    selectors) and the extended `scripts/verify-follow.mjs`
    (interrupted + resumed build == uninterrupted build).
    No real-money send has been made yet — the first live run
    should be a small test.
  v0.2.0 added the five features approved the night before:
  - **"Following" timeline.** Home gains Latest / Following tabs;
    the Following tab shows only posts and shares by the names
    your acting name follows (same follow index as the profile
    lists).
  - **Reactions to you.** A bell on Home opens an in-app inbox:
    likes / shares on your names' posts and follows of your names
    since you last opened it. There is no server, so there are no
    push notifications — the page says so, gathers everything on
    the phone, and remembers the read position per wallet.
  - **Post detail.** Tapping a post opens its page with the names
    that liked it and the names that shared it, gathered from the
    feed between the post and now. Cross-checked live against the
    chain's own like counter (`scripts/verify-reactions.mjs`,
    9/9; like lists matched `likesCount` exactly on 6/6 sampled
    posts).
  - **Drafts.** The composer auto-saves on this phone as you type
    and restores the draft when reopened; posting clears it.
  - **Multiple wallets.** Keep several wallets on one phone and
    switch between them in Settings (switching asks for
    authentication; each wallet has its own names, acting name,
    drafts and reaction state, and keys stay in SecureStore only).
    The v0.1.x single wallet is adopted automatically.
  - **Tips: deliberately NOT included.** The action format has two
    tip lists, but a full-corpus scan (all 6,044 processAction
    transactions / 5,297 actions) found not one action that uses
    them — there is no real behaviour to verify a tip button
    against, so none was built.
  Previous release: v0.1.5 (2026-11-08) —
  v0.1.5 fixes the two safe-area problems reported from real-device
  use — the orange compose button sat half-hidden under the bottom
  tab bar, and the compose screen's title and close button slid
  under the status bar — by offsetting the button (tab bar height +
  safe-area inset + margin) and giving the compose screen (and,
  following the same audit, the profile screens, their edit modal,
  the new follow-list modal and the confirm/password sheets) proper
  top/bottom insets. On top of that:
  - **Follow lists.** A profile now shows Following / Followers
    counts and tappable lists, from a whole-feed follow index the
    app builds on the phone: the latest action per (sender,
    receiver) pair decides, unfollows (action type 4 — newly
    decoded; earlier versions dropped them) close a pair, and
    follows from names with a zero name balance (which never
    registered on-chain) are excluded. The Followers number itself
    is the exact on-chain `followerCount`. Verified live
    (`node scripts/verify-follow.mjs`, 16/16): name #10's refined
    follower list is 8 names, exactly the chain count; #27 is
    153 = 153.
  - **Name search.** X-style search on Home: exact names resolve
    instantly via `idByUsername`; partial matches come from a full
    on-device directory of every minted name (3,916 at release,
    built in ~12 s from the corrected `usernames(id − 1)` slot,
    cached on the phone and topped up as new names are minted).
  - **Five languages.** English / 日本語 / 简体中文 / 한국어 /
    Español for every string (164 × 5), switchable in Settings and
    from the globe button in the header. A string-length audit
    (`node scripts/audit-i18n.mjs`, 20/20) keeps tab names, buttons
    and chips inside their layout budgets in all five languages.
  - **More X-like, and faster.** Pressed-state pills on like/share,
    the profile header rebuilt to the X layout (banner, overlapping
    avatar, follow-button states, tappable counts), the composer
    shows the acting name's avatar, unfollows get a context line,
    and under the hood: a session page cache shared by the
    timeline, profiles and the follow-index build, parallel name
    enumeration, memoized post rows with tuned list windowing, and
    Home restoring the last feed instantly when you come back.
  Previous release: v0.1.4 (2026-11-07) —
  v0.1.4 fixes three things reported from real-device use the same
  evening: (1) the Settings "about" line still showed a hardcoded
  "v0.1.0" — the version is now read from app.json at runtime via
  expo-constants (`src/lib/appVersion.ts`), so it cannot go stale
  again; (2) the "load more" buttons at the end of the timeline and
  of profile post lists were small, pale ghost buttons at the very
  bottom edge of the screen (on profiles, half under the gesture
  area) — they are now a shared full-width dark button, 52px+ tall,
  in a footer with bottom padding that includes the safe-area
  inset (`LoadMoreFooter` in `src/components/ui.tsx`); (3) on the
  compose screen the on-screen keyboard hid the text input,
  especially for accounts holding many names (the name-picker chip
  grid alone took ~11 rows / ~450px) — the compose screen now sits
  in a KeyboardAvoidingView, the chip grid is capped at 118px with
  its own scrolling, and the composer block scrolls into view on
  focus and whenever the keyboard appears, so the input and what
  you are typing are always visible above the keyboard.
  Previous release: v0.1.3 (2026-11-07) —
  v0.1.3 corrects the name source — with an apology: v0.1.2 (and a
  first v0.1.3 draft) had the one-id shift backwards. The mint
  transactions settle it: `Minter.mint("dreamin")` created token
  189 (tx `0xc4ac11ad…`, block 5189285, to the wallet that still
  holds it) and `Minter.mint("neptune")` created token 190 (tx
  `0x9c374074…`, block 5189287, later transferred to its current
  owner) — exactly the names on the tokens' CARDS (`tokenURI`).
  The one broken getter is `usernames()`: `usernames(n)` returns
  token n+1's minted name (a 0-based list read against 1-based
  token ids; slot 0 holds token 1's name, "elonmusk"). `tokenURI`,
  `tokens()` and `idByUsername` all agree with the mint records.
  So in v0.1.3 every displayed name (name picker, my-names list,
  profiles, timeline, compose) comes from the token's card —
  fallback `usernames(id − 1)`, the corrected slot — and the
  avatar again renders the card picture, so picture and caption
  always describe the same name. What v0.1.2 got right is kept:
  "my names" is built from the ERC-721 enumeration (`balanceOf` +
  `tokenOfOwnerByIndex`), every id is cross-checked with
  `ownerOf(id)`, and signing is fail-closed (the app refuses to
  sign for a token id the wallet does not provably own). Verified
  with `node scripts/verify-display.mjs` (17/17, live, ids
  188–191) and `node scripts/verify-identity.mjs` (19/19, live,
  expectations corrected to the mint records), plus the earlier
  suites (9/9, 26/26).
  v0.1.2 addressed the identity mix-up reported the same evening
  ("the app shows me as @loveforqom, but I am @neptune") by
  rebuilding "my names" from the ERC-721 enumeration with
  `ownerOf(id)` cross-checks — that part stands — but it took the
  names from `usernames(id)`, which the mint records have since
  proven to be the shifted source; v0.1.3 above corrects it.
  (Signature recovery also showed the day's #190 actions were
  signed by #190's owner's key — the user's own wallet, acting as
  his own "neptune", exactly as recorded on-chain.)
  v0.1.0 was confirmed on a real phone the same day (name mint, post,
  like and share all work). v0.1.1 fixes the three problems reported
  from that check and adds on-device profile customization:

  - **Likes / shares now light up and stay lit.** The app remembers
    your own like / share / follow actions on the device (per wallet
    and per name), lights the button the moment you confirm, keeps it
    across restarts, and also notices your past actions when they
    scroll by in the feed.
  - **Missing content fixed.** Like / share entries now show the
    original post they point at (quoted box). Profile pages scan much
    deeper for a name's posts — the old 4-page scan found none at all
    for quieter names.
  - **Wrong / unreachable profiles fixed.** A name/avatar read that
    fails once no longer stays broken for the whole session.
    (This bullet originally also claimed the `tokens()` rows were
    shifted and moved names to `usernames(id)` — the mint records
    later proved the opposite; see the v0.1.3 note above.)
  - **Profile customization (off-chain).** On your own profile you
    can set a display name, a profile picture and a header picture
    (picked from your photos, copied into the app's own storage).
    This is a look for this phone only — chain data and your username
    never change — and it can be reset to the default look anytime.

  Verified with `npm run verify` (9/9) and
  `node scripts/verify-fixes.mjs` (26/26, including live checks of
  the exact cases above).
- Android package: `one.guppyguide.cawsocial`
- APK: from the GitHub Releases page (asset `caw-social.apk`), or the
  `caw-social-apk` artifact of the latest Actions run.

## Why an app?

CAW posts are authorized by a plain ECDSA signature over a raw digest
(no message prefix). Today's wallet apps refuse that on purpose —
FoxWallet answers "does not support eth_sign", and current MetaMask
builds have removed the option — so posting from a wallet browser no
longer works. This app keeps the key on your phone (Android
Keystore-backed secure storage) and signs in-app, exactly like the
original signers did.

## Features (v0.3.0)

- Wallet: create new (secret words) or import (secret words / private
  key). QL1 only. Unlock by password or biometrics — asked when the
  app opens and again before every signature.
- Timeline in the familiar X style (white, one accent colour), with
  like / share / follow context lines, plus a Following tab and a
  reactions inbox (in-app only — no server, no push).
- Tap a post for its detail page: who liked it, who shared it.
- Post, like, share, follow — confirmed on a sheet, signed in-app,
  sent as a `processAction` batch. Drafts auto-save on the phone.
- Several wallets on one phone, switchable in Settings.
- Profile pages: banner + avatar in the X layout, Following /
  Followers counts with tappable lists, that name's posts, follow
  button.
- Name search on Home: exact and partial matches, tap to open the
  profile.
- Get a name: availability + price check, qCAW approve → mint; a
  taken name links straight to its profile.
- My names: per-name qCAW balance inside the name, deposit / withdraw.
- Thirteen languages — English (default), 日本語， 简体中文， 한국어，
  Español, Türkçe, فارسی, Bahasa Indonesia, Tiếng Việt, Português,
  Nederlands, हिन्दी, Français — switchable in Settings.

## Replies and quote Recaws (v0.4.0) — an app-level convention

CAW itself has **no reply convention**: a full read of the on-chain
action feed (6,065 actions, 1,035 posts, checked 2026-11-08) shows
every post carries `receiverId = 0` and no post references a parent,
and the CawActions contract exposes no thread/reply notion. Plain
recaws and likes do reference their target (type 1/2 actions carry
the target's `cawId`), but posts do not.

So this app implements replies and quote Recaws as ordinary posts
with one extra marker, documented here so anyone can implement the
same reading rule:

- A reply or quote is a normal type-0 post: its own fresh random
  `cawId`, `receiverId` still `0`, sent through the unchanged
  signing path. Its **text ends with one marker line**:

  ```
  [caw:reply:<base64url(parent cawId, 32 bytes, no padding)>]
  [caw:quote:<base64url(parent cawId, 32 bytes, no padding)>]
  ```

  The keyword distinguishes reply from quote; a post without the
  marker is a plain post. The marker costs 56 bytes of the
  420-byte post budget.

**Honest interop note:** other CAW clients do not know this
convention. In them, a reply or quote from this app appears as an
ordinary post whose text ends with that small bracketed line.
Nothing on-chain changes for anyone; this app simply reads the
marker to build threads and quote frames, and any client can do
the same.

Also in v0.4.0: **likes no longer appear as rows** in the Latest
and Following feeds (presentation only — like counts, liked-by
lists and reaction summaries still read them), and a **Recaw row
shows the original post** it points to, X-style, instead of a bare
"recawed your post" line (with an explicit fallback when the
original is not in the local index).

## SuperLike & SuperRecaw (v0.6.3) — app-original features, not CAW actions

Since v0.6.3 (user decision, 2026-11-13) both actions cost
**25,000,000 O in total**, split into a **burn leg** and an
**author leg**. The token is O ("Childhoods End",
`0x6c39b68a28bA90F4EB80032ec0eB32ad81cbbEd4` — a QL1
contract; it has no code on 42 Chain), 18 decimals.

| action     | author leg (plain transfer) | burn leg (marked, to `0x…dEaD`) |
|------------|-----------------------------|---------------------------------|
| SuperLike  | 15,000,000 O to the author  | 10,000,000 O, marker `SLK1`     |
| SuperRecaw | 5,000,000 O to the author   | 20,000,000 O, marker `SRC1`     |

A **SuperLike** sends the **burn leg first** (it defines the
action — the post's ⭐ count is tallied from the marked
burns), then the author leg: an ordinary, **unmarked** O
transfer to the post author's owner address. If the burn
fails, nothing happened. If the author leg fails after the
burn landed, the app records the owed payment on-device and
offers a **payment-only retry** (tapping ⭐ on that post) —
the retry sends only the transfer. SuperLike on your own
names' posts is blocked (execution-level too), so the
author leg can never be a payment to yourself.

A **SuperRecaw** performs the **normal Recaw action
first**; only after it lands does it send the burn leg,
then the author leg. If the burn fails after the recaw
landed, the app records the owed burn on-device and offers
a **burn-only retry** (tapping Recaw on that post) — the
retry can never send a second recaw; once that burn lands,
the author payment becomes the owed leg, with the same
payment-only retry. A recaw renders with the gold
SuperRecaw attribution line when a marked SRC1 burn exists
for that post **by the recawing account**. A SuperRecaw of
your **own** post is allowed (it always has been — a recaw
of your own post is a normal CAW action): the author leg is
simply skipped, nobody being owed anything, and only the
20,000,000 O burn is required. An O shortfall refuses the
Super path before anything is signed, and the plain Recaw
is offered instead.

History: v0.4.8/0.4.9 priced SuperLike in CAT42 (a marked
transfer to the author, plus a burn leg). **No SuperLike was
ever sent at either CAT42 price** (the count scans verified
0 throughout), so v0.5.0 replaced the design cleanly — there
is no legacy CAT42 counting. From v0.5.0 to v0.6.2, both
actions were a single burn of exactly **1,000,000 O**. Those
burns were genuine under the spec of their time and **stay
counted forever** (see the reading rule). CAT42's one job
is **tips** (below).

**The binding — trailing calldata on the burn transfer.**
The burn leg is one ordinary O `transfer(0x…dEaD, <burn
amount>)` whose calldata carries the marker appended after
the standard arguments:

```
transfer calldata (68 bytes)
+ MAGIC   (4 bytes: "SLK1" 0x534c4b31 = SuperLike,
                    "SRC1" 0x53524331 = SuperRecaw)
+ cawId   (32 bytes — the post's CAW id)
```

The author leg carries **no marker** — it is a plain
transfer, deliberately indistinguishable from any other O
transfer, because the counting convention belongs to the
burn leg only.

This was verified with the REAL O token before the design
was adopted (2026-11-10, read-only, QL1 head 13,435,401):
`eth_call` of the marked burn transfer, simulated from the
QomSwap O/WQOM pair (a holder of ~13.28 trillion O), returns
`true` **identically** with and without the marker;
`eth_estimateGas` differs by exactly 204 gas — the intrinsic
calldata charge of the marker bytes — so the execution is
untouched and never reads the trailing bytes; and 36 real
direct `transfer()` transactions sampled over ~1.46M blocks
each had input amount == Transfer log amount (**no transfer
tax**). The marker mechanics are amount-independent; the
probe used the then-current 1,000,000 O burn.

**Reading rule (any client can implement it).** Because
the recipient is the burn address for everyone, counts
cannot be gathered per author. Instead: scan the O token's
Transfer events TO the burn address from QL1 block
13,400,000, fetch each transaction's input, and count those
that parse as the marked shape above with an amount in the
marker's accepted set — **SLK1: 10,000,000 (current) or
1,000,000 (legacy); SRC1: 20,000,000 (current) or 1,000,000
(legacy)** — the Transfer log's value must agree. "SLK1"
marks index SuperLike counts by cawId; "SRC1" marks index
SuperRecaw display by (cawId, sender). The app keeps ONE
such chain-wide scan cursor on-device (the QL1 RPC caps
`eth_getLogs` ranges at 10,000 blocks; the scan chunks at
9,000) and never shows a locally invented number. A chunk
that fails never advances the cursor.

**Guards.** An O balance below the 25,000,000 O total (or,
for a SuperRecaw of your own post, below the 20,000,000 O
burn) is a hard stop with plain guidance on getting O, and
every send passes a confirmation sheet (the total, the
split between author and burn, the author/post it honours,
the sender's O balance) and the app's fresh-authentication
gate.

**Honest interop note:** other clients see a plain O burn
(and a plain O transfer). Only readers of this convention
attribute the burn to a post.

## Tips (v0.5.0) — CAT42's one job

A **tip** is a plain CAT42 transfer from a reader to a post
author's owner address on 42 Chain — presets of 10 / 50 /
100 CAT42 or a custom amount. Deliberately **no marker and
no counting**: a tip is just a transfer, like handing someone
coins. Tipping your own post is blocked, and a balance below
the chosen amount is a hard stop.

## Verification

The signing core (`src/lib/cawCore.ts`) is a TypeScript port of the
web front end's verified code. Before release it was checked with
`npm run verify`:

- All **264 real on-chain actions** in the reference corpus recover
  their sender from this port's digests (ecrecover), and all 300
  reference batches re-encode **byte-for-byte**.
- Live smoke against the QL1 RPC / Blockscout API: timeline decoding,
  name resolution (including the name desk's `idByUsername = tokenId+1`
  quirk, verified against the on-chain name list), balances.

No real funds were sent for testing; the first real post from a user's
own wallet is the end-to-end check, as with the web version.

## Tech notes

- Expo + React Native + TypeScript, ethers v6.
- Contracts (QL1, chain id 766): CawName
  `0x864f08Af11F6DC2c0De42562e4664d4f033D393f`, CawNameMinter
  `0xFC2f8743E3b09a6c973B114c3a082433e974eD9f`, CawActions
  `0x95c2AFEc2dE8b09323Cdc7E40Bcce42C3C49E496`, qCAW
  `0xd2140E16aDf37194036865E90BbCA1139b739d0D`.
- Keys never leave the phone: the secret lives only in
  expo-secure-store; the password gate stores a salted hash only.
- Builds run on GitHub Actions (`eas build --local`, preview profile).

## License

MIT — see [LICENSE](LICENSE).
