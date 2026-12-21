/**
 * Apresentação e validação de Caixa e Bancos V2.
 * Extrato e transferência usam o núcleo. Não misturam legado.
 * Não recalculam saldo acumulado no período filtrado.
 */

import { dinheiroPositivo, fromCentavos, toCentavos } from "@shared/financeiroMoeda";
import {
  MSG_FIN_CONTA_INATIVA,
  MSG_FIN_CONTA_NAO_ENCONTRADA,
  MSG_FIN_SALDO_INSUFICIENTE,
  MSG_FIN_TRANSFERENCIA_MESMA_CONTA,
  MSG_FIN_VALOR_POSITIVO,
  isFinanceiroContaTipo,
  type FinanceiroContaTipo,
} from "@shared/financeiroNucleo";
import {
  MSG_CONTA_V2_FAZENDA,
  MSG_CONTA_V2_NOME,
  MSG_CONTA_V2_TIPO,
  contasVisiveisParaUsuario,
  fazendaIdDoFormulario,
  parseSaldoAberturaContaV2,
  type ContaFinanceiraV2Oficial,
  type ErrosCadastroContaV2,
} from "./contasFinanceirasV2";

export const MSG_EXTRATO_V2_VAZIO = "Nenhuma movimentação neste período.";
export const MSG_EXTRATO_V2_SEM_SALDO_ACUMULADO =
  "O saldo acumulado do período não é exibido para não misturar com movimentos de fora do filtro.";
export const MSG_TRANSFERENCIA_CONTA_ORIGEM = "Selecione a conta de origem.";
export const MSG_TRANSFERENCIA_CONTA_DESTINO = "Selecione a conta de destino.";
export const MSG_TRANSFERENCIA_DATA = "Informe a data da transferência.";
export const MSG_TRANSFERENCIA_RESULTADO_DESCONHECIDO =
  "Não foi possível confirmar se a transferência foi gravada. Consulte o extrato oficial. Não inicie outra transferência.";
export const MSG_TRANSFERENCIA_OCUPADA = "Aguarde a confirmação em andamento.";
export const PREFIXO_CHAVE_TRANSFERENCIA = "trf-";

export type MovimentoExtratoV2 = {
  id: number;
  userId?: number;
  contaId: number;
  dataMovimento: string;
  direcao: string;
  natureza: string;
  valor: string | number;
  descricao: string;
  referencia?: string | null;
  liquidacaoId?: number | null;
  transferenciaId?: number | null;
  movimentoOriginalId?: number | null;
  contrapartePessoaId?: number | null;
  contaContraparteId?: number | null;
  transferenciaEstado?: string | null;
  transferenciaOriginalId?: number | null;
};

export type ExtratoV2Oficial = {
  conta: ContaFinanceiraV2Oficial;
  saldoAtual: string | number;
  movimentos: MovimentoExtratoV2[];
};

export type FiltroExtratoV2 = {
  contaId: number | "";
  de: string;
  ate: string;
};

export type TransferenciaCaixaInput = {
  contaOrigemId: string;
  contaDestinoId: string;
  valor: string;
  dataTransferencia: string;
  descricao?: string;
};

export type TransferenciaCaixaValida = {
  contaOrigemId: number;
  contaDestinoId: number;
  valor: number;
  dataTransferencia: string;
  descricao: string | null;
};

export type ErrosTransferenciaCaixa = Partial<Record<
  "contaOrigemId" | "contaDestinoId" | "valor" | "dataTransferencia",
  string
>>;

export function novaChaveIdempotenciaTransferencia(): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  return `${PREFIXO_CHAVE_TRANSFERENCIA}${uuid.replace(/-/g, "")}`.slice(0, 80);
}

export function ordenarMovimentosExtrato(
  movimentos: readonly MovimentoExtratoV2[],
): MovimentoExtratoV2[] {
  return [...movimentos].sort((a, b) => {
    const data = a.dataMovimento.localeCompare(b.dataMovimento);
    if (data !== 0) return data;
    return a.id - b.id;
  });
}

export function deslocarMesExtrato(anoMes: string, passo: number): string {
  const [anoTexto, mesTexto] = anoMes.split("-");
  const data = new Date(Number(anoTexto), Number(mesTexto) - 1 + passo, 1);
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  return `${ano}-${mes}`;
}

