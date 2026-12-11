# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
"""
Tavern FC — cartoon football gacha card collection on GenLayer StudioNet.

Player pack: 2 test GEN, 1 card. Club/Country pack: 10 test GEN, 5 cards
sharing one cartoon club theme, guaranteed at least 1 Rare-or-better.
Published odds per card: Common 60% / Rare 28% / Epic 10% / Legendary 2%.

Honest randomness design: LLM consensus is NOT a randomness source
(validators must agree), so rarity is deterministic commit-reveal —
seed = sha256(secret + pack_id + sender + reveal_nonce), rarity mapped
through the published odds table, recomputable by anyone from on-chain
data (commitment, revealed secret, seed are all stored). The AI writes
each card's jurus spesial flavor line inside the fixed rarity band; it
cannot upgrade rarity. Archetype/stats are deterministic from the seed,
clamped to the rarity band. Formation rating is an AI judge enum
(S/A/B/C) with consensus on the enum only.

Anti-grind: unrevealed packs forfeit after the deadline with NO refund
(refund-on-expiry would allow selective reveal / re-roll). Residual
limits, stated plainly: this is deterministic pseudo-random for a
testnet collectible game, not casino-grade RNG; a determined player can
grind secrets/timing offline, abandoning a pack costs full price.

Marketplace: list/buy/cancel cards for test GEN, escrowed by this
contract, no fee, no admin, no withdrawal path — pack GEN is a sink,
market payments pass through to the seller exactly. Duplicates convert
to non-transferable tavern coins; 100 coins redeem a free Player pack.

Testnet only: test GEN, cards and coins have no monetary value, no
prizes, no cash-out. Cards are contract records, not NFTs (v1).
"""
import json
import hashlib
import datetime
from dataclasses import dataclass
from genlayer import *

GEN = 10**18
PLAYER_PRICE = u256(2 * GEN)
CLUB_PRICE = u256(10 * GEN)
COIN_PACK_COST = 100
REVEAL_WINDOW = 7 * 24 * 3600
FORMATION_COOLDOWN = 300
MIN_LIST_PRICE = u256(10**15)       # 0.001 GEN
MAX_LIST_PRICE = u256(100 * GEN)
JURUS_CAP = 120

# Published odds (roll 0-99): Common <60, Rare <88, Epic <98, else Legendary
RARITIES = ("COMMON", "RARE", "EPIC", "LEGENDARY")
STAT_BANDS = {"COMMON": (40, 59), "RARE": (60, 74), "EPIC": (75, 89), "LEGENDARY": (90, 99)}
COIN_VALUES = {"COMMON": 10, "RARE": 30, "EPIC": 100, "LEGENDARY": 300}

ROSTER = (
    ("GK", "Tembok Tavern"), ("GK", "Kiper Palu"), ("GK", "Penjaga Gerbang"),
    ("DF", "Benteng Gondrong"), ("DF", "Bek Meja Kayu"), ("DF", "Palang Pintu"),
    ("MF", "Otak Tavern"), ("MF", "Pengatur Musik Midi"), ("MF", "Kurir Rahasia"),
    ("FW", "Striker Kilat"), ("FW", "Pencuri Gol"), ("FW", "Topeng Emas"),
    ("CAPTAIN", "Kapten Palu Hakim"), ("CAPTAIN", "Robin Hood FC"), ("CAPTAIN", "Mandor Audit"),
)
CLUBS = ("Tavern United", "Bandit Rovers", "Gondrong City",
         "Warung Wanderers", "Kerajaan Meja", "Republik Kopi")

PACK_COMMITTED = "COMMITTED"
PACK_REVEALED = "REVEALED"
PACK_FORFEITED = "FORFEITED"
CARD_ACTIVE = "ACTIVE"
CARD_BURNED = "BURNED"
LISTING_OPEN = "OPEN"
LISTING_SOLD = "SOLD"
LISTING_CANCELLED = "CANCELLED"


