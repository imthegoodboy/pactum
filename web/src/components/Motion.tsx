import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** True once the element has scrolled into view (and stays true). */
export function useInView<T extends Element>(threshold = 0.2, rootMargin = "0px 0px -8% 0px") {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { threshold, rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold, rootMargin, inView]);
  return { ref, inView };
}

/**
 * How far an element has travelled through the viewport: 0 when its top
 * reaches the bottom of the screen, 1 when its bottom reaches `end` of the
 * screen height. Drives the scroll-linked pieces of the home page.
 */
export function useScrollProgress<T extends HTMLElement>(end = 0.35) {
  const ref = useRef<T>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      setProgress(1);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const start = vh; // top edge enters
      const stop = vh * end - r.height; // bottom edge reaches `end`
      const p = (start - r.top) / (start - stop);
      setProgress(Math.min(1, Math.max(0, p)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [end]);
  return { ref, progress };
}

/** Rise into place once, when scrolled into view. */
export function Reveal({
  children,
  delay = 0,
  as: Tag = "div",
  className = "",
  style,
}: {
  children: ReactNode;
  delay?: number;
  as?: "div" | "section" | "li" | "header" | "p" | "figure";
  className?: string;
  style?: CSSProperties;
}) {
  const { ref, inView } = useInView<HTMLDivElement>(0.15);
  return (
    <Tag
      ref={ref as never}
      className={`reveal ${inView ? "in" : ""} ${className}`}
      style={{ ...style, transitionDelay: inView ? `${delay}ms` : undefined }}
    >
      {children}
    </Tag>
  );
}

/** A headline whose lines rise out of a mask one after another, on load. */
export function RisingLines({ lines, className = "" }: { lines: string[]; className?: string }) {
  return (
    <span className={`rising ${className}`}>
      {lines.map((l, i) => (
        <span key={i} className="rising-line">
          <span style={{ animationDelay: `${120 + i * 110}ms` }}>{l}</span>
        </span>
      ))}
    </span>
  );
}
