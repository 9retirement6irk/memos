import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark", "paper"]) {
  test(`${theme}: source mode stays transparent and rich code keeps its background`, async ({ page }, testInfo) => {
    await page.goto("/tests/browser/editor-style.html");
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);

    for (const id of ["empty-source", "filled-source"]) {
      await expect(page.locator(`#${id} > .mbe-source`)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }

    const code = page.locator("#rich-code > .mbe-block");
    await expect(code).toBeVisible();
    const expected = await code.evaluate(() => {
      const sample = document.createElement("div");
      sample.style.backgroundColor = "var(--mu-well)";
      document.body.append(sample);
      const color = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return color;
    });
    expect(expected).not.toBe("rgba(0, 0, 0, 0)");
    await expect(code).toHaveCSS("background-color", expected);
    await page.locator("main").screenshot({ path: testInfo.outputPath(`${theme}.png`) });
  });
}

test("coloured words follow the nearest opaque tile or the page theme", async ({ page }) => {
  await page.goto("/tests/browser/editor-style.html");
  const tiles = page.locator("#tiles");
  const lightBlue = "rgb(116, 192, 252)";
  const darkBlue = "rgb(25, 113, 194)";
  for (const theme of ["light", "dark", "extension"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.toggleAttribute("data-theme-dark", theme === "extension");
    }, theme);
    await expect(tiles.getByText("White tile", { exact: true })).toHaveCSS("color", darkBlue);
    await expect(tiles.getByText("Black tile", { exact: true })).toHaveCSS("color", lightBlue);
    await expect(tiles.getByText("No background", { exact: true })).toHaveCSS("color", theme === "light" ? darkBlue : lightBlue);
  }
});

test("rich memo text stays aligned when editing", async ({ page }) => {
  await page.goto("/tests/browser/editor-style.html");
  await expect(page.locator("#editing h2")).toBeVisible();
  const layouts = await page.locator("#reading, #editing").evaluateAll((roots) =>
    roots.map((root) => {
      let bottom = root.previousElementSibling!.getBoundingClientRect().bottom;
      const gaps = Array.from(root.children)
        .filter((block) => block.getBoundingClientRect().height > 0)
        .map((block) => {
          const rect = block.getBoundingClientRect();
          const gap = rect.top - bottom;
          bottom = rect.bottom;
          return gap;
        });
      const starts = Array.from(root.querySelectorAll(".mbe-list-item .mbe-content"), (item) => item.getBoundingClientRect().left);
      return { gaps, starts, height: root.getBoundingClientRect().height };
    }),
  );
  expect(layouts[0].gaps).toEqual([8, 6, 8, 8, 2, 12, 12, 12]);
  expect(layouts[0].starts[0]).toBe(layouts[0].starts[1]);
  expect(layouts[1]).toEqual(layouts[0]);
});