@gl.evm.contract_interface
class _Recipient:
    class View:
        pass

    class Write:
        pass


@allow_storage
@dataclass
class Pack:
    pack_id: u256
    owner: Address
    pack_type: str        # PLAYER | CLUB
    price: u256
    commitment: str       # sha256(secret) hex
    secret: str           # filled on reveal (public proof)
    seed: str             # filled on reveal (public proof)
    status: str
    committed_at: u256
    deadline: u256
    card_ids: str         # comma-joined, filled on reveal


@allow_storage
@dataclass
class Card:
    card_id: u256
    owner: Address
    pack_id: u256
    rarity: str
    position: str
    archetype: str
    club: str
    speed: u256
    power: u256
    luck: u256
    jurus: str
    status: str           # ACTIVE | BURNED
    listing_id: u256      # 0 = not listed (listing ids start at 1)


@allow_storage
@dataclass
class Listing:
    listing_id: u256
    card_id: u256
    seller: Address
    price: u256
    status: str           # OPEN | SOLD | CANCELLED
    buyer: Address


def _now() -> int:
    try:
        return int(gl.vm.get_timestamp().timestamp())
    except Exception:
        raw = gl.message_raw["datetime"]
        dt = datetime.datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return int(dt.timestamp())


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def rarity_for_roll(roll: int) -> str:
    if roll < 60:
        return "COMMON"
    if roll < 88:
        return "RARE"
    if roll < 98:
        return "EPIC"
    return "LEGENDARY"


def derive_cards(seed: str, pack_type: str) -> list:
    """Deterministic card derivation from seed. Pure + recomputable."""
    count = 5 if pack_type == "CLUB" else 1
    club = CLUBS[int(seed[0:8], 16) % len(CLUBS)] if pack_type == "CLUB" else ""
    cards = []
    for i in range(count):
        h = _sha(seed + ":" + str(i))
        roll = int(h[0:8], 16) % 100
        rarity = rarity_for_roll(roll)
        position, archetype = ROSTER[int(h[8:16], 16) % len(ROSTER)]
        lo, hi = STAT_BANDS[rarity]
        span = hi - lo + 1
        cards.append({
            "roll": roll, "rarity": rarity, "position": position,
            "archetype": archetype,
            "club": club if club else CLUBS[int(h[16:24], 16) % len(CLUBS)],
            "speed": lo + int(h[24:32], 16) % span,
            "power": lo + int(h[32:40], 16) % span,
            "luck": lo + int(h[40:48], 16) % span,
        })
    if pack_type == "CLUB" and all(c["rarity"] == "COMMON" for c in cards):
        # Published guarantee: upgrade the lowest-roll card to Rare,
        # stats re-clamped into the Rare band deterministically.
        idx = min(range(count), key=lambda j: cards[j]["roll"])
        lo, hi = STAT_BANDS["RARE"]
        span = hi - lo + 1
        h = _sha(seed + ":" + str(idx))
        cards[idx]["rarity"] = "RARE"
        cards[idx]["speed"] = lo + int(h[24:32], 16) % span
        cards[idx]["power"] = lo + int(h[32:40], 16) % span
        cards[idx]["luck"] = lo + int(h[40:48], 16) % span
        cards[idx]["guaranteed"] = True
    return cards


def normalize_flavor(raw, count: int) -> list:
    """AI jurus lines: structure-checked, capped, never affects rarity."""
    if isinstance(raw, str):
        raw = json.loads(raw)
    lines = raw.get("jurus", []) if isinstance(raw, dict) else []
    out = []
    for i in range(count):
        line = str(lines[i]).strip()[:JURUS_CAP] if i < len(lines) else ""
        out.append(line if line else "Jurus rahasia tavern.")
    return out


