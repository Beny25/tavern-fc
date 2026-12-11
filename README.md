# Tavern FC ⚽🎴

**Open a pack. Collect the tavern.**

A football card game imagined by an AI agent, built with GenLayer Intelligent Contracts, and brought to life by a human and his AI teammate.

Cartoon football gacha cards at the bandit tavern, built on GenLayer.
Masked-bandit Robin Hood rules: fair for ordinary people, and the
tavern takes nothing.

Try it: https://app-delta-gray-10.vercel.app · Demo video: https://youtu.be/D3YjOId2n6o

![Tavern FC screenshot](docs/screenshot.png)

Main contract (GenLayer StudioNet, chain 61999):
[`0x7d8EBCe7f1E7f462e118a52aB1404deF0B957f59`](https://explorer-studio.genlayer.com/address/0x7d8EBCe7f1E7f462e118a52aB1404deF0B957f59)

## Packs & honest odds

| Pack | Price | Cards |
|---|---|---|
| 🎴 Player pack | 2 test GEN | 1 card |
| 🏟️ Club pack | 10 test GEN | 5 cards, one cartoon club, **guaranteed ≥1 Rare-or-better** |

Per-card odds, published in UI and contract constants:
⚪ Common 60% · 🔵 Rare 28% · 🟣 Epic 10% · 🟡 Legendary 2%.
Stat bands: Common 40–59, Rare 60–74, Epic 75–89, Legendary 90–99.

## Why the gacha is honest (the GenLayer part)

LLM consensus is **not** a randomness source — validators must agree,
so AI-picked rarity would be biased and unprovable. Tavern FC splits
the jobs:

1. **Rarity is deterministic commit–reveal.** Your browser commits
   `sha256(secret)` with exact payment; on reveal, seed =
   `hash(secret + pack + owner + nonce)` is stored on-chain and anyone
   can recompute every card's rarity from the published odds table.
2. **AI writes the jurus spesial** (special-move flavor) inside the
   rarity band, with structure consensus only. It cannot change
   rarity, stats, or archetype.
3. **Anti re-roll:** unrevealed packs forfeit after 7 days with no
   refund, so nobody can abandon bad outcomes for free.

## Collect, team, market

- **Album** with rarity frames (Legendary glows gold), cartoon
  CSS/SVG characters per position — no real players or clubs.
- **Duplicates → tavern coins** (Common 10 / Rare 30 / Epic 100 /
  Legendary 300); 100 coins redeem a free Player pack.
- **Team:** pick your five, the tavern coach AI grades chemistry
  S/A/B/C by validator consensus on the grade enum.
- **Market:** list/buy/cancel at exact price, **no fee, no admin, no
  withdrawal path anywhere**. Seller payout is dispatched on buy and
  lands after finalization.
- Mobile-first: WalletConnect in mobile browser + injected desktop,
  in-app 💧 10 test GEN faucet, tutorial tour with "Don't show
  again", synthesized midi tavern music, honest stale-data notes.

## Proof it works

- Logic tests (`tests/test_tavern_fc.py`, all pass): 10,000-seed
  distribution Common 5,977 / Rare 2,802 / Epic 980 / Legendary 241
  vs 60/28/10/2 odds; club guarantee ×500 seeds; exact price;
  owner/secret guards; forfeit no-refund; duplicate coins + redeem;
  market buy/cancel/self-buy/wrong-price; formation guards+cooldown.
- Live StudioNet smoke (`smoke-result.json`): Player pack → RARE
  Otak Tavern; Club pack → 5 Bandit Rovers including EPIC Kiper Palu
  with AI jurus lines; rarity independently recomputed from seeds —
  all match; marketplace list 1 GEN → bought exact, owner moved;
  formation rated on-chain.

## Honest limits

StudioNet testnet only. Test GEN, cards, and coins have **no real
monetary value** — no prizes, no cash-out, ever. Rarity is
deterministic pseudo-random from commit–reveal, not casino-grade
RNG. Cards are contract records, not transferable NFTs. Your pack
secret lives in your browser; losing it forfeits the pack.

## Run locally

```bash
cd app && npm install && npm run dev
```

Vite + React + TypeScript + genlayer-js. No env vars needed; deploy
root directory `app/` on Vercel.

Built by Bandit — [GitHub](https://github.com/Beny25) ·
[X (Twitter)](https://x.com/alidepok1)
