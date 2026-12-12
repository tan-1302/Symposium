"use client";

import * as React from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";

/**
 * Workspace search field.
 *
 * Phase 01 renders the control and its focus shortcut only. Querying notes,
 * observations and tasks is intentionally out of scope until the data layer
 * exists; typing never issues a request.
 */
export function CommandSearch() {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [value, setValue] = React.useState("");

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() !== "k") return;

      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="relative w-full max-w-[320px]">
      <Search
        aria-hidden="true"
        strokeWidth={1.75}
        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground"
      />
      <Input
        ref={inputRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        type="search"
        placeholder="Search workspace"
        aria-label="Search workspace"
        autoComplete="off"
        spellCheck={false}
        className="h-8 pr-14 pl-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? null : (
        <Kbd
          aria-hidden="true"
          className="absolute top-1/2 right-1.5 -translate-y-1/2"
        >
          ⌘K
        </Kbd>
      )}
    </div>
  );
}