def normalize_rating(raw) -> dict:
    if isinstance(raw, str):
        raw = json.loads(raw)
    if not isinstance(raw, dict):
        raise Exception("rating output is not an object")
    grade = str(raw.get("grade", "")).strip().upper()
    if grade not in ("S", "A", "B", "C"):
        raise Exception("grade must be S, A, B or C")
    return {"grade": grade, "note": str(raw.get("note", "")).strip()[:300]}


class TavernFC(gl.Contract):
    packs: TreeMap[u256, Pack]
    cards: TreeMap[u256, Card]
    listings: TreeMap[u256, Listing]
    coins: TreeMap[str, u256]
    last_formation_at: TreeMap[str, u256]
    pack_count: u256
    card_count: u256
    listing_count: u256
    reveal_nonce: u256

    def __init__(self):
        self.pack_count = u256(0)
        self.card_count = u256(0)
        self.listing_count = u256(0)
        self.reveal_nonce = u256(0)

    # ---------- helpers ----------
    def _pay(self, to: Address, amount: u256) -> None:
        if amount != u256(0):
            _Recipient(to).emit_transfer(value=amount)

    def _coins_of(self, who: Address) -> int:
        key = who.as_hex.lower()
        return int(self.coins[key]) if key in self.coins else 0

    def _set_coins(self, who: Address, amount: int) -> None:
        self.coins[who.as_hex.lower()] = u256(amount)

    def _new_pack(self, pack_type: str, commitment: str, price: u256) -> u256:
        commitment = str(commitment).strip().lower()
        if len(commitment) != 64 or any(ch not in "0123456789abcdef" for ch in commitment):
            raise Exception("commitment must be sha256(secret) hex")
        now = _now()
        pack_id = self.pack_count
        self.packs[pack_id] = Pack(
            pack_id=pack_id, owner=gl.message.sender_address,
            pack_type=pack_type, price=price, commitment=commitment,
            secret="", seed="", status=PACK_COMMITTED,
            committed_at=u256(now), deadline=u256(now + REVEAL_WINDOW),
            card_ids="")
        self.pack_count = u256(int(self.pack_count) + 1)
        return pack_id

    # ---------- packs ----------
    @gl.public.write.payable
    def commit_pack(self, pack_type: str, commitment: str) -> u256:
        pack_type = str(pack_type).strip().upper()
        if pack_type == "PLAYER":
            price = PLAYER_PRICE
        elif pack_type == "CLUB":
            price = CLUB_PRICE
        else:
            raise Exception("pack_type must be PLAYER or CLUB")
        if gl.message.value != price:
            raise Exception("exact pack price required (PLAYER 2 GEN, CLUB 10 GEN)")
        return self._new_pack(pack_type, commitment, price)

    @gl.public.write
    def redeem_coin_pack(self, commitment: str) -> u256:
        """100 tavern coins = one free Player pack (same commit-reveal)."""
        balance = self._coins_of(gl.message.sender_address)
        if balance < COIN_PACK_COST:
            raise Exception("need 100 tavern coins for a free Player pack")
        pack_id = self._new_pack("PLAYER", commitment, u256(0))
        self._set_coins(gl.message.sender_address, balance - COIN_PACK_COST)
        return pack_id

    @gl.public.write
    def reveal_pack(self, pack_id: u256, secret: str) -> None:
        if pack_id not in self.packs:
            raise Exception("pack not found")
        p = self.packs[pack_id]
        if p.status != PACK_COMMITTED:
            raise Exception("pack is not awaiting reveal")
        if gl.message.sender_address != p.owner:
            raise Exception("only the pack owner can reveal")
        if _now() > int(p.deadline):
            raise Exception("reveal deadline passed: pack forfeited, no refund (anti re-roll)")
        secret = str(secret)
        if len(secret) < 8 or len(secret) > 128:
            raise Exception("secret must be 8-128 chars")
        if _sha(secret) != p.commitment:
            raise Exception("secret does not match commitment")

        seed = _sha(secret + "|" + str(int(pack_id)) + "|"
                    + p.owner.as_hex.lower() + "|" + str(int(self.reveal_nonce)))
        derived = derive_cards(seed, p.pack_type)

        roster_text = "; ".join(
            c["archetype"] + " (" + c["position"] + ", " + c["rarity"] + ", " + c["club"] + ")"
            for c in derived)
        prompt = (
            "You write jurus spesial (special move) flavor lines for cartoon "
            "football cards in a bandit tavern game. Cards, in order: "
            + roster_text + ". Write one short funny Indonesian jurus line "
            "per card, at most 120 characters each. Flavor only: you cannot "
            "change rarity, stats, or archetypes. Respond STRICT JSON only: "
            '{"jurus": ["line1", ...]} with exactly '
            + str(len(derived)) + " lines."
        )

        def leader_fn() -> dict:
            raw = gl.nondet.exec_prompt(prompt, response_format="json")
            return {"jurus": normalize_flavor(raw, len(derived))}

        def validator_fn(leader_result) -> bool:
            if not isinstance(leader_result, gl.vm.Return):
                return False
            try:
                lines = normalize_flavor(leader_result.calldata, len(derived))
            except Exception:
                return False
            # Consensus on structure only; flavor text is not compared,
            # and rarity/stats were fixed deterministically before the AI ran.
            return len(lines) == len(derived) and all(len(x) > 0 for x in lines)

        try:
            result = gl.vm.run_nondet(leader_fn, validator_fn)
        except AttributeError:
            result = gl.vm.run_nondet_unsafe(leader_fn, validator_fn)
        jurus_lines = normalize_flavor(result, len(derived))

        card_ids = []
        for i, d in enumerate(derived):
            card_id = self.card_count
            self.cards[card_id] = Card(
                card_id=card_id, owner=p.owner, pack_id=pack_id,
                rarity=d["rarity"], position=d["position"],
                archetype=d["archetype"], club=d["club"],
                speed=u256(d["speed"]), power=u256(d["power"]), luck=u256(d["luck"]),
                jurus=jurus_lines[i], status=CARD_ACTIVE, listing_id=u256(0))
            self.card_count = u256(int(self.card_count) + 1)
            card_ids.append(str(int(card_id)))
        p.secret = secret
        p.seed = seed
        p.status = PACK_REVEALED
        p.card_ids = ",".join(card_ids)
        self.packs[pack_id] = p
        self.reveal_nonce = u256(int(self.reveal_nonce) + 1)

    @gl.public.write
    def expire_pack(self, pack_id: u256) -> None:
        """Mark an unrevealed pack forfeited. No refund, ever (anti re-roll)."""
        if pack_id not in self.packs:
            raise Exception("pack not found")
        p = self.packs[pack_id]
        if p.status != PACK_COMMITTED:
            raise Exception("pack is not awaiting reveal")
        if _now() <= int(p.deadline):
            raise Exception("reveal deadline not reached yet")
        p.status = PACK_FORFEITED
        self.packs[pack_id] = p

    # ---------- duplicates / coins ----------
    @gl.public.write
    def convert_duplicate(self, card_id: u256) -> None:
        if card_id not in self.cards:
            raise Exception("card not found")
        card = self.cards[card_id]
        if card.owner != gl.message.sender_address:
            raise Exception("only the card owner can convert")
        if card.status != CARD_ACTIVE:
            raise Exception("card is not active")
        if int(card.listing_id) != 0:
            raise Exception("cancel the listing before converting")
        duplicate = False
        for other_id in range(int(self.card_count)):
            if other_id == int(card_id):
                continue
            o = self.cards[u256(other_id)]
            if (o.owner == card.owner and o.status == CARD_ACTIVE
                    and o.archetype == card.archetype and o.rarity == card.rarity):
                duplicate = True
                break
        if not duplicate:
            raise Exception("not a duplicate: you own no other active copy")
        card.status = CARD_BURNED
        self.cards[card_id] = card
        self._set_coins(card.owner,
                        self._coins_of(card.owner) + COIN_VALUES[card.rarity])

    # ---------- marketplace (no fee, no admin) ----------
    @gl.public.write
    def list_card(self, card_id: u256, price: u256) -> u256:
        if card_id not in self.cards:
            raise Exception("card not found")
        card = self.cards[card_id]
        if card.owner != gl.message.sender_address:
            raise Exception("only the card owner can list")
        if card.status != CARD_ACTIVE:
            raise Exception("card is not active")
        if int(card.listing_id) != 0:
            raise Exception("card is already listed")
        if price < MIN_LIST_PRICE or price > MAX_LIST_PRICE:
            raise Exception("price must be between 0.001 and 100 GEN")
        listing_id = u256(int(self.listing_count) + 1)
        self.listings[listing_id] = Listing(
            listing_id=listing_id, card_id=card_id,
            seller=gl.message.sender_address, price=price,
            status=LISTING_OPEN, buyer=Address("0x" + "0" * 40))
        self.listing_count = listing_id
        card.listing_id = listing_id
        self.cards[card_id] = card
        return listing_id

    @gl.public.write.payable
    def buy_card(self, listing_id: u256) -> None:
        if listing_id not in self.listings:
            raise Exception("listing not found")
        listing = self.listings[listing_id]
        if listing.status != LISTING_OPEN:
            raise Exception("listing is not open")
        if gl.message.sender_address == listing.seller:
            raise Exception("seller cannot buy own listing")
        if gl.message.value != listing.price:
            raise Exception("exact listing price required")
        card = self.cards[listing.card_id]
        # State flips before payment emit; seller paid exactly, no fee.
        listing.status = LISTING_SOLD
        listing.buyer = gl.message.sender_address
        self.listings[listing_id] = listing
        card.owner = gl.message.sender_address
        card.listing_id = u256(0)
        self.cards[listing.card_id] = card
        self._pay(listing.seller, listing.price)

    @gl.public.write
    def cancel_listing(self, listing_id: u256) -> None:
        if listing_id not in self.listings:
            raise Exception("listing not found")
        listing = self.listings[listing_id]
        if listing.status != LISTING_OPEN:
            raise Exception("listing is not open")
        if gl.message.sender_address != listing.seller:
            raise Exception("only the seller can cancel")
        listing.status = LISTING_CANCELLED
        self.listings[listing_id] = listing
        card = self.cards[listing.card_id]
        card.listing_id = u256(0)
        self.cards[listing.card_id] = card

    # ---------- formation rating (AI judge enum) ----------
    @gl.public.write
    def rate_formation(self, card_ids: list) -> dict:
        now = _now()
        key = gl.message.sender_address.as_hex.lower()
        last = int(self.last_formation_at[key]) if key in self.last_formation_at else 0
        if last and now - last < FORMATION_COOLDOWN:
            raise Exception("formation cooldown: wait before rating again")
        if len(card_ids) != 5:
            raise Exception("formation needs exactly 5 cards")
        seen = set()
        lines = []
        for raw_id in card_ids:
            cid = u256(int(raw_id))
            if int(cid) in seen:
                raise Exception("formation cards must be distinct")
            seen.add(int(cid))
            if cid not in self.cards:
                raise Exception("card not found")
            card = self.cards[cid]
            if card.owner != gl.message.sender_address or card.status != CARD_ACTIVE:
                raise Exception("formation cards must be your active cards")
            lines.append(card.archetype + " (" + card.position + ", " + card.rarity
                         + ", SPD " + str(int(card.speed)) + " POW " + str(int(card.power))
                         + " LCK " + str(int(card.luck)) + ", " + card.club + ")")
        prompt = (
            "You are the tavern coach judging a cartoon football formation of "
            "5 cards: " + "; ".join(lines) + ". Grade team chemistry and "
            "balance S (legendary), A, B, or C. Note in Indonesian, at most "
            "300 characters, funny but fair. Respond STRICT JSON only: "
            '{"grade": "S" or "A" or "B" or "C", "note": "..."}'
        )

        def leader_fn() -> dict:
            return normalize_rating(gl.nondet.exec_prompt(prompt, response_format="json"))

        def validator_fn(leader_result) -> bool:
            if not isinstance(leader_result, gl.vm.Return):
                return False
            try:
                mine = leader_fn()
                theirs = normalize_rating(leader_result.calldata)
            except Exception:
                return False
            return mine["grade"] == theirs["grade"]

        try:
            result = gl.vm.run_nondet(leader_fn, validator_fn)
        except AttributeError:
            result = gl.vm.run_nondet_unsafe(leader_fn, validator_fn)
        self.last_formation_at[key] = u256(now)
        return normalize_rating(result)

    # ---------- views ----------
    def _pack_view(self, p: Pack) -> dict:
        return {"pack_id": int(p.pack_id), "owner": p.owner.as_hex,
                "pack_type": p.pack_type, "price": str(int(p.price)),
                "commitment": p.commitment, "secret": p.secret, "seed": p.seed,
                "status": p.status, "committed_at": int(p.committed_at),
                "deadline": int(p.deadline), "card_ids": p.card_ids}

    def _card_view(self, c: Card) -> dict:
        return {"card_id": int(c.card_id), "owner": c.owner.as_hex,
                "pack_id": int(c.pack_id), "rarity": c.rarity,
                "position": c.position, "archetype": c.archetype, "club": c.club,
                "speed": int(c.speed), "power": int(c.power), "luck": int(c.luck),
                "jurus": c.jurus, "status": c.status, "listing_id": int(c.listing_id)}

    def _listing_view(self, l: Listing) -> dict:
        return {"listing_id": int(l.listing_id), "card_id": int(l.card_id),
                "seller": l.seller.as_hex, "price": str(int(l.price)),
                "status": l.status, "buyer": l.buyer.as_hex}

    @gl.public.view
    def get_odds(self) -> dict:
        return {"COMMON": 60, "RARE": 28, "EPIC": 10, "LEGENDARY": 2,
                "player_price": str(int(PLAYER_PRICE)),
                "club_price": str(int(CLUB_PRICE)),
                "club_cards": 5, "club_guarantee": "at least 1 Rare-or-better",
                "coin_pack_cost": COIN_PACK_COST}

    @gl.public.view
    def get_pack(self, pack_id: u256) -> dict:
        if pack_id not in self.packs:
            raise Exception("pack not found")
        return self._pack_view(self.packs[pack_id])

    @gl.public.view
    def get_card(self, card_id: u256) -> dict:
        if card_id not in self.cards:
            raise Exception("card not found")
        return self._card_view(self.cards[card_id])

    @gl.public.view
    def get_cards_of(self, owner: str, offset: u256, limit: u256) -> list:
        who = owner.lower()
        mine = [self._card_view(self.cards[u256(i)])
                for i in range(int(self.card_count))
                if self.cards[u256(i)].owner.as_hex.lower() == who
                and self.cards[u256(i)].status == CARD_ACTIVE]
        start = int(offset)
        return mine[start:start + min(int(limit), 50)]

    @gl.public.view
    def get_listings(self, offset: u256, limit: u256) -> list:
        out = []
        start = int(offset)
        total = int(self.listing_count)
        for i in range(start + 1, min(start + 1 + min(int(limit), 50), total + 1)):
            out.append(self._listing_view(self.listings[u256(i)]))
        return out

    @gl.public.view
    def get_coins(self, owner: str) -> u256:
        key = owner.lower()
        return self.coins[key] if key in self.coins else u256(0)

    @gl.public.view
    def get_counts(self) -> dict:
        return {"packs": int(self.pack_count), "cards": int(self.card_count),
                "listings": int(self.listing_count),
                "reveals": int(self.reveal_nonce)}
