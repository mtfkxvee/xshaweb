import { useEffect, useRef, useState } from "react";

export function AnimatedNumber({
  value,
  duration = 1200,
  formatter = (n: number) => n.toLocaleString("id-ID"),
  className = "",
}: {
  value: number;
  duration?: number;
  formatter?: (n: number) => string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(value);
  const started = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const animate = () => {
      if (started.current) return;
      started.current = true;
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        // ease-out cubic — quick start, gentle settle, matches the rest of
        // this UI's cubic-bezier(0.16, 1, 0.3, 1) easing family.
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplay(Math.round(value * eased));
        if (progress < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };

    // Already visible on first paint: keep the real number instead of
    // flashing it back to 0. The server-rendered HTML always carries the
    // real value (no more "0+" for crawlers or before hydration).
    if (el.getBoundingClientRect().top < window.innerHeight) {
      setDisplay(value);
      return;
    }

    // Off-screen: reset to 0 (not visible yet) and count up on scroll.
    setDisplay(0);

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          animate();
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, duration]);

  return (
    <span ref={ref} className={className}>
      {formatter(display)}
    </span>
  );
}
