# Tavern FC — Build Notes

## Stage 2 (11 Dec 2026) — contract + tests + deploy smoke ✅ STOP before frontend
- Contract `contracts/tavern_fc.py`: Player pack 2 GEN/1 card, Club pack
  10 GEN/5 cards same cartoon club + guaranteed ≥1 Rare; odds 60/28/10/2;
  commit–reveal deterministic rarity (seed/secret stored, recomputable),
  AI jurus flavor inside rarity band (structure consensus only, cannot
  change rarity/stats), archetype/stats deterministic clamped to band;
  duplicate→coins (10/30/100/300), 100 coins free Player pack; formation
  AI grade S/A/B/C enum consensus + 300s cooldown; marketplace
  list/buy/cancel exact price, no fee, no admin/withdrawal; unrevealed
  pack forfeits after 7d, no refund (anti re-roll).
- Tests `tests/test_tavern_fc.py` ALL PASS: odds bands, 10k-seed
  distribution Common 5977/Rare 2802/Epic 980/Legendary 241, club
  guarantee ×500 seeds, exact price, owner/secret guards, double reveal,
  forfeit no-refund, duplicate coins + redeem, market buy/cancel/self/
  wrong-price/double, formation guards+cooldown.
- Deployed StudioNet 61999 agent wallet: contract
  **0x7d8EBCe7f1E7f462e118a52aB1404deF0B957f59**
  deploy tx 0x644243a886b08f3b9afd5215ca2a131c8adb1f776403f5f1e2728e310ed4aa37
  Explorer: https://explorer-studio.genlayer.com/address/0x7d8EBCe7f1E7f462e118a52aB1404deF0B957f59
- Smoke (`scripts/smoke.mjs`, result `smoke-result.json`): Player pack
  → RARE Otak Tavern (Gondrong City); Club pack → 5 Bandit Rovers
  (Common/Rare/Rare/Epic Kiper Palu/Rare) with AI jurus lines; rarity
  independently recomputed from seeds — all match. Marketplace: list
  card #1 1 GEN → ephemeral buyer bought exact, owner transferred.
  Formation rating tx accepted. Counts packs 2/cards 6/listings 1.
- Next gate: frontend (Packs/Album/Team/Market/How, WalletConnect,
  tutorial/midi/OG) — awaiting Beny go.

## Stage 3 (11 Dec 2026) — frontend ✅ live-ready, Beny Vercel import
- App `app/` Vite+React+TS, Midnight Tavern, mobile-first: Packs
  (Player 2 GEN / Club 10 GEN 5 cards, odds transparent, commit-reveal
  with local secret + copy, pending-pack reveal, coin redeem),
  Album (rarity frames, cartoon SVG, duplicate convert, list),
  Team (pick 5, AI grade), Market (list/buy/cancel exact, no fee),
  How. WalletConnect mobile + injected, faucet +10 test GEN,
  tutorial tour + Don't-show-again, midi music, OG absolute
  app-delta-gray-10.vercel.app, footer GitHub+X, bottom nav 5 scrolls.
- Build clean (chunk-size warning only), screenshot docs/screenshot.png
  (VM headless RPC unreachable, honest stale note shown).
- Repo https://github.com/Beny25/tavern-fc main. Beny: Vercel import,
  root directory `app/`, no env vars; add app-delta-gray-10.vercel.app to
  Reown allowed domains for WalletConnect.

## Club reveal fix (11 Dec 2026)
- Beny pack #3 CLUB committed, reveal failed in UI. Root cause: fee
  estimate for nondet reveal (5 AI jurus lines) could exceed the 20s
  timeout, frontend fell back to generic fee preset (~4x underfunded vs
  simulated reveal estimate) and never checked receipt execution; a
  failed reveal could also drop the pending secret entry.
- Fix commit a93304b: estimate timeout 90s + 3 retries, no generic
  fallback for nondet writes, receipt execution checked, pending secret
  kept until pack status REVEALED on-chain, on-chain committed-pack
  recovery scan + manual secret paste. Verified: agent-wallet Club pack
  #4 commit+reveal FINISHED_WITH_RETURN, live bundle matches build.
- Beny pack #3 still COMMITTED, deadline 7d from commit — not forfeited.
