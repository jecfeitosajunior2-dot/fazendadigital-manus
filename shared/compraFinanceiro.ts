/**
 * Condição de pagamento da compra de animais.
 * O título em Contas a Pagar nasce na confirmação da compra.
 */

import { dinheiroPositivo, fromCentavos, toCentavos } from "./financeiroMoeda";
import {
  FINANCEIRO_ORIGEM_COMPRA_ANIMAIS,
  FINANCEIRO_ORIGEM_ITEM_PRINCIPAL,
  MSG_FIN_PARCELAS_SOMA,
  MSG_FIN_VALOR_POSITIVO,
  validarOrigemTitulo,
  validarSomaParcelas,
  type FinanceiroCondicaoStatus,
} from "./financeiroNucleo";
import { dataCivilVendaValida } from "./vendaFinanceiro";

export const CONDICOES_PAGAMENTO_COMPRA = [
  "a_vista",
  "a_prazo",
  "parcelado",
  "definir_depois",
] as const;
export type CondicaoPagamentoCompra = (typeof CONDICOES_PAGAMENTO_COMPRA)[number];

export const PREFIXO_CONDICAO_TITULO_COMPRA = "condicao_pagamento:";

export const MSG_COMPRA_CONDICAO_INVALIDA = "Selecione a condição de pagamento.";
export const MSG_COMPRA_CONDICAO_A_VISTA =
  "Compra à vista deve ter uma parcela no valor total, com vencimento na data da compra.";
export const MSG_COMPRA_CONDICAO_A_PRAZO =
  "Compra a prazo deve ter uma parcela no valor total e vencimento na data da compra ou depois.";
export const MSG_COMPRA_CONDICAO_PARCELADO = "Informe duas ou mais parcelas para o parcelamento.";
export const MSG_COMPRA_CONDICAO_DEFINIR_DEPOIS =
  "Para definir depois, não informe parcelas na confirmação da compra.";
export const MSG_COMPRA_VENCIMENTO_INVALIDO = "Informe uma data de vencimento válida.";
export const MSG_COMPRA_VENCIMENTO_ANTES_DA_COMPRA =
  "O vencimento não pode ser anterior à data da compra.";
export const MSG_COMPRA_PARCELA_NUMERO_INVALIDO = "Informe um número de parcela válido.";
export const MSG_COMPRA_PARCELA_NUMERO_DUPLICADO = "A numeração das parcelas não pode se repetir.";
export const MSG_COMPRA_DEFINIR_DEPOIS_ORIENTACAO =
  "O valor da compra será registrado em Contas a Pagar, e os vencimentos poderão ser definidos posteriormente.";

export type ParcelaPagamentoCompra = {
  numero: number;
  vencimento: string;
  valorOriginal: number;
};

export type CondicaoPagamentoCompraOk = {
  ok: true;
  condicao: CondicaoPagamentoCompra;
  condicaoStatusTitulo: FinanceiroCondicaoStatus;
  parcelas: ParcelaPagamentoCompra[];
};

export type CondicaoPagamentoCompraErro = { ok: false; message: string };

export function isCondicaoPagamentoCompra(value: unknown): value is CondicaoPagamentoCompra {
  return CONDICOES_PAGAMENTO_COMPRA.includes(value as CondicaoPagamentoCompra);
}

export function origemFinanceiraCompraAnimais(compraId: number) {
  return validarOrigemTitulo({
    origemTipo: FINANCEIRO_ORIGEM_COMPRA_ANIMAIS,
    origemId: compraId,
    origemItemChave: FINANCEIRO_ORIGEM_ITEM_PRINCIPAL,
  });
}

export function observacaoCondicaoTituloCompra(condicao: CondicaoPagamentoCompra): string {
  return `${PREFIXO_CONDICAO_TITULO_COMPRA}${condicao}`;
}

export function lerCondicaoTituloCompra(observacoes: string | null | undefined): CondicaoPagamentoCompra | null {
  const raw = String(observacoes ?? "").trim();
  if (!raw.startsWith(PREFIXO_CONDICAO_TITULO_COMPRA)) return null;
  const condicao = raw.slice(PREFIXO_CONDICAO_TITULO_COMPRA.length).trim();
  return isCondicaoPagamentoCompra(condicao) ? condicao : null;
}

