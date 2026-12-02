import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { IdentidadeUsuario } from "./_core/identidadeSessao";
import { appRouter } from "./routers";

const here = dirname(fileURLToPath(import.meta.url));

function pessoa(parcial: Partial<IdentidadeUsuario> & Pick<IdentidadeUsuario, "id" | "papel" | "titularUserId">): IdentidadeUsuario {
  return {
    openId: `ficticio-openid-${parcial.id}`,
    name: "Teste",
    email: null,
    role: parcial.papel === "principal" ? "admin" : "user",
    situacao: "ativo",
    sessionVersion: 0,
    ...parcial,
  };
}

function chamar(user: IdentidadeUsuario | null) {
  return appRouter.createCaller({ user, req: {} as never, res: {} as never });
}

function blocoDaExclusao() {
  const fonte = readFileSync(resolve(here, "routers.ts"), "utf8");
  const router = fonte.indexOf("const pastosRouter");
  const inicio = fonte.indexOf("deleteCheck: protectedProcedure", router);
  return fonte.slice(inicio, fonte.indexOf("importarCoordenadas: protectedProcedure", inicio));
}

describe("pastos.delete com vínculo", () => {
  it("a rota confere e só então exclui, espelhando o arquivo depois do banco", () => {
    const bloco = blocoDaExclusao();
    expect(bloco).toContain("pastosExclusao.conferir");
    expect(bloco).toContain("pastosExclusao.excluir");
    expect(bloco.indexOf("pastosExclusao.excluir")).toBeLessThan(bloco.indexOf("deleteLocalPasto"));
    expect(bloco).toContain("espelharPastoDepoisDoCommit");
    expect(bloco).not.toContain("localFallback");
    expect(bloco).toContain(".input(z.object({ id: z.number() }))");
    expect(bloco).not.toContain("temporariamente indisponível");
  });

  it("sessão inválida continua na autenticação, sem chegar no banco", async () => {
    await expect(chamar(null).pastos.delete({ id: 7 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("a entrada continua sendo só o número da subdivisão", async () => {
    await expect(chamar(pessoa({ id: 1, papel: "principal", titularUserId: 1 })).pastos.delete({} as { id: number })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("as duas telas conferem o vínculo antes de excluir", () => {
    const painel = readFileSync(resolve(here, "../client/src/components/FazendaSubdivisoesPanel.tsx"), "utf8");
    const folha = readFileSync(resolve(here, "../client/src/components/FarmPastosSheet.tsx"), "utf8");
    const lista = readFileSync(resolve(here, "../client/src/pages/BenfeitoriasListPage.tsx"), "utf8");
    expect(painel).toContain("trpc.pastos.delete.useMutation");
    expect(painel).toContain("pastos.deleteCheck.fetch");
    expect(painel).toContain("não pode ser excluída");
    expect(painel).toContain("será excluída");
    expect(painel).toContain("onError: e => toast.error(e.message)");
    expect(folha).toContain("pastos.deleteCheck.fetch");
    expect(folha).not.toContain('confirm("Remover este pasto?")');
    expect(lista).toContain("será excluída");
    expect(lista).toContain("trpc.benfeitorias.delete.useMutation");
  });
});
