/**
 * Cadastro manual de receita (Contas a Receber).
 * Reusa a validação da despesa e titulosCreateManual com tipo receber.
 * Não recebe e não mexe no caixa.
 */

import { MSG_FIN_FAZENDA_OBRIGATORIA } from "@shared/financeiroNucleo";
import {
  MSG_DESPESA_DATA,
  MSG_DESPESA_DESCRICAO,
  MSG_DESPESA_FORNECEDOR,
  aplicarModalidadeDespesa,
  aplicarQuantidadeDespesa,
  fornecedoresAtivosDespesa,
  mensagemErroDespesaManual,
  rascunhoDespesaVazio,
  redistribuirParcelasDespesa,
  validarDespesaManual,
  type ErrosDespesaManual,
  type FazendaDespesaV2,
  type FornecedorDespesaV2,
  type ModalidadeDespesaManual,
  type PayloadDespesaManual,
  type RascunhoDespesaManual,
} from "./contasAPagarDespesa";
import { FINANCEIRO_CONTAS_A_RECEBER_PATH } from "./contasAReceberListagem";
import { FINANCEIRO_PESSOAS_CADASTRO_PATH } from "./pessoasListagem";

export const MSG_RECEITA_DESCRICAO = "Informe a descrição da receita.";
export const MSG_RECEITA_DATA = "Informe a data de emissão.";
export const MSG_RECEITA_PAGADOR = "Selecione o cliente.";
export const MSG_RECEITA_CADASTRADA = "Receita cadastrada. O recebimento é feito no detalhe.";
export const MSG_RECEITA_ERRO = "Não foi possível cadastrar a receita.";
export const MSG_RECEITA_OCUPADA = "Aguarde o cadastro em andamento.";
export const MSG_RECEITA_SEM_CAIXA = "A receita entra em aberto. Nada entra no caixa agora.";

export type PagadorReceitaV2 = FornecedorDespesaV2;
export type FazendaReceitaV2 = FazendaDespesaV2;
export type RascunhoReceitaManual = RascunhoDespesaManual;
export type ErrosReceitaManual = ErrosDespesaManual;
export type ModalidadeReceitaManual = ModalidadeDespesaManual;
export type PayloadReceitaManual = Omit<PayloadDespesaManual, "tipo"> & { tipo: "receber" };

export const rascunhoReceitaVazio = rascunhoDespesaVazio;
export { novaChaveIdempotenciaTituloManual, PREFIXO_CHAVE_TITULO_MANUAL } from "./contasAPagarDespesa";
export const aplicarModalidadeReceita = aplicarModalidadeDespesa;
export const aplicarQuantidadeReceita = aplicarQuantidadeDespesa;
export const redistribuirParcelasReceita = redistribuirParcelasDespesa;
export const pagadoresAtivosReceita = fornecedoresAtivosDespesa;

export const FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH = `${FINANCEIRO_CONTAS_A_RECEBER_PATH}/nova`;

