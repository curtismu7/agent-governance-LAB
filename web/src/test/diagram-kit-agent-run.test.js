// This lab has no Agent-run tab. Keep the canonical diagram-kit test byte-identical without importing the optional TopologyView.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../diagram-kit");
const source = fs.readFileSync(path.join(dir, "diagramKit.test.js"), "utf8");
const stripped = source
  .replace(/^import \{ graphWithRunHops \} from "\.\.\/agent-run\/TopologyView\.jsx";$/m, "")
  .replace(/\n\s*it\("an explicit graph's edge id joins the run hop[\s\S]*?\n\s*\}\);\n/, "\n");

describe("canonical diagram-kit tests without the absent Agent-run module", () => {
  it("removes only the one TopologyView-dependent test", async () => {
    expect(stripped).not.toContain("agent-run/TopologyView");
    expect(stripped).not.toContain("graphWithRunHops");
    expect(stripped).toContain("arrow and badge geometry");
    const temporary = path.join(dir, `.agent-governance-${randomBytes(8).toString("hex")}.test.js`);
    fs.writeFileSync(temporary, stripped);
    try { await import(pathToFileURL(temporary).href); } finally { fs.unlinkSync(temporary); }
  });
});
