import { cp, mkdir } from "node:fs/promises";
import { wllamaAssets } from "./wllama-assets.mjs";

const source = new URL("../web/", import.meta.url);
const output = new URL("../dist/", import.meta.url);

await mkdir(output, { recursive: true });
await Promise.all(
  ["index.html", "so-sanh.html", "bai-viet", "gioi-thieu", "kien-thuc", "src", "images"].map((name) =>
    cp(new URL(name, source), new URL(name, output), { recursive: true }),
  ),
);
await Promise.all(
  Array.from(wllamaAssets, async ([path, asset]) => {
    const destination = new URL(path, output);
    await mkdir(new URL(".", destination), { recursive: true });
    await cp(asset, destination);
  }),
);

console.log("Đã tạo bản web tĩnh trong dist/.");