function queryListaReceber(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const origem = new URLSearchParams(bruto);
  const params = new URLSearchParams();
  for (const chave of ["venc", "de", "ate", "q"] as const) {
    const valor = origem.get(chave)?.trim() ?? "";
    if (valor) params.set(chave, valor);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function caminhoNovaReceita(search = ""): string {
  return `${FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH}${queryListaReceber(search)}`;
}

export function caminhoListaApartirDaReceita(search = ""): string {
  return `${FINANCEIRO_CONTAS_A_RECEBER_PATH}${queryListaReceber(search)}`;
}

export function caminhoNovaPessoaReceita(retorno = FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH): string {
  return `${FINANCEIRO_PESSOAS_CADASTRO_PATH}?retorno=${encodeURIComponent(retorno)}`;
}

export function caminhoNovaFazendaReceita(retorno = FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH): string {
  return `/fazendas/cadastro?retorno=${encodeURIComponent(retorno)}`;
}

const CHAVE_RASCUNHO_RECEITA = "fd.receita.rascunho";

function ehRascunhoReceita(valor: unknown): valor is RascunhoReceitaManual {
  if (!valor || typeof valor !== "object") return false;
  const rascunho = valor as RascunhoReceitaManual;
  return typeof rascunho.pessoaId === "string"
    && typeof rascunho.fazendaOrigemId === "string"
    && typeof rascunho.descricao === "string"
    && typeof rascunho.valorOriginal === "string"
    && typeof rascunho.dataCompetencia === "string"
    && typeof rascunho.observacoes === "string"
    && (rascunho.modalidade === "unico" || rascunho.modalidade === "parcelado" || rascunho.modalidade === "a_definir")
    && typeof rascunho.quantidade === "number"
    && Array.isArray(rascunho.linhas);
}

export function rascunhoReceitaGuardado(bruto: string | null): RascunhoReceitaManual | null {
  if (!bruto) return null;
  try {
    const valor = JSON.parse(bruto) as unknown;
    return ehRascunhoReceita(valor) ? valor : null;
  } catch {
    return null;
  }
}

export function guardarRascunhoReceita(rascunho: RascunhoReceitaManual): void {
  sessionStorage.setItem(CHAVE_RASCUNHO_RECEITA, JSON.stringify(rascunho));
}

export function lerRascunhoReceita(): RascunhoReceitaManual | null {
  if (typeof sessionStorage === "undefined") return null;
  return rascunhoReceitaGuardado(sessionStorage.getItem(CHAVE_RASCUNHO_RECEITA));
}

export function limparRascunhoReceita(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(CHAVE_RASCUNHO_RECEITA);
}

/** O cadastro novo (fazenda ou parceiro) substitui o campo que foi criar. O resto do rascunho fica. */
export function completarReceitaComRetorno(
  rascunho: RascunhoReceitaManual,
  retorno: { pessoaId?: string; fazendaId?: string },
): RascunhoReceitaManual {
  return {
    ...rascunho,
    ...(retorno.pessoaId ? { pessoaId: retorno.pessoaId } : {}),
    ...(retorno.fazendaId ? { fazendaOrigemId: retorno.fazendaId } : {}),
  };
}

export function validarReceitaManual(input: {
  rascunho: RascunhoReceitaManual;
  pagadores: readonly PagadorReceitaV2[];
  fazendas: readonly FazendaReceitaV2[];
}): { ok: true; payload: PayloadReceitaManual } | { ok: false; erros: ErrosReceitaManual } {
  const resultado = validarDespesaManual({
    rascunho: input.rascunho,
    fornecedores: input.pagadores,
    fazendas: input.fazendas,
  });
  if (!resultado.ok) {
    const erros = { ...resultado.erros };
    if (erros.pessoaId === MSG_DESPESA_FORNECEDOR) erros.pessoaId = MSG_RECEITA_PAGADOR;
    if (erros.descricao === MSG_DESPESA_DESCRICAO) erros.descricao = MSG_RECEITA_DESCRICAO;
    if (erros.dataCompetencia === MSG_DESPESA_DATA) erros.dataCompetencia = MSG_RECEITA_DATA;
    if (!input.rascunho.fazendaOrigemId.trim()) erros.fazendaOrigemId = MSG_FIN_FAZENDA_OBRIGATORIA;
    return { ok: false, erros };
  }
  if (resultado.payload.fazendaOrigemId == null) {
    return { ok: false, erros: { fazendaOrigemId: MSG_FIN_FAZENDA_OBRIGATORIA, linhas: {} } };
  }
  return { ok: true, payload: { ...resultado.payload, tipo: "receber" } };
}

export function mensagemErroReceitaManual(codigo?: string, detalhe?: string): string {
  const texto = mensagemErroDespesaManual(codigo, detalhe);
  if (texto.includes("despesa")) return texto.replace("despesa", "receita");
  return texto === "Não foi possível cadastrar a despesa." ? MSG_RECEITA_ERRO : texto;
}
