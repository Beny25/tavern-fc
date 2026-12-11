"""Logic tests with stubbed genlayer (mock AI flavor/rating)."""
import sys, types, datetime, hashlib

gl = types.ModuleType("genlayer")
class Address:
    def __init__(self, v): self.as_hex = v.lower() if isinstance(v, str) else v.as_hex
    def __eq__(self, o): return isinstance(o, Address) and self.as_hex == o.as_hex
    def __hash__(self): return hash(self.as_hex)
class u256(int): pass
def allow_storage(cls): return cls
class TreeMap(dict): pass
class DynArray(list): pass
payments = []
class _Recipient:
    def __init__(self, to): self.to = to
    def emit_transfer(self, value): payments.append((self.to.as_hex, int(value)))
class _Msg: sender_address = None; value = u256(0)
class _VM:
    class Return:
        def __init__(self, calldata): self.calldata = calldata
    @staticmethod
    def get_timestamp(): return datetime.datetime.now(datetime.timezone.utc)
    @staticmethod
    def run_nondet(leader, validator):
        result = leader()
        assert validator(_VM.Return(result)), "validator rejected leader"
        return result
class _Nondet:
    @staticmethod
    def exec_prompt(prompt, response_format="json"):
        if "jurus" in prompt:
            n = int(prompt.rsplit("exactly ", 1)[1].split(" ")[0])
            return {"jurus": ["Jurus uji " + str(i) for i in range(n)]}
        return {"grade": "A", "note": "Formasi solid, tavern bangga."}
def _deco(fn=None, **kw): return fn if fn else (lambda f: f)
class _Public: view = staticmethod(_deco)
def _write(fn): return fn
_write.payable = _deco
_Public.write = staticmethod(_write)
class _Evm:
    @staticmethod
    def contract_interface(cls): return _Recipient
class Contract: pass
gl.Contract = Contract; gl.public = _Public; gl.evm = _Evm
gl.message = _Msg; gl.vm = _VM; gl.nondet = _Nondet; gl.message_raw = {}
for name, obj in dict(Address=Address, u256=u256, allow_storage=allow_storage,
                      TreeMap=TreeMap, DynArray=DynArray, gl=gl).items():
    setattr(gl, name, obj)
gl.__all__ = ["gl", "Address", "u256", "allow_storage", "TreeMap", "DynArray"]
sys.modules["genlayer"] = gl
sys.path.insert(0, "contracts")
import tavern_fc as tf

GEN = 10**18
A = Address("0x" + "a" * 40); B = Address("0x" + "b" * 40)
def fresh():
    c = tf.TavernFC()
    c.packs = {}; c.cards = {}; c.listings = {}; c.coins = {}
    c.last_formation_at = {}
    c.pack_count = u256(0); c.card_count = u256(0)
    c.listing_count = u256(0); c.reveal_nonce = u256(0)
    payments.clear()
    return c
def as_sender(addr, value=0):
    gl.message.sender_address = addr; gl.message.value = u256(value)
def commit(c, who, pack_type, secret, value):
    as_sender(who, value)
    return c.commit_pack(pack_type, hashlib.sha256(secret.encode()).hexdigest())

# odds mapping + bands
assert [tf.rarity_for_roll(r) for r in (0, 59, 60, 87, 88, 97, 98, 99)] == \
    ["COMMON", "COMMON", "RARE", "RARE", "EPIC", "EPIC", "LEGENDARY", "LEGENDARY"]
# distribution sanity 10k seeds
from collections import Counter
dist = Counter()
for i in range(10000):
    seed = hashlib.sha256(("sim" + str(i)).encode()).hexdigest()
    dist[tf.derive_cards(seed, "PLAYER")[0]["rarity"]] += 1
