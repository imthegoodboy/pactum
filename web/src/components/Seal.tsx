import { useId, useMemo } from "react";
import { sealGeometry } from "../lib/seal";

interface Props {
  /** 32-byte hex seed: an agreement id (or the contract address on the home page). */
  seed: string;
  size?: number | string;
  detail?: "full" | "compact";
  /** Draw the line-work once, on mount. */
  draw?: boolean;
  /** Slowly turn the micro-printed ring (the home page). */
  turning?: boolean;
  /** Press the seal in like a stamp (when a signature has just been sealed). */
  stamp?: boolean;
  /** The seed micro-printed around the ring, as on a banknote. */
  microprint?: boolean;
  label?: string;
  className?: string;
}

export function Seal({
  seed,
  size = 200,
  detail = "full",
  draw = false,
  turning = false,
  stamp = false,
  microprint = true,
  label,
  className = "",
}: Props) {
  const geometry = useMemo(() => sealGeometry(seed, detail), [seed, detail]);
  const ringId = `ring-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const r = geometry.textRadius;
  const circumference = 2 * Math.PI * r;
  const print = `pactum ${seed.toLowerCase()}`;
  const classes = ["seal", draw && "draw", turning && "turning", stamp && "stamp", className].filter(Boolean).join(" ");

  return (
    <svg className={classes} viewBox="-50 -50 100 100" width={size} height={size} role="img" aria-label={label ?? `Seal derived from ${seed}`}>
      {geometry.bands.map((band, i) => (
        <g key={i} className={band.tone} fill="none" strokeWidth={band.width} strokeLinejoin="round">
          {band.strands.map((d, j) => (
            <path key={j} d={d} pathLength={1} />
          ))}
        </g>
      ))}
      {microprint && detail === "full" && (
        <g className="ring">
          <defs>
            <path id={ringId} d={`M 0 ${-r} a ${r} ${r} 0 1 1 0 ${2 * r} a ${r} ${r} 0 1 1 0 ${-2 * r}`} />
          </defs>
          <text fontSize="1.9" aria-hidden>
            <textPath href={`#${ringId}`} textLength={circumference - 2} lengthAdjust="spacing">
              {`${print}   ${print}   `}
            </textPath>
          </text>
        </g>
      )}
    </svg>
  );
}

/** A guilloché strip, generated from a seed (footer, section edges). */
export function GuillocheBand({ seed, height = 46, className = "" }: { seed: string; height?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9-]/g, "");
  const tile = useMemo(() => {
    const clean = seed.replace(/^0x/i, "").padEnd(8, "0");
    const b = (i: number) => parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
    const wavelength = 34 + (b(0) % 22);
    const strands = 5 + (b(1) % 3);
    const paths: string[] = [];
    for (let s = 0; s < strands; s++) {
      const phase = (s / strands) * Math.PI * 2;
      let d = "";
      for (let k = 0; k <= 32; k++) {
        const x = (k / 32) * wavelength;
        const y = height / 2 + (height / 2 - 3) * Math.sin((x / wavelength) * Math.PI * 2 + phase) * (0.55 + 0.45 * Math.cos(phase / 2));
        d += `${k === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
      }
      paths.push(d);
    }
    return { wavelength, paths };
  }, [seed, height]);
  return (
    <svg className={`guilloche-band ${className}`} width="100%" height={height} aria-hidden preserveAspectRatio="none">
      <defs>
        <pattern id={`${uid}-b`} width={tile.wavelength} height={height} patternUnits="userSpaceOnUse">
          {tile.paths.map((d, i) => (
            <path key={i} d={d} className={i % 2 ? "accent" : "line"} />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height={height} fill={`url(#${uid}-b)`} />
    </svg>
  );
}