export function limitesMesExtrato(anoMes: string): { de: string; ate: string } {
  const [anoTexto, mesTexto] = anoMes.split("-");
  const ultimo = new Date(Number(anoTexto), Number(mesTexto), 0).getDate();
  return {
    de: `${anoTexto}-${mesTexto}-01`,
    ate: `${anoTexto}-${mesTexto}-${String(ultimo).padStart(2, "0")}`,
  };
}

export function periodoExtratoValido(filtro: Pick<FiltroExtratoV2, "de" | "ate">): boolean {
  if (filtro.de && !/^\d{4}-\d{2}-\d{2}$/.test(filtro.de)) return false;
  if (filtro.ate && !/^\d{4}-\d{2}-\d{2}$/.test(filtro.ate)) return false;
  if (filtro.de && filtro.ate && filtro.de > filtro.ate) return false;
  return true;
}

export function deveOmitirSaldoAcumulado(filtro: Pick<FiltroExtratoV2, "de" | "ate">): boolean {
  return Boolean(filtro.de || filtro.ate);
}

/** O histórico mostra o que ainda vale. O estorno e o lançamento que ele cancelou ficam de fora. O saldo continua contando os dois. */
export function movimentosVisiveisNoExtrato(
  movimentos: readonly MovimentoExtratoV2[],
): MovimentoExtratoV2[] {
  const cancelados = new Set<number>();
  for (const movimento of movimentos) {
    if (!movimento.natureza.startsWith("estorno_")) continue;
    if (movimento.movimentoOriginalId != null) cancelados.add(movimento.movimentoOriginalId);
  }
  return movimentos.filter(movimento => (
    !movimento.natureza.startsWith("estorno_")
    && !cancelados.has(movimento.id)
    && movimento.transferenciaEstado !== "estornada"
    && movimento.transferenciaOriginalId == null
  ));
}

export function rotuloDirecaoExtrato(direcao: string): "Entrada" | "Saída" | string {
  if (direcao === "entrada") return "Entrada";
  if (direcao === "saida") return "Saída";
  return direcao;
}

export function rotuloNaturezaExtrato(natureza: string): string {
  const mapa: Record<string, string> = {
    recebimento: "Recebimento",
    pagamento: "Pagamento",
    transferencia_saida: "Transferência (saída)",
    transferencia_entrada: "Transferência (entrada)",
    estorno_recebimento: "Estorno de recebimento",
    estorno_pagamento: "Estorno de pagamento",
  };
  return mapa[natureza] ?? natureza;
}

export function origemMovimentoExtrato(mov: MovimentoExtratoV2): string {
  if (mov.transferenciaId) return `Transferência #${mov.transferenciaId}`;
  if (mov.liquidacaoId) return `Liquidação #${mov.liquidacaoId}`;
  if (mov.referencia?.trim()) return mov.referencia.trim();
  return rotuloNaturezaExtrato(mov.natureza);
}

export function contasAtivasParaTransferencia(
  contas: readonly ContaFinanceiraV2Oficial[],
  userId: number | null | undefined,
): ContaFinanceiraV2Oficial[] {
  return contasVisiveisParaUsuario(contas, userId).filter(conta => conta.ativa);
}

/** Com uma fazenda escolhida, só entram as contas dela e as da empresa. Em Todas as fazendas, entram todas as ativas. */
export function contasParaTransferenciaNaFazenda(
  contas: readonly ContaFinanceiraV2Oficial[],
  userId: number | null | undefined,
  fazendaId: string,
  filtrarFazenda: boolean,
): ContaFinanceiraV2Oficial[] {
  return contasAtivasParaTransferencia(contas, userId).filter(conta =>
    !filtrarFazenda || contaVisivelNaFazenda(conta, fazendaId),
  );
}

/** A conta já escolhida na origem não entra no destino. */
export function contasDestinoTransferencia(
  contas: readonly ContaFinanceiraV2Oficial[],
  contaOrigemId: string,
): ContaFinanceiraV2Oficial[] {
  const origem = contaOrigemId.trim();
  if (!origem) return [...contas];
  return contas.filter(conta => String(conta.id) !== origem);
}