print("distribution 10k:", dict(dist))
assert 5600 < dist["COMMON"] < 6400 and 2400 < dist["RARE"] < 3200
assert 700 < dist["EPIC"] < 1300 and 100 < dist["LEGENDARY"] < 320
# club guarantee over many seeds + same club + stat bands
for i in range(500):
    seed = hashlib.sha256(("club" + str(i)).encode()).hexdigest()
    cards = tf.derive_cards(seed, "CLUB")
    assert len(cards) == 5 and len({c["club"] for c in cards}) == 1
    assert any(c["rarity"] != "COMMON" for c in cards), "guarantee failed"
    for c in cards:
        lo, hi = tf.STAT_BANDS[c["rarity"]]
        assert lo <= c["speed"] <= hi and lo <= c["power"] <= hi and lo <= c["luck"] <= hi

# player pack exact price + reveal + recompute
c = fresh()
try: commit(c, A, "PLAYER", "secret-123", GEN); assert False, "wrong price"
except Exception: pass
try: commit(c, A, "MEGA", "secret-123", 2 * GEN); assert False
except Exception: pass
pid = commit(c, A, "PLAYER", "secret-123", 2 * GEN)
try:
    as_sender(B); c.reveal_pack(pid, "secret-123"); assert False, "non-owner reveal"
except Exception: pass
try:
    as_sender(A); c.reveal_pack(pid, "wrong-secret"); assert False, "bad secret"
except Exception: pass
as_sender(A); c.reveal_pack(pid, "secret-123")
p = c.get_pack(pid)
assert p["status"] == "REVEALED" and p["secret"] == "secret-123" and p["seed"]
card = c.get_card(u256(int(p["card_ids"])))
expected = tf.derive_cards(p["seed"], "PLAYER")[0]
assert card["rarity"] == expected["rarity"] and card["archetype"] == expected["archetype"]
assert card["owner"] == A.as_hex and card["jurus"]
try:
    as_sender(A); c.reveal_pack(pid, "secret-123"); assert False, "double reveal"
except Exception: pass

# club pack 5 cards
pid = commit(c, A, "CLUB", "club-secret-9", 10 * GEN)
as_sender(A); c.reveal_pack(pid, "club-secret-9")
ids = [int(x) for x in c.get_pack(pid)["card_ids"].split(",")]
assert len(ids) == 5
club_cards = [c.get_card(u256(i)) for i in ids]
assert any(x["rarity"] != "COMMON" for x in club_cards)
assert len({x["club"] for x in club_cards}) == 1

# anti re-roll: expire forfeits, no refund payment, reveal after deadline reverts
c = fresh()
pid = commit(c, A, "PLAYER", "late-secret", 2 * GEN)
try:
    as_sender(A); c.expire_pack(pid); assert False, "early expire"
except Exception: pass
pack = c.packs[pid]; pack.deadline = u256(1); c.packs[pid] = pack
try:
    as_sender(A); c.reveal_pack(pid, "late-secret"); assert False, "late reveal"
except Exception: pass
as_sender(B); c.expire_pack(pid)
assert c.get_pack(pid)["status"] == "FORFEITED" and payments == []

# duplicate -> coins -> free pack; non-duplicate reverts
c = fresh()
pid = commit(c, A, "CLUB", "dup-secret-1", 10 * GEN)
as_sender(A); c.reveal_pack(pid, "dup-secret-1")
# force a duplicate pair deterministically via storage (same archetype+rarity)
ids = [int(x) for x in c.get_pack(pid)["card_ids"].split(",")]
first = c.cards[u256(ids[0])]
second = c.cards[u256(ids[1])]
second.archetype = first.archetype; second.rarity = first.rarity
c.cards[u256(ids[1])] = second
try:
    as_sender(B); c.convert_duplicate(u256(ids[1])); assert False, "non-owner convert"
except Exception: pass
as_sender(A); c.convert_duplicate(u256(ids[1]))
assert c.get_card(u256(ids[1]))["status"] == "BURNED"
assert int(c.get_coins(A.as_hex)) == tf.COIN_VALUES[first.rarity]
# remaining copy is no longer duplicate (unless another copy exists)
others = [i for i in ids[2:] if c.get_card(u256(i))["archetype"] == first.archetype
          and c.get_card(u256(i))["rarity"] == first.rarity]
