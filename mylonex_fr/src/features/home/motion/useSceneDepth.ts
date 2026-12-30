import { useEffect, useRef } from "react";

/** Gives layers of a scene different depths: writes the pointer position, -1 to 1, as --depth-x and --depth-y. */
export function useSceneDepth<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const scene = ref.current;
    const area = scene?.closest<HTMLElement>("section");
    if (!scene || !area) return;
    const query = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    const reset = () => {
      scene.style.removeProperty("--depth-x");
      scene.style.removeProperty("--depth-y");
    };
    const move = (event: PointerEvent) => {
      if (!query.matches || event.pointerType !== "mouse") return;
      const bounds = area.getBoundingClientRect();
      scene.style.setProperty("--depth-x", ((event.clientX - bounds.left) / bounds.width * 2 - 1).toFixed(3));
      scene.style.setProperty("--depth-y", ((event.clientY - bounds.top) / bounds.height * 2 - 1).toFixed(3));
    };
    area.addEventListener("pointermove", move, { passive: true });
    area.addEventListener("pointerleave", reset);
    query.addEventListener("change", reset);
    return () => {
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", reset);
      query.removeEventListener("change", reset);
    };
  }, []);

  return ref;
}