/** Na entrada, a outra conta é a origem. Na saída, a outra conta é o destino. */
export function rotuloContaTransferenciaPendente(direcao: "entrada" | "saida"): string {
  return direcao === "entrada" ? "Conta de origem" : "Conta de destino";
}

/** A linha do banco já traz valor e data. A outra conta completa a transferência. */
export function pedidoTransferenciaDaLinhaPendente(
  linha: { direcao: "entrada" | "saida"; valor: string; dataMovimento: string },
  contaAtualId: number,
  contaOutraId: number,
  descricao: string,
): TransferenciaCaixaInput {
  const entrada = linha.direcao === "entrada";
  const valor = Math.abs(Number(linha.valor));
  return {
    contaOrigemId: String(entrada ? contaOutraId : contaAtualId),
    contaDestinoId: String(entrada ? contaAtualId : contaOutraId),
    valor: Number.isFinite(valor) ? valor.toFixed(2).replace(".", ",") : "",
    dataTransferencia: linha.dataMovimento,
    descricao,
  };
}

export function validarTransferenciaCaixaV2(
  input: TransferenciaCaixaInput,
  contas: readonly ContaFinanceiraV2Oficial[],
  userId: number | null | undefined,
): { ok: true; payload: TransferenciaCaixaValida } | { ok: false; erros: ErrosTransferenciaCaixa } {
  const erros: ErrosTransferenciaCaixa = {};
  const visiveis = contasVisiveisParaUsuario(contas, userId);
  const origemId = Number(input.contaOrigemId);
  const destinoId = Number(input.contaDestinoId);
  const origem = visiveis.find(c => c.id === origemId);
  const destino = visiveis.find(c => c.id === destinoId);

  if (!Number.isInteger(origemId) || origemId <= 0) erros.contaOrigemId = MSG_TRANSFERENCIA_CONTA_ORIGEM;
  else if (!origem) erros.contaOrigemId = MSG_FIN_CONTA_NAO_ENCONTRADA;
  else if (!origem.ativa) erros.contaOrigemId = MSG_FIN_CONTA_INATIVA;

  if (!Number.isInteger(destinoId) || destinoId <= 0) erros.contaDestinoId = MSG_TRANSFERENCIA_CONTA_DESTINO;
  else if (!destino) erros.contaDestinoId = MSG_FIN_CONTA_NAO_ENCONTRADA;
  else if (!destino.ativa) erros.contaDestinoId = MSG_FIN_CONTA_INATIVA;

  if (origem && destino && origem.id === destino.id) {
    erros.contaDestinoId = MSG_FIN_TRANSFERENCIA_MESMA_CONTA;
  }

  const valorParse = parseSaldoAberturaContaV2(input.valor);
  if (!valorParse.ok || !dinheiroPositivo(valorParse.valor)) {
    erros.valor = MSG_FIN_VALOR_POSITIVO;
  } else if (origem && origem.saldoAtual != null) {
    const saldo = toCentavos(origem.saldoAtual);
    if (Number.isFinite(saldo) && saldo < toCentavos(valorParse.valor)) {
      erros.valor = MSG_FIN_SALDO_INSUFICIENTE;
    }
  }

  const data = input.dataTransferencia.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) erros.dataTransferencia = MSG_TRANSFERENCIA_DATA;

  if (Object.keys(erros).length || !valorParse.ok) return { ok: false, erros };
  return {
    ok: true,
    payload: {
      contaOrigemId: origemId,
      contaDestinoId: destinoId,
      valor: valorParse.valor,
      dataTransferencia: data,
      descricao: input.descricao?.trim() || null,
    },
  };
}

export function resumoTransferenciaCaixa(payload: TransferenciaCaixaValida, contas: readonly ContaFinanceiraV2Oficial[]) {
  const origem = contas.find(c => c.id === payload.contaOrigemId);
  const destino = contas.find(c => c.id === payload.contaDestinoId);
  return {
    origem: origem?.nome ?? `#${payload.contaOrigemId}`,
    destino: destino?.nome ?? `#${payload.contaDestinoId}`,
    valor: fromCentavos(toCentavos(payload.valor)),
    data: payload.dataTransferencia,
  };
}