if not others:
    try:
        as_sender(A); c.convert_duplicate(u256(ids[0])); assert False, "non-duplicate convert"
    except Exception: pass
# coin redeem: top up to 100 via storage, redeem, coins deducted, reveal free pack
c.coins[A.as_hex] = u256(100)
as_sender(A)
free_pid = c.redeem_coin_pack(hashlib.sha256(b"free-secret").hexdigest())
assert int(c.get_coins(A.as_hex)) == 0 and c.get_pack(free_pid)["price"] == "0"
as_sender(A); c.reveal_pack(free_pid, "free-secret")
assert c.get_pack(free_pid)["status"] == "REVEALED"
try:
    as_sender(A); c.redeem_coin_pack(hashlib.sha256(b"x-secret-1").hexdigest()); assert False
except Exception: pass

# marketplace list/buy/cancel, exact price, no fee, self-buy reverts
c = fresh()
pid = commit(c, A, "CLUB", "market-secret", 10 * GEN)
as_sender(A); c.reveal_pack(pid, "market-secret")
ids = [int(x) for x in c.get_pack(pid)["card_ids"].split(",")]
try:
    as_sender(B); c.list_card(u256(ids[0]), u256(GEN)); assert False, "non-owner list"
except Exception: pass
as_sender(A); lid = c.list_card(u256(ids[0]), u256(3 * GEN))
try:
    as_sender(A); c.list_card(u256(ids[0]), u256(GEN)); assert False, "double list"
except Exception: pass
try:
    as_sender(A, 3 * GEN); c.buy_card(lid); assert False, "self buy"
except Exception: pass
try:
    as_sender(B, 2 * GEN); c.buy_card(lid); assert False, "wrong price buy"
except Exception: pass
as_sender(B, 3 * GEN); c.buy_card(lid)
assert c.get_card(u256(ids[0]))["owner"] == B.as_hex
assert payments == [(A.as_hex, 3 * GEN)], payments  # exact, no fee
try:
    as_sender(B, 3 * GEN); c.buy_card(lid); assert False, "double buy"
except Exception: pass
# cancel path
as_sender(A); lid2 = c.list_card(u256(ids[1]), u256(GEN))
try:
    as_sender(B); c.cancel_listing(lid2); assert False, "non-seller cancel"
except Exception: pass
as_sender(A); c.cancel_listing(lid2)
assert c.get_card(u256(ids[1]))["listing_id"] == 0
assert c.get_listings(u256(0), u256(10))[1]["status"] == "CANCELLED"
# listed card cannot convert
as_sender(A); lid3 = c.list_card(u256(ids[2]), u256(GEN))
try:
    as_sender(A); c.convert_duplicate(u256(ids[2])); assert False, "convert listed"
except Exception: pass

# formation rating: 5 owned distinct, grade enum, cooldown, ownership guard
c = fresh()
pid = commit(c, A, "CLUB", "formation-secret", 10 * GEN)
as_sender(A); c.reveal_pack(pid, "formation-secret")
ids = [u256(int(x)) for x in c.get_pack(pid)["card_ids"].split(",")]
as_sender(A)
rating = c.rate_formation(ids)
assert rating["grade"] == "A" and rating["note"]
try:
    as_sender(A); c.rate_formation(ids); assert False, "cooldown"
except Exception: pass
c.last_formation_at = {}
try:
    as_sender(B); c.rate_formation(ids); assert False, "not owner formation"
except Exception: pass
try:
    as_sender(A); c.rate_formation(ids[:4]); assert False, "4 cards"
except Exception: pass
try:
    as_sender(A); c.rate_formation([ids[0]] * 5); assert False, "distinct"
except Exception: pass

# views
assert c.get_odds()["LEGENDARY"] == 2
assert len(c.get_cards_of(A.as_hex, u256(0), u256(50))) == 5
assert c.get_counts()["packs"] == 1

print("ALL TESTS PASS")
