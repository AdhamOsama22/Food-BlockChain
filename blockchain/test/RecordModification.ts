import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { encodeFunctionData } from "viem";

const tamperAbi = [
  {
    type: "function",
    name: "updateBatch",
    stateMutability: "nonpayable",
    inputs: [
      { name: "batchId", type: "uint256" },
      { name: "productName", type: "string" },
      { name: "farmName", type: "string" },
      { name: "harvestDate", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

describe("P5 Attack 1 - Blockchain record modification", () => {
  it("rejects an attempt to overwrite registered batch details", async () => {
    const { viem } = await network.connect();
    const [farmer, attacker] = await viem.getWalletClients();
    const contract = await viem.deployContract("OrganicFoodTraceability");

    await contract.write.grantRole([
      await contract.read.FARMER_ROLE(),
      farmer.account.address,
    ]);
    await contract.write.registerBatch([
      "Organic Cucumber",
      "Original Farm",
      1n,
    ]);

    const before = await contract.read.getBatch([1n]);
    assert.equal(before.productName, "Organic Cucumber");
    assert.equal(before.farmName, "Original Farm");
    assert.equal(before.harvestDate, 1n);

    // Simulate an attacker calling an unsupported update function directly,
    // bypassing the website UI. The deployed contract has no such function.
    const tamperData = encodeFunctionData({
      abi: tamperAbi,
      functionName: "updateBatch",
      args: [1n, "Fake Organic Product", "Fake Farm", 2n],
    });

    await assert.rejects(
      attacker.sendTransaction({ to: contract.address, data: tamperData }),
      /revert|execution reverted|function selector|gas|failed/i,
    );

    const after = await contract.read.getBatch([1n]);
    assert.equal(after.productName, before.productName);
    assert.equal(after.farmName, before.farmName);
    assert.equal(after.harvestDate, before.harvestDate);
    assert.equal(after.farmer.toLowerCase(), before.farmer.toLowerCase());
    assert.equal(await contract.read.nextBatchId(), 2n);
  });

  it("keeps original batch details unchanged after an authorized transfer", async () => {
    const { viem } = await network.connect();
    const [farmer, distributor] = await viem.getWalletClients();
    const contract = await viem.deployContract("OrganicFoodTraceability");

    await contract.write.grantRole([
      await contract.read.FARMER_ROLE(),
      farmer.account.address,
    ]);
    await contract.write.grantRole([
      await contract.read.DISTRIBUTOR_ROLE(),
      distributor.account.address,
    ]);
    await contract.write.registerBatch(["Organic Tomatoes", "Real Farm", 1n]);

    const before = await contract.read.getBatch([1n]);
    await contract.write.transferBatch([1n, distributor.account.address]);
    const after = await contract.read.getBatch([1n]);

    assert.equal(after.productName, before.productName);
    assert.equal(after.farmName, before.farmName);
    assert.equal(after.harvestDate, before.harvestDate);
    assert.equal(after.farmer.toLowerCase(), before.farmer.toLowerCase());
    assert.equal(after.currentHolder.toLowerCase(), distributor.account.address.toLowerCase());
    assert.equal(BigInt(after.stage), 1n);
  });
});
