import { cn } from "@/lib/utils";

interface WealthCatalystLogoProps {
  className?: string;
  iconOnly?: boolean;
  size?: "sm" | "md" | "lg";
}

export function WealthCatalystLogo({
  className,
  iconOnly = false,
  size = "md",
}: WealthCatalystLogoProps) {
  const iconSize = {
    sm: "size-7",
    md: "size-8.5",
    lg: "size-10",
  }[size];

  const textSize = {
    sm: "text-base",
    md: "text-[17px]",
    lg: "text-xl",
  }[size];

  return (
    <div className={cn("flex items-center gap-2.5 select-none", className)}>
      {/* Precision Geometric Gold Catalyst Emblem */}
      <div
        className={cn(
          "relative grid place-items-center rounded-xl bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 p-[1px] shadow-[0_0_20px_-4px_rgba(212,175,55,0.4)] transition-transform duration-300 hover:scale-[1.03]",
          iconSize,
        )}
      >
        <div className="flex h-full w-full items-center justify-center rounded-[11px] bg-zinc-950">
          <svg
            viewBox="0 0 32 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="size-[62%]"
          >
            <defs>
              <linearGradient id="wcGoldGrad" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FCE588" />
                <stop offset="45%" stopColor="#D4AF37" />
                <stop offset="100%" stopColor="#AA7C11" />
              </linearGradient>
              <linearGradient id="wcFacetGrad" x1="0" y1="16" x2="32" y2="16" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFF2B2" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.4" />
              </linearGradient>
            </defs>

            {/* Faceted Geometric Catalyst diamond crest */}
            <path
              d="M16 3L28 9.5V22.5L16 29L4 22.5V9.5L16 3Z"
              stroke="url(#wcGoldGrad)"
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
            {/* Catalyst Inner Dynamic Hex/Wings */}
            <path
              d="M8.5 12L16 7L23.5 12L16 17L8.5 12Z"
              fill="url(#wcFacetGrad)"
              opacity="0.9"
            />
            <path
              d="M16 17.5V27M8.5 12.5V20L16 24.5L23.5 20V12.5"
              stroke="url(#wcGoldGrad)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      {!iconOnly && (
        <div className="flex flex-col leading-none">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "font-extrabold tracking-tight text-foreground font-sans",
                textSize,
              )}
            >
              Wealth<span className="bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 bg-clip-text text-transparent font-medium">Catalyst</span>
            </span>
          </div>
          <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80 mt-0.5">
            Financial Intelligence
          </span>
        </div>
      )}
    </div>
  );
}
