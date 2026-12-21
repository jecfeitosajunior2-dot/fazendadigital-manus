import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MSG_FIN_CONTA_INATIVA,
  MSG_FIN_CONTA_NAO_ENCONTRADA,
  MSG_FIN_SALDO_INSUFICIENTE,
  MSG_FIN_TRANSFERENCIA_MESMA_CONTA,
  MSG_FIN_VALOR_POSITIVO,
} from "@shared/financeiroNucleo";
import {
  MSG_EXTRATO_V2_SEM_SALDO_ACUMULADO,
  PREFIXO_CHAVE_TRANSFERENCIA,
  contaVisivelNaFazenda,
  contasParaListagemCaixa,
  contasParaTransferenciaNaFazenda,
  caminhoCadastroParceiroDaConciliacao,
  caminhoListaDaLupaPendente,
  caminhoPendentesDaConciliacao,
  comRetornoConciliacao,
  contextoLupaDaQuery,
  diferencaConciliacao,
  retornoParceiroDaConciliacao,
  contasDestinoTransferencia,
  pedidoTransferenciaDaLinhaPendente,
  retornoConciliacaoDaQuery,
  rotuloContaTransferenciaPendente,
  deslocarMesExtrato,
  exibirSelectFazendaCaixa,
  deveOmitirSaldoAcumulado,
  limitesMesExtrato,
  novaChaveIdempotenciaTransferencia,
  movimentosVisiveisNoExtrato,
  ordenarMovimentosExtrato,
  origemMovimentoExtrato,
  periodoExtratoValido,
  resumoTransferenciaCaixa,
  rotuloDirecaoExtrato,
  textoVisivelExtratoBanco,
  resumoSistemaConciliacao,
  rotuloTransferenciaExtrato,
  caminhoLancamentoDoExtrato,
  pedidoLancamentoDoExtrato,
  validarEdicaoContaV2,
  validarTransferenciaCaixaV2,
  type MovimentoExtratoV2,
} from "./caixaBancosV2";
import { avisoDaSelecaoConciliacao, somarCaixaConciliacao } from "@shared/conciliacaoLupaTitulos";
import { type ContaFinanceiraV2Oficial } from "./contasFinanceirasV2";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(resolve(here, "../pages/ContasFinanceirasV2Page.tsx"), "utf8");
const extratoPage = readFileSync(resolve(here, "../pages/ContasFinanceirasV2ExtratoPage.tsx"), "utf8");
const cadastro = readFileSync(resolve(here, "../pages/ContasFinanceirasV2CadastroPage.tsx"), "utf8");
const correcaoSaldo = readFileSync(resolve(here, "../components/CorrigirSaldoInicialDialog.tsx"), "utf8");
const router = readFileSync(resolve(here, "../../../server/financeiroV2Router.ts"), "utf8");
const nucleo = readFileSync(resolve(here, "../../../server/financeiroNucleo.ts"), "utf8");
const legadoRouter = readFileSync(resolve(here, "../../../server/routers.ts"), "utf8");

function conta(parcial: Partial<ContaFinanceiraV2Oficial> = {}): ContaFinanceiraV2Oficial {
  return {
    id: 1,
    userId: 10,
    nome: "Caixa",
    tipo: "caixa",
    banco: null,
    agencia: null,
    numeroConta: null,
    saldoAbertura: "0.00",
    dataSaldoAbertura: "2026-01-01",
    ativa: true,
    saldoAtual: 5000,
    ...parcial,
  };
}

function movimento(parcial: Partial<MovimentoExtratoV2> = {}): MovimentoExtratoV2 {
  return {
    id: 1,
    userId: 10,
    contaId: 1,
    dataMovimento: "2026-03-10",
    direcao: "saida",
    natureza: "transferencia_saida",
    valor: "100.00",
    descricao: "Transferência",
    ...parcial,
  };
}