export function validarEdicaoContaV2(
  input: { nome: string; tipo: string; banco?: string; agencia?: string; numeroConta?: string; fazendaId?: string },
): { ok: true; payload: { nome: string; tipo: FinanceiroContaTipo; banco: string | null; agencia: string | null; numeroConta: string | null; fazendaId: number | null } }
  | { ok: false; erros: ErrosCadastroContaV2 } {
  const erros: ErrosCadastroContaV2 = {};
  const nome = input.nome.trim();
  if (!nome) erros.nome = MSG_CONTA_V2_NOME;
  else if (nome.length > 120) erros.nome = "O nome da conta pode ter no máximo 120 caracteres.";
  if (!isFinanceiroContaTipo(input.tipo)) erros.tipo = MSG_CONTA_V2_TIPO;
  const banco = input.banco?.trim() || "";
  if (banco.length > 100) erros.banco = "O banco pode ter no máximo 100 caracteres.";
  const agencia = input.agencia?.trim() || "";
  if (agencia.length > 20) erros.agencia = "A agência pode ter no máximo 20 caracteres.";
  const numeroConta = input.numeroConta?.trim() || "";
  if (numeroConta.length > 30) erros.numeroConta = "O número da conta pode ter no máximo 30 caracteres.";
  const fazenda = fazendaIdDoFormulario(input.fazendaId);
  if (!fazenda.ok) erros.fazendaId = MSG_CONTA_V2_FAZENDA;
  if (Object.keys(erros).length || !isFinanceiroContaTipo(input.tipo)) return { ok: false, erros };
  return {
    ok: true,
    payload: {
      nome,
      tipo: input.tipo,
      banco: banco || null,
      agencia: agencia || null,
      numeroConta: numeroConta || null,
      fazendaId: fazenda.ok ? fazenda.fazendaId : null,
    },
  };
}

export function exibirSelectFazendaCaixa(quantidadeFazendas: number): boolean {
  return quantidadeFazendas > 1;
}

/** Todas as fazendas mostra tudo. Uma fazenda mostra as contas dela e as da empresa. */
export function contaVisivelNaFazenda(
  conta: { fazendaId?: number | null },
  fazendaId: string,
): boolean {
  const escolha = fazendaId.trim();
  if (!escolha || escolha === "todas") return true;
  if (!/^\d+$/.test(escolha)) return true;
  const id = Number(escolha);
  return conta.fazendaId == null || conta.fazendaId === id;
}

export function contasParaListagemCaixa(
  contas: readonly ContaFinanceiraV2Oficial[],
  userId: number | null | undefined,
  somenteAtivas: boolean,
): ContaFinanceiraV2Oficial[] {
  const visiveis = contasVisiveisParaUsuario(contas, userId);
  return somenteAtivas ? visiveis.filter(c => c.ativa) : visiveis;
}

/** A data já está no topo do quadro. A hora e o documento longo só atravancam a descrição. */
export function textoVisivelExtratoBanco(descricao: string, dataIso: string): string {
  let texto = restaurarLetraExtratoBanco(descricao);
  const partes = dataIso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (partes) {
    const [, ano, mes, dia] = partes;
    for (const data of [`${dia}/${mes}/${ano}`, `${dia}/${mes}`, `${ano}-${mes}-${dia}`]) {
      texto = texto.split(data).join(" ");
    }
  }
  texto = texto
    .replace(/\b\d{2}:\d{2}(?::\d{2})?\b/g, " ")
    .replace(/\b\d{2}\/\d{2}(?:\/\d{2,4})?\b/g, " ")
    .replace(/\b\d{8,}\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+-\s+(?=-)/g, " ")
    .trim()
    .replace(/^(?:-\s*)+|(?:\s*-)+$/g, "")
    .trim();
  return texto || descricao.replace(/\s+/g, " ").trim();
}

/** Saída diz para onde o dinheiro foi. Entrada diz de onde ele veio. */
export function rotuloTransferenciaExtrato(natureza: string, nomeConta: string): string {
  const nome = nomeConta.trim();
  if (natureza === "transferencia_saida") return nome ? `Transferência para ${nome}` : "Transferência";
  if (natureza === "transferencia_entrada") return nome ? `Transferência de ${nome}` : "Transferência";
  return "Transferência";
}

export type ContextoLupaConciliacao = {
  retorno: string;
  contaId: number;
  linhaBancoId: number;
  valorBanco: number;
  dataBanco: string;
};

