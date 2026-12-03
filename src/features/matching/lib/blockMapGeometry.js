export const BLOCK_WIDTH = 34;
export const BLOCK_HEIGHT = 28;
export const BLOCK_RADIUS = 2;
export const LOCAL_STREET_GAP = 5;
export const ARTERIAL_GAP = 13;
export const ARTERIAL_EVERY = 4;
export const RIPPLE_MAX_DELAY_S = 1.8;
export const DEFAULT_MAX_BLOCKS = 360;

/**
 * Street gap after outward step `step` (1-indexed from the center block).
 * Local streets are 5px; every 4th street line in either direction is a 13px arterial.
 */
export function getStreetGap(step) {
  if (!Number.isInteger(step) || step < 1) return LOCAL_STREET_GAP;
  return step % ARTERIAL_EVERY === 0 ? ARTERIAL_GAP : LOCAL_STREET_GAP;
}

/**
 * Generates 1D block positions outward from index 0, where block 0 is
 * centered exactly on `containerSize / 2`, until the container span is covered.
 */
export function generateAxisPositions(containerSize, blockSize) {
  if (!Number.isFinite(containerSize) || containerSize <= 0 || blockSize <= 0) {
    return [];
  }

  const center = containerSize / 2;
  const halfBlock = blockSize / 2;
  const positions = [
    {
      index: 0,
      centerCoord: center,
      startCoord: center - halfBlock,
    },
  ];

  let offset = 0;
  let step = 1;
  while (true) {
    offset += blockSize + getStreetGap(step);
    if (offset - halfBlock >= center) {
      break;
    }
    positions.push(
      {
        index: -step,
        centerCoord: center - offset,
        startCoord: center - offset - halfBlock,
      },
      {
        index: step,
        centerCoord: center + offset,
        startCoord: center + offset - halfBlock,
      }
    );
    step += 1;
  }

  positions.sort((a, b) => a.index - b.index);
  return positions;
}

/**
 * Validates and sorts positive numeric radius steps (e.g. [3, 5, 10]).
 * Returns null when no real radius data is available.
 */
export function normalizeRadiusSteps(radiusSteps) {
  if (!Array.isArray(radiusSteps) || radiusSteps.length === 0) return null;
  const valid = radiusSteps
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (valid.length === 0) return null;
  return Array.from(new Set(valid)).sort((a, b) => a - b);
}

/**
 * Maps a block's pixel distance from home to its search zone:
 * - 'checked': inside the radius of rounds already finished (no one free)
 * - 'active': inside the current round's radius (marigold, searching now)
 * - 'idle': beyond the current round's radius, or when no radius data exists
 */
export function resolveBlockZone(distancePx, visibleRadiusPx, radiusSteps, dispatchRound) {
  const steps = normalizeRadiusSteps(radiusSteps);
  if (!steps || !Number.isFinite(visibleRadiusPx) || visibleRadiusPx <= 0) {
    return 'idle';
  }
  const round = Number(dispatchRound);
  if (!Number.isFinite(round) || round <= 0) {
    return 'idle';
  }

  const maxRadius = steps[steps.length - 1];
  const roundIndex = Math.floor(round) - 1;

  if (roundIndex >= steps.length) {
    return distancePx <= visibleRadiusPx ? 'checked' : 'idle';
  }

  const prevRadius = roundIndex > 0 ? steps[roundIndex - 1] : 0;
  const activeRadius = steps[roundIndex];
  const prevRadiusPx = (prevRadius / maxRadius) * visibleRadiusPx;
  const activeRadiusPx = (activeRadius / maxRadius) * visibleRadiusPx;

  if (prevRadius > 0 && distancePx <= prevRadiusPx) {
    return 'checked';
  }
  if (distancePx <= activeRadiusPx) {
    return 'active';
  }
  return 'idle';
}

/**
 * Builds the full 2D barangay block layout for a given container size,
 * capped to `maxBlocks` closest to home for performance.
 */
export function buildBlockGrid({
  width,
  height,
  radiusSteps = null,
  dispatchRound = 1,
  maxBlocks = DEFAULT_MAX_BLOCKS,
}) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      blocks: [],
      visibleRadiusPx: 0,
      farthestDistancePx: 0,
      center: { x: 0, y: 0 },
    };
  }

  const cols = generateAxisPositions(width, BLOCK_WIDTH);
  const rows = generateAxisPositions(height, BLOCK_HEIGHT);
  const centerX = width / 2;
  const centerY = height / 2;
  const visibleRadiusPx = Math.hypot(centerX, centerY);
  const normalizedSteps = normalizeRadiusSteps(radiusSteps);

  let blocks = [];
  for (const row of rows) {
    for (const col of cols) {
      const distancePx = Math.hypot(col.centerCoord - centerX, row.centerCoord - centerY);
      blocks.push({
        key: `${col.index}:${row.index}`,
        col: col.index,
        row: row.index,
        left: col.startCoord,
        top: row.startCoord,
        centerX: col.centerCoord,
        centerY: row.centerCoord,
        width: BLOCK_WIDTH,
        height: BLOCK_HEIGHT,
        distancePx,
        isCenter: col.index === 0 && row.index === 0,
      });
    }
  }

  const cap = Number.isInteger(maxBlocks) && maxBlocks > 0 ? maxBlocks : DEFAULT_MAX_BLOCKS;
  if (blocks.length > cap) {
    blocks.sort(
      (a, b) =>
        a.distancePx - b.distancePx ||
        Math.abs(a.row) - Math.abs(b.row) ||
        Math.abs(a.col) - Math.abs(b.col)
    );
    blocks = blocks.slice(0, cap);
  }

  let farthestDistancePx = 0;
  for (const block of blocks) {
    if (block.distancePx > farthestDistancePx) {
      farthestDistancePx = block.distancePx;
    }
  }

  const resolvedBlocks = blocks.map((block) => ({
    ...block,
    zone: resolveBlockZone(block.distancePx, visibleRadiusPx, normalizedSteps, dispatchRound),
    rippleDelaySec:
      farthestDistancePx > 0
        ? (block.distancePx / farthestDistancePx) * RIPPLE_MAX_DELAY_S
        : 0,
  }));

  return {
    blocks: resolvedBlocks,
    visibleRadiusPx,
    farthestDistancePx,
    center: { x: centerX, y: centerY },
  };
}
