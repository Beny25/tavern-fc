# Tavern FC Gacha — Design (Stage 1, 11 Dec 2026)

GenLayer Projects submission candidate. Separate repo from tavern-judge
(Portal rejects duplicate repo URL across tracks — learned 10 Dec).
Beny direction: cartoon football bandit-tavern card collection; Player
pack 2 test GEN = 1 card; Club/Country pack 10 test GEN = 5 cards;
odds transparent; slow staged build, stop at report gates.

## 1. Capability audit (the honest core)

Proven on Tavern Judge (StudioNet 61999, live):
- Python Intelligent Contract, payable escrow, `emit_transfer`,
  payout dispatched ≠ landed until finalization (~30–90s).
- `gl.nondet.exec_prompt` with custom leader/validator consensus on a
  normalized enum only (A/B/SPLIT) — reasoning text never compared.
- Deterministic tx timestamp, TreeMap storage, text caps, tagged
  untrusted input, no-admin design, WalletConnect mobile + injected,
  in-app faucet `sim_fundAccount` +10 GEN, fee estimate required.

**Critical finding: LLM consensus is NOT a randomness source.**
Validators must AGREE on the outcome. If rarity came from the prompt,
the leader would pick and validators would only check plausibility —
distribution would be biased, unprovable, and leader-manipulable.
Claiming "AI randomness" would be dishonest and a steward red flag.

**Design consequence — split the two jobs:**
1. **Rarity = deterministic, verifiable.** Derived from a hash of
   committed inputs (below), mapped through the published odds table.
   Anyone can recompute a card's rarity from on-chain data.
2. **AI = card identity within the rarity band.** Validators generate
   and agree on the card's archetype enum + stat bucket; name/jurus
   flavor text stored but not consensus-compared (same pattern as
   judge reasoning). AI makes each card feel alive; it cannot upgrade
   rarity because the band is fixed before the prompt runs.

### Anti-manipulation: commit–reveal pack opening
- `commit_pack(pack_type, commitment)` payable exact price.
  commitment = hash(secret) chosen by the player's wallet locally.
- `reveal_pack(pack_id, secret)` after ≥1 block / next tx: seed =
  hash(secret + pack_id + sender + contract pack_nonce). Rarity per
  card = seed slices mapped to odds. Player cannot know outcome at
  commit (contract nonce not yet fixed for their pack ordering);
  contract/leader cannot change it after commitment.
- Reveal deadline (e.g. 7 days); unrevealed pack = forfeited cards,
  NO refund path that lets players re-roll bad outcomes. (Refund on
  expiry would allow selective reveal = grinding. Forfeit is the
  honest anti-grind rule; UI warns clearly before commit.)
- Residual limits (state them): a player can abandon a pack (costs
  full price), use many wallets (testnet, no value), or time commits.
  This is a testnet collectible game, not a casino-grade RNG.

### Money flow
- Exact-price payable only (2 / 10 GEN), wrong amount reverts.
- No admin, no withdrawal, no owner. Pack GEN accumulates in contract
  as a sink (testnet, valueless) — simplest honest option; document
  it. Alternative burn-to-dead-address adds transfer complexity for
  zero benefit on testnet.
- Duplicate conversion mints internal "tavern coins" (points, not a
  token, non-transferable): e.g. Common 10 / Rare 30 / Epic 100 /
  Legendary 300. Coins redeem a free Player pack at 100 coins —
  contract-enforced, no GEN involved.

## 2. Odds table (published in UI + README, contract constants)

Player pack (1 card, 2 GEN):
| Rarity | Chance | Stat band |
|---|---|---|
| Common | 60% | 40–59 |
| Rare | 28% | 60–74 |
| Epic | 10% | 75–89 |
| Legendary | 2% | 90–99 |

Club/Country pack (5 cards, 10 GEN): same per-card odds, plus
guarantee: at least 1 Rare-or-better in the 5 (deterministic upgrade
of the lowest card if none — rule published, recomputable), and all
5 share one cartoon club/country theme chosen by seed.

Expected value honesty: test GEN has no monetary value; odds are for
fun/collecting, no prizes, no cash-out, ever. Say so in UI.

## 3. Card roster (cartoon, fictional — no real players/clubs)

Positions: GK / DF / MF / FW + Captain. Archetypes (AI picks enum):
- GK: Tembok Tavern, Kiper Palu, Penjaga Gerbang
- DF: Benteng Gondrong, Bek Meja Kayu, Palang Pintu
- MF: Otak Tavern, Pengatur Musik Midi, Kurir Rahasia
- FW: Striker Kilat, Pencuri Gol, Topeng Emas
- Captain: Kapten Palu Hakim, Robin Hood FC, Mandor Audit

