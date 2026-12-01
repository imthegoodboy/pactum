import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * An anti-forgery border, as on cheques and certificates, generated from the
 * agreement id: wavelength, strand count and amplitude all come from the id,
 * so every agreement's frame is different and a copy-pasted frame from another
 * agreement would not match its seal.
 *
 * Rendered as an overlay on its (position: relative) parent. The heavy line
 * work lives in SVG patterns, so the frame stays light at any size.
 */
export function GuillocheFrame({ seed, inset = 10, band = 12 }: { seed: string; inset?: number; band?: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState<{ w: number; h: number }>();
  const uid = useId().replace(/[^a-zA-Z0-9-]/g, "");

  useLayoutEffect(() => {
    const parent = svg.current?.parentElement;
    if (!parent) return;
    const measure = () => setBox({ w: parent.offsetWidth, h: parent.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);

  const tile = useMemo(() => {
    const clean = seed.replace(/^0x/i, "").padEnd(8, "0");
    const b = (i: number) => parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
    const wavelength = 14 + (b(0) % 13); // 14–26 px
    const strands = 3 + (b(1) % 3); // 3–5
    const amp = band / 2 - 1.2 - (b(2) % 3) * 0.4;
    const paths: string[] = [];
    for (let s = 0; s < strands; s++) {
      const phase = (s / strands) * Math.PI * 2;
      let d = "";
      for (let x = 0; x <= wavelength; x += wavelength / 24) {
        const y = band / 2 + amp * Math.sin((x / wavelength) * Math.PI * 2 + phase);
        d += `${x === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
      }
      paths.push(d);
    }
    return { wavelength, paths };
  }, [seed, band]);

  const w = box?.w ?? 0;
  const h = box?.h ?? 0;
  const ready = w > 4 * (inset + band) && h > 4 * (inset + band);

  return (
    <svg ref={svg} className="guilloche-frame" width={w} height={h} aria-hidden>
      <defs>
        <pattern id={`${uid}-h`} width={tile.wavelength} height={band} patternUnits="userSpaceOnUse" x={inset} y={inset}>
          {tile.paths.map((d, i) => (
            <path key={i} d={d} className={i % 2 ? "accent" : "line"} />
          ))}
        </pattern>
        <pattern
          id={`${uid}-v`}
          width={tile.wavelength}
          height={band}
          patternUnits="userSpaceOnUse"
          patternTransform={`translate(${inset + band} ${inset}) rotate(90)`}
        >
          {tile.paths.map((d, i) => (
            <path key={i} d={d} className={i % 2 ? "accent" : "line"} />
          ))}
        </pattern>
      </defs>
      {ready && (
        <>
          <rect x={inset} y={inset} width={w - 2 * inset} height={band} fill={`url(#${uid}-h)`} />
          <rect x={inset} y={h - inset - band} width={w - 2 * inset} height={band} fill={`url(#${uid}-h)`} />
          <rect x={inset} y={inset + band} width={band} height={h - 2 * (inset + band)} fill={`url(#${uid}-v)`} />
          <rect x={w - inset - band} y={inset + band} width={band} height={h - 2 * (inset + band)} fill={`url(#${uid}-v)`} />
          {[
            [inset + band / 2, inset + band / 2],
            [w - inset - band / 2, inset + band / 2],
            [inset + band / 2, h - inset - band / 2],
            [w - inset - band / 2, h - inset - band / 2],
          ].map(([cx, cy], i) => (
            <g key={i} className="corner">
              <circle cx={cx} cy={cy} r={band / 2 + 1.5} />
              <circle cx={cx} cy={cy} r={band / 4} />
            </g>
          ))}
          <rect className="frame-rule" x={inset + band + 4} y={inset + band + 4} width={w - 2 * (inset + band + 4)} height={h - 2 * (inset + band + 4)} />
        </>
      )}
    </svg>
  );
}
