import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = resolve(__dirname, "../src");
const aeroCss = readFileSync(resolve(src, "themes/aero/aero.css"), "utf8");

describe("a memo open on its own page in Aero", () => {
  it("lies straight and doesn't lift under the pointer, after the tilt and hover rules it overrides", () => {
    const flat = aeroCss.indexOf("& [data-memo-card][data-memo-standalone],");
    expect(flat).toBeGreaterThan(-1);
    const rule = aeroCss.slice(flat, aeroCss.indexOf("}", flat));
    expect(rule).toContain("& [data-memo-card][data-memo-standalone]:hover {");
    expect(rule).toContain("--tilt: 0deg;");
    expect(rule).toContain("transform: none;");
    // Same specificity as the tilt cycle and more than the hover lift, so it has to come after them.
    expect(flat).toBeGreaterThan(aeroCss.lastIndexOf("--tilt: -0.3deg;"));
    expect(flat).toBeGreaterThan(aeroCss.indexOf("& [data-memo-card]:hover {"));
  });

  it("is the memo the detail page shows, and only that one", () => {
    const detail = readFileSync(resolve(src, "pages/MemoDetail.tsx"), "utf8");
    expect(detail.match(/^\s+standalone$/gm)).toHaveLength(1);
    const view = readFileSync(resolve(src, "components/MemoView/MemoView.tsx"), "utf8");
    expect(view).toContain('data-memo-standalone={standalone ? "" : undefined}');
  });
});