describe("caixaBancosV2 — extrato", () => {
  it("ordena por data e id e diferencia entrada e saída", () => {
    const lista = ordenarMovimentosExtrato([
      movimento({ id: 20, dataMovimento: "2026-03-10", direcao: "entrada", natureza: "recebimento" }),
      movimento({ id: 11, dataMovimento: "2026-03-02" }),
      movimento({ id: 12, dataMovimento: "2026-03-10" }),
    ]);
    expect(lista.map(m => m.id)).toEqual([11, 12, 20]);
    expect(rotuloDirecaoExtrato("entrada")).toBe("Entrada");
    expect(rotuloDirecaoExtrato("saida")).toBe("Saída");
    expect(origemMovimentoExtrato(movimento({ transferenciaId: 7 }))).toBe("Transferência #7");
    expect(origemMovimentoExtrato(movimento({ liquidacaoId: 3, transferenciaId: null }))).toBe("Liquidação #3");
  });

  it("esconde o estorno e o lançamento que ele cancelou", () => {
    const visiveis = movimentosVisiveisNoExtrato([
      movimento({ id: 1, natureza: "pagamento", direcao: "saida", valor: "1662.00" }),
      movimento({ id: 2, natureza: "pagamento", direcao: "saida", valor: "136.00" }),
      movimento({ id: 3, natureza: "estorno_pagamento", direcao: "entrada", valor: "1662.00", movimentoOriginalId: 1 }),
      movimento({ id: 4, natureza: "estorno_recebimento", direcao: "saida", valor: "50.00", movimentoOriginalId: null }),
    ]);
    expect(visiveis.map(item => item.id)).toEqual([2]);
  });

  it("esconde a transferência estornada e o estorno dela", () => {
    const visiveis = movimentosVisiveisNoExtrato([
      movimento({ id: 1, transferenciaId: 7, transferenciaEstado: "confirmada" }),
      movimento({ id: 2, transferenciaId: 8, transferenciaEstado: "estornada" }),
      movimento({ id: 3, transferenciaId: 9, transferenciaEstado: "confirmada", transferenciaOriginalId: 8 }),
    ]);
    expect(visiveis.map(item => item.id)).toEqual([1]);
    expect(extratoPage).toContain("transferenciaEstornar");
    expect(extratoPage).toContain("Estornar esta transferência?");
    expect(extratoPage).toContain("conciliado && !mov.transferenciaId");
  });

  it("omite saldo acumulado quando há filtro de período", () => {
    expect(periodoExtratoValido({ de: "2026-03-01", ate: "2026-03-31" })).toBe(true);
    expect(periodoExtratoValido({ de: "2026-03-31", ate: "2026-03-01" })).toBe(false);
    expect(deveOmitirSaldoAcumulado({ de: "2026-03-01", ate: "" })).toBe(true);
    expect(deveOmitirSaldoAcumulado({ de: "", ate: "" })).toBe(false);
    expect(MSG_EXTRATO_V2_SEM_SALDO_ACUMULADO).toMatch(/saldo acumulado/i);
    expect(deslocarMesExtrato("2026-12", 1)).toBe("2027-01");
    expect(deslocarMesExtrato("2026-01", -1)).toBe("2025-12");
    expect(limitesMesExtrato("2026-12")).toEqual({ de: "2026-12-01", ate: "2026-12-31" });
  });

  it("a página de extrato usa só V2 e não apaga movimento", () => {
    expect(page).toContain("caminhoExtratoContaV2");
    expect(page).not.toContain("movimentosExtrato");
    expect(extratoPage).toContain("movimentosExtrato");
    expect(extratoPage).toContain("Saldo atual");
    expect(extratoPage).toContain("Conciliado");
    expect(extratoPage).toContain("fontWeight: 600 }}>Saldo do dia");
    expect(extratoPage).toContain('text-gray-500" style={estiloInfo}>{partes.titulo}');
    expect(extratoPage).not.toContain("fontWeight: 600 }}>{partes.titulo}");
    expect(extratoPage).toContain('tabular-nums text-gray-800" style={{ ...estiloInfo, fontWeight: 600 }}>');
    expect(extratoPage).toContain("aria-expanded");
    expect(extratoPage).toContain("saldoNoFimDoDia");
    expect(extratoPage).toContain("movimentosVisiveisNoExtrato");
    expect(extratoPage).toContain("rotuloNaturezaExtrato");
    expect(extratoPage).toContain("gruposVisiveis");
    expect(extratoPage).toContain("textoValorComSinal");
    expect(extratoPage).toContain("Desfazer conciliação");
    expect(extratoPage).toContain("Desfazer conciliação?");
    expect(extratoPage).toContain("A linha do banco volta para Conciliações pendentes.");
    expect(extratoPage).toContain("Manter conciliado");
    expect(extratoPage).toContain("pedirDesfazer");
    expect(extratoPage).toContain("useConfirm");
    expect(extratoPage).toContain("Transação");
    expect(extratoPage).toContain('aria-label="Anexo"');
    expect(extratoPage).not.toContain('"Descrição"');
    expect(extratoPage).not.toContain('"Origem"');
    expect(extratoPage).not.toContain("Nenhum lançamento com esse valor.");
    expect(extratoPage).toContain("cursor-not-allowed opacity-40");
    expect(extratoPage).toContain("decodificarTextoExtrato");
    expect(extratoPage).toContain("Conciliações pendentes");
    expect(extratoPage).toContain('text-gray-400">Pendente');
    expect(extratoPage).not.toContain("A conferir");
    expect(extratoPage).toContain("MSG_EXTRATO_V2_VAZIO");
    expect(extratoPage).toContain("Todo o período");
    expect(extratoPage).toContain("Período personalizado");
    expect(extratoPage).toContain("expand_more");
    expect(extratoPage).toContain("arrow_drop_up");
    expect(extratoPage).toContain("arrow_drop_down");
    expect(extratoPage).toContain("gruposNaTela");
    expect(extratoPage).toContain("setDataAsc");
    expect(extratoPage).toContain("Importar extrato");
    expect(extratoPage).toContain("Importe seu extrato");
    expect(extratoPage).toContain("Escolha um arquivo");
    expect(extratoPage).toContain("Ou arraste-o para este espaço");
    expect(extratoPage).toContain("lerArquivoEscolhido");
    expect(extratoPage).toContain("site do seu banco");
    expect(extratoPage).toContain("Esse arquivo já foi importado nesta conta.");
    expect(extratoPage).not.toContain("nomeBancoDaConta");
    expect(extratoPage).not.toContain("lançamentos novos");
    expect(extratoPage).not.toContain("lançamento novo");
    expect(extratoPage).not.toContain("já estavam nesta conta");
    expect(extratoPage).not.toContain("resumoImportacao.total");
    expect(extratoPage).toContain('className="absolute h-0 w-0 opacity-0"');
    expect(extratoPage).toContain("tabIndex={-1}");
    expect(extratoPage).toContain("Novo lançamento");
    expect(extratoPage).toContain("Não lançar");
    expect(extratoPage).toContain("Não lançar esta linha?");
    expect(extratoPage).toContain("A linha sai das pendentes.");
    expect(extratoPage).toContain("Manter pendente");
    expect(extratoPage).toContain("extratoBancoNaoLancar");
    expect(extratoPage).toContain("!linha.ignorada");
    expect(extratoPage).toContain("Linhas que não serão lançadas");
    expect(extratoPage).toContain("Voltar para pendentes");
    expect(extratoPage).toContain("Voltar esta linha para as pendentes?");
    expect(extratoPage).toContain("Manter de fora");
    expect(extratoPage).toContain("extratoBancoVoltarPendente");
    expect(extratoPage).not.toContain("Desvincular");
    expect(extratoPage).toContain("Fornecedor");
    expect(extratoPage).toContain("Cliente");
    expect(extratoPage).toContain("Categoria");
    expect(extratoPage).toContain("Centro de custo");
    expect(extratoPage.indexOf(">Descrição<")).toBeGreaterThan(extratoPage.indexOf('entrada ? "Cliente" : "Fornecedor"'));
    expect(extratoPage.indexOf(">Centro de custo<")).toBeGreaterThan(extratoPage.indexOf(">Descrição<"));
    expect(extratoPage.indexOf(">Categoria<")).toBeGreaterThan(extratoPage.indexOf(">Centro de custo<"));
    expect(extratoPage).toContain("tituloCreateELiquidarExtrato");
    expect(extratoPage).toContain("titulosApropriar");
    expect(extratoPage).toContain("transferenciaCreate");
    expect(extratoPage).toContain("rotuloContaTransferenciaPendente");
    expect(extratoPage).toContain("pedidoTransferenciaDaLinhaPendente");
    expect(extratoPage).toContain("contasDestinoTransferencia");
    expect(extratoPage).toContain("Nova transferência");
    expect(extratoPage).not.toContain("Transferência entre contas");
    expect(extratoPage).toContain("conciliarDepoisDeGravar");
    expect(extratoPage).not.toContain("Salvando...");
    expect(page).not.toContain("Transferir");
    expect(page).not.toContain("transferenciaCreate");
    expect(extratoPage).not.toContain("Buscar lançamento");
    expect(extratoPage).toContain("caminhoListaDaLupaPendente");
    expect(extratoPage).toContain("aria-label=\"Pesquisar\"");
    expect(extratoPage).toContain("material-icons text-[18px]\">search");
    expect(extratoPage).not.toContain("Nenhum lançamento encontrado.");
    expect(extratoPage).not.toContain("Outra forma");
    expect(extratoPage).not.toContain("Lançar");
    expect(extratoPage).not.toContain("caminhoLancamentoDoExtrato");
    expect(extratoPage).toContain("Conciliar as encontradas");
    expect(extratoPage).toContain("encontradas.length > 1");
    expect(extratoPage).not.toContain("já têm um par no sistema");
    expect(extratoPage).not.toContain("O saldo da conta não muda.");
    expect(extratoPage).toContain("encontradas.map(linha =>");
    expect(extratoPage).toContain("Conciliar");
    expect(extratoPage).not.toContain("Buscar no extrato do banco");
    expect(extratoPage).not.toContain("Nenhuma linha com esse texto.");
    expect(extratoPage).not.toContain("Antes da abertura da conta.");
    expect(extratoPage).not.toContain("Resolver");
    expect(extratoPage).not.toContain("Do sistema");
    expect(extratoPage).not.toContain("Do banco");
    expect(extratoPage).toContain("textoVisivelExtratoBanco");
    expect(textoVisivelExtratoBanco(
      "PIX - RECEBIDO - 04/12 19:11 46995022000130 G. E IMOVEI",
      "2026-12-04",
    )).toBe("PIX - RECEBIDO - G. E IMOVEI");
    expect(textoVisivelExtratoBanco(
      "DÉBITO SERVIÇO COBRANÇA - TAR. AGRUPADAS - OCORRENCIA 07/12/2026",
      "2026-12-09",
    )).toBe("DÉBITO SERVIÇO COBRANÇA - TAR. AGRUPADAS - OCORRENCIA");
    expect(textoVisivelExtratoBanco("BB RENDE FÁCIL - RENDE FACIL", "2026-12-04")).toBe("BB RENDE FÁCIL - RENDE FACIL");
    expect(textoVisivelExtratoBanco("COBRANÇA", "2026-12-16")).toBe("COBRANÇA");
    expect(textoVisivelExtratoBanco("TRANSFER\uFFFDNCIA ENVIADA - 04/12 19:12 GRUPO EDUARDO EMP LTDA", "2026-12-04")).toBe("TRANSFERÊNCIA ENVIADA - GRUPO EDUARDO EMP LTDA");
    expect(textoVisivelExtratoBanco("BB RENDE F\uFFFDCIL - RENDE FACIL", "2026-12-04")).toBe("BB RENDE FÁCIL - RENDE FACIL");
    expect(textoVisivelExtratoBanco("COBRAN\uFFFDA", "2026-12-09")).toBe("COBRANÇA");
    expect(textoVisivelExtratoBanco("APLICA\uFFFD\uFFFDO BB CDB DI", "2026-12-09")).toBe("APLICAÇÃO BB CDB DI");
    expect(textoVisivelExtratoBanco("D\uFFFDBITO SERVI\uFFFDO COBRAN\uFFFDA - TAR. AGRUPADAS - OCORRENCIA 07/12/2026", "2026-12-09")).toBe("DÉBITO SERVIÇO COBRANÇA - TAR. AGRUPADAS - OCORRENCIA");
    expect(resumoSistemaConciliacao("recebimento", "Recebimento de Lucio", "Lucio")).toBe("Recebimento · Lucio");
    expect(resumoSistemaConciliacao("pagamento", "Pagamento", "")).toBe("Pagamento");
    expect(resumoSistemaConciliacao("transferencia_saida", "Transferencia", "", "Bradesco")).toBe("Transferência para Bradesco");
    expect(resumoSistemaConciliacao("transferencia_entrada", "Transferencia", "", "G. E. Empreendimentos")).toBe("Transferência de G. E. Empreendimentos");
    expect(rotuloTransferenciaExtrato("transferencia_saida", "")).toBe("Transferência");
    expect(extratoPage).toContain("rotuloTransferenciaExtrato");
    expect(extratoPage).toContain("resumoSistemaConciliacao");
    expect(extratoPage).toContain("min-h-[108px]");
    expect(extratoPage).toContain("md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]");
    expect(extratoPage).not.toContain("linha.direcao === \"entrada\" ? \"Recebimento\" : \"Pagamento\"");
    expect(extratoPage).not.toContain("md:col-start-3");
    expect(extratoPage).not.toContain("md:col-start-2");
    expect(extratoPage).not.toContain("md:ml-[50%]");
    expect(extratoPage).not.toContain("lancamentoAvulsoCreate");
    expect(router).toContain("tituloCreateELiquidarExtrato");
    expect(router).toContain("soltarConciliacaoDaLiquidacao(acesso.titularUserId, input.liquidacaoId)");
    expect(router).toContain("soltarConciliacaoDaTransferencia(acesso.titularUserId, input.transferenciaId)");
    expect(caminhoLancamentoDoExtrato({
      direcao: "saida",
      contaId: 4,
      data: "2026-12-16",
      valor: "1.61",
      descricao: "TARIFA",
    })).toContain("/financeiro/contas-a-pagar/nova?");
    expect(caminhoLancamentoDoExtrato({
      direcao: "entrada",
      contaId: 4,
      data: "2026-12-16",
      valor: "5191.62",
      descricao: "COBRANÇA",
    })).toContain("/financeiro/contas-a-receber/nova?");
    expect(pedidoLancamentoDoExtrato("extratoConta=4&extratoData=2026-12-16&extratoValor=5191.62&extratoDescricao=COBRANCA&retorno=/financeiro/v2/contas/4/extrato")).toMatchObject({
      contaId: 4,
      data: "2026-12-16",
      valorCampo: "5191,62",
      retorno: "/financeiro/v2/contas/4/extrato",
    });
    expect(pedidoLancamentoDoExtrato("extratoConta=4&extratoData=2026-12-16&extratoValor=10&extratoDescricao=X&retorno=/financeiro/v2/contas/9/extrato")).toBeNull();
    expect(extratoPage).toContain("extratoBancoImportar");
    expect(extratoPage).toContain("Saldo do banco no fim deste extrato");
    expect(extratoPage).toContain("<CampoValor");
    expect(extratoPage).toContain("Se você informar o saldo");
    expect(extratoPage).toContain("Nas próximas importações, o saldo inicial permanece o mesmo.");
    expect(extratoPage).toContain("Esta conta já tem extrato. O saldo inicial permanece o mesmo.");
    expect(extratoPage).toContain("primeiraImportacao");
    expect(extratoPage).toContain("extratoJaImportado");
    expect(extratoPage).not.toContain("não muda o saldo");
    expect(extratoPage).not.toContain("Selecione a conta");
    expect(extratoPage).not.toContain("FormSelect");
    expect(extratoPage).not.toContain("MSG_EXTRATO_V2_SEM_SALDO_ACUMULADO");
    expect(extratoPage).not.toContain("saldoAcumulado");
    expect(extratoPage).not.toContain("deleteMovimento");
    expect(extratoPage).not.toContain("trpc.financeiro.");
    expect(extratoPage).not.toContain("listMovimentacoes");
    expect(extratoPage).not.toContain("contas_financeiras");
    expect(page).not.toContain("deleteMovimento");
    expect(page).not.toContain("trpc.financeiro.");
  });
});

