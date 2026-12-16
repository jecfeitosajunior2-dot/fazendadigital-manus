import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MSG_FIN_PARCELAS_SOMA,
  MSG_FIN_TITULO_CANCELADO,
  MSG_FIN_TITULO_COM_LIQUIDACAO,
  MSG_FIN_VALOR_POSITIVO,
} from "@shared/financeiroNucleo";
import { MSG_ACESSO_NEGADO } from "./contasAReceberDetalhe";
import {
  MSG_CONDICAO_VENCIMENTO,
  MSG_CONFIRMAR_PARCELAS,
  MSG_PARCELAS_ATUALIZADAS,
  MSG_PARCELAS_DEFINIDAS,
  ROTULO_DEFINIR_PARCELAS,
  ROTULO_EDITAR_PARCELA,
  ROTULO_EDITAR_PARCELAS,
  acaoCondicaoRecebimentoTitulo,
  aplicarModalidadeCondicao,
  aplicarQuantidadeParcelas,
  diferencaParcelasRascunho,
  mensagemErroDefinirParcelasReceber,
  lancamentoPodeSerExcluido,
  parcelaUnicaApagaLancamento,
  parcelaPodeSerExcluida,
  parcelaTemRecebimento,
  textoExclusaoParcela,
  rascunhoComParcelaAlterada,
  rascunhoInicialDaCondicao,
  totalQueAcompanhaParcela,
  textoConfirmacaoParcelasReceber,
  tituloTemRecebimentoEfetivo,
  validarCondicaoRecebimento,
  valoresIniciaisDaParcela,
  vencimentoISOValido,
  type RascunhoCondicaoPagamento,
} from "./contasAReceberCondicao";
import { distribuirValorOriginalEmParcelas } from "./contasAPagarCondicao";
import type { TituloV2DetalheOficial } from "./contasAPagarListagem";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(resolve(here, "../pages/ContasAReceberDetalhePage.tsx"), "utf8");
const parcelaPage = readFileSync(resolve(here, "../pages/ContasAReceberParcelaPage.tsx"), "utf8");
const lancamentoPage = readFileSync(resolve(here, "../pages/ContasAReceberLancamentoPage.tsx"), "utf8");
const lista = readFileSync(resolve(here, "../pages/ContasAReceberPage.tsx"), "utf8");
const avisoParcela = readFileSync(resolve(here, "../components/ParcelaReceberAvisos.tsx"), "utf8");
const pagarPage = readFileSync(resolve(here, "../pages/ContasAPagarDetalhePage.tsx"), "utf8");
const nucleo = readFileSync(resolve(here, "../../../server/financeiroNucleo.ts"), "utf8");
const v2Router = readFileSync(resolve(here, "../../../server/financeiroV2Router.ts"), "utf8");
const complementoDb = readFileSync(resolve(here, "../../../server/receitaComplementoDb.ts"), "utf8");
const legado = readFileSync(resolve(here, "../pages/FinancialManagementPage.tsx"), "utf8");

function titulo(parcial: Partial<TituloV2DetalheOficial> = {}): TituloV2DetalheOficial {
  return {
    id: 80,
    userId: 1,
    tipo: "receber",
    estado: "ativo",
    condicaoStatus: "a_definir",
    pessoaId: 18,
    contraparteNomeSnapshot: "Frigorífico Norte",
    fazendaOrigemId: 1,
    origemTipo: "manual",
    origemId: null,
    origemItemChave: null,
    descricao: "Venda de bezerros",
    dataCompetencia: "2026-10-09",
    valorOriginal: "300.00",
    documentoReferencia: "NF-12",
    situacao: "em_aberto",
    parcelas: [],
    ...parcial,
  };
}

function rascunhoUnico(vencimento = "2026-11-10", valor = "300,00"): RascunhoCondicaoPagamento {
  return {
    modalidade: "unico",
    quantidade: 1,
    linhas: [{ numero: 1, valor, vencimento }],
  };
}

function parcelaOficial(
  principalLiquidado: number,
  saldo: number,
  quitada = false,
) {
  return {
    id: 1,
    tituloId: 80,
    numero: 1,
    vencimento: "2026-11-10",
    valorOriginal: "300.00",
    principalLiquidado,
    saldoPrincipal: saldo,
    quitada,
  };
}