/** Entrada do banco abre Contas a receber. Saída abre Contas a pagar. A data é a da linha. */
export function caminhoListaDaLupaPendente(
  linha: { id: number; direcao: "entrada" | "saida"; dataMovimento: string; valor: string | number },
  contaId: number,
  fazendaId: number | null,
): string {
  const base = linha.direcao === "entrada" ? "/financeiro/contas-a-receber" : "/financeiro/contas-a-pagar";
  const params = new URLSearchParams({
    venc: "periodo",
    de: linha.dataMovimento,
    ate: linha.dataMovimento,
    retorno: `/financeiro/v2/contas/${contaId}/extrato?aba=pendentes`,
    linha: String(linha.id),
    valor: String(linha.valor),
    data: linha.dataMovimento,
  });
  if (fazendaId && fazendaId > 0) params.set("fazenda", String(fazendaId));
  return `${base}?${params.toString()}`;
}

export function retornoConciliacaoDaQuery(search: string): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const retorno = new URLSearchParams(raw).get("retorno")?.trim() ?? "";
  return /^\/financeiro\/v2\/contas\/\d+\/extrato\?aba=pendentes$/.test(retorno) ? retorno : "";
}

export type RascunhoLancamentoConciliacao = {
  contaId: number;
  linhaId: number;
  pessoaId: string;
  descricao: string;
  categoriaId: string;
  centroCustoId: string;
};

const CHAVE_RASCUNHO_LANCAMENTO_CONCILIACAO = "fd.conciliacao.lancamento.rascunho";

export function caminhoPendentesDaConciliacao(contaId: number, linhaId?: number): string {
  const params = new URLSearchParams({ aba: "pendentes" });
  if (linhaId && Number.isInteger(linhaId) && linhaId > 0) params.set("linha", String(linhaId));
  return `/financeiro/v2/contas/${contaId}/extrato?${params.toString()}`;
}

export function caminhoCadastroParceiroDaConciliacao(
  contaId: number,
  linha: { id: number; direcao: "entrada" | "saida" },
): string {
  const novo = linha.direcao === "entrada" ? "cliente" : "fornecedor";
  const retorno = caminhoPendentesDaConciliacao(contaId, linha.id);
  return `/financeiro/pessoas?novo=${novo}&retorno=${encodeURIComponent(retorno)}`;
}

export function retornoParceiroDaConciliacao(search: string): { linhaId: number; pessoaId: number } | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const linhaId = Number(params.get("linha"));
  const pessoaBruta = params.get("fornecedorId")?.trim()
    || params.get("compradorId")?.trim()
    || params.get("pessoaId")?.trim()
    || "";
  const pessoaId = Number(pessoaBruta);
  if (!Number.isInteger(linhaId) || linhaId <= 0) return null;
  if (!Number.isInteger(pessoaId) || pessoaId <= 0) return null;
  return { linhaId, pessoaId };
}

export function guardarRascunhoLancamentoConciliacao(rascunho: RascunhoLancamentoConciliacao): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(CHAVE_RASCUNHO_LANCAMENTO_CONCILIACAO, JSON.stringify(rascunho));
}

export function lerRascunhoLancamentoConciliacao(): RascunhoLancamentoConciliacao | null {
  if (typeof sessionStorage === "undefined") return null;
  const bruto = sessionStorage.getItem(CHAVE_RASCUNHO_LANCAMENTO_CONCILIACAO);
  if (!bruto) return null;
  try {
    const lido = JSON.parse(bruto) as Partial<RascunhoLancamentoConciliacao>;
    const contaId = Number(lido.contaId);
    const linhaId = Number(lido.linhaId);
    if (!Number.isInteger(contaId) || contaId <= 0 || !Number.isInteger(linhaId) || linhaId <= 0) return null;
    return {
      contaId,
      linhaId,
      pessoaId: typeof lido.pessoaId === "string" ? lido.pessoaId : "",
      descricao: typeof lido.descricao === "string" ? lido.descricao : "",
      categoriaId: typeof lido.categoriaId === "string" ? lido.categoriaId : "",
      centroCustoId: typeof lido.centroCustoId === "string" ? lido.centroCustoId : "",
    };
  } catch {
    return null;
  }
}

