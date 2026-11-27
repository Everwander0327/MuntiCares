import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scanSource } from './lib/gate.mjs';

const FIXTURE = `
export const A = () => <div className="fixed inset-0 z-[9999]" />;
export const B = () => <div className="fixed inset-0 z-[10000]" />;
export const C = () => <div className="fixed inset-0 z-[99999]" />;
export const D = () => <div className="z-[10000] backdrop-blur-xs" />;
`;

let dir;

function scan(fixture) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-patterns-'));
  fs.writeFileSync(path.join(dir, 'Probe.jsx'), fixture, 'utf8');
  return scanSource(dir);
}

afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const hitsFor = (hits, id) => (hits[id] ?? []).length;

describe('gate 9 banned-class patterns', () => {
  it('catches every z-index escalation literal banned by DESIGN.md', () => {
    const hits = scan(FIXTURE);
    for (const banned of ['z-[9999]', 'z-[10000]', 'z-[99999]']) {
      const found = scan(`export const X = () => <div className="${banned}" />;`);
      expect(hitsFor(found, 'z-index-escalation'), `${banned} should be caught`).toBeGreaterThan(0);
    }
    expect(hitsFor(hits, 'z-index-escalation')).toBe(4);
  });

  it('catches backdrop-blur-xs, a utility Tailwind never emits', () => {
    const hits = scan(FIXTURE);
    expect(hitsFor(hits, 'backdrop-blur-xs')).toBe(1);
  });

  it('still catches the previously-covered shadow-xs and h-screen', () => {
    const hits = scan('export const X = () => <div className="h-screen shadow-xs" />;');
    expect(hitsFor(hits, 'shadow-xs')).toBe(1);
    expect(hitsFor(hits, 'h-screen')).toBe(1);
  });

  it('flags off-ramp arbitrary z-[N] values such as z-[60], z-[70], z-[75], while allowing named ramp utilities and standard Tailwind z-* classes', () => {
    for (const offRamp of ['z-[60]', 'z-[70]', 'z-[75]', 'z-[300]']) {
      const found = scan(`export const X = () => <div className="${offRamp}" />;`);
      expect(hitsFor(found, 'z-index-escalation'), `${offRamp} should be caught`).toBe(1);
    }
    const clean = scan(
      'export const Y = () => <div className="z-10 z-50 z-chrome z-popover z-dock z-shell z-overlay z-toast" />;'
    );
    expect(hitsFor(clean, 'z-index-escalation')).toBe(0);
  });
});