function normalizarParcela(
  parcela: ParcelaPagamentoCompra,
): { ok: true; parcela: ParcelaPagamentoCompra } | CondicaoPagamentoCompraErro {
  if (!Number.isInteger(parcela.numero) || parcela.numero <= 0) {
    return { ok: false, message: MSG_COMPRA_PARCELA_NUMERO_INVALIDO };
  }
  if (!dinheiroPositivo(parcela.valorOriginal)) {
    return { ok: false, message: MSG_FIN_VALOR_POSITIVO };
  }
  const vencimento = String(parcela.vencimento ?? "").trim();
  if (!dataCivilVendaValida(vencimento)) {
    return { ok: false, message: MSG_COMPRA_VENCIMENTO_INVALIDO };
  }
  return {
    ok: true,
    parcela: {
      numero: parcela.numero,
      vencimento,
      valorOriginal: fromCentavos(toCentavos(parcela.valorOriginal)),
    },
  };
}

function validarListaParcelas(
  parcelas: ReadonlyArray<ParcelaPagamentoCompra>,
  dataCompra: string,
  valorTotal: number,
): CondicaoPagamentoCompraErro | { ok: true; parcelas: ParcelaPagamentoCompra[] } {
  const normalizadas: ParcelaPagamentoCompra[] = [];
  const numeros = new Set<number>();
  for (const parcela of parcelas) {
    const ok = normalizarParcela(parcela);
    if (!ok.ok) return ok;
    if (numeros.has(ok.parcela.numero)) {
      return { ok: false, message: MSG_COMPRA_PARCELA_NUMERO_DUPLICADO };
    }
    numeros.add(ok.parcela.numero);
    if (ok.parcela.vencimento < dataCompra) {
      return { ok: false, message: MSG_COMPRA_VENCIMENTO_ANTES_DA_COMPRA };
    }
    normalizadas.push(ok.parcela);
  }
  if (!validarSomaParcelas(valorTotal, normalizadas)) {
    return { ok: false, message: MSG_FIN_PARCELAS_SOMA };
  }
  return { ok: true, parcelas: [...normalizadas].sort((a, b) => a.numero - b.numero) };
}

export function validarCondicaoPagamentoCompra(input: {
  data: string;
  valorTotal: number;
  condicao?: string | null;
  parcelas?: ReadonlyArray<ParcelaPagamentoCompra> | null;
}): CondicaoPagamentoCompraOk | CondicaoPagamentoCompraErro {
  const data = String(input.data ?? "").trim();
  if (!dataCivilVendaValida(data)) {
    return { ok: false, message: MSG_COMPRA_VENCIMENTO_INVALIDO };
  }
  if (!dinheiroPositivo(input.valorTotal)) {
    return { ok: false, message: MSG_FIN_VALOR_POSITIVO };
  }
  const condicao = input.condicao == null || input.condicao === ""
    ? "a_vista"
    : input.condicao;
  if (!isCondicaoPagamentoCompra(condicao)) {
    return { ok: false, message: MSG_COMPRA_CONDICAO_INVALIDA };
  }

  const informadas = (input.parcelas ?? []).filter(Boolean);

  if (condicao === "definir_depois") {
    if (informadas.length) return { ok: false, message: MSG_COMPRA_CONDICAO_DEFINIR_DEPOIS };
    return { ok: true, condicao, condicaoStatusTitulo: "a_definir", parcelas: [] };
  }

  if (condicao === "a_vista") {
    const parcelas = informadas.length
      ? informadas
      : [{ numero: 1, vencimento: data, valorOriginal: input.valorTotal }];
    if (parcelas.length !== 1) return { ok: false, message: MSG_COMPRA_CONDICAO_A_VISTA };
    const lista = validarListaParcelas(parcelas, data, input.valorTotal);
    if (!lista.ok) return lista;
    if (lista.parcelas[0]!.vencimento !== data) {
      return { ok: false, message: MSG_COMPRA_CONDICAO_A_VISTA };
    }
    return { ok: true, condicao, condicaoStatusTitulo: "definida", parcelas: lista.parcelas };
  }

  if (condicao === "a_prazo") {
    if (informadas.length !== 1) return { ok: false, message: MSG_COMPRA_CONDICAO_A_PRAZO };
    const lista = validarListaParcelas(informadas, data, input.valorTotal);
    if (!lista.ok) return lista;
    return { ok: true, condicao, condicaoStatusTitulo: "definida", parcelas: lista.parcelas };
  }

  if (informadas.length < 2) return { ok: false, message: MSG_COMPRA_CONDICAO_PARCELADO };
  const lista = validarListaParcelas(informadas, data, input.valorTotal);
  if (!lista.ok) return lista;
  return { ok: true, condicao, condicaoStatusTitulo: "definida", parcelas: lista.parcelas };
}
