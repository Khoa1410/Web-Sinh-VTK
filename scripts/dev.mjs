import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { wllamaAssets } from "./wllama-assets.mjs";

const root = new URL("../web/", import.meta.url);
const port = Number(process.env.PORT || 3000);
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
};

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  try {
    const { pathname } = new URL(request.url, "http://localhost");
    const file = pathname === "/" ? "index.html" : pathname.slice(1);
    const source = new URL(file, root);

    if (
      !source.href.startsWith(root.href) ||
      !(file === "index.html" || file === "so-sanh.html" || /^(bai-viet|gioi-thieu|kien-thuc|src|images)\//.test(file))
    ) {
      response.writeHead(404).end("Không tìm thấy trang.");
      return;
    }

    const content = await readFile(wllamaAssets.get(file) ?? source);
    response
      .writeHead(200, {
        "Content-Type":
          contentTypes[extname(source.pathname)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      })
      .end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    const status = ["ENOENT", "EISDIR", "ERR_INVALID_FILE_URL_PATH"].includes(
      error.code,
    )
      ? 404
      : 500;
    response.writeHead(status).end();
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(
    `Sinh học VTK đang chạy tại http://127.0.0.1:${server.address().port}`,
  );
});