export function limparRascunhoLancamentoConciliacao(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(CHAVE_RASCUNHO_LANCAMENTO_CONCILIACAO);
}

export function comRetornoConciliacao(caminho: string, retorno: string, search = ""): string {
  if (!retorno) return caminho;
  const corte = caminho.indexOf("?");
  const base = corte >= 0 ? caminho.slice(0, corte) : caminho;
  const params = new URLSearchParams(corte >= 0 ? caminho.slice(corte + 1) : "");
  params.set("retorno", retorno);
  const origem = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const chave of ["linha", "valor", "data"] as const) {
    const atual = origem.get(chave)?.trim() ?? "";
    if (atual) params.set(chave, atual);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function contextoLupaDaQuery(search: string): ContextoLupaConciliacao | null {
  const retorno = retornoConciliacaoDaQuery(search);
  if (!retorno) return null;
  const conta = /^\/financeiro\/v2\/contas\/(\d+)\/extrato\?aba=pendentes$/.exec(retorno);
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const linhaBancoId = Number(params.get("linha"));
  const valorBanco = Number(params.get("valor"));
  const dataBanco = params.get("data")?.trim() ?? "";
  if (!conta || !Number.isInteger(linhaBancoId) || linhaBancoId <= 0) return null;
  if (!Number.isFinite(valorBanco)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataBanco)) return null;
  return {
    retorno,
    contaId: Number(conta[1]),
    linhaBancoId,
    valorBanco,
    dataBanco,
  };
}

export function centavosDaLista(valor: string | number | null | undefined): number {
  const n = Number(valor);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function diferencaConciliacao(valorBanco: number, valorSelecionado: number): number {
  return (centavosDaLista(valorBanco) - centavosDaLista(valorSelecionado)) / 100;
}

function somarDiasISO(data: string, dias: number): string {
  const base = new Date(`${data}T00:00:00`);
  base.setDate(base.getDate() + dias);
  const mes = String(base.getMonth() + 1).padStart(2, "0");
  const dia = String(base.getDate()).padStart(2, "0");
  return `${base.getFullYear()}-${mes}-${dia}`;
}

export function intervaloBuscaConciliacao(data: string): { de: string; ate: string } {
  return { de: somarDiasISO(data, -2), ate: somarDiasISO(data, 2) };
}

export function liquidacoesLivresDaConta(
  eventos: readonly { tipo: string; contaId: number; liquidacaoId: number; estornadaPorLiquidacaoId: number | null; parcelaId?: number | null; alocacoesDesteTitulo?: readonly { parcelaId: number }[] }[],
  contaId: number,
  parcelaId: number | null,
  tipo: "pagamento" | "recebimento",
): number[] {
  const ids: number[] = [];
  for (const evento of eventos) {
    if (evento.tipo && evento.tipo !== tipo) continue;
    if (evento.contaId !== contaId) continue;
    if (evento.estornadaPorLiquidacaoId != null) continue;
    if (parcelaId != null) {
      const daParcela = evento.alocacoesDesteTitulo?.some(item => item.parcelaId === parcelaId) ?? true;
      if (!daParcela) continue;
    }
    ids.push(evento.liquidacaoId);
  }
  return ids;
}

export function movimentoLivreDaConciliacao(
  movimentos: readonly MovimentoExtratoV2[],
  ligados: ReadonlySet<number>,
  liquidacaoIds: ReadonlySet<number>,
  banco: { id: number; dataMovimento: string; direcao: string; valor: string | number },
): number | null {
  const candidatos = movimentosVisiveisNoExtrato(movimentos).filter(movimento => (
    movimento.liquidacaoId != null
    && liquidacaoIds.has(movimento.liquidacaoId)
    && !ligados.has(movimento.id)
    && movimento.direcao === banco.direcao
    && centavosDaLista(movimento.valor) === centavosDaLista(banco.valor)
    && Math.abs(Date.parse(`${movimento.dataMovimento.slice(0, 10)}T00:00:00`) - Date.parse(`${banco.dataMovimento}T00:00:00`)) / 86_400_000 <= 2
  ));
  return candidatos.length === 1 ? candidatos[0]!.id : null;
}

/** O quadro do sistema mostra o tipo, a pessoa e a descrição só quando ela acrescenta algo. */
export function resumoSistemaConciliacao(natureza: string, descricao: string, nomePessoa: string, nomeConta = ""): string {
  if (natureza.startsWith("transferencia")) return rotuloTransferenciaExtrato(natureza, nomeConta);
  const tipo = rotuloNaturezaExtrato(natureza);
  const pessoa = nomePessoa.trim();
  const partes = [tipo];
  if (pessoa && pessoa.toLowerCase() !== tipo.toLowerCase()) partes.push(pessoa);
  let resto = descricao.trim();
  for (const pedaco of [tipo, pessoa]) {
    if (!pedaco) continue;
    resto = resto.replace(new RegExp(pedaco.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), " ");
  }
  resto = resto.replace(/[·\-]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(de|do|da|para|por)$/i.test(resto)) resto = "";
  if (resto) partes.push(resto);
  return partes.join(" · ");
}

/** O arquivo antigo do banco trocou o acento por um losango. Estas palavras voltam ao normal. */
function restaurarLetraExtratoBanco(descricao: string): string {
  const trocas: Array<[RegExp, string]> = [
    [/APLICA\uFFFD{1,2}O/gi, "APLICAÇÃO"],
    [/LIQUIDA\uFFFD{1,2}O/gi, "LIQUIDAÇÃO"],
    [/REMUNERA\uFFFD{1,2}O/gi, "REMUNERAÇÃO"],
    [/MANUTEN\uFFFD{1,2}O/gi, "MANUTENÇÃO"],
    [/OPERA\uFFFD{1,2}O/gi, "OPERAÇÃO"],
    [/MOVIMENTA\uFFFD{1,2}O/gi, "MOVIMENTAÇÃO"],
    [/TRANSFER\uFFFDNCIA/gi, "TRANSFERÊNCIA"],
    [/AG\uFFFDNCIA/gi, "AGÊNCIA"],
    [/COBRAN\uFFFDA/gi, "COBRANÇA"],
    [/POUPAN\uFFFDA/gi, "POUPANÇA"],
    [/D\uFFFDBITO/gi, "DÉBITO"],
    [/CR\uFFFDDITO/gi, "CRÉDITO"],
    [/SERVI\uFFFDO/gi, "SERVIÇO"],
    [/CART\uFFFDO/gi, "CARTÃO"],
    [/CONV\uFFFDNIO/gi, "CONVÊNIO"],
    [/F\uFFFDCIL/gi, "FÁCIL"],
  ];
  return trocas.reduce((atual, [de, para]) => atual.replace(de, para), descricao);
}

export type PedidoLancamentoExtrato = {
  contaId: number;
  data: string;
  valorCampo: string;
  descricao: string;
  retorno: string;
};

function valorBancoParaCampo(valor: string): string {
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero <= 0) return "";
  return numero.toFixed(2).replace(".", ",");
}

