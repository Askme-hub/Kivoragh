import { Link } from "@tanstack/react-router";
import useEmblaCarousel from "embla-carousel-react";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Category } from "@/lib/categories";

// Permanent, first-party Kivora advertising. No database, approval, or CMS required.
const PROMOTIONS = [
  {
    id: "marketplace",
    label: "Kivora Ghana",
    title: "Everything you need, in one place.",
    description: "Discover everyday products from local shops.",
    cta: "Shop now",
    image: "/promotions/marketplace.webp",
    color: "#9c3505",
    text: "#ffffff",
    accent: "#ffdbaf",
    category: null,
    food: false,
  },
  {
    id: "tech",
    label: "Electronics & gadgets",
    title: "Upgrade your everyday.",
    description: "Explore phones, accessories and more.",
    cta: "Explore tech",
    image: "/promotions/tech.webp",
    color: "#0c1c3e",
    text: "#ffffff",
    accent: "#b9d6ff",
    category: { slug: "electronics", name: "Electronics" },
    food: false,
  },
  {
    id: "fashion",
    label: "Fashion & lifestyle",
    title: "Find your next favourite look.",
    description: "Discover shoes, bags and stylish essentials.",
    cta: "Shop fashion",
    image: "/promotions/fashion.webp",
    color: "#f6d7c8",
    text: "#4e211e",
    accent: "#8a3f33",
    category: { slug: "fashion", name: "Fashion" },
    food: false,
  },
  {
    id: "groceries",
    label: "Groceries",
    title: "Stock up on the everyday.",
    description: "Discover groceries and kitchen essentials.",
    cta: "Browse groceries",
    image: "/promotions/groceries.webp",
    color: "#465020",
    text: "#ffffff",
    accent: "#fce5a6",
    category: { slug: "groceries", name: "Groceries" },
    food: false,
  },
  {
    id: "food",
    label: "Kivora Food",
    title: "Something delicious awaits.",
    description: "Explore meals from local food vendors.",
    cta: "Explore food",
    image: "/promotions/food.webp",
    color: "#7d251c",
    text: "#ffffff",
    accent: "#ffe2a7",
    category: null,
    food: true,
  },
] as const;

const INTERVAL = 5500;
const CONTROL = "grid size-11 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary";

function PromotionArt({ promotion, first }: { promotion: (typeof PROMOTIONS)[number]; first: boolean }) {
  return (
    <>
      <div
        className="kivora-promo-copy relative z-10 flex min-w-0 flex-col items-start justify-center gap-2 px-4 py-5 sm:gap-3 sm:px-8 sm:py-7 lg:px-12"
        style={{ color: promotion.text }}
      >
        <span
          className="kivora-promo-label text-[10px] font-extrabold uppercase tracking-[0.11em] sm:text-xs"
          style={{ color: promotion.accent }}
        >
          {promotion.label}
        </span>
        <h2 className="kivora-promo-title max-w-[520px] text-[clamp(1.2rem,5vw,1.7rem)] font-extrabold leading-[1.08] tracking-tight sm:text-3xl lg:text-[2.7rem]">
          {promotion.title}
        </h2>
        <p className="kivora-promo-description max-w-sm text-[11px] leading-snug opacity-90 sm:text-sm lg:text-base">
          {promotion.description}
        </p>
        <span className="kivora-promo-cta mt-1 inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-extrabold text-[#202020] shadow-sm sm:min-h-11 sm:px-5 sm:text-sm">
          {promotion.cta}
          <ArrowRight size={15} aria-hidden="true" className="shrink-0" />
        </span>
      </div>
      <div className="pointer-events-none relative min-w-0 overflow-hidden" aria-hidden="true">
        <img
          src={promotion.image}
          alt=""
          width={1000}
          height={750}
          loading={first ? "eager" : "lazy"}
          fetchPriority={first ? "high" : "auto"}
          decoding="async"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover object-center"
          onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
        />
        <div
          className="absolute inset-y-0 left-0 w-[14%]"
          style={{ background: `linear-gradient(90deg, ${promotion.color}, transparent)` }}
        />
      </div>
    </>
  );
}

