// Deploy TavernFC to StudioNet + pack/market/formation smoke.
// Agent wallet key read from ~/.genlayer/agent-wallet.json, never printed.
import { createClient, createAccount } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createHash } from "node:crypto";

const wallet = JSON.parse(readFileSync(`${homedir()}/.genlayer/agent-wallet.json`, "utf8"));
const pk = wallet.private_key.startsWith("0x") ? wallet.private_key : "0x" + wallet.private_key;
const accountA = createAccount(pk);
const accountB = createAccount(); // ephemeral testnet-only buyer
const clientA = createClient({ chain: studionet, account: accountA });
const clientB = createClient({ chain: studionet, account: accountB });
const read = createClient({ chain: studionet });
console.log("A (agent):", accountA.address);
console.log("B (ephemeral):", accountB.address);
const GEN = 10n ** 18n;
const sha = (s) => createHash("sha256").update(s).digest("hex");

async function fund(address, amount) {
  const res = await fetch("https://studio.genlayer.com/api", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sim_fundAccount", params: [address, amount] }),
  });
  console.log("fund", address, JSON.stringify(await res.json()).slice(0, 160));
}
await fund(accountA.address, Number(30n * GEN));
await fund(accountB.address, Number(10n * GEN));

const code = readFileSync(new URL("../contracts/tavern_fc.py", import.meta.url), "utf8");
const deployFees = await clientA.estimateTransactionFees();
const deployHash = await clientA.deployContract({ code, args: [], fees: { distribution: deployFees.distribution, feeValue: deployFees.feeValue } });
console.log("deploy tx:", deployHash);
const deployReceipt = await clientA.waitForTransactionReceipt({ hash: deployHash, status: TransactionStatus.ACCEPTED, retries: 60, interval: 3000 });
const contract = deployReceipt.txDataDecoded?.contractAddress ?? deployReceipt.data?.contract_address;
console.log("contract:", contract);
if (!contract) { console.log(JSON.stringify(deployReceipt).slice(0, 1500)); process.exit(1); }

async function write(client, functionName, args, value = 0n) {
  const est = await client.estimateTransactionFeesForWrite({ address: contract, functionName, args, value });
  const hash = await client.writeContract({ address: contract, functionName, args, value, fees: { distribution: est.distribution, feeValue: est.feeValue } });
  const r = await client.waitForTransactionReceipt({ hash, status: TransactionStatus.ACCEPTED, retries: 60, interval: 3000 });
  console.log(functionName, "tx:", hash, "status:", r.statusName ?? r.status);
  return hash;
}
const readFn = (functionName, args = []) => read.readContract({ address: contract, functionName, args });

console.log("odds:", JSON.stringify(await readFn("get_odds")));
const playerSecret = "tavern-fc-player-secret-1";
const commitPlayerTx = await write(clientA, "commit_pack", ["PLAYER", sha(playerSecret)], 2n * GEN);
const revealPlayerTx = await write(clientA, "reveal_pack", [0n, playerSecret]);
const pack0 = await readFn("get_pack", [0n]);
console.log("pack0:", JSON.stringify(pack0));
const card0 = await readFn("get_card", [0n]);
console.log("card0:", JSON.stringify(card0));

const clubSecret = "tavern-fc-club-secret-1";
const commitClubTx = await write(clientA, "commit_pack", ["CLUB", sha(clubSecret)], 10n * GEN);
const revealClubTx = await write(clientA, "reveal_pack", [1n, clubSecret]);
const pack1 = await readFn("get_pack", [1n]);
console.log("pack1:", JSON.stringify(pack1));
const clubIds = String(pack1.card_ids).split(",").map(BigInt);
const clubCards = [];
for (const id of clubIds) clubCards.push(await readFn("get_card", [id]));
console.log("clubCards:", JSON.stringify(clubCards));

// marketplace: A lists first club card 1 GEN, B buys exact
const listTx = await write(clientA, "list_card", [clubIds[0], GEN]);
const buyTx = await write(clientB, "buy_card", [1n], GEN);
const soldCard = await readFn("get_card", [clubIds[0]]);
console.log("soldCard owner:", soldCard.owner, "expected B:", accountB.address);

// formation: A rates remaining 4 club cards + player card
const formationIds = [0n, ...clubIds.slice(1)];
const formationTx = await write(clientA, "rate_formation", [formationIds]);
console.log("counts:", JSON.stringify(await readFn("get_counts")));

const out = { contract, deployHash, commitPlayerTx, revealPlayerTx, pack0, card0,
  commitClubTx, revealClubTx, pack1, clubCards, listTx, buyTx, soldCard,
  formationTx, partyA: accountA.address, partyB: accountB.address };
writeFileSync(new URL("../smoke-result.json", import.meta.url),
  JSON.stringify(out, (k, v) => typeof v === "bigint" ? v.toString() : v, 2));
console.log("SMOKE DONE");
