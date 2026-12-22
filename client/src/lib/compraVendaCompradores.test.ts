import { describe, expect, it } from "vitest";
import { menuItems } from "./data";
import {
  COMPRA_VENDA_VENDA_NOVA_PATH,
  COMPRA_VENDA_VENDAS_PATH,
  COMPRA_VENDA_VISAO_GERAL_PATH,
  buildCompraVendaVisaoGeralRetorno,
  comRetornoCompraVendaVisaoGeral,
  compraVendaCompraDetalhePath,
  compraVendaCompraRecebimentoPath,
  compraVendaVendaDetalhePath,
  nomeCompradorPorId,
  opcoesComprador,
  parseRetornoCompraVendaVisaoGeral,
} from "./compraVendaCompradores";
import { CONSULTA_COMPRADORES_NOVA_VENDA } from "./compradoresListagem";
import { COMPRA_VENDA_COMPRADORES_LEGADO_PATH, FINANCEIRO_PESSOAS_PATH } from "./pessoasListagem";

const compraVenda = menuItems.find(item => item.label === "Compra e Venda");

describe("Compra e Venda — compradores ficam em Pessoas", () => {
  it("cadastro de comprador não é item da sidebar nem tela de Vendas", () => {
    const labels = compraVenda?.children?.map(c => c.label) ?? [];
    const paths = compraVenda?.children?.map(c => c.path) ?? [];
    expect(labels).not.toContain("Compradores");
    expect(paths).not.toContain(COMPRA_VENDA_COMPRADORES_LEGADO_PATH);
    expect(FINANCEIRO_PESSOAS_PATH).toBe("/financeiro/pessoas");
  });

  it("não coloca Compradores em Compras", () => {
    const paths = compraVenda?.children?.map(c => c.path) ?? [];
    expect(paths.some(p => p?.includes("/compras/compradores"))).toBe(false);
  });

  it("resolve o nome do comprador selecionado para gravar na venda", () => {
    const pessoas = [
      { id: 1, nome: "Frigorífico Norte" },
      { id: 2, nome: "  João da Silva  " },
    ];
    expect(nomeCompradorPorId(pessoas, "2")).toBe("João da Silva");
    expect(nomeCompradorPorId(pessoas, "")).toBe("");
    expect(nomeCompradorPorId(pessoas, "99")).toBe("");
  });

  it("monta opções de seleção estruturada", () => {
    expect(opcoesComprador([{ id: 7, nome: "Cooperativa X" }])).toEqual([
      { value: "7", label: "Cooperativa X" },
    ]);
  });

  it("expõe rotas de Nova Venda e detalhe sem Sessão no Curral", () => {
    expect(COMPRA_VENDA_VENDA_NOVA_PATH).toBe("/compra-venda/vendas/nova");
    expect(compraVendaVendaDetalhePath(12)).toBe("/compra-venda/vendas/12");
    expect(COMPRA_VENDA_VENDA_NOVA_PATH.startsWith(`${COMPRA_VENDA_VENDAS_PATH}/`)).toBe(true);
  });

  it("expõe Nova Compra e detalhe dentro de Compras", async () => {
    const { COMPRA_VENDA_COMPRA_NOVA_PATH, COMPRA_VENDA_COMPRAS_PATH } = await import("./compraVendaCompradores");
    expect(COMPRA_VENDA_COMPRA_NOVA_PATH).toBe("/compra-venda/compras/nova");
    expect(COMPRA_VENDA_COMPRA_NOVA_PATH.startsWith(`${COMPRA_VENDA_COMPRAS_PATH}/`)).toBe(true);
    expect(compraVendaCompraDetalhePath(1)).toBe("/compra-venda/compras/1");
    expect(compraVendaCompraRecebimentoPath(1)).toBe("/compra-venda/compras/1/recebimento");
    const { compraVendaCompraEditarPath } = await import("./compraVendaCompradores");
    expect(compraVendaCompraEditarPath(1)).toBe("/compra-venda/compras/1/editar");
    const { compraVendaCompraDocumentosPath } = await import("./compraVendaCompradores");
    expect(compraVendaCompraDocumentosPath(1)).toBe("/compra-venda/compras/1/documentos");
  });

  it("anexa retorno da Visão Geral na lista e no recebimento", () => {
    expect(buildCompraVendaVisaoGeralRetorno("3")).toBe(`${COMPRA_VENDA_VISAO_GERAL_PATH}?fazendaId=3`);
    const lista = comRetornoCompraVendaVisaoGeral(
      "/compra-venda/compras?identificacao=pendente&de=2026-09-01&ate=2026-09-30",
      "3",
    );
    expect(lista).toContain("retorno=");
    expect(parseRetornoCompraVendaVisaoGeral(new URL(lista, "http://local").searchParams.get("retorno"))).toBe(
      `${COMPRA_VENDA_VISAO_GERAL_PATH}?fazendaId=3`,
    );
    const rec = comRetornoCompraVendaVisaoGeral(compraVendaCompraRecebimentoPath(12), "3");
    expect(parseRetornoCompraVendaVisaoGeral(new URL(rec, "http://local").searchParams.get("retorno"))).toBe(
      `${COMPRA_VENDA_VISAO_GERAL_PATH}?fazendaId=3`,
    );
    const vendas = comRetornoCompraVendaVisaoGeral(COMPRA_VENDA_VENDAS_PATH, "3");
    expect(parseRetornoCompraVendaVisaoGeral(new URL(vendas, "http://local").searchParams.get("retorno"))).toBe(
      `${COMPRA_VENDA_VISAO_GERAL_PATH}?fazendaId=3`,
    );
    expect(parseRetornoCompraVendaVisaoGeral("/compra-venda/compras")).toBeNull();
    expect(parseRetornoCompraVendaVisaoGeral(null)).toBeNull();
  });

  it("consulta da Nova Venda não pede compradores inativos", () => {
    expect(CONSULTA_COMPRADORES_NOVA_VENDA).toEqual({ tipo: "cliente" });
    expect(Object.keys(CONSULTA_COMPRADORES_NOVA_VENDA)).not.toContain("incluirInativos");
  });
});