Clubs/countries (cartoon fictional): Tavern United, Bandit Rovers,
Gondrong City, Warung Wanderers, Kerajaan Meja, Republik Kopi.
Each card: archetype, club, rarity, 3 stats (Speed/Power/Luck within
band), jurus spesial flavor line (AI, ≤120 chars), serial number,
owner, pack provenance (pack_id + seed proof).

Card art: generated cartoon set per archetype×rarity frame (CSS frame
+ mascot variants), NOT per-card AI images (cost/latency). Legendary
gets gold animated frame.

## 4. Contract methods

Writes:
- `commit_pack(pack_type: str, commitment: str)` payable exact 2/10
- `reveal_pack(pack_id: u256, secret: str)` → mints 1/5 cards,
  rarity deterministic, AI identity per card (one nondet call per
  pack returning enum list, consensus on enums+buckets)
- `convert_duplicate(card_id: u256)` → burns card, credits coins
- `redeem_coin_pack()` → 100 coins = free Player pack (same
  commit–reveal flow, price 0 path separate like casual mode)
- `rate_formation(card_ids: [5])` → AI judge rates team chemistry
  enum (S/A/B/C) + flavor; no stakes, cooldown per wallet

Views: `get_pack`, `get_card`, `get_cards_of(owner, offset, limit)`,
`get_coins(owner)`, `get_odds()` (constants), `pack_count`,
`card_count`.

Storage: TreeMap packs, TreeMap cards, TreeMap owner→coins,
per-wallet cooldowns. Caps: secret/commitment fixed length, flavor
capped, formation exactly 5 distinct owned cards.

## 5. Frontend plan (reuse Tavern Judge shell patterns)

- Vite+React+TS, Midnight Tavern charcoal/gold, gavel-bandit mascot,
  mobile bottom nav: Packs / Album / Team / How.
- WalletConnect mobile + injected desktop, chain 61999 (0xf22f!),
  faucet bar +10 test GEN, balance, disclaimer.
- Pack flow: pick pack → odds table shown → commit (secret generated
  + stored locally, warn: same device/browser to reveal) → reveal →
  pack-opening animation, card flip, rarity frame, seed proof link.
- Album: grid, rarity filter, duplicate badge + convert button,
  LKG cache + honest stale note.
- Team: pick 5, formation rating verdict card.
- Tutorial carousel 5 steps + Don't-show-again checkbox, midi tavern
  music toggle, OG image absolute URL, footer GitHub + X (Twitter).
- Secret-loss honesty: if local secret lost, pack cannot reveal —
  warn before commit; export secret copy button.

## 6. Proof plan (before Portal submit)

1. Logic tests (mock AI): exact price, wrong price revert, commit–
   reveal rarity recomputation matches odds mapping, guarantee rule,
   forfeit after deadline, duplicate convert math, coin redeem,
   formation ownership checks, rarity band clamping of AI stats.
2. Live smoke StudioNet: Player pack + Club pack opened end-to-end,
   rarity recomputed independently from seed, cards in album,
   duplicate converted, formation rated. Tx hashes in README.
3. Distribution sanity: simulate 10,000 seeds offline vs odds table
   (chi-square eyeball), publish result in README.
4. Demo video EN narration + ID subtitles, thumbnail bold style.
5. Portal Projects: tag Gaming (or Dispute? no — Gaming), tags from
   dropdown at submit time, new repo `tavern-fc`, evidence live +
   GitHub + video + explorer. README: tagline, odds, anti-grind
   rules, honest limits, proof.

## 7. Honest limits

- Testnet only, test GEN/cards/coins have no monetary value, no
  prizes, no cash-out, not gambling for money.
- Rarity is deterministic pseudo-random from commit–reveal, not
  casino-grade RNG; abandoning packs costs full price by design.
- AI flavor can be silly; stats clamped to rarity band regardless.
- Cards are contract records, not transferable NFTs (v1).
- Secret stored in browser; losing it forfeits the pack.

## Stage gates
1. ✅ This design + audit — STOP, Beny approves.
2. Contract + tests (mock AI).
3. Deploy StudioNet + smoke proof.
4. Frontend + WalletConnect + tutorial/midi/OG.
5. README + demo + Portal Projects pack (Beny submits).
