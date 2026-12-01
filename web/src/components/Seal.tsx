import { useId, useMemo } from "react";
import { sealGeometry } from "../lib/seal";

interface Props {
  /** 32-byte hex seed: an agreement id (or the contract address on the home page). */
  seed: string;
  size?: number | string;
  detail?: "full" | "compact";
  /** Draw the line-work once, on mount (the home page's only animation). */
  draw?: boolean;
  /** The seed micro-printed around the ring, as on a banknote. */
  microprint?: boolean;
  label?: string;
  className?: string;
}

export function Seal({ seed, size = 200, detail = "full", draw = false, microprint = true, label, className = "" }: Props) {
  const geometry = useMemo(() => sealGeometry(seed, detail), [seed, detail]);
  const ringId = `ring-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const r = geometry.textRadius;
  const circumference = 2 * Math.PI * r;
  const print = `pactum ${seed.toLowerCase()}`;

  return (
    <svg
      className={`seal ${draw ? "draw" : ""} ${className}`}
      viewBox="-50 -50 100 100"
      width={size}
      height={size}
      role="img"
      aria-label={label ?? `Seal derived from ${seed}`}
    >
      {geometry.bands.map((band, i) => (
        <g key={i} className={band.tone} fill="none" strokeWidth={band.width} strokeLinejoin="round">
          {band.strands.map((d, j) => (
            <path key={j} d={d} pathLength={1} />
          ))}
        </g>
      ))}
      {microprint && detail === "full" && (
        <>
          <defs>
            <path id={ringId} d={`M 0 ${-r} a ${r} ${r} 0 1 1 0 ${2 * r} a ${r} ${r} 0 1 1 0 ${-2 * r}`} />
          </defs>
          <text fontSize="1.9" aria-hidden>
            <textPath href={`#${ringId}`} textLength={circumference - 2} lengthAdjust="spacing">
              {`${print}   ${print}   `}
            </textPath>
          </text>
        </>
      )}
    </svg>
  );
}