export function KivoraPromoSlider({ categories = [] }: { categories?: Category[] }) {
  const [viewportRef, api] = useEmblaCarousel({ loop: true, align: "start", duration: 26 });
  const sectionRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (!api) return;
    const select = () => setActive(api.selectedScrollSnap());
    const down = () => setDragging(true);
    const up = () => setDragging(false);
    select();
    api.on("select", select).on("reInit", select).on("pointerDown", down).on("pointerUp", up);
    return () => {
      api.off("select", select).off("reInit", select).off("pointerDown", down).off("pointerUp", up);
    };
  }, [api]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => setReducedMotion(media.matches);
    const visibility = () => setPageVisible(!document.hidden);
    motion();
    visibility();
    media.addEventListener("change", motion);
    document.addEventListener("visibilitychange", visibility);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.25 },
    );
    if (sectionRef.current) observer?.observe(sectionRef.current);
    return () => {
      observer?.disconnect();
      media.removeEventListener("change", motion);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const playing = !paused && !hovered && !focused && !dragging && visible && pageVisible && !reducedMotion;
  useEffect(() => {
    if (!api || !playing) return;
    const timer = window.setTimeout(() => api.scrollNext(), INTERVAL);
    return () => window.clearTimeout(timer);
  }, [api, active, playing]);

  return (
    <section
      ref={sectionRef}
      className="home-kivora-promo min-w-0"
      aria-label="Discover Kivora"
      aria-roledescription="carousel"
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setHovered(false); }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          if (event.key === "ArrowLeft") api?.scrollPrev(reducedMotion);
          else api?.scrollNext(reducedMotion);
        }
      }}
    >
      <div ref={viewportRef} className="kivora-promo-viewport overflow-hidden rounded-2xl">
        <div className="flex touch-pan-y">
          {PROMOTIONS.map((promotion, i) => {
            const category = promotion.category;
            const categoryName = category && (categories.find((c) => c.slug === category.slug)?.name || category.name);
            const content = <PromotionArt promotion={promotion} first={i === 0} />;
            const linkClass = "kivora-promo-card grid h-full min-h-[210px] grid-cols-[53%_47%] overflow-hidden rounded-2xl sm:min-h-[270px] sm:grid-cols-2 lg:min-h-[320px] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white";
            // Tapping a visible preview advances to it rather than navigating away.
            const previewClick = (event: MouseEvent<HTMLAnchorElement>) => {
              if (i !== active) {
                event.preventDefault();
                api?.scrollTo(i, reducedMotion);
              }
            };
            const style = { backgroundColor: promotion.color };
            return (
              <div
                key={promotion.id}
                className="kivora-promo-slide min-w-0 shrink-0 grow-0 basis-full"
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${PROMOTIONS.length}`}
                aria-hidden={i !== active}
              >
                {promotion.food ? (
                  <Link to="/food" tabIndex={i === active ? 0 : -1} onClick={previewClick} style={style} className={linkClass}>
                    {content}
                  </Link>
                ) : (
                  <Link to="/categories" search={categoryName ? { c: categoryName } : { view: "products" }} tabIndex={i === active ? 0 : -1} onClick={previewClick} style={style} className={linkClass}>
                    {content}
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="kivora-promo-controls relative flex items-center justify-center gap-0.5 sm:gap-2">
        <button type="button" className={"kivora-promo-arrow " + CONTROL} aria-label="Previous promotion" onClick={() => api?.scrollPrev(reducedMotion)}>
          <ChevronLeft size={19} />
        </button>
        {PROMOTIONS.map((promotion, i) => (
          <button
            key={promotion.id}
            type="button"
            aria-label={`Show ${promotion.label} promotion`}
            aria-current={i === active ? "true" : undefined}
            className="kivora-promo-dot grid h-11 w-7 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-primary"
            onClick={() => api?.scrollTo(i, reducedMotion)}
          >
            <span className={i === active ? "h-2 w-5 rounded-full bg-primary" : "h-2 w-2 rounded-full border border-foreground/65"} />
          </button>
        ))}
        <button type="button" className={"kivora-promo-arrow " + CONTROL} aria-label="Next promotion" onClick={() => api?.scrollNext(reducedMotion)}>
          <ChevronRight size={19} />
        </button>
        {!reducedMotion && (
          <button
            type="button"
            className={"kivora-promo-pause " + CONTROL}
            onClick={() => setPaused((value) => !value)}
            aria-label={paused ? "Play slideshow" : "Pause slideshow"}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
          </button>
        )}
      </div>
      <span className="sr-only" aria-live={playing ? "off" : "polite"}>
        {PROMOTIONS[active]?.label}, slide {active + 1} of {PROMOTIONS.length}
      </span>
    </section>
  );
}