describe("contasAReceberCondicao — validação", () => {
  it("uma parcela à vista usa o valor original oficial", () => {
    const resultado = validarCondicaoRecebimento({
      titulo: titulo(),
      userId: 1,
      rascunho: rascunhoUnico(),
    });
    expect(resultado).toEqual({
      ok: true,
      payload: {
        tituloId: 80,
        parcelas: [{ numero: 1, vencimento: "2026-11-10", valorOriginal: 300 }],
      },
    });
    expect(rascunhoInicialDaCondicao(titulo()).linhas[0]?.vencimento).toBe("");
  });

  it("múltiplas parcelas com centavos somam exatamente o título", () => {
    expect(distribuirValorOriginalEmParcelas("100.01", 2)).toEqual([50, 50.01]);
    expect(distribuirValorOriginalEmParcelas("10.00", 3)).toEqual([3.33, 3.33, 3.34]);
    const resultado = validarCondicaoRecebimento({
      titulo: titulo({ valorOriginal: "100.01" }),
      userId: 1,
      rascunho: {
        modalidade: "parcelado",
        quantidade: 2,
        linhas: [
          { numero: 1, valor: "50,00", vencimento: "2026-11-10" },
          { numero: 2, valor: "50,01", vencimento: "2026-12-10" },
        ],
      },
    });
    expect(resultado.ok).toBe(true);
    if (resultado.ok) {
      expect(resultado.payload.parcelas).toEqual([
        { numero: 1, vencimento: "2026-11-10", valorOriginal: 50 },
        { numero: 2, vencimento: "2026-12-10", valorOriginal: 50.01 },
      ]);
    }
    const diferenca = diferencaParcelasRascunho("100.01", [
      { numero: 1, valor: "50,00", vencimento: "2026-11-10" },
      { numero: 2, valor: "50,01", vencimento: "2026-12-10" },
    ]);
    expect(diferenca).toMatchObject({ ok: true, restanteCentavos: 0 });
  });

  it("rejeita soma incorreta, valor inválido e vencimento inválido", () => {
    const soma = validarCondicaoRecebimento({
      titulo: titulo(),
      userId: 1,
      rascunho: {
        modalidade: "parcelado",
        quantidade: 2,
        linhas: [
          { numero: 1, valor: "100,00", vencimento: "2026-11-10" },
          { numero: 2, valor: "100,00", vencimento: "2026-12-10" },
        ],
      },
    });
    expect(soma.ok).toBe(false);
    if (!soma.ok) expect(soma.erros.geral).toBe(MSG_FIN_PARCELAS_SOMA);
    expect(diferencaParcelasRascunho("300.00", [
      { numero: 1, valor: "100,00", vencimento: "2026-11-10" },
      { numero: 2, valor: "100,00", vencimento: "2026-12-10" },
    ]).restanteCentavos).toBe(10000);

    const zero = validarCondicaoRecebimento({
      titulo: titulo(),
      userId: 1,
      rascunho: rascunhoUnico("2026-11-10", "0,00"),
    });
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.erros.linhas?.[1]?.valor).toBe(MSG_FIN_VALOR_POSITIVO);

    const negativa = validarCondicaoRecebimento({
      titulo: titulo(),
      userId: 1,
      rascunho: rascunhoUnico("2026-11-10", "-10"),
    });
    expect(negativa.ok).toBe(false);

    expect(vencimentoISOValido("2026-02-31")).toBe(false);
    const data = validarCondicaoRecebimento({
      titulo: titulo(),
      userId: 1,
      rascunho: rascunhoUnico("2026-02-31"),
    });
    expect(data.ok).toBe(false);
    if (!data.ok) expect(data.erros.linhas?.[1]?.vencimento).toBe(MSG_CONDICAO_VENCIMENTO);
  });

  it("não inventa vencimento ao mudar a quantidade", () => {
    const parcelado = aplicarModalidadeCondicao(rascunhoInicialDaCondicao(titulo()), "parcelado", "300.00");
    expect(parcelado.linhas.map(l => l.vencimento)).toEqual(["", ""]);
    expect(aplicarQuantidadeParcelas(parcelado, 3, "300.00").linhas.map(l => l.vencimento)).toEqual(["", "", ""]);
  });
});

