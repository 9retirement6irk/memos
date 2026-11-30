// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { readPageLinks, urlTarget } from "@/lib/pdfLinks";

// A two-section page made by Chromium: a link to the other section, a web page, a memo on
// notes.example.com, and a javascript: link (which Chromium drops); the second section links back.
const FIXTURE = join(__dirname, "fixtures/pdf/links.pdf");

describe("PDF links", () => {
  it("reads where each link on a page goes, and its area", async () => {
    const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(FIXTURE)) });
    const pdf = await task.promise;
    const first = await readPageLinks(pdf, await pdf.getPage(1), "https://notes.example.com");
    expect(first.map((link) => link.target)).toEqual([
      { kind: "page", page: 3 },
      { kind: "url", url: "https://example.com/page" },
      { kind: "memo", uid: "abc123" },
    ]);
    const box = first[0].box;
    expect(box.left).toBeGreaterThan(0);
    expect(box.top).toBeGreaterThan(0);
    expect(box.left + box.width).toBeLessThan(1);
    expect(box.top + box.height).toBeLessThan(0.1);
    expect((await readPageLinks(pdf, await pdf.getPage(3), "https://notes.example.com")).map((link) => link.target)).toEqual([
      { kind: "page", page: 1 },
    ]);
    await task.destroy();
  });

  it("follows only web and mail addresses, and opens this instance's memos in the app", () => {
    const origin = "https://notes.example.com";
    expect(urlTarget("https://notes.example.com/memos/AbC_9-x", origin)).toEqual({ kind: "memo", uid: "AbC_9-x" });
    expect(urlTarget("/memos/abc", origin)).toEqual({ kind: "memo", uid: "abc" });
    expect(urlTarget("https://other.example.com/memos/abc", origin)).toEqual({ kind: "url", url: "https://other.example.com/memos/abc" });
    expect(urlTarget("mailto:someone@example.com", origin)).toEqual({ kind: "url", url: "mailto:someone@example.com" });
    expect(urlTarget("javascript:alert(1)", origin)).toBeNull();
    expect(urlTarget("file:///etc/hosts", origin)).toBeNull();
  });
});
