import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const sidebarSrc = readFileSync(resolve(here, "../components/Sidebar.tsx"), "utf8");
const tableSrc = readFileSync(resolve(here, "../components/TableHorizontalScroll.tsx"), "utf8");

describe("rolagem do menu e das tabelas — Nutrição", () => {
  it("o menu do desktop rola na coluna e a página não estica", () => {
    expect(sidebarSrc).not.toContain("deveEsticarPaginaPeloMenu");
    expect(sidebarSrc).not.toContain("desktopDonorH");
    expect(sidebarSrc).not.toMatch(/(^|\s)lg:fixed(\s|$)/);
    expect(sidebarSrc).toContain("lg:static");
    expect(sidebarSrc).toContain("min-h-0 flex-1 overflow-y-auto pb-2 scrollbar-thin");
    const layout = readFileSync(resolve(here, "../components/AppLayout.tsx"), "utf8");
    expect(layout).toContain("h-dvh max-h-dvh");
    expect(layout).toContain("overflow-y-auto");
  });

  it("a tabela não engole a rolagem vertical da página", () => {
    expect(tableSrc).toContain("root.scrollTop += dy");
    expect(tableSrc).toContain("overflowY !== \"hidden\"");
  });
});
