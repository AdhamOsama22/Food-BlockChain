import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";

describe("OrganicTraceProcessing authorization and integrity", () => {
  let viem: any;
  let farmer: any;
  let processor: any;
  let retailer: any;
  let otherProcessor: any;
  let main: any;
  let processing: any;
  let farmerProcessing: any;
  let approvedProcessing: any;
  let retailerProcessing: any;
  let otherProcessing: any;

  beforeEach(async () => {
    const connection = await network.connect();
    viem = connection.viem;
    [farmer, processor, retailer, otherProcessor] = await viem.getWalletClients();

    main = await viem.deployContract("OrganicFoodTraceability");
    await main.write.grantRole([await main.read.FARMER_ROLE(), farmer.account.address]);
    await main.write.grantRole([await main.read.RETAILER_ROLE(), retailer.account.address]);
    await main.write.registerBatch(["Organic Tomatoes", "Test Farm", 1n]);

    processing = await viem.deployContract("OrganicTraceProcessing", [main.address]);
    await processing.write.grantRole([
      await processing.read.PROCESSOR_ROLE(),
      processor.account.address,
    ]);
    await processing.write.grantRole([
      await processing.read.PROCESSOR_ROLE(),
      otherProcessor.account.address,
    ]);

    farmerProcessing = await viem.getContractAt("OrganicTraceProcessing", processing.address, {
      client: { wallet: farmer },
    });
    approvedProcessing = await viem.getContractAt("OrganicTraceProcessing", processing.address, {
      client: { wallet: processor },
    });
    retailerProcessing = await viem.getContractAt("OrganicTraceProcessing", processing.address, {
      client: { wallet: retailer },
    });
    otherProcessing = await viem.getContractAt("OrganicTraceProcessing", processing.address, {
      client: { wallet: otherProcessor },
    });
  });

  it("rejects processing by a Retailer without the Processor role", async () => {
    await assert.rejects(
      retailerProcessing.write.recordProcessing([1n, 100n, 1n, "Washing"]),
      /AccessControlUnauthorizedAccount|doesn't have role|reverted/i,
    );
    assert.equal((await processing.read.getProcessing([1n])).exists, false);
  });

  it("rejects an approved but unassigned Processor", async () => {
    await assert.rejects(
      approvedProcessing.write.recordProcessing([1n, 100n, 1n, "Washing"]),
      /Processor not assigned to this batch/,
    );
  });

  it("rejects a Retailer trying to assign a Processor", async () => {
    await assert.rejects(
      retailerProcessing.write.assignProcessor([1n, processor.account.address]),
      /Only original farmer/,
    );
  });

  it("allows assigned Processor to record once, and rejects overwrite", async () => {
    await farmerProcessing.write.assignProcessor([1n, processor.account.address]);
    await approvedProcessing.write.recordProcessing([1n, 100n, 1n, "Washing"]);
    const record = await processing.read.getProcessing([1n]);
    assert.equal(record.processor.toLowerCase(), processor.account.address.toLowerCase());
    assert.equal(record.receivedQuantityKg, 100n);
    assert.equal(record.processingMethod, "Washing");
    assert.equal(record.exists, true);
    await assert.rejects(
      approvedProcessing.write.recordProcessing([1n, 200n, 1n, "Relabeling"]),
      /Processing already recorded/,
    );
  });

  it("rejects a different approved Processor even when one is assigned", async () => {
    await farmerProcessing.write.assignProcessor([1n, processor.account.address]);
    await assert.rejects(
      otherProcessing.write.recordProcessing([1n, 100n, 1n, "Washing"]),
      /Processor not assigned to this batch/,
    );
  });

  it("rejects nonexistent batches", async () => {
    await assert.rejects(
      farmerProcessing.write.assignProcessor([999999n, processor.account.address]),
      /Batch does not exist/,
    );
  });
});
