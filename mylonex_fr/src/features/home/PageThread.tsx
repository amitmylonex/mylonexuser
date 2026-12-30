import { useEffect, useRef, useState } from "react";
import "./styles/page-thread.css";

const yarns = [
  { shade: "#3b7d28", body: "#7AD859", light: "#d3f5c6", turn: Math.PI },
  { shade: "#0f1c96", body: "#233DFF", light: "#9dabff", turn: 0 },
];

type Drawing = { width: number; height: number; paths: string[] };

/** Runs down the page margins and crosses in the empty space at the top of each section. */
function layThread(main: HTMLElement): Drawing | null {
  const bounds = main.getBoundingClientRect();
  const sections = Array.from(main.querySelectorAll<HTMLElement>(":scope > section:not(.landing-loom-intro)"), section => section.getBoundingClientRect());
  if (sections.length < 2 || !bounds.width) return null;
  const shell = main.querySelector(".container-shell")?.getBoundingClientRect();
  const margin = shell ? shell.left - bounds.left : 48;
  const inset = Math.max(14, Math.min(64, margin * .5));
  const sides = [inset, bounds.width - inset];
  const start = sections[0].bottom - bounds.top - 210;
  const end = bounds.height;
  const crossings = sections.slice(2).map((section, index) => ({
    from: section.top - bounds.top + 10, to: section.top - bounds.top + 88, side: index % 2,
  }));
  const last = sides[crossings.length % 2];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const position = (y: number) => {
    if (y < start + 190) return -40 + (sides[0] + 40) * smooth(Math.max(0, (y - start) / 190));
    for (const { from, to, side } of crossings) {
      if (y < from) return sides[side];
      if (y < to) return sides[side] + (sides[1 - side] - sides[side]) * smooth((y - from) / (to - from));
    }
    const leaving = Math.max(0, (y - (end - 170)) / 170);
    return last + (last > bounds.width / 2 ? 1 : -1) * 110 * smooth(leaving);
  };
  const paths = yarns.map(({ turn }) => {
    let path = "";
    for (let y = start; y <= end; y += crossings.some(({ from, to }) => y >= from - 4 && y <= to) ? 1.5 : 7) {
      // Two yarns loosely twisted together, hanging with a little slack.
      const slack = Math.sin(y / 190) * Math.min(6, inset * .28);
      const x = position(y) + slack + Math.sin(y / 21 + turn) * 2.7;
      path += `${path ? "L" : "M"}${x.toFixed(1)} ${(y + Math.cos(y / 21 + turn) * .8).toFixed(1)}`;
    }
    return path;
  });
  return { width: bounds.width, height: bounds.height, paths };
}

export default function PageThread() {
  const svg = useRef<SVGSVGElement>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null);

  useEffect(() => {
    const main = svg.current?.closest("main");
    if (!main || !window.ResizeObserver) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let stale = true;
    const update = () => {
      frame = 0;
      if (!svg.current) return;
      if (stale) {
        stale = false;
        const next = wide.matches ? layThread(main) : null;
        setDrawing(old => old && next && old.width === next.width && old.paths[0] === next.paths[0] ? old : next);
      }
      const drawn = window.innerHeight * .66 - main.getBoundingClientRect().top;
      svg.current.style.clipPath = still.matches ? "none" : `inset(0 0 calc(100% - ${Math.max(0, drawn).toFixed(0)}px) 0)`;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const measure = () => { stale = true; schedule(); };
    const resize = new ResizeObserver(measure);
    resize.observe(main);
    main.querySelectorAll(":scope > section").forEach(section => resize.observe(section));
    window.addEventListener("scroll", schedule, { passive: true });
    wide.addEventListener("change", measure);
    still.addEventListener("change", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("scroll", schedule);
      wide.removeEventListener("change", measure);
      still.removeEventListener("change", schedule);
    };
  }, []);

  return (
    <svg ref={svg} className="page-thread" aria-hidden="true" focusable="false"
      viewBox={drawing ? `0 0 ${drawing.width} ${drawing.height}` : undefined}>
      {drawing?.paths.map((path, index) => (
        <g key={yarns[index].body}>
          <path d={path} stroke={yarns[index].shade} strokeWidth="3.4" />
          <path d={path} stroke={yarns[index].body} strokeWidth="2.3" />
          <path d={path} stroke={yarns[index].light} strokeWidth=".9" strokeDasharray="2 2.6" />
        </g>
      ))}
    </svg>
  );
}
