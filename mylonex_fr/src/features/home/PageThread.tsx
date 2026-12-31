import { useEffect, useRef } from "react";
import { drawThread, layThread, moveThread, nearest, needleAt, pluck } from "./motion/page-thread";
import type { Thread } from "./motion/page-thread";
import "./styles/page-thread.css";

/** Extra canvas above and below the screen, so that the thread scrolls with the page itself. */
const SPARE = 200;

/** Runs down the page margins, sews along the edge of the navy section, and hangs across the others. */
function measureThread(main: HTMLElement): Thread | null {
  const bounds = main.getBoundingClientRect();
  const sections = Array.from(main.querySelectorAll<HTMLElement>(":scope > section:not(.landing-loom-intro)"));
  if (sections.length < 2 || !bounds.width) return null;
  const shell = main.querySelector(".container-shell")?.getBoundingClientRect();
  const margin = shell ? shell.left - bounds.left : 48;
  const inset = Math.max(14, Math.min(64, margin * .5));
  const start = sections[0].getBoundingClientRect().bottom - bounds.top - 210;
  const crossings = sections.slice(2).map(section => ({
    top: Math.round(section.getBoundingClientRect().top - bounds.top),
    sewn: !!section.previousElementSibling?.matches(".textile-journey"),
  }));
  return layThread(bounds.width, bounds.height, inset, start, crossings, window.innerHeight);
}

export default function PageThread() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const main = canvas?.closest("main");
    const g = canvas?.getContext("2d");
    if (!canvas || !main || !g || !window.ResizeObserver) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let thread: Thread | null = null;
    let layout = "";
    let stale = true;
    let frame = 0;
    let progress = -1;
    let canvasTop = -1;
    let mouse: [number, number] | null = null;
    let near = false;
    let drawn = "";

    const update = () => {
      frame = 0;
      const bounds = main.getBoundingClientRect();
      if (stale) {
        stale = false;
        const next = wide.matches ? measureThread(main) : null;
        const key = next ? JSON.stringify([next.width, next.height, next.keys, window.innerHeight, window.devicePixelRatio]) : "";
        if (key !== layout) {
          // Keep the needle at the same share of the thread when the page changes height.
          if (thread && next && progress >= 0) progress = progress / thread.points.length * next.points.length;
          layout = key;
          thread = next;
          canvasTop = -1;
          drawn = "";
        }
      }
      if (!thread) return;
      const view = -bounds.top, screen = window.innerHeight;
      const height = Math.min(thread.height, screen + SPARE * 2);
      const scale = Math.min(2, window.devicePixelRatio || 1);
      if (canvasTop < 0 || view < canvasTop && canvasTop > 0 || view + screen > canvasTop + height && canvasTop + height < thread.height) {
        canvasTop = Math.round(Math.max(0, Math.min(thread.height - height, view - SPARE)));
        const pixelWidth = Math.round(thread.width * scale), pixelHeight = Math.round(height * scale);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
          canvas.style.height = `${height}px`;
        }
        canvas.style.transform = `translateY(${canvasTop}px)`;
        drawn = "";
      }
      const top = canvasTop - 20, bottom = canvasTop + height + 20;
      const target = still.matches ? thread.points.length - 1 : needleAt(thread, view + screen * .66);
      const gap = target - progress;
      progress = progress < 0 || still.matches || Math.abs(gap) < .05 ? target : progress + gap * .13;
      const end = Math.floor(progress);
      let moving = 0;
      if (!still.matches) {
        const at: [number, number] | null = mouse && [mouse[0] - bounds.left, mouse[1] - bounds.top];
        const close = !!at && nearest(thread, at, end).distance < 90;
        moving = moveThread(thread, top, bottom, end, close ? at : null);
        near = close;
      }
      const state = `${progress.toFixed(2)}`;
      if (state !== drawn || moving > .004) {
        drawn = state;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.setTransform(scale, 0, 0, scale, 0, -canvasTop * scale);
        drawThread(g, thread, top, bottom, progress, !still.matches);
      }
      if (progress !== target || moving > .02) schedule();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const measure = () => { stale = true; schedule(); };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !thread) return;
      mouse = [event.clientX, event.clientY];
      const bounds = main.getBoundingClientRect();
      if (near || nearest(thread, [mouse[0] - bounds.left, mouse[1] - bounds.top], Math.floor(progress)).distance < 90) schedule();
    };
    const leave = () => { mouse = null; if (near) schedule(); };
    const press = (event: PointerEvent) => {
      if (!thread || still.matches || event.target instanceof Element && event.target.closest("a, button, input, select, textarea, label")) return;
      const bounds = main.getBoundingClientRect();
      const hit = nearest(thread, [event.clientX - bounds.left, event.clientY - bounds.top], Math.floor(progress));
      if (hit.distance > 30) return;
      pluck(thread, hit.index);
      schedule();
    };

    const resize = new ResizeObserver(measure);
    resize.observe(main);
    main.querySelectorAll(":scope > section").forEach(section => resize.observe(section));
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", measure);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", press, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    wide.addEventListener("change", measure);
    still.addEventListener("change", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", press);
      document.documentElement.removeEventListener("pointerleave", leave);
      wide.removeEventListener("change", measure);
      still.removeEventListener("change", schedule);
    };
  }, []);

  return (
    <div className="page-thread" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