/** Abre a despesa ou a receita já com a data, o valor e a descrição da linha do banco. */
export function caminhoLancamentoDoExtrato(input: {
  direcao: "entrada" | "saida";
  contaId: number;
  data: string;
  valor: string;
  descricao: string;
}): string {
  const retorno = `/financeiro/v2/contas/${input.contaId}/extrato`;
  const params = new URLSearchParams({
    extratoConta: String(input.contaId),
    extratoData: input.data.slice(0, 10),
    extratoValor: input.valor,
    extratoDescricao: input.descricao.slice(0, 255),
    retorno,
  });
  const base = input.direcao === "entrada" ? "/financeiro/contas-a-receber/nova" : "/financeiro/contas-a-pagar/nova";
  return `${base}?${params.toString()}`;
}

export function pedidoLancamentoDoExtrato(search: string): PedidoLancamentoExtrato | null {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(bruto);
  const contaId = Number(params.get("extratoConta"));
  const data = params.get("extratoData")?.trim() ?? "";
  const valorCampo = valorBancoParaCampo(params.get("extratoValor")?.trim() ?? "");
  const descricao = params.get("extratoDescricao")?.trim() ?? "";
  const retorno = params.get("retorno")?.trim() ?? "";
  if (!Number.isInteger(contaId) || contaId <= 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !valorCampo || !descricao) return null;
  if (retorno !== `/financeiro/v2/contas/${contaId}/extrato`) return null;
  return { contaId, data, valorCampo, descricao, retorno };
}
