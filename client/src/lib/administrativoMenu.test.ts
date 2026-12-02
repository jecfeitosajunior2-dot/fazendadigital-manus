import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { menuItems } from "./data";

const here = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(resolve(here, "../App.tsx"), "utf8");
const pendente = readFileSync(resolve(here, "../pages/AdministrativoPendentePage.tsx"), "utf8");
const categorias = readFileSync(resolve(here, "../pages/CategoriasFinanceirasPage.tsx"), "utf8");
const pessoas = readFileSync(resolve(here, "../pages/FinancialPeoplePage.tsx"), "utf8");
const acesso = readFileSync(resolve(here, "../pages/AcessoContaPage.tsx"), "utf8");
const benfeitorias = readFileSync(resolve(here, "../pages/BenfeitoriasListPage.tsx"), "utf8");
const routerFinanceiro = readFileSync(resolve(here, "../../../server/financeiroV2Router.ts"), "utf8");

function filhos(grupo: string) {
  return menuItems.find(item => item.label === grupo)?.children ?? [];
}

describe("menu Administrativo", () => {
  it("segue a ordem pedida e tira a Visão Geral", () => {
    expect(filhos("Administrativo").map(item => item.label)).toEqual([
      "Fazendas",
      "Parceiros",
      "Categorias Financeiras",
      "Centro de Custos",
      "Usuários e Acessos",
    ]);
    expect(filhos("Administrativo").map(item => item.path)).toEqual([
      "/fazendas/lista-fazendas",
      "/financeiro/pessoas",
      "/administrativo/categorias-financeiras",
      "/administrativo/centros-de-custos",
      "/conta/acessos",
    ]);
    expect(filhos("Administrativo").map(item => item.label)).not.toContain("Visão Geral");
    expect(filhos("Administrativo").map(item => item.path)).not.toContain("/administrativo/visao-geral");
    expect(filhos("Administrativo").map(item => item.label)).not.toContain("Benfeitorias");
  });

  it("tira Fazendas da lateral e deixa o cadastro no Administrativo", () => {
    expect(menuItems.map(item => item.label)).not.toContain("Fazendas");
    expect(filhos("Administrativo").find(item => item.label === "Fazendas")?.path).toBe("/fazendas/lista-fazendas");
    const caminhos = menuItems.flatMap(item => [
      item.path,
      ...(item.children?.map(filho => filho.path) ?? []),
    ]);
    expect(caminhos).not.toContain("/fazendas/visao-geral");
    expect(caminhos).not.toContain("/fazendas/benfeitorias");
    expect(menuItems.map(item => item.label)).not.toContain("Acessos da conta");
    expect(menuItems.filter(item => item.path === "/conta/acessos")).toHaveLength(0);
  });

  it("a Visão Geral antiga vai para a lista de fazendas e não monta a página vazia", () => {
    const bloco = app.slice(
      app.indexOf('path="/administrativo/visao-geral"'),
      app.indexOf('path="/administrativo/visao-geral"') + 90,
    );
    expect(bloco).toContain("RedirectAdministrativoFazendas");
    expect(bloco).not.toContain("AdministrativeOverviewPage");
    expect(app).toContain('to="/fazendas/lista-fazendas"');
    expect(app).not.toContain("component={AdministrativeOverviewPage}");
    expect(app).toContain('path="/fazendas/lista-fazendas"');
    expect(app).toContain("component={FarmsListPage}");
    expect(app).toContain('path="/fazendas/cadastro"');
    expect(app).toContain("component={FarmRegistrationPage}");
  });

  it("pessoas, usuários e benfeitorias continuam nas páginas que já gravam", () => {
    expect(app).toContain('path="/financeiro/pessoas"');
    expect(app).toContain("component={FinancialPeoplePage}");
    expect(pessoas).toContain("trpc.pessoas.create");
    expect(pessoas).toContain("trpc.pessoas.update");
    expect(pessoas).toContain("Novo Parceiro");
    expect(app).toContain('path="/conta/acessos"');
    expect(app).toContain("component={AcessoContaPage}");
    expect(acesso).toContain("trpc.acesso.listarUsuarios");
    expect(acesso).toContain("trpc.acesso.permissoes");
    expect(acesso).toContain("trpc.acesso.fazendas");
    expect(app).toContain('path="/fazendas/benfeitorias"');
    expect(app).toContain("component={BenfeitoriasListPage}");
    expect(benfeitorias).toContain("trpc.benfeitorias.list");
  });

  it("categorias divide receitas e despesas e centros mostra a pesquisa e o botão", () => {
    expect(app).toContain('path="/administrativo/categorias-financeiras"');
    expect(app).toContain("component={CategoriasFinanceirasPage}");
    expect(app).toContain('path="/administrativo/centros-de-custos/cadastro"');
    expect(app).toContain('path="/administrativo/centros-de-custos"');
    expect(app.indexOf('path="/administrativo/centros-de-custos/cadastro"')).toBeLessThan(
      app.indexOf('path="/administrativo/centros-de-custos"'),
    );
    expect(app).toContain("component={CentrosCustoPendentePage}");
    expect(categorias).toContain("Categorias Financeiras");
    expect(categorias).toContain("Categorias de Receitas");
    expect(categorias).toContain("Categorias de Despesas");
    expect(categorias).toContain("arrow_drop_down");
    expect(categorias).toContain("arrow_right");
    expect(categorias).toContain("Adicionar subcategoria em");
    expect(categorias).toContain("Nova categoria de receitas");
    expect(categorias).toContain("Nova categoria de despesas");
    expect(categorias).toContain("EditActionIcon");
    expect(categorias).toContain("DeleteActionIcon");
    expect(categorias).toContain("placeholder=\"Subcategoria\"");
    expect(categorias).not.toContain("Nome do filho");
    expect(categorias).not.toContain("Adicionar filho");
    expect(categorias.match(/Nome da categoria/g)).toHaveLength(1);
    expect(categorias).toContain("trpc.financeiroV2.categoriasList");
    expect(categorias).toContain("trpc.financeiroV2.categoriasCreate");
    expect(categorias).not.toContain("Nada é gravado nesta página.");
    expect(pendente).toContain("Centro de Custos");
    expect(pendente).toContain('fontSize: "24px"');
    expect(pendente).toContain('fontWeight: 600');
    expect(pendente).toContain('color: "#172033"');
    expect(pendente).toContain("Buscar centro de custo");
    expect(pendente).toContain("Novo Centro de Custo");
    expect(pendente).toContain("Situação");
    expect(pendente).toContain("Ações");
    expect(pendente).toContain("trpc.financeiroV2.centrosList");
    expect(pendente).toContain("Cadastrar Centro de Custo");
    expect(pendente).toContain("rounded-full uppercase tracking-wide");
    expect(pendente).toContain("Informações gerais");
    expect(pendente).toContain("trpc.financeiroV2.centrosCreate");
    expect(pendente).toContain("trpc.financeiroV2.centrosRenomear");
    expect(pendente).toContain("Editar Centro de Custo");
    expect(pendente).toContain("CentroCustoListaAvisos");
    expect(pendente).toContain("Excluir");
    expect(pendente).not.toContain("Código");
    expect(pendente).not.toContain("Nada é gravado nesta página.");
    expect(routerFinanceiro).toContain("categoriasCreate:");
    expect(routerFinanceiro).toContain("centrosCreate:");
    expect(routerFinanceiro).toContain("PERMISSAO_CRIAR_FINANCEIRO");
  });
});