describe("contasAReceberCondicao — restrições oficiais", () => {
  it("título cancelado, liquidado, a pagar e de outro usuário não oferecem a ação", () => {
    expect(acaoCondicaoRecebimentoTitulo(titulo({ estado: "cancelado" }), 1)).toEqual({
      tipo: "nenhuma",
      motivo: "cancelado",
    });
    expect(acaoCondicaoRecebimentoTitulo(titulo({ situacao: "liquidado", parcelas: [parcelaOficial(300, 0, true)] }), 1))
      .toEqual({ tipo: "nenhuma", motivo: "liquidado" });
    expect(acaoCondicaoRecebimentoTitulo(titulo({ tipo: "pagar" }), 1)).toEqual({
      tipo: "nenhuma",
      motivo: "nao_receber",
    });
    expect(acaoCondicaoRecebimentoTitulo(titulo({ userId: 99 }), 1)).toEqual({
      tipo: "nenhuma",
      motivo: "sem_acesso",
    });
    const cancelado = validarCondicaoRecebimento({
      titulo: titulo({ estado: "cancelado" }),
      userId: 1,
      rascunho: rascunhoUnico(),
    });
    expect(cancelado.ok).toBe(false);
    if (!cancelado.ok) expect(cancelado.erros.geral).toBe(MSG_FIN_TITULO_CANCELADO);
  });

  it("bloqueia recebimento efetivo e libera depois do estorno integral", () => {
    const comRecebimento = titulo({
      condicaoStatus: "definida",
      situacao: "parcial",
      parcelas: [parcelaOficial(50, 250)],
    });
    expect(tituloTemRecebimentoEfetivo(comRecebimento)).toBe(true);
    expect(acaoCondicaoRecebimentoTitulo(comRecebimento, 1)).toEqual({
      tipo: "nenhuma",
      motivo: "recebimento",
    });
    const bloqueada = validarCondicaoRecebimento({
      titulo: comRecebimento,
      userId: 1,
      rascunho: rascunhoUnico(),
    });
    expect(bloqueada.ok).toBe(false);
    if (!bloqueada.ok) expect(bloqueada.erros.geral).toBe(MSG_FIN_TITULO_COM_LIQUIDACAO);

    const aposEstorno = titulo({
      condicaoStatus: "definida",
      situacao: "em_aberto",
      parcelas: [parcelaOficial(0, 300)],
    });
    expect(tituloTemRecebimentoEfetivo(aposEstorno)).toBe(false);
    expect(acaoCondicaoRecebimentoTitulo(aposEstorno, 1)).toEqual({
      tipo: "editar",
      rotulo: ROTULO_EDITAR_PARCELAS,
    });
  });

  it("título ativo sem parcelas oferece definir; confirmação resume cliente e vencimentos", () => {
    expect(acaoCondicaoRecebimentoTitulo(titulo(), 1)).toEqual({
      tipo: "definir",
      rotulo: ROTULO_DEFINIR_PARCELAS,
    });
    expect(textoConfirmacaoParcelasReceber({
      cliente: "Frigorífico Norte",
      descricao: "Venda de bezerros",
      valorOriginal: "300.00",
      parcelas: [
        { numero: 1, vencimento: "2026-11-10", valorOriginal: 150 },
        { numero: 2, vencimento: "2026-12-10", valorOriginal: 150 },
      ],
    })).toContain("Cliente: Frigorífico Norte");
    expect(textoConfirmacaoParcelasReceber({
      cliente: "Frigorífico Norte",
      descricao: "Venda de bezerros",
      valorOriginal: "300.00",
      parcelas: [{ numero: 1, vencimento: "2026-11-10", valorOriginal: 300 }],
    })).toContain("Quantidade de parcelas: 1");
    expect(mensagemErroDefinirParcelasReceber("FORBIDDEN")).toBe(MSG_ACESSO_NEGADO);
    expect(mensagemErroDefinirParcelasReceber("BAD_REQUEST", MSG_FIN_PARCELAS_SOMA)).toBe(MSG_FIN_PARCELAS_SOMA);
    expect(MSG_PARCELAS_DEFINIDAS).toMatch(/definidas/);
    expect(MSG_PARCELAS_ATUALIZADAS).toMatch(/atualizadas/);
    expect(MSG_CONFIRMAR_PARCELAS).toBe("Confirmar parcelas?");
  });
});

