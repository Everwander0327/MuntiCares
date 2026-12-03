import { describe, it, expect } from 'vitest';
import {
  BLOCK_WIDTH,
  BLOCK_HEIGHT,
  LOCAL_STREET_GAP,
  ARTERIAL_GAP,
  RIPPLE_MAX_DELAY_S,
  generateAxisPositions,
  buildBlockGrid,
} from './blockMapGeometry';

describe('blockMapGeometry', () => {
  it('centers block (0, 0) exactly on the container center for even and odd dimensions', () => {
    for (const [width, height] of [
      [480, 250],
      [391, 293],
      [320, 200],
    ]) {
      const grid = buildBlockGrid({ width, height, radiusSteps: [3, 5, 10], dispatchRound: 1 });
      const centerBlock = grid.blocks.find((b) => b.isCenter);

      expect(centerBlock).toBeDefined();
      expect(centerBlock.width).toBe(BLOCK_WIDTH);
      expect(centerBlock.height).toBe(BLOCK_HEIGHT);
      expect(centerBlock.centerX).toBeCloseTo(width / 2, 6);
      expect(centerBlock.centerY).toBeCloseTo(height / 2, 6);
      expect(centerBlock.left + centerBlock.width / 2).toBeCloseTo(width / 2, 6);
      expect(centerBlock.top + centerBlock.height / 2).toBeCloseTo(height / 2, 6);
      expect(centerBlock.distancePx).toBe(0);
    }
  });

  it('uses 5px local streets and 13px arterials on every 4th street line in both directions', () => {
    const xPositions = generateAxisPositions(960, BLOCK_WIDTH);
    const yPositions = generateAxisPositions(720, BLOCK_HEIGHT);

    const verifyAxisGaps = (positions, blockSize) => {
      const byIndex = new Map(positions.map((p) => [p.index, p]));
      const maxStep = Math.max(...positions.map((p) => Math.abs(p.index)));
      expect(maxStep).toBeGreaterThanOrEqual(8);

      for (let step = 1; step <= maxStep; step += 1) {
        const expectedGap = step % 4 === 0 ? ARTERIAL_GAP : LOCAL_STREET_GAP;

        const prevPos = byIndex.get(step - 1);
        const currPos = byIndex.get(step);
        const posGap = currPos.startCoord - (prevPos.startCoord + blockSize);
        expect(posGap).toBeCloseTo(expectedGap, 6);

        const prevNeg = byIndex.get(-(step - 1));
        const currNeg = byIndex.get(-step);
        const negGap = prevNeg.startCoord - (currNeg.startCoord + blockSize);
        expect(negGap).toBeCloseTo(expectedGap, 6);
      }
    };

    verifyAxisGaps(xPositions, BLOCK_WIDTH);
    verifyAxisGaps(yPositions, BLOCK_HEIGHT);
  });

  it('colors zones proportionally from configured radius steps across dispatch rounds', () => {
    const steps = [3, 5, 10];
    const width = 480;
    const height = 250;
    const visibleRadius = Math.hypot(width / 2, height / 2);
    const r3 = (3 / 10) * visibleRadius;
    const r5 = (5 / 10) * visibleRadius;

    const round1 = buildBlockGrid({ width, height, radiusSteps: steps, dispatchRound: 1 });
    expect(round1.blocks.filter((b) => b.zone === 'checked')).toHaveLength(0);
    for (const block of round1.blocks) {
      expect(block.zone).toBe(block.distancePx <= r3 ? 'active' : 'idle');
    }

    const round2 = buildBlockGrid({ width, height, radiusSteps: steps, dispatchRound: 2 });
    expect(round2.blocks.some((b) => b.zone === 'checked')).toBe(true);
    expect(round2.blocks.some((b) => b.zone === 'active')).toBe(true);
    expect(round2.blocks.some((b) => b.zone === 'idle')).toBe(true);
    for (const block of round2.blocks) {
      if (block.distancePx <= r3) expect(block.zone).toBe('checked');
      else if (block.distancePx <= r5) expect(block.zone).toBe('active');
      else expect(block.zone).toBe('idle');
    }

    const round3 = buildBlockGrid({ width, height, radiusSteps: steps, dispatchRound: 3 });
    for (const block of round3.blocks) {
      if (block.distancePx <= r5) expect(block.zone).toBe('checked');
      else if (block.distancePx <= visibleRadius) expect(block.zone).toBe('active');
      else expect(block.zone).toBe('idle');
    }
  });

  it('renders all blocks in the idle (not searched yet) zone when no radius data exists', () => {
    const noRadius = buildBlockGrid({ width: 480, height: 250, radiusSteps: null, dispatchRound: 2 });
    expect(noRadius.blocks.length).toBeGreaterThan(0);
    expect(noRadius.blocks.every((b) => b.zone === 'idle')).toBe(true);

    const emptyRadius = buildBlockGrid({ width: 480, height: 250, radiusSteps: [], dispatchRound: 1 });
    expect(emptyRadius.blocks.every((b) => b.zone === 'idle')).toBe(true);
  });

  it('computes ripple delays from 0s at home to 1.8s at the farthest block and respects maxBlocks cap', () => {
    const grid = buildBlockGrid({
      width: 900,
      height: 600,
      radiusSteps: [3, 5, 10],
      dispatchRound: 1,
      maxBlocks: 80,
    });

    expect(grid.blocks).toHaveLength(80);
    const center = grid.blocks.find((b) => b.isCenter);
    expect(center).toBeDefined();
    expect(center.rippleDelaySec).toBe(0);

    const maxDelay = Math.max(...grid.blocks.map((b) => b.rippleDelaySec));
    expect(maxDelay).toBeCloseTo(RIPPLE_MAX_DELAY_S, 6);
  });
});
