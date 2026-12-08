import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
test("favicon URLs remain within the GitHub Pages project path and all files exist", () => {
  const tags = [
    ...html.matchAll(/<link\b[^>]*rel="(?:icon|apple-touch-icon)"[^>]*>/g),
  ].map((m) => m[0]);
  assert.equal(tags.length, 4);
  for (const tag of tags) {
    const href = tag.match(/href="([^"]+)"/)[1];
    const url = new URL(
      href,
      "https://shashikant994.github.io/arth-requirement-portal/",
    );
    assert.ok(
      url.pathname.startsWith("/arth-requirement-portal/public/icons/"),
    );
    assert.ok(existsSync(href.split("?")[0]));
    assert.equal(url.searchParams.get("v"), "1");
  }
});
test("SVG favicon uses self-contained outlines, not font-dependent Devanagari text", () => {
  const svg = readFileSync("public/icons/favicon.svg", "utf8");
  assert.match(svg, /<path /);
  assert.match(svg, /<circle /);
  assert.match(svg, /#2e1065/);
  assert.match(svg, /#f3c69f/);
  assert.doesNotMatch(
    svg,
    /<text\b|<script\b|<foreignObject\b|@font-face|<image\b|href=/,
  );
});
test("raster icons have correct sizes and ICO includes small Windows/Edge fallbacks", () => {
  for (const [file, size] of [
    ["favicon-16x16.png", 16],
    ["favicon-32x32.png", 32],
    ["apple-touch-icon.png", 180],
  ]) {
    const png = readFileSync("public/icons/" + file);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const ico = readFileSync("public/icons/favicon.ico");
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
});
