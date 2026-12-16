/**
 * Apresentação da listagem somente leitura de Contas a Receber (Financeiro V2).
 *
 * A descoberta dos títulos usa titulosList (tipo receber). Saldo, vencimento,
 * parcelas e situação oficiais vêm de titulosGet (detalheTitulo) — o mesmo
 * recorte da lista a pagar. Não recalcula saldo nem chama o Financeiro legado.
 */

import {
  FINANCEIRO_CONTAS_A_PAGAR_PATH,
  FILTRO_ATIVOS,
  FILTRO_CANCELADO,
  FILTRO_TODOS,
  FILTRO_VENCIDAS,
  PERIODO_SEM_VENCIMENTO,
  PERIODO_TODAS,
  detalhesDoUsuarioAutenticado,
  filtrarLinhasContasAPagar,
  filtrosContasAPagarVazios,
  idTituloContasAPagar,
  opcoesFornecedorContasAPagar,
  ordenarLinhasContasAPagar,
  periodoMesAtualContasAPagar,
  rotuloSituacaoLinha,
  tituloEstaCancelado,
  type FiltrosContasAPagar,
  type LinhaContasAPagar,
  type PeriodoContasAPagar,
  type TituloV2DetalheOficial,
  type TituloV2ListaBruta,
  type ValorFiltroSituacaoContasAPagar,
} from "./contasAPagarListagem";

export const FINANCEIRO_CONTAS_A_RECEBER_PATH = "/financeiro/contas-a-receber";

export type { TituloV2DetalheOficial, TituloV2ListaBruta } from "./contasAPagarListagem";
export type LinhaContasAReceber = LinhaContasAPagar;
export type FiltrosContasAReceber = FiltrosContasAPagar;
export type PeriodoContasAReceber = PeriodoContasAPagar;

export {
  FILTRO_ATIVOS,
  FILTRO_CANCELADO,
  FILTRO_SEM_FAZENDA,
  FILTRO_TODOS,
  FILTRO_VENCIDAS,
  PERIODO_SEM_VENCIMENTO,
  PERIODO_TODAS,
  TEXTO_A_DEFINIR,
  detalhesDoUsuarioAutenticado,
  filtrarLinhasContasAPagar as filtrarLinhasContasAReceber,
  linhaVencida,
  nomeFazendaDaLinha,
  ordenarLinhasContasAPagar as ordenarLinhasContasAReceber,
  paginarContasAPagar as paginarContasAReceber,
  periodoMesAnterior,
  periodoMesSeguinte,
  rotuloMesAno,
  rotuloParcela,
  rotuloSituacaoTitulo,
  tituloEstaCancelado,
  vencimentoOuSaldoADefinir,
  referenciaOrigemVendaAnimais,
  rotuloOrigemTitulo,
  textoListagemOrigemVendaAnimais,
} from "./contasAPagarListagem";

export const idTituloContasAReceber = idTituloContasAPagar;

export function idsTitulosAReceber(titulos: ReadonlyArray<TituloV2ListaBruta>): number[] {
  return titulos.filter(titulo => titulo.tipo === "receber").map(titulo => titulo.id);
}

/** Uma linha por parcela oficial. Título sem parcela permanece localizável. */
export function linhasDaListagemAReceber(
  detalhes: ReadonlyArray<TituloV2DetalheOficial>,
): LinhaContasAReceber[] {
  const linhas: LinhaContasAReceber[] = [];
  for (const titulo of detalhes) {
    if (titulo.tipo !== "receber") continue;
    const documentoReferencia = titulo.documentoReferencia?.trim() ?? "";
    const parcelas = [...titulo.parcelas].sort((a, b) => a.numero - b.numero);
    if (parcelas.length === 0) {
      linhas.push({
        key: `titulo-${titulo.id}`,
        tituloId: titulo.id,
        userId: titulo.userId,
        parcelaId: null,
        parcelaNumero: null,
        totalParcelas: 0,
        fornecedor: titulo.contraparteNomeSnapshot,
        pessoaId: titulo.pessoaId,
        origemTipo: titulo.origemTipo,
        origemId: titulo.origemId,
        origemItemChave: titulo.origemItemChave,
        documentoReferencia,
        fazendaOrigemId: titulo.fazendaOrigemId,
        vencimento: null,
        valor: titulo.valorOriginal,
        saldoAberto: null,
        principalLiquidado: null,
        situacao: titulo.situacao,
        quitada: null,
        estado: titulo.estado,
        descricao: titulo.descricao,
      });
      continue;
    }
    for (const parcela of parcelas) {
      linhas.push({
        key: `parcela-${parcela.id}`,
        tituloId: titulo.id,
        userId: titulo.userId,
        parcelaId: parcela.id,
        parcelaNumero: parcela.numero,
        totalParcelas: parcelas.length,
        fornecedor: titulo.contraparteNomeSnapshot,
        pessoaId: titulo.pessoaId,
        origemTipo: titulo.origemTipo,
        origemId: titulo.origemId,
        origemItemChave: titulo.origemItemChave,
        documentoReferencia,
        fazendaOrigemId: titulo.fazendaOrigemId,
        vencimento: parcela.vencimento,
        valor: parcela.valorOriginal,
        saldoAberto: parcela.saldoPrincipal,
        principalLiquidado: parcela.principalLiquidado,
        situacao: titulo.situacao,
        quitada: parcela.quitada,
        estado: titulo.estado,
        descricao: titulo.descricao,
      });
    }
  }
  return linhas;
}