describe("contasAReceberCondicao — uma parcela", () => {
  it("altera só a parcela pedida e recusa soma diferente do título", () => {
    const alvo = titulo({
      valorOriginal: "300.00",
      parcelas: [
        { id: 1, tituloId: 80, numero: 1, vencimento: "2026-11-10T00:00:00.000Z", valorOriginal: "150.00", saldoPrincipal: 150, principalLiquidado: 0, quitada: false },
        { id: 2, tituloId: 80, numero: 2, vencimento: "2026-12-10", valorOriginal: "150.00", saldoPrincipal: 150, principalLiquidado: 0, quitada: false },
      ],
    });
    expect(valoresIniciaisDaParcela(alvo.parcelas[1]!)).toEqual({ valor: "150,00", vencimento: "2026-12-10" });
    expect(valoresIniciaisDaParcela(alvo.parcelas[0]!)).toEqual({ valor: "150,00", vencimento: "2026-11-10" });
    const mantendo = rascunhoComParcelaAlterada(alvo, 2, { valor: "150,00", vencimento: "2027-01-15" });
    expect(mantendo?.linhas).toEqual([
      { numero: 1, valor: "150,00", vencimento: "2026-11-10" },
      { numero: 2, valor: "150,00", vencimento: "2027-01-15" },
    ]);
    const validado = validarCondicaoRecebimento({ titulo: alvo, userId: 1, rascunho: mantendo! });
    expect(validado.ok).toBe(true);
    const quebrado = rascunhoComParcelaAlterada(alvo, 2, { valor: "200,00", vencimento: "2026-12-10" });
    expect(validarCondicaoRecebimento({ titulo: alvo, userId: 1, rascunho: quebrado! })).toMatchObject({
      ok: false,
      erros: { geral: MSG_FIN_PARCELAS_SOMA },
    });
    expect(rascunhoComParcelaAlterada(alvo, 99, { valor: "1,00", vencimento: "2026-12-10" })).toBeNull();
    expect(ROTULO_EDITAR_PARCELA).toBe("Editar parcela");
    expect(parcelaPage).toContain("ROTULO_EDITAR_PARCELA");
    expect(parcelaPage).toContain("Detalhes da parcela");
    expect(parcelaPage).toContain("Ver o lançamento");
    expect(parcelaPage).toContain('get("origem") === "receber"');
    expect(parcelaPage).not.toContain("Para ver o lançamento inteiro");
    expect(parcelaPage).not.toContain("Outras ações");
    expect(parcelaPage).toContain("ROTULO_CONFIRMAR_RECEBIMENTO");
    expect(parcelaPage).not.toContain("MSG_CONFIRMAR_RECEBIMENTO");
    expect(parcelaPage).toContain("!modoEditar && veioParaReceber");
    expect(parcelaPage).toContain("embutido");
    expect(parcelaPage).toContain("Preparando o recebimento...");
    expect(parcelaPage).toContain('pode.motivo === "recebida"');
    expect(parcelaPage).toMatch(/if \(veioParaReceber\) \{\r?\n {8}voltar\(\);/);
    expect(parcelaPage).not.toContain("veioParaReceber ? abrirInformarRecebimento : undefined");
    expect(parcelaPage).not.toContain("ROTULO_INFORMAR_RECEBIMENTO");
    expect(parcelaPage).toContain('get("editar") === "1"');
    expect(parcelaPage).toContain("onClick={voltar}");
    expect(parcelaPage).not.toContain("irParaLeitura");
    expect(parcelaPage).toMatch(/tituloHistoricoPagamentos\.invalidate\(\),\r?\n\s+\]\);\r?\n\s+voltar\(\);/);
    expect(parcelaPage).toContain("titulosAtualizarParcelaReceita");
    expect(parcelaPage).toContain("anexosParcela");
    expect(parcelaPage).toContain("parcelaId: parcelaId ?? undefined");
    expect(parcelaPage).toContain("Forma de pagamento");
    expect(parcelaPage).toContain("recebida ? <CaixaTravada texto={formaNome} />");
    expect(parcelaPage).toContain("recebida ? <CaixaTravada texto={contaNome} />");
    expect(parcelaPage).toContain("opcoes={contasAtivasRecebimento.map(conta => ({ id: String(conta.id), nome: conta.nome }))}");
    expect(parcelaPage).not.toContain("opcoes={contas.map");
    expect(parcelaPage).not.toContain("MSG_FIN_PARCELA_COM_RECEBIMENTO");
    expect(parcelaPage).toContain("Observações");
    expect(parcelaPage).toContain("Anexo");
    expect(parcelaPage).toContain("Escolher arquivo");
    expect(parcelaPage).toContain("lerArquivoEscolhido");
    expect(parcelaPage).not.toContain('className="sr-only"');
    expect(parcelaPage).toContain("Adicionar arquivo");
    expect(parcelaPage).toContain("Do lançamento");
    expect(parcelaPage).toContain("Desta parcela");
    expect(parcelaPage).toContain("variasParcelas");
    expect(parcelaPage).toContain("rotuloParcelamentoReceita");
    expect(parcelaPage).toContain("titulo.parcelas.length > 1 ? (complemento?.anexosParcela ?? []) : (complemento?.anexos ?? [])");
    expect(v2Router).toContain("salvo.anexoNoLancamento ? null : input.parcelaId");
    expect(nucleo).toContain("anexoNoLancamento: parcelas.length <= 1");
    expect(complementoDb).toContain("anexos !== undefined && await tabelaExiste");
    expect(parcelaPage).toContain("complementoQuery.data?.anexos");
    expect(parcelaPage).toContain("Tipo de anexo");
    expect(parcelaPage.split('side="top"').length - 1).toBe(2);
    expect(parcelaPage).not.toContain("Anexar arquivo");
    expect(parcelaPage).toContain("Editar lançamento");
    expect(parcelaPage).not.toContain("Juros");
    expect(parcelaPage).not.toContain("Recebimento parcelado");
    expect(totalQueAcompanhaParcela("2740.95", "685.23", "700")).toBe(275572);
    expect(totalQueAcompanhaParcela("100.00", "100.00", "0")).toBeNull();
    expect(parcelaTemRecebimento({ principalLiquidado: "10.00", quitada: false })).toBe(true);
    expect(parcelaTemRecebimento({ principalLiquidado: 0, quitada: false })).toBe(false);
    expect(parcelaPodeSerExcluida({
      recebida: false,
      valorTitulo: "1000.00",
      valorParcela: "300.00",
      categorias: ["600.00", "400.00"],
    })).toBe(true);
    expect(parcelaPodeSerExcluida({
      recebida: true,
      valorTitulo: "1000.00",
      valorParcela: "300.00",
      categorias: ["600.00", "400.00"],
    })).toBe(false);
    expect(parcelaPodeSerExcluida({
      recebida: false,
      valorTitulo: "80.00",
      valorParcela: "80.00",
      categorias: ["80.00"],
    })).toBe(false);
    expect(parcelaPodeSerExcluida({
      recebida: false,
      valorTitulo: "300.00",
      valorParcela: "100.00",
      categorias: ["0.01", "299.99"],
    })).toBe(false);
    expect(textoExclusaoParcela("Pedido 8.901", "04/01/2027", true))
      .toBe("A parcela de 04/01/2027 de \"Pedido 8.901\" será excluída.");
    expect(textoExclusaoParcela("Pedido 8.901", "04/01/2027", false))
      .toBe("A parcela de 04/01/2027 de \"Pedido 8.901\" não pode ser excluída.");
    expect(avisoParcela).toContain("Excluir parcela");
    expect(avisoParcela).toContain("Não é possível excluir a parcela");
    expect(avisoParcela).toContain("Entendi");
    expect(avisoParcela).toContain("Cancelar");
    expect(lista).toContain("parcelaPodeSerExcluida");
    expect(lista).toContain("titulosExcluirLancamentoReceita");
    expect(lista).toContain("ROTULO_EXCLUIR_LANCAMENTO");
    expect(lista).toContain("parcelaUnicaApagaLancamento");
    const aberta = { principalLiquidado: 0, quitada: false };
    expect(parcelaUnicaApagaLancamento({
      origemTipo: "manual",
      estado: "ativo",
      parcelas: [aberta],
    })).toBe(true);
    expect(parcelaUnicaApagaLancamento({
      origemTipo: "manual",
      estado: "ativo",
      parcelas: [aberta, aberta],
    })).toBe(false);
    expect(parcelaUnicaApagaLancamento({
      origemTipo: "compra_insumos",
      estado: "ativo",
      parcelas: [aberta],
    })).toBe(false);
    expect(lancamentoPodeSerExcluido({
      origemTipo: "manual",
      estado: "ativo",
      parcelas: [aberta],
    })).toBe(false);
    expect(lancamentoPodeSerExcluido({
      origemTipo: "manual",
      estado: "ativo",
      parcelas: [aberta, aberta],
    })).toBe(true);
    expect(lancamentoPodeSerExcluido({
      origemTipo: "manual",
      estado: "ativo",
      parcelas: [aberta, { principalLiquidado: 10, quitada: false }],
    })).toBe(false);
    expect(lancamentoPodeSerExcluido({
      origemTipo: "compra_insumos",
      estado: "ativo",
      parcelas: [aberta, aberta],
    })).toBe(false);
    expect(parcelaPage).not.toContain("Quantidade de parcelas");
    expect(lancamentoPage).toContain("titulosAtualizarLancamentoReceita");
    expect(lancamentoPage).toContain("Escolher arquivo");
    expect(lancamentoPage).toContain("lerArquivoEscolhido");
    expect(lancamentoPage).not.toContain('className="sr-only"');
    expect(lancamentoPage).toContain("Adicionar arquivo");
    expect(lancamentoPage).toContain("Tipo de anexo");
    expect(lancamentoPage.split('side="top"').length - 1).toBe(2);
    expect(lancamentoPage).toContain("titulosComplementoReceita");
    expect(lancamentoPage).not.toContain("Anexar boleto da parcela");
    expect(lancamentoPage).toContain("fazendaOrigemId");
    expect(lancamentoPage).toContain("FormInput");
    expect(lancamentoPage).toContain("Mais de 12x");
    expect(lancamentoPage).toContain("parcelaTemRecebimento");
    expect(lancamentoPage).toContain("rotuloParcelamentoReceita");
    expect(lancamentoPage).toContain('SelectItem value="avista">À vista');
    expect(lancamentoPage).toContain('SelectItem value="1">1x');
    expect(lancamentoPage).toContain('?"}editar=1');
    expect(lista).toContain("contasAReceberParcelaPath");
    expect(page).toContain("ROTULO_EDITAR_PARCELAS");
  });
});

