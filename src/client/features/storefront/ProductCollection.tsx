import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

export function ProductCollection({
  carousel,
  children,
}: {
  carousel: boolean;
  children: React.ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const updateEdges = () => {
    const element = track.current;
    if (element)
      setEdges({
        start: element.scrollLeft <= 2,
        end:
          element.scrollLeft + element.clientWidth >= element.scrollWidth - 2,
      });
  };
  useEffect(() => {
    const element = track.current;
    if (!carousel || !element) return;
    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(element);
    return () => observer.disconnect();
  }, [carousel, React.Children.count(children)]);
  const move = (direction: number) => {
    const element = track.current;
    if (element)
      element.scrollBy({
        left: direction * element.clientWidth,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  };
  if (!carousel) return <div className="store-product-grid">{children}</div>;
  return (
    <section
      className="featured-carousel"
      aria-label="Productos destacados"
      aria-roledescription="carrusel"
    >
      <div
        id="featured-products"
        role="group"
        className="featured-track"
        ref={track}
        onScroll={updateEdges}
        tabIndex={0}
        aria-label="Desliza para explorar los productos destacados"
      >
        {children}
      </div>
      <div className="featured-controls">
        <button
          className="icon-button"
          aria-label="Destacados anteriores"
          aria-controls="featured-products"
          disabled={edges.start}
          onClick={() => move(-1)}
        >
          <ArrowLeft size={18} />
        </button>
        <span>{React.Children.count(children)} productos seleccionados</span>
        <button
          className="icon-button"
          aria-label="Siguientes destacados"
          aria-controls="featured-products"
          disabled={edges.end}
          onClick={() => move(1)}
        >
          <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}
