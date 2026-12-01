/**
 * Guilloché seals: the fine interlaced line-work of banknotes and
 * certificates, which exists to make forgery hard. Every Pactum agreement gets
 * its own seal, derived deterministically from its on-chain id, so the same
 * agreement always shows the same seal and a different one never does.
 *
 * Geometry only; components/Seal.tsx renders it.
 */

export interface SealBand {
  /** SVG path data, one closed curve per strand. */
  strands: string[];
  tone: "line" | "accent";
  width: number;
}

export interface SealGeometry {
  bands: SealBand[];
  /** Radius of the microprint ring (viewBox units, centred on 0,0). */
  textRadius: number;
}

/** Deterministic byte stream from a hex seed (xorshift, re-seeded per byte). */
function bytesFrom(seedHex: string): () => number {
  const clean = seedHex.replace(/^0x/i, "").padEnd(64, "0");
  const seed: number[] = [];
  for (let i = 0; i < clean.length; i += 2) seed.push(parseInt(clean.slice(i, i + 2), 16) || 0);
  let i = 0;
  let x = (seed[0] << 24) ^ (seed[1] << 16) ^ (seed[2] << 8) ^ seed[3] ^ 0x9e3779b9;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const b = (seed[i++ % seed.length] ^ x) & 0xff;
    return b;
  };
}

const TAU = Math.PI * 2;
const f = (n: number) => n.toFixed(2);

function polarPath(r: (t: number) => number, points: number): string {
  let d = "";
  for (let k = 0; k <= points; k++) {
    const t = (k / points) * TAU;
    const rr = r(t);
    d += `${k === 0 ? "M" : "L"}${f(rr * Math.cos(t))} ${f(rr * Math.sin(t))}`;
  }
  return `${d}Z`;
}

export function sealGeometry(seedHex: string, detail: "full" | "compact" = "full"): SealGeometry {
  const next = bytesFrom(seedHex);
  const pick = (lo: number, hi: number) => lo + (next() % (hi - lo + 1));
  const full = detail === "full";
  const pts = full ? 420 : 140;

  // Outer rope: many fine petals, strands phase-shifted so they interlace.
  const outerPetals = pick(26, 42);
  const outerStrands = full ? pick(5, 7) : 3;
  const outer: string[] = [];
  for (let j = 0; j < outerStrands; j++) {
    const phase = (j / outerStrands) * (TAU / outerPetals);
    outer.push(polarPath((t) => 45 + 2.6 * Math.sin(outerPetals * t + phase * outerPetals), pts));
  }

  // Middle band: two frequencies beating against each other.
  const midA = pick(9, 17);
  const midB = pick(3, 7);
  const midStrands = full ? pick(7, 10) : 4;
  const middle: string[] = [];
  for (let j = 0; j < midStrands; j++) {
    const phase = (j / midStrands) * TAU;
    middle.push(polarPath((t) => 32 + 4.2 * Math.sin(midA * t + phase / midA) + 1.6 * Math.cos(midB * t - phase / 3), pts));
  }

  // Inner rosette: the lattice heart of the seal.
  const roseN = pick(5, 11);
  const roseM = pick(2, 4);
  const roseStrands = full ? pick(10, 14) : 5;
  const rosette: string[] = [];
  for (let j = 0; j < roseStrands; j++) {
    const phase = (j / roseStrands) * (TAU / roseN);
    rosette.push(polarPath((t) => 15 + 6.5 * Math.cos(roseN * (t + phase)) * Math.cos(roseM * t), pts));
  }

  return {
    bands: [
      { strands: outer, tone: "line", width: full ? 0.22 : 0.5 },
      { strands: middle, tone: "accent", width: full ? 0.2 : 0.5 },
      { strands: rosette, tone: "line", width: full ? 0.2 : 0.45 },
    ],
    textRadius: 39,
  };
}