describe("contasAReceberCondicao — tela e contrato oficial", () => {
  it("detalhe usa só titulosDefinirParcelas e não movimenta caixa", () => {
    expect(page).toContain("financeiroV2.titulosDefinirParcelas");
    expect(page).toContain("ROTULO_DEFINIR_PARCELAS");
    expect(page).toContain("ROTULO_EDITAR_PARCELAS");
    expect(page).toContain("titulosGet.invalidate");
    expect(page).toContain("titulosList.invalidate");
    expect(page).toContain("Recebimento à vista");
    expect(page).toContain("Recebimento parcelado");
    expect(page).toContain("Valor a receber");
    expect(page).toContain("textoConfirmacaoParcelasReceber");
    expect(page).not.toContain("liquidacaoPagar");
    expect(page).toContain("liquidacaoReceber");
    expect(page).toContain("liquidacaoEstornar");
    expect(page).not.toContain("trpc.financeiro.");
    expect(page).not.toContain("Pagamento único");
    expect(lista).not.toContain("titulosDefinirParcelas");
    expect(pagarPage).toContain("financeiroV2.titulosDefinirParcelas");
    expect(parcelaPage).not.toContain("rotuloHistorico");
    expect(parcelaPage).not.toContain('["Data", "Conta", "Valor", "Situação"]');
  });

  it("não altera o núcleo: a operação oficial continua a autoridade", () => {
    expect(v2Router).toMatch(/titulosDefinirParcelas: protectedProcedure/);
    expect(nucleo).toContain("if (titulo.estado === \"cancelado\") toTrpc(MSG_FIN_TITULO_CANCELADO)");
    expect(nucleo).toContain("if (await tituloTemLiquidacaoEfetiva(tx, userId, tituloId, true)) toTrpc(MSG_FIN_TITULO_COM_LIQUIDACAO)");
    expect(nucleo).toContain("return tituloTemLiquidacaoEfetiva(tx, userId, tituloId)");
    expect(legado).not.toContain("titulosDefinirParcelas");
  });
});
