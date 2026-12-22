import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(resolve(here, "../pages/NovaCompraPage.tsx"), "utf8");
const confirmar = readFileSync(resolve(here, "../../../server/confirmarCompra.ts"), "utf8");
const receber = readFileSync(resolve(here, "../../../server/receberAnimalCompra.ts"), "utf8");

describe("Nova Compra — conferência do modal", () => {
  it("mostra o peso somado da composição no resumo, com formatação pt-BR", () => {
    expect(page).toContain("<span>Peso</span>");
    expect(page).toContain("formatarMetricaPeso");
    expect(page).toContain("avaliacao.calculado.pesoTotal");
  });

  it("grava a compra no botão da tela, sem janela de confirmação", () => {
    expect(page).toContain("Confirmar Compra");
    expect(page).toContain("confirmarNaoIdentificados");
    expect(page).toContain("Editar Compra");
    expect(page).toContain("Salvar alterações");
    expect(page).toContain("atualizarNaoIdentificados");
    expect(page).not.toContain("useConfirm");
    expect(page).not.toContain("confirmText:");
    expect(page).not.toContain("if (!ok) return;");
  });

  it("não pede lote nem pasto na aquisição", () => {
    expect(page).not.toContain("Destino no Rebanho");
    expect(page).not.toContain("Lote de destino");
    expect(page).not.toContain("Pasto de destino");
    expect(page).not.toContain("loteDestinoId");
    expect(page).not.toContain("pastoDestinoId");
    expect(page).not.toContain("Observações");
  });

  it("não exibe escolha de modo de identificação", () => {
    expect(page).not.toContain("Identificação dos Animais");
    expect(page).not.toContain("IDENTIFICAÇÃO DOS ANIMAIS");
    expect(page).not.toContain("Como os animais desta compra serão registrados?");
    expect(page).not.toContain("Animais identificados individualmente");
    expect(page).not.toContain("Animais ainda não identificados");
    expect(page).not.toContain("A identificação individual ainda não está disponível");
    expect(page).not.toContain("RadioGroup");
    expect(page).not.toContain("setModo");
    expect(page).toContain("MODO_IDENTIFICACAO_COMPRA_LEGADO");
    expect(page).toContain("Composição dos Animais");
    expect(page).toContain("Valores da Aquisição");
    expect(page).toContain("Condições de pagamento");
    expect(page).toContain("Documentos");
    expect(page).toContain("Anexar PDF");
    expect(page).toContain("documentosAnexar");
    expect(page).toContain("absolute h-0 w-0 opacity-0");
    expect(page).toContain("validarCondicaoPagamentoCompra");
    expect(page).toContain("Preço por kg");
    expect(page).toContain("grupo.preco");
    expect(page).not.toContain("setPreco");
    expect(page).toContain("adicionarGrupo");
    expect(page).toContain("+ Adicionar grupo");
    expect(page).toContain("style={estiloBotao}");
    expect(page).not.toContain("text-[11px] font-medium text-[#4ECDC4]");
    expect(page).toContain("sm:col-span-1 flex justify-start");
    expect(page).not.toContain("sm:col-span-1 flex justify-end");
    expect(page).toContain("Inter, sans-serif");
    expect(page).not.toContain("Fraunces");
    expect(page).not.toContain("Preencha os grupos e o preço para ver o cálculo.");
    expect(page).not.toContain("formatarMetricaQuantidade");
    expect(page).not.toContain("formatarMetricaValor");
    expect(page).toContain('cadastrarRotulo="Cadastrar fornecedor"');
    expect(page).not.toContain("+ Cadastrar fornecedor");
    expect(page).not.toContain("id=\"recebimento-brinco\"");
    expect(page).not.toContain("useAt05Reader");
    expect(page).not.toContain("useTruTestBleReader");
  });

  it("Confirmar Compra não cria animal; Recebimento grava origem comercial", () => {
    const confirmarFn = confirmar.slice(
      confirmar.indexOf("export async function confirmarCompraNaoIdentificados"),
      confirmar.indexOf("export async function atualizarCompraNaoIdentificados"),
    );
    expect(confirmarFn).not.toContain("insertAnimal");
    expect(confirmarFn).not.toContain("from(animais");
    expect(confirmarFn).toContain("compraGrupos");
    expect(confirmarFn).toContain("criarTituloCompraAnimaisNoTx");
    expect(confirmarFn).toContain("MODO_IDENTIFICACAO_COMPRA_LEGADO");
    expect(confirmar).toContain("MSG_COMPRA_EDITAR_COM_ANIMAIS");
    expect(receber).toContain("compraId: parsed.compraId");
    expect(receber).toContain("compraGrupoId: grupo.id");
    expect(receber).toContain("insertAnimal");
  });
});
