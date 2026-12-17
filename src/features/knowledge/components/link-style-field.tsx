"use client";

import { Button } from "@/components/ui/button";
import { humanizeToken } from "@/domain/contracts";
import type { LinkStyle } from "@/domain/graph";

const TONES = ["muted", "normal", "strong"] as const;
const DASHES = ["solid", "dashed"] as const;
const WEIGHTS = [1, 2, 3, 4] as const;

/** Monochromatic Self-String styling; no raw CSS is stored. */
export function LinkStyleField({
  style,
  onChange,
  disabled,
}: {
  style: LinkStyle;
  onChange: (style: LinkStyle) => void;
  disabled?: boolean;
}) {
  return (
    <div className="glass-inset rounded-2xl p-3">
      <div role="group" aria-label="Edge tone" className="flex items-center gap-1.5">
        <span className="label-mono w-16 text-subtle-foreground">Tone</span>
        {TONES.map((tone) => (
          <Button
            key={tone}
            type="button"
            variant={style.tone === tone ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={style.tone === tone}
            disabled={disabled}
            onClick={() => onChange({ ...style, tone })}
          >
            {humanizeToken(tone)}
          </Button>
        ))}
      </div>
      <div
        role="group"
        aria-label="Edge weight"
        className="mt-2 flex items-center gap-1.5"
      >
        <span className="label-mono w-16 text-subtle-foreground">Weight</span>
        {WEIGHTS.map((weight) => (
          <Button
            key={weight}
            type="button"
            variant={style.weight === weight ? "secondary" : "ghost"}
            size="icon-sm"
            aria-pressed={style.weight === weight}
            aria-label={`Edge weight ${weight}`}
            disabled={disabled}
            onClick={() => onChange({ ...style, weight })}
          >
            <span className="numeric text-ui-sm">{weight}</span>
          </Button>
        ))}
      </div>
      <div
        role="group"
        aria-label="Edge dash"
        className="mt-2 flex items-center gap-1.5"
      >
        <span className="label-mono w-16 text-subtle-foreground">Dash</span>
        {DASHES.map((dash) => (
          <Button
            key={dash}
            type="button"
            variant={style.dash === dash ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={style.dash === dash}
            disabled={disabled}
            onClick={() => onChange({ ...style, dash })}
          >
            {humanizeToken(dash)}
          </Button>
        ))}
      </div>
    </div>
  );
}