describe("caixaBancosV2 — transferência", () => {
  const contas = [
    conta({ id: 1, nome: "Origem", saldoAtual: 1000 }),
    conta({ id: 2, nome: "Destino", saldoAtual: 0 }),
    conta({ id: 3, nome: "Inativa", ativa: false, saldoAtual: 800 }),
    conta({ id: 9, userId: 99, nome: "Alheia", saldoAtual: 9000 }),
  ];

  it("aceita transferência válida e recusa mesmas contas, zero, saldo, inativa e inexistente", () => {
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1",
      contaDestinoId: "2",
      valor: "10,50",
      dataTransferencia: "2026-03-01",
    }, contas, 10)).toEqual({
      ok: true,
      payload: {
        contaOrigemId: 1,
        contaDestinoId: 2,
        valor: 10.5,
        dataTransferencia: "2026-03-01",
        descricao: null,
      },
    });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1",
      contaDestinoId: "2",
      valor: "1.000,00",
      dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ ok: true, payload: { valor: 1000 } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1", contaDestinoId: "1", valor: "10", dataTransferencia: "2026-03-01",
    }, contas, 10).ok).toBe(false);
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1", contaDestinoId: "1", valor: "10", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { contaDestinoId: MSG_FIN_TRANSFERENCIA_MESMA_CONTA } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1", contaDestinoId: "2", valor: "0", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { valor: MSG_FIN_VALOR_POSITIVO } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1", contaDestinoId: "2", valor: "-1", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { valor: MSG_FIN_VALOR_POSITIVO } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "1", contaDestinoId: "2", valor: "1000,01", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { valor: MSG_FIN_SALDO_INSUFICIENTE } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "3", contaDestinoId: "2", valor: "10", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { contaOrigemId: MSG_FIN_CONTA_INATIVA } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "99", contaDestinoId: "2", valor: "10", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { contaOrigemId: MSG_FIN_CONTA_NAO_ENCONTRADA } });
    expect(validarTransferenciaCaixaV2({
      contaOrigemId: "9", contaDestinoId: "2", valor: "10", dataTransferencia: "2026-03-01",
    }, contas, 10)).toMatchObject({ erros: { contaOrigemId: MSG_FIN_CONTA_NAO_ENCONTRADA } });
  });

  it("na pendência, a entrada pede a origem e a saída pede o destino", () => {
    expect(rotuloContaTransferenciaPendente("entrada")).toBe("Conta de origem");
    expect(rotuloContaTransferenciaPendente("saida")).toBe("Conta de destino");
    expect(pedidoTransferenciaDaLinhaPendente(
      { direcao: "entrada", valor: "3191.62", dataMovimento: "2026-12-21" },
      2,
      4,
      "Transferencia",
    )).toEqual({
      contaOrigemId: "4",
      contaDestinoId: "2",
      valor: "3191,62",
      dataTransferencia: "2026-12-21",
      descricao: "Transferencia",
    });
    expect(pedidoTransferenciaDaLinhaPendente(
      { direcao: "saida", valor: "3191.62", dataMovimento: "2026-12-21" },
      4,
      2,
      "Transferencia",
    )).toMatchObject({ contaOrigemId: "4", contaDestinoId: "2" });
    expect(contasDestinoTransferencia(contas, "2").map(item => item.id)).toEqual([1, 3, 9]);
  });

  it("a lupa da pendência abre a lista do lado certo, na data da linha", () => {
    const saida = caminhoListaDaLupaPendente({ id: 8, direcao: "saida", dataMovimento: "2026-12-09", valor: "10000.00" }, 4, 12);
    const entrada = caminhoListaDaLupaPendente({ id: 9, direcao: "entrada", dataMovimento: "2026-12-09", valor: "8272.58" }, 4, 12);
    expect(saida.startsWith("/financeiro/contas-a-pagar?")).toBe(true);
    expect(entrada.startsWith("/financeiro/contas-a-receber?")).toBe(true);
    expect(saida).toContain("de=2026-12-09");
    expect(saida).toContain("ate=2026-12-09");
    expect(saida).toContain("fazenda=12");
    expect(saida).toContain("linha=8");
    expect(saida).toContain("valor=10000.00");
    expect(retornoConciliacaoDaQuery(saida.slice(saida.indexOf("?")))).toBe("/financeiro/v2/contas/4/extrato?aba=pendentes");
    expect(contextoLupaDaQuery(saida.slice(saida.indexOf("?")))).toMatchObject({ contaId: 4, linhaBancoId: 8, valorBanco: 10000, dataBanco: "2026-12-09" });
    expect(diferencaConciliacao(10000, 50000)).toBe(-40000);
    expect(somarCaixaConciliacao([
      { valor: "4136.29", saldoAberto: 4136.29 },
      { valor: "4136.29", saldoAberto: 4136.29 },
    ])).toBe(8272.58);
    expect(diferencaConciliacao(8272.58, 8272.58)).toBe(0);
    expect(avisoDaSelecaoConciliacao({ quantidade: 2, diferenca: 0, semParcela: false, parcial: false })).toBe("");
    expect(avisoDaSelecaoConciliacao({ quantidade: 2, diferenca: 0, semParcela: false, parcial: false })).not.toContain("um lançamento só");
    expect(comRetornoConciliacao("/financeiro/contas-a-pagar?venc=periodo", "/financeiro/v2/contas/4/extrato?aba=pendentes", saida.slice(saida.indexOf("?")))).toContain("linha=8");
    expect(retornoConciliacaoDaQuery("?retorno=/financeiro/contas-a-pagar")).toBe("");
  });

  it("o cadastro de parceiro da conciliação volta para a mesma linha pendente", () => {
    expect(caminhoPendentesDaConciliacao(4, 207)).toBe("/financeiro/v2/contas/4/extrato?aba=pendentes&linha=207");
    expect(caminhoCadastroParceiroDaConciliacao(4, { id: 207, direcao: "saida" })).toContain("novo=fornecedor");
    expect(caminhoCadastroParceiroDaConciliacao(4, { id: 205, direcao: "entrada" })).toContain("novo=cliente");
    expect(caminhoCadastroParceiroDaConciliacao(4, { id: 207, direcao: "saida" })).toContain(encodeURIComponent("/financeiro/v2/contas/4/extrato?aba=pendentes&linha=207"));
    expect(retornoParceiroDaConciliacao("?aba=pendentes&linha=207&fornecedorId=18")).toEqual({ linhaId: 207, pessoaId: 18 });
    expect(retornoParceiroDaConciliacao("?aba=pendentes&linha=205&compradorId=22")).toEqual({ linhaId: 205, pessoaId: 22 });
    expect(retornoParceiroDaConciliacao("?aba=pendentes&linha=207")).toBeNull();
    expect(extratoPage).toContain("Cadastrar parceiro");
    expect(extratoPage).toContain("caminhoCadastroParceiroDaConciliacao");
  });

  it("resume e gera chave de idempotência reutilizável", () => {
    const resumo = resumoTransferenciaCaixa({
      contaOrigemId: 1, contaDestinoId: 2, valor: 10.5, dataTransferencia: "2026-03-01", descricao: null,
    }, contas);
    expect(resumo.origem).toBe("Origem");
    expect(resumo.destino).toBe("Destino");
    expect(resumo.valor).toBe(10.5);
    const chave = novaChaveIdempotenciaTransferencia();
    expect(chave.startsWith(PREFIXO_CHAVE_TRANSFERENCIA)).toBe(true);
    expect(extratoPage).toContain("novaChaveIdempotenciaTransferencia");
    expect(extratoPage).toContain("transferirExtrato.mutateAsync");
    expect(page).not.toContain("Revisar");
    expect(page).not.toContain("Confirmar transferência");
    expect(page).not.toContain("transferPendencia");
    expect(page).not.toContain("transferir.mutate({");
    expect(page).not.toContain("retry");
  });
});

