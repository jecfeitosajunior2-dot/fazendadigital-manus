import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(resolve(here, "../pages/CompraDetalhePage.tsx"), "utf8");
const listagem = readFileSync(resolve(here, "../pages/ModulePages.tsx"), "utf8");
const app = readFileSync(resolve(here, "../App.tsx"), "utf8");
const animaisList = readFileSync(resolve(here, "../../../server/routers.ts"), "utf8");

describe("Compra detalhe — etapa de acompanhamento", () => {
  it("abre /compra-venda/compras/:id sem RFID, S3 ou Curral", () => {
    expect(app).toContain('path="/compra-venda/compras/:id"');
    expect(app).toContain("CompraDetalhePage");
    expect(page).not.toContain("At05");
    expect(page).not.toContain("TruTest");
    expect(page).not.toContain("useScaleReader");
    expect(page).not.toContain("curral");
    expect(page).not.toContain("Receber / Identificar animais");
    expect(page).toContain("Contas a pagar");
    expect(page).toContain("contasAPagarDetalhePath");
    expect(page).not.toContain("compraVendaCompraRecebimentoPath");
    expect(app).toContain('path="/compra-venda/compras/:id/recebimento"');
    expect(app).toContain("CompraRecebimentoPage");
  });

  it("não trata pendentes como animais cadastrados", () => {
    expect(page).toContain("Comprados");
    expect(page).toContain("Pendentes");
    expect(page).toContain("data.identificacao.situacaoLabel");
    expect(page).not.toContain("animais cadastrados");
    expect(page).not.toContain("Animal pendente");
  });

  it("listagem abre a ficha pelo fornecedor e mantém Cancelar, sem lixeira operacional", () => {
    const start = listagem.indexOf("export function PurchasesPage");
    const end = listagem.indexOf("const VENDA_FILTRO_SELECT_EMPTY");
    const chunk = listagem.slice(start, end);
    expect(chunk).toContain("compraVendaCompraDetalhePath");
    expect(chunk).toContain("text-[#0E7490]");
    expect(chunk).toContain("Cancelar compra");
    expect(chunk).toContain("compraVendaCompraEditarPath");
    expect(chunk).toContain("Identificar animais");
    expect(chunk).toContain("Documentos");
    expect(chunk).toContain("compraVendaCompraRecebimentoPath");
    expect(chunk).toContain("compraVendaCompraDocumentosPath");
    expect(chunk).toContain("compraTemIdentificacaoPendente");
    expect(chunk).not.toContain('label="Ver detalhes"');
    expect(chunk).toContain("Situação");
    expect(chunk).not.toContain(">Status<");
    expect(chunk).not.toContain('label="Excluir"');
    expect(chunk).not.toContain("DeleteActionIcon");
    expect(chunk).not.toContain("compras.delete");
  });

  it("detalhe mostra cancelamento e some o botão depois de cancelada", () => {
    expect(page).not.toContain("Cancelar Compra");
    expect(page).not.toContain("Editar");
    expect(page).toContain("Cancelamento");
    expect(page).not.toContain("Receber / Identificar animais");
  });

  it("ficha só visualiza o lançamento, no desenho da Nova Compra", () => {
    expect(page).toContain("Compra {data.id}");
    expect(page).toContain("Dados da Compra");
    expect(page).toContain("Forma de precificação");
    expect(page).toContain("Composição dos Animais");
    expect(page).toContain("Valores da Aquisição");
    expect(page).toContain("Condições de pagamento");
    expect(page).not.toContain("Peso total");
    expect(page).toContain("Preço médio");
    expect(page).toContain("data.grupos");
    expect(page).toContain("Custo médio/kg");
    expect(page).toContain("Custo total");
    expect(page).toContain("data.valores.custoMedioKg");
    expect(page).toContain("data.valores.custoTotal");
    expect(page).not.toContain("ListExportButtons");
    expect(page).not.toContain("Cancelar Compra");
    expect(page).toContain("somenteLeitura");
    expect(page).not.toContain("Status comercial");
    const situacao = page.slice(page.indexOf("Situação dos animais"), page.indexOf("Animais da Compra"));
    expect(situacao).toContain("Comprados");
    expect(situacao).toContain("Identificados");
    expect(situacao).toContain("Pendentes");
    expect(situacao).toContain("situacaoLabel");
    expect(situacao).not.toContain("Peso adquirido");
    expect(situacao).not.toContain("Aguardando identificação");
    expect(page).toContain("Animais da Compra");
    expect(page).toContain("Peso de entrada");
    expect(page).toContain("listarRecebimentos");
    expect(page).toContain("recebimentosVisiveisNaSecao");
    expect(page).not.toContain("Composição da compra");
  });

  it("não mostra Destino planejado", () => {
    expect(page).not.toContain("Destino planejado");
    expect(page).not.toContain("Lote e pasto representam");
    expect(page).not.toContain("data.loteNome");
    expect(page).not.toContain("data.pastoNome");
  });

  it("mostra Documentos com GTA e Nota Fiscal, sem Outros", () => {
    expect(page).toContain("CompraDocumentosSection");
    expect(page).toContain("data.documentos");
    expect(page).toContain("somenteLeitura");
    const docs = readFileSync(resolve(here, "../components/venda/VendaDocumentosSection.tsx"), "utf8");
    expect(docs).toContain('label: "GTA"');
    expect(docs).toContain('label: "Nota Fiscal"');
    expect(docs).toContain("Anexar PDF");
    expect(docs).toContain("Visualizar");
    expect(docs).toContain("somenteLeitura");
    expect(docs).toContain("onSelect={() => onBaixar(documento)}");
    expect(docs).toContain("/api/compras/documentos");
    expect(docs).toContain("compras.documentosAnexar");
    expect(docs).toContain("compras.documentosExcluir");
    expect(docs).toContain("A {operacaoLabel} em si não será alterada.");
    expect(docs).not.toContain("Outros documentos");
    expect(docs).not.toContain("outros");
    expect(page).not.toContain("Outros documentos");
    expect(page).not.toContain("Anexar PDF");
  });

  it("lista de animais não ganha registros por causa da compra", () => {
    const start = animaisList.indexOf("const animaisRouter");
    const listStart = animaisList.indexOf("list: protectedProcedure", start);
    const chunk = animaisList.slice(listStart, listStart + 4000);
    expect(chunk).not.toContain("compraGrupos");
    expect(chunk).not.toContain("insert(animais)");
    expect(chunk).toContain("from(animais)");
  });
});
