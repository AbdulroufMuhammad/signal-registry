const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const MKT = ethers.encodeBytes32String("BTC/USD");
const LONG = 0, SHORT = 1;
const [PENDING, TARGET, STOP, EXPIRED] = [0, 1, 2, 3];

describe("SignalRegistry", () => {
  let reg, provider, other, third;

  beforeEach(async () => {
    [provider, other, third] = await ethers.getSigners();
    reg = await (await ethers.getContractFactory("SignalRegistry")).deploy();
  });

  describe("publishSignal", () => {
    it("stores a long signal with timestamp and emits an event", async () => {
      const tx = await reg.publishSignal(MKT, LONG, 100, 90, 120, 0);
      const ts = (await ethers.provider.getBlock("latest")).timestamp;
      await expect(tx).to.emit(reg, "SignalPublished")
        .withArgs(0, provider.address, MKT, LONG, 100, 90, 120, 0, ts);
      const s = await reg.getSignal(0);
      expect(s.provider).to.equal(provider.address);
      expect(s.publishedAt).to.equal(ts);
      expect(s.market).to.equal(MKT);
      expect([s.entry, s.stop, s.target]).to.deep.equal([100n, 90n, 120n]);
      expect(s.outcome).to.equal(PENDING);
      expect(await reg.signalCount()).to.equal(1);
    });

    it("accepts a valid short and increments ids", async () => {
      await reg.publishSignal(MKT, LONG, 100, 90, 120, 0);
      await reg.connect(other).publishSignal(MKT, SHORT, 100, 110, 80, 0);
      const s = await reg.getSignal(1);
      expect(s.provider).to.equal(other.address);
      expect(s.side).to.equal(SHORT);
    });

    it("rejects inconsistent long levels", async () => {
      for (const [e, s, t] of [[100, 100, 120], [100, 110, 120], [100, 90, 100], [100, 90, 90], [100, 0, 120]]) {
        await expect(reg.publishSignal(MKT, LONG, e, s, t, 0)).to.be.revertedWithCustomError(reg, "InvalidLevels");
      }
    });

    it("rejects inconsistent short levels", async () => {
      for (const [e, s, t] of [[100, 100, 80], [100, 90, 80], [100, 110, 100], [100, 110, 0]]) {
        await expect(reg.publishSignal(MKT, SHORT, e, s, t, 0)).to.be.revertedWithCustomError(reg, "InvalidLevels");
      }
    });

    it("rejects an expiry that is not in the future", async () => {
      const now = await time.latest();
      await expect(reg.publishSignal(MKT, LONG, 100, 90, 120, now)).to.be.revertedWithCustomError(reg, "InvalidExpiry");
    });
  });

  describe("recordOutcome", () => {
    beforeEach(async () => { await reg.publishSignal(MKT, LONG, 100, 90, 120, 0); });

    it("lets anyone record a target hit, storing resolver and time", async () => {
      const tx = await reg.connect(other).recordOutcome(0, TARGET);
      const ts = (await ethers.provider.getBlock("latest")).timestamp;
      await expect(tx).to.emit(reg, "OutcomeRecorded").withArgs(0, other.address, TARGET, ts);
      const s = await reg.getSignal(0);
      expect(s.outcome).to.equal(TARGET);
      expect(s.resolver).to.equal(other.address);
      expect(s.resolvedAt).to.equal(ts);
    });

    it("updates provider stats per outcome", async () => {
      await reg.publishSignal(MKT, LONG, 100, 90, 120, 0);
      await reg.publishSignal(MKT, SHORT, 100, 110, 80, 0);
      await reg.recordOutcome(0, TARGET);
      await reg.recordOutcome(1, STOP);
      const st = await reg.statsOf(provider.address);
      expect([st.published, st.targetHit, st.stopHit, st.expired]).to.deep.equal([3n, 1n, 1n, 0n]);
    });

    it("cannot be recorded twice", async () => {
      await reg.recordOutcome(0, STOP);
      await expect(reg.connect(other).recordOutcome(0, TARGET)).to.be.revertedWithCustomError(reg, "AlreadyResolved");
    });

    it("rejects Pending and unknown ids", async () => {
      await expect(reg.recordOutcome(0, PENDING)).to.be.revertedWithCustomError(reg, "InvalidOutcome");
      await expect(reg.recordOutcome(5, TARGET)).to.be.revertedWithCustomError(reg, "UnknownSignal");
      await expect(reg.getSignal(5)).to.be.revertedWithCustomError(reg, "UnknownSignal");
    });

    it("rejects Expired for signals with no expiry", async () => {
      await expect(reg.recordOutcome(0, EXPIRED)).to.be.revertedWithCustomError(reg, "NotExpired");
    });

    it("allows Expired only after expiry", async () => {
      const exp = (await time.latest()) + 1000;
      await reg.publishSignal(MKT, LONG, 100, 90, 120, exp);
      await expect(reg.recordOutcome(1, EXPIRED)).to.be.revertedWithCustomError(reg, "NotExpired");
      await time.increaseTo(exp);
      await reg.connect(third).recordOutcome(1, EXPIRED);
      expect((await reg.getSignal(1)).outcome).to.equal(EXPIRED);
      expect((await reg.statsOf(provider.address)).expired).to.equal(1);
    });
  });

  it("returns zeroed stats for unknown providers", async () => {
    const st = await reg.statsOf(third.address);
    expect(st.published).to.equal(0);
  });
});