describe("caixaBancosV2 — edição e reativação", () => {
  it("edição cadastral não aceita saldo", () => {
    expect(validarEdicaoContaV2({ nome: "Caixa novo", tipo: "caixa", banco: "Sicoob" })).toEqual({
      ok: true,
      payload: { nome: "Caixa novo", tipo: "caixa", banco: "Sicoob", agencia: null, numeroConta: null, fazendaId: null },
    });
    expect(validarEdicaoContaV2({ nome: "", tipo: "caixa" }).ok).toBe(false);
    expect(cadastro).toContain("incluirAbertura={!edicao}");
    expect(cadastro).toContain("contasUpdate");
    expect(cadastro).not.toContain("saldoAtual:");
    expect(router).toContain("contasUpdate");
    expect(router).not.toMatch(/contasUpdate:[\s\S]{0,400}saldoAbertura/);
    expect(router).toContain("contasCorrigirSaldoInicial");
    expect(nucleo).toContain("async corrigirSaldoInicial");
    expect(page).not.toContain("Corrigir saldo inicial");
    expect(page).toContain(">Editar</DropdownMenuItem>");
    expect(page).toContain("Inativar");
    expect(page).toContain("Reativar");
    expect(page).not.toContain(">Extrato</DropdownMenuItem>");
    expect(extratoPage).toContain("Corrigir saldo inicial");
    expect(cadastro).not.toContain("Corrigir saldo inicial");
    expect(correcaoSaldo).toContain("Confirmar");
    expect(correcaoSaldo).not.toContain("Revisar");
    expect(correcaoSaldo).not.toContain("Novo saldo atual");
  });

  it("lista inativas e reativa sem apagar conta", () => {
    const contas = [
      conta({ id: 1, ativa: true }),
      conta({ id: 2, nome: "Parada", ativa: false }),
      conta({ id: 8, userId: 99, nome: "Alheia" }),
    ];
    expect(contasParaListagemCaixa(contas, 10, true).map(c => c.id)).toEqual([1]);
    expect(contasParaListagemCaixa(contas, 10, false).map(c => c.id)).toEqual([1, 2]);
    expect(page).toContain("contasReativar");
    expect(page).toContain("Saldo das contas");
    expect(page).toContain("Todas as fazendas");
    expect(page.indexOf('placeholder="Todas as fazendas"')).toBeLessThan(page.indexOf('placeholder="Situação"'));
    expect(page).toContain('className="w-[160px] min-w-[140px]"');
    expect(page).not.toContain('aria-label="Situação das contas"');
    expect(exibirSelectFazendaCaixa(1)).toBe(false);
    expect(exibirSelectFazendaCaixa(2)).toBe(true);
    expect(contaVisivelNaFazenda({ fazendaId: 1 }, "todas")).toBe(true);
    expect(contaVisivelNaFazenda({ fazendaId: null }, "4")).toBe(true);
    expect(contaVisivelNaFazenda({ fazendaId: 4 }, "4")).toBe(true);
    expect(contaVisivelNaFazenda({ fazendaId: 8 }, "4")).toBe(false);
    expect(contasParaTransferenciaNaFazenda([
      conta({ id: 1, fazendaId: 4, nome: "Maria Eduarda" }),
      conta({ id: 2, fazendaId: 8, nome: "Brejo Grande" }),
      conta({ id: 3, fazendaId: null, nome: "Empresa" }),
      conta({ id: 5, fazendaId: 4, ativa: false, nome: "Parada" }),
    ], 10, "4", true).map(c => c.nome)).toEqual(["Maria Eduarda", "Empresa"]);
    expect(contasParaTransferenciaNaFazenda([
      conta({ id: 1, fazendaId: 4 }),
      conta({ id: 2, fazendaId: 8 }),
    ], 10, "todas", true).map(c => c.id)).toEqual([1, 2]);
    expect(extratoPage).toContain("contasParaTransferenciaNaFazenda");
    expect(extratoPage).toContain("validarTransferenciaCaixaV2");
    expect(page).not.toContain("contasParaTransferenciaNaFazenda");
    expect(page).not.toContain("todasContas.filter(c => c.ativa)");
    expect(contasDestinoTransferencia([
      conta({ id: 1, nome: "Origem" }),
      conta({ id: 2, nome: "Destino" }),
    ], "1").map(c => c.id)).toEqual([2]);
    expect(contasDestinoTransferencia([
      conta({ id: 1 }),
      conta({ id: 2 }),
    ], "").map(c => c.id)).toEqual([1, 2]);
    expect(extratoPage).toContain("contasDestinoTransferencia");
    expect(page).toContain('placeholder="Pesquisar"');
    expect(page).not.toContain("Pesquisar conta");
    expect(page).not.toContain("O valor sai de uma conta e entra na outra.");
    expect(page).not.toContain("Selecione a conta");
    expect(page).not.toContain("CampoValor");
    expect(page).not.toContain("FormDatePicker");
    expect(page).not.toContain("FormLabel");
    expect(page).not.toContain("text-[10px] uppercase tracking-wide");
    expect(page).not.toContain("núcleo V2");
    expect(page).toContain("align-middle text-gray-500 uppercase whitespace-nowrap");
    expect(cadastro).toContain("Saldo inicial");
    expect(cadastro).toContain("Data do saldo inicial");
    expect(cadastro).not.toContain("Saldo de abertura");
    expect(cadastro).not.toContain("Data do saldo de abertura");
    expect(page).not.toContain("Ocultar contas inativas");
    expect(page).not.toContain("deleteConta");
    expect(nucleo).toContain("async reativarConta");
    expect(nucleo).toContain("MSG_FIN_SALDO_INSUFICIENTE");
  });
});

describe("caixaBancosV2 — isolamento e legado", () => {
  it("router V2 isola por usuário e o legado permanece bloqueado", () => {
    expect(router).toContain("financeiroNucleoService.extrato(");
    expect(router).toContain("acesso.titularUserId");
    expect(router).toContain("financeiroNucleoService.criarTransferencia(");
    expect(router).toContain("PERMISSAO_CRIAR_FINANCEIRO, true");
    expect(router).toContain("financeiroNucleoService.atualizarConta(");
    expect(router).toContain("financeiroNucleoService.reativarConta(");
    expect(legadoRouter).toMatch(/listContas:[\s\S]{0,200}FORBIDDEN/);
    expect(page).not.toContain("trpc.financeiro.");
  });
});
