import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const dist = resolve("dist");
const outputPath = resolve(dist, "cloudsentinel-demo.html");
let html = readFileSync(resolve(dist, "index.html"), "utf8");

html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, (tag) => {
  const asset = tag.match(/href="([^"]+\.css)"/)?.[1];
  if (!asset) return tag;
  const css = readFileSync(resolve(dist, asset.replace(/^\.?\//, "")), "utf8");
  return `<style>${css}</style>`;
});

html = html.replace(/<script\b[^>]*src="([^"]+\.js)"[^>]*><\/script>/g, (tag, asset) => {
  const javascript = readFileSync(resolve(dist, asset.replace(/^\.?\//, "")), "utf8");
  const type = tag.includes('type="module"') ? ' type="module"' : "";
  return `<script${type}>${javascript}</script>`;
});

writeFileSync(outputPath, html);
console.log(`Created ${outputPath}`);