export function filtrosContasAReceberVazios(hojeISO: string): FiltrosContasAReceber {
  return {
    ...filtrosContasAPagarVazios(hojeISO),
    origemTipo: FILTRO_TODOS,
  };
}

export function filtrosContasAReceberTodasDatas(hojeISO: string): FiltrosContasAReceber {
  return {
    ...filtrosContasAReceberVazios(hojeISO),
    periodo: { tipo: "todas" },
  };
}

export type FiltroVencimentoReceber =
  | { modo: "todas" }
  | { modo: "hoje" }
  | { modo: "mes"; anoMes: string }
  | { modo: "ano"; ano: string }
  | { modo: "personalizado"; de: string; ate: string };

function isoCivil(ano: number, mes: number, dia: number): string {
  const data = new Date(ano, mes - 1, dia);
  const y = data.getFullYear();
  const m = String(data.getMonth() + 1).padStart(2, "0");
  const d = String(data.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function intervaloFiltroVencimento(
  filtro: FiltroVencimentoReceber,
  hojeISO = "",
): { de: string; ate: string } | null {
  if (filtro.modo === "todas") return null;
  if (filtro.modo === "hoje") return hojeISO ? { de: hojeISO, ate: hojeISO } : null;
  if (filtro.modo === "mes") {
    const [ano, mes] = filtro.anoMes.split("-").map(Number);
    const ultimo = new Date(ano, mes, 0).getDate();
    return {
      de: isoCivil(ano, mes, 1),
      ate: isoCivil(ano, mes, ultimo),
    };
  }
  if (filtro.modo === "ano") {
    return { de: `${filtro.ano}-01-01`, ate: `${filtro.ano}-12-31` };
  }
  if (!filtro.de && !filtro.ate) return null;
  return { de: filtro.de, ate: filtro.ate };
}

/** Título sem data só aparece em Todo o período. Período personalizado sem data ainda não corta a lista. */
export function linhaCabeNoFiltroVencimento(
  vencimento: string | null,
  filtro: FiltroVencimentoReceber,
  hojeISO = "",
): boolean {
  if (filtro.modo === "hoje") return vencimento === hojeISO;
  const intervalo = intervaloFiltroVencimento(filtro, hojeISO);
  if (!intervalo) return true;
  if (!vencimento) return false;
  if (intervalo.de && vencimento < intervalo.de) return false;
  if (intervalo.ate && vencimento > intervalo.ate) return false;
  return true;
}

export function opcoesSituacaoContasAReceber(): Array<{
  value: ValorFiltroSituacaoContasAPagar;
  label: string;
}> {
  return [
    { value: FILTRO_ATIVOS, label: "Ativas" },
    { value: "em_aberto", label: "Em aberto" },
    { value: "parcial", label: "Parcial" },
    { value: FILTRO_VENCIDAS, label: "Vencidas" },
    { value: "liquidado", label: "Recebidas" },
    { value: FILTRO_CANCELADO, label: "Canceladas" },
  ];
}

export function opcoesClienteContasAReceber(
  linhas: ReadonlyArray<LinhaContasAReceber>,
): Array<{ value: string; label: string }> {
  return opcoesFornecedorContasAPagar(linhas);
}

export function rotuloSituacaoLinhaReceber(linha: LinhaContasAReceber, hojeISO?: string): string {
  const texto = rotuloSituacaoLinha(linha, hojeISO);
  if (texto === "Quitada") return "Recebida";
  return texto;
}

export function clienteDaLinha(linha: LinhaContasAReceber): string {
  return linha.fornecedor;
}

/** A parcela da linha ainda tem saldo e o título não está cancelado. */
export function linhaPodeInformarRecebimento(
  linha: Pick<LinhaContasAReceber, "estado" | "parcelaId" | "quitada" | "saldoAberto">,
): boolean {
  if (tituloEstaCancelado(linha)) return false;
  if (linha.parcelaId == null) return false;
  if (linha.quitada === true) return false;
  if (linha.saldoAberto != null && !(linha.saldoAberto > 0)) return false;
  return true;
}

/** Categorias do lançamento, na ordem gravada, sem repetir a mesma. */
export function idsCategoriaDaApropriacao(
  apropriacoes: ReadonlyArray<{ categoriaId?: number | null }>,
): number[] {
  const ids: number[] = [];
  for (const item of apropriacoes) {
    const id = item.categoriaId;
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0 || ids.includes(id)) continue;
    ids.push(id);
  }
  return ids;
}

/** Segunda linha do resumo: categorias e o cliente. Sem categoria, fica só o cliente. */
export function textoResumoSecundarioReceber(categorias: readonly string[], cliente: string): string {
  const nomes: string[] = [];
  for (const categoria of categorias) {
    const nome = categoria.trim();
    if (nome && !nomes.includes(nome)) nomes.push(nome);
  }
  const pessoa = cliente.trim();
  if (nomes.length === 0) return pessoa;
  if (!pessoa) return nomes.join(", ");
  return `${nomes.join(", ")} · ${pessoa}`;
}

const SITUACOES_FILTRO = new Set<string>([
  FILTRO_ATIVOS,
  FILTRO_CANCELADO,
  "em_aberto",
  "parcial",
  "liquidado",
  "vencido",
]);

function parseAnoMes(anoMes: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(anoMes);
}

function periodoDaQuery(mesRaw: string, hojeISO: string): PeriodoContasAReceber {
  if (mesRaw === PERIODO_TODAS) return { tipo: "todas" };
  if (mesRaw === PERIODO_SEM_VENCIMENTO) return { tipo: "sem_vencimento" };
  if (parseAnoMes(mesRaw)) return { tipo: "mes", anoMes: mesRaw };
  return periodoMesAtualContasAPagar(hojeISO);
}

function mesParaQuery(periodo: PeriodoContasAReceber): string {
  if (periodo.tipo === "todas") return PERIODO_TODAS;
  if (periodo.tipo === "sem_vencimento") return PERIODO_SEM_VENCIMENTO;
  return periodo.anoMes;
}

export function filtrosContasAReceberDaQuery(search: string, hojeISO: string): FiltrosContasAReceber {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const situacaoRaw = params.get("situacao")?.trim();
  let situacao = situacaoRaw && SITUACOES_FILTRO.has(situacaoRaw) ? situacaoRaw : FILTRO_ATIVOS;
  if (params.get("vencidas") === "1" && (!situacaoRaw || situacaoRaw === FILTRO_ATIVOS)) {
    situacao = FILTRO_VENCIDAS;
  }
  return {
    fazendaId: params.get("fazenda")?.trim() ?? FILTRO_TODOS,
    situacao,
    fornecedorId: params.get("cliente")?.trim() ?? FILTRO_TODOS,
    origemTipo: FILTRO_TODOS,
    pesquisa: params.get("q")?.trim() ?? "",
    periodo: periodoDaQuery(params.get("mes")?.trim() ?? "", hojeISO),
  };
}

export function contasAReceberListagemPath(filtros: FiltrosContasAReceber): string {
  const params = new URLSearchParams();
  if (filtros.fazendaId) params.set("fazenda", filtros.fazendaId);
  if (filtros.situacao) params.set("situacao", filtros.situacao);
  if (filtros.fornecedorId) params.set("cliente", filtros.fornecedorId);
  params.set("mes", mesParaQuery(filtros.periodo));
  if (filtros.pesquisa.trim()) params.set("q", filtros.pesquisa.trim());
  const qs = params.toString();
  return qs ? `${FINANCEIRO_CONTAS_A_RECEBER_PATH}?${qs}` : FINANCEIRO_CONTAS_A_RECEBER_PATH;
}

export function contasAReceberDetalhePath(id: number, filtros?: FiltrosContasAReceber): string {
  const base = `${FINANCEIRO_CONTAS_A_RECEBER_PATH}/${id}`;
  if (!filtros) return base;
  const qs = contasAReceberListagemPath(filtros).split("?")[1];
  return qs ? `${base}?${qs}` : base;
}

/** Volta da edição aberta pela ficha, sem o marcador de origem. */
export function contasAReceberFichaPath(tituloId: number, search = ""): string {
  const origem = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  origem.delete("editar");
  origem.delete("receber");
  origem.delete("parcela");
  origem.delete("origem");
  const qs = origem.toString();
  const base = `${FINANCEIRO_CONTAS_A_RECEBER_PATH}/${tituloId}`;
  return qs ? `${base}?${qs}` : base;
}

export function contasAReceberLancamentoPath(tituloId: number, parcelaId: number, search = ""): string {
  const base = `${FINANCEIRO_CONTAS_A_RECEBER_PATH}/${tituloId}/lancamento`;
  const origem = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  origem.delete("editar");
  origem.delete("receber");
  origem.set("parcela", String(parcelaId));
  const qs = origem.toString();
  return qs ? `${base}?${qs}` : base;
}

export function contasAReceberParcelaPath(tituloId: number, parcelaId: number, search = ""): string {
  const base = `${FINANCEIRO_CONTAS_A_RECEBER_PATH}/${tituloId}/parcela/${parcelaId}`;
  const origem = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  origem.delete("editar");
  origem.delete("receber");
  const qs = origem.toString();
  return qs ? `${base}?${qs}` : base;
}

export function contasAReceberVoltarPath(search: string, hojeISO: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const origem = new URLSearchParams(bruto);
  const venc = origem.get("venc")?.trim() ?? "";
  const de = origem.get("de")?.trim() ?? "";
  const ate = origem.get("ate")?.trim() ?? "";
  const filtros = filtrosContasAReceberDaQuery(bruto, hojeISO);
  if (!venc && !de && !ate && !origem.get("mes")?.trim()) filtros.periodo = { tipo: "todas" };
  const base = contasAReceberListagemPath(filtros);
  if (!venc && !de && !ate) return base;
  const params = new URLSearchParams(base.split("?")[1] ?? "");
  params.delete("mes");
  if (venc) params.set("venc", venc);
  if (de) params.set("de", de);
  if (ate) params.set("ate", ate);
  return `${FINANCEIRO_CONTAS_A_RECEBER_PATH}?${params.toString()}`;
}

export function listagemAReceberNaoUsaRotaAPagar(): boolean {
  return FINANCEIRO_CONTAS_A_RECEBER_PATH !== FINANCEIRO_CONTAS_A_PAGAR_PATH;
}

export function paginaDaListaReceber<T>(linhas: readonly T[], pagina: number, tamanho: number): {
  itens: T[];
  pagina: number;
  paginas: number;
} {
  const tamanhoOk = Math.max(1, Math.trunc(tamanho) || 1);
  const paginas = Math.max(1, Math.ceil(linhas.length / tamanhoOk));
  const atual = Math.min(Math.max(1, Math.trunc(pagina) || 1), paginas);
  const inicio = (atual - 1) * tamanhoOk;
  return { itens: linhas.slice(inicio, inicio + tamanhoOk), pagina: atual, paginas };
}

export function montarListagemAReceber(
  detalhes: ReadonlyArray<TituloV2DetalheOficial>,
  userId: number | undefined,
  filtros: FiltrosContasAReceber,
  hojeISO: string,
): LinhaContasAReceber[] {
  const doUsuario = typeof userId === "number"
    ? detalhesDoUsuarioAutenticado(detalhes, userId)
    : detalhes;
  return ordenarLinhasContasAPagar(
    filtrarLinhasContasAPagar(linhasDaListagemAReceber(doUsuario), filtros, hojeISO),
  );
}

export type AnexoVisivelNaLinha = {
  id: number;
  nomeOriginal: string;
  storagePath: string;
  tipo: string | null;
  parcelaId: number | null;
};

/** Uma parcela usa os anexos do lançamento. Duas ou mais usam os arquivos daquela parcela. */
export function anexosVisiveisNaLinha(input: {
  totalParcelas: number;
  parcelaId: number | null;
  anexosLancamento: readonly AnexoVisivelNaLinha[];
  anexosDasParcelas: readonly AnexoVisivelNaLinha[];
}): AnexoVisivelNaLinha[] {
  if (input.totalParcelas <= 1) return [...input.anexosLancamento];
  if (input.parcelaId == null) return [];
  return input.anexosDasParcelas.filter(anexo => anexo.parcelaId === input.parcelaId);
}
