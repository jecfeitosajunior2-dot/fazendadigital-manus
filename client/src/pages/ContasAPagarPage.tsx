import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Paperclip } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { PullToRefreshIndicator } from "@/components/PullToRefreshIndicator";
import MobileCard from "@/components/MobileCard";
import TablePaginationFooter, { type TablePageSize } from "@/components/TablePaginationFooter";
import ParcelaReceberAvisos, { type AvisoExcluirParcela } from "@/components/ParcelaReceberAvisos";
import { CloneActionIcon, DeleteActionIcon, EditActionIcon, RecebimentoActionIcon } from "@/components/icons/FarmActionIcons";
import { FD_PRIMARY, FormDatePicker, FormSelect } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { lancamentoPodeSerExcluido, parcelaPodeSerExcluida, parcelaTemRecebimento, parcelaUnicaApagaLancamento, ROTULO_EXCLUIR_LANCAMENTO } from "@/lib/contasAReceberCondicao";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { FINANCEIRO_CONTAS_V2_PATH, MSG_SEM_CONTA_V2_ATIVA, deveOrientarCadastroContaV2, type ContaFinanceiraV2Oficial } from "@/lib/contasFinanceirasV2";
import { comRetornoConciliacao, diferencaConciliacao, retornoConciliacaoDaQuery } from "@/lib/caixaBancosV2";
import { BarraConciliacaoLupa, VoltarConciliacao } from "@/components/BarraConciliacaoLupa";
import { avisoDaSelecaoConciliacao, linhaParcialNaConciliacao, somarCaixaConciliacao, useConciliacaoLupa } from "@/hooks/useConciliacaoLupa";
import {
  FILTRO_ATIVOS,
  FILTRO_TODOS,
  FINANCEIRO_CONTAS_A_PAGAR_PATH,
  TEXTO_A_DEFINIR,
  contasAPagarDetalhePath,
  contasAPagarParcelaPath,
  detalhesDoUsuarioAutenticado,
  filtrarLinhasContasAPagar,
  filtrosContasAPagarDaQuery,
  idsTitulosAPagar,
  linhaVencida,
  linhasDaListagemAPagar,
  opcoesSituacaoContasAPagar,
  ordenarLinhasContasAPagar,
  paginarContasAPagar,
  periodoMesAnterior,
  periodoMesSeguinte,
  rotuloMesAno,
  rotuloSituacaoLinha,
  vencimentoOuSaldoADefinir,
  type FiltrosContasAPagar,
  type LinhaContasAPagar,
  type TituloV2DetalheOficial,
  type TituloV2ListaBruta,
} from "@/lib/contasAPagarListagem";
import {
  anexosVisiveisNaLinha,
  idsCategoriaDaApropriacao,
  intervaloFiltroVencimento,
  linhaCabeNoFiltroVencimento,
  textoResumoSecundarioReceber,
  type AnexoVisivelNaLinha,
  type FiltroVencimentoReceber,
} from "@/lib/contasAReceberListagem";
import {
  rotuloSituacaoEventoPagamento,
  type EventoHistoricoPagamentoOficial,
} from "@/lib/contasAPagarDetalhe";
import { caminhoNovaDespesa, guardarRascunhoDespesa } from "@/lib/contasAPagarDespesa";
import { rascunhoCloneDaReceita } from "@/lib/contasAReceberReceita";
import { nomeTipoAnexoReceita } from "@shared/receitaComplemento";
import { ROTULO_REGISTRAR_PAGAMENTO } from "@/lib/contasAPagarPagamento";

type AnexosDoTitulo = {
  lancamento: AnexoVisivelNaLinha[];
  parcelas: AnexoVisivelNaLinha[];
};

const anexosVazios: AnexosDoTitulo = { lancamento: [], parcelas: [] };

const FILTER_EMPTY = "__all__";
const FONTE_LISTA = "'Inter', sans-serif";
const estiloCabecalho = { fontFamily: FONTE_LISTA, fontSize: "12px", fontWeight: 500 };
const estiloInfo = { fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 400 };
const listControlClass = "h-11 min-h-[44px] text-[14px]";
const caixaSelecaoClass = "h-4 w-4 accent-[#16A34A]";

const TABLE_COLUMNS = [
  { key: "vencimento", label: "Vencimento", align: "center" as const },
  { key: "pagamento", label: "Pagamento", align: "center" as const },
  { key: "resumo", label: "Resumo do Lançamento", align: "left" as const },
  { key: "total", label: "Total", align: "right" as const },
  { key: "situacao", label: "Situação", align: "center" as const },
  { key: "anexo", label: "", align: "center" as const },
  { key: "acoes", label: "Ações", align: "center" as const },
];

function formatarValorOficial(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(n * 100)));
}

function corSituacaoLinha(linha: LinhaContasAPagar, hojeISO: string): string {
  const texto = rotuloSituacaoLinha(linha, hojeISO);
  if (texto === "Cancelado") return "#6B7280";
  if (texto === "Quitada" || texto === "Liquidado") return "#16A34A";
  if (texto === "Vencido" || texto === "Vencida") return "#DC2626";
  if (texto === "Parcial") return "#D97706";
  return "#0369A1";
}

function somarValoresLinhas(itens: LinhaContasAPagar[]): number {
  const centavos = itens.reduce((soma, linha) => {
    const n = Number(linha.valor);
    if (!Number.isFinite(n)) return soma;
    return soma + Math.round(n * 100);
  }, 0);
  return centavos / 100;
}

function filtroDaQuery(search: string): FiltroVencimentoReceber {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(bruto);
  const venc = params.get("venc")?.trim() ?? "";
  const de = params.get("de")?.trim() ?? "";
  const ate = params.get("ate")?.trim() ?? "";
  if (venc === "hoje") return { modo: "hoje" };
  if (venc === "periodo" || (de && ate)) return { modo: "personalizado", de, ate };
  if (/^\d{4}$/.test(venc)) return { modo: "ano", ano: venc };
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(venc)) return { modo: "mes", anoMes: venc };
  const mes = params.get("mes")?.trim() ?? "";
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return { modo: "mes", anoMes: mes };
  return { modo: "todas" };
}

function caminhoListaPagar(filtros: FiltrosContasAPagar, filtro: FiltroVencimentoReceber): string {
  const params = new URLSearchParams();
  if (filtro.modo === "hoje") params.set("venc", "hoje");
  if (filtro.modo === "mes") params.set("venc", filtro.anoMes);
  if (filtro.modo === "ano") params.set("venc", filtro.ano);
  if (filtro.modo === "personalizado") {
    params.set("venc", "periodo");
    if (filtro.de) params.set("de", filtro.de);
    if (filtro.ate) params.set("ate", filtro.ate);
  }
  if (filtros.fazendaId && filtros.fazendaId !== FILTRO_TODOS) params.set("fazenda", filtros.fazendaId);
  if (filtros.situacao && filtros.situacao !== FILTRO_ATIVOS) params.set("situacao", filtros.situacao);
  if (filtros.fornecedorId && filtros.fornecedorId !== FILTRO_TODOS) params.set("fornecedor", filtros.fornecedorId);
  if (filtros.origemTipo && filtros.origemTipo !== FILTRO_TODOS) params.set("origem", filtros.origemTipo);
  if (filtros.pesquisa.trim()) params.set("q", filtros.pesquisa.trim());
  const qs = params.toString();
  return qs ? `${FINANCEIRO_CONTAS_A_PAGAR_PATH}?${qs}` : FINANCEIRO_CONTAS_A_PAGAR_PATH;
}

function mesDeHoje(hojeISO: string): FiltroVencimentoReceber {
  return { modo: "mes", anoMes: hojeISO.slice(0, 7) };
}

function anoDeHoje(hojeISO: string): FiltroVencimentoReceber {
  return { modo: "ano", ano: hojeISO.slice(0, 4) };
}

function deslocarFiltro(filtro: FiltroVencimentoReceber, hojeISO: string, sentido: -1 | 1): FiltroVencimentoReceber {
  if (filtro.modo === "mes") {
    const base = { tipo: "mes" as const, anoMes: filtro.anoMes };
    const proximo = sentido < 0 ? periodoMesAnterior(base, hojeISO) : periodoMesSeguinte(base, hojeISO);
    return { modo: "mes", anoMes: proximo.anoMes };
  }
  if (filtro.modo === "ano") return { modo: "ano", ano: String(Number(filtro.ano) + sentido) };
  return filtro;
}

function rotuloIntervalo(filtro: FiltroVencimentoReceber, padrao: string): string {
  const intervalo = intervaloFiltroVencimento(filtro);
  if (!intervalo?.de || !intervalo.ate) return padrao;
  if (intervalo.de === intervalo.ate) return formatDateBR(intervalo.de);
  return `${formatDateBR(intervalo.de)} – ${formatDateBR(intervalo.ate)}`;
}

function rascunhoPeriodo(filtro: FiltroVencimentoReceber, hojeISO: string): { de: string; ate: string } {
  const inicioMes = `${hojeISO.slice(0, 7)}-01`;
  if (filtro.modo === "personalizado" && (filtro.de || filtro.ate)) {
    return { de: filtro.de || inicioMes, ate: filtro.ate || hojeISO };
  }
  return { de: inicioMes, ate: hojeISO };
}

function rotuloFiltroVencimento(filtro: FiltroVencimentoReceber): string {
  if (filtro.modo === "todas") return "Todo o período";
  if (filtro.modo === "hoje") return "Hoje";
  if (filtro.modo === "mes") return rotuloMesAno(filtro.anoMes);
  if (filtro.modo === "ano") return filtro.ano;
  return rotuloIntervalo(filtro, "Período personalizado");
}

function nomesCategoriaPorId(
  ids: readonly number[],
  categorias: ReadonlyArray<{ id: number; nome: string }>,
): string[] {
  const nomes: string[] = [];
  for (const id of ids) {
    const nome = categorias.find(categoria => categoria.id === id)?.nome.trim() ?? "";
    if (nome && !nomes.includes(nome)) nomes.push(nome);
  }
  return nomes;
}

function dataUltimoPagamentoDaParcela(
  eventos: ReadonlyArray<EventoHistoricoPagamentoOficial>,
  parcelaId: number | null,
): string | null {
  if (parcelaId == null) return null;
  let ultima: { data: string; id: number } | null = null;
  for (const evento of eventos) {
    if (rotuloSituacaoEventoPagamento(evento) !== "Pagamento") continue;
    if (!evento.alocacoesDesteTitulo.some(alocacao => alocacao.parcelaId === parcelaId)) continue;
    if (
      !ultima
      || evento.dataLiquidacao > ultima.data
      || (evento.dataLiquidacao === ultima.data && evento.liquidacaoId > ultima.id)
    ) {
      ultima = { data: evento.dataLiquidacao, id: evento.liquidacaoId };
    }
  }
  return ultima?.data ?? null;
}

function formatarVencimentoLinha(vencimento: string | null): string {
  if (vencimentoOuSaldoADefinir(vencimento)) return TEXTO_A_DEFINIR;
  return formatDateBR(vencimento);
}

function linhaPodeRegistrarPagamento(linha: LinhaContasAPagar): boolean {
  if (linha.estado === "cancelado" || linha.parcelaId == null || linha.quitada === true) return false;
  return linha.saldoAberto != null && linha.saldoAberto > 0;
}

function tituloResumoLinha(linha: LinhaContasAPagar): string {
  const descricao = linha.descricao.trim();
  if (descricao) return descricao;
  return linha.fornecedor.trim() || "—";
}

function textoAvisoLista(pesquisa: string, filtro: FiltroVencimentoReceber, situacao: string): string {
  if (pesquisa.trim()) return "Nenhuma conta a pagar encontrada.";
  if (situacao && situacao !== FILTRO_ATIVOS) return "Nenhuma conta a pagar com esses filtros.";
  if (filtro.modo === "hoje") return "Nenhuma conta a pagar com vencimento hoje.";
  if (filtro.modo === "mes") return `Nenhuma conta a pagar com vencimento em ${rotuloMesAno(filtro.anoMes)}.`;
  if (filtro.modo === "ano") return `Nenhuma conta a pagar com vencimento em ${filtro.ano}.`;
  if (filtro.modo !== "todas") return "Nenhuma conta a pagar nesse período.";
  return "Nenhuma conta a pagar cadastrada.";
}


export default function ContasAPagarPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const retornoConciliacao = retornoConciliacaoDaQuery(search);
  const modoSelecao = Boolean(retornoConciliacao);
  const lupa = useConciliacaoLupa(search);
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(() => new Set());
  const utils = trpc.useUtils();
  const hojeISO = formatDateInputLocal();
  const [filtros, setFiltros] = useState(() => filtrosContasAPagarDaQuery(search, hojeISO));
  const [filtroVencimento, setFiltroVencimento] = useState<FiltroVencimentoReceber>(() => filtroDaQuery(search));
  const [painelPeriodoAberto, setPainelPeriodoAberto] = useState(false);
  const [rascunhoDe, setRascunhoDe] = useState("");
  const [rascunhoAte, setRascunhoAte] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<TablePageSize>(25);
  const [vencimentoAsc, setVencimentoAsc] = useState(true);
  const [detalhes, setDetalhes] = useState<TituloV2DetalheOficial[] | null>(null);
  const [categoriasPorTitulo, setCategoriasPorTitulo] = useState<Record<number, number[]>>({});
  const [pagamentos, setPagamentos] = useState<Record<number, EventoHistoricoPagamentoOficial[]>>({});
  const [anexosPorTitulo, setAnexosPorTitulo] = useState<Record<number, AnexosDoTitulo>>({});
  const [detalheErro, setDetalheErro] = useState<string | null>(null);
  const [detalheLoading, setDetalheLoading] = useState(false);
  const [avisoExcluir, setAvisoExcluir] = useState<AvisoExcluirParcela | null>(null);
  const cargaSeq = useRef(0);
  const excluirParcela = trpc.financeiroV2.titulosExcluirParcelaReceita.useMutation();
  const excluirLancamento = trpc.financeiroV2.titulosExcluirLancamentoReceita.useMutation();

  const listQuery = trpc.financeiroV2.titulosList.useQuery();
  const contasV2 = trpc.financeiroV2.contasList.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const fazendas = [...(fazendasQuery.data ?? [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const categorias = categoriasQuery.data ?? [];
  const carregarDetalhes = useCallback(async (titulos: TituloV2ListaBruta[]) => {
    const ordem = ++cargaSeq.current;
    const ids = idsTitulosAPagar(titulos);
    setDetalheLoading(true);
    setDetalheErro(null);
    try {
      if (ids.length === 0) {
        if (ordem === cargaSeq.current) {
          setDetalhes([]);
          setCategoriasPorTitulo({});
          setPagamentos({});
          setAnexosPorTitulo({});
        }
        return;
      }
      const pares = await Promise.all(ids.map(async id => {
        const detalhe = await utils.financeiroV2.titulosGet.fetch({ id });
        let eventos: EventoHistoricoPagamentoOficial[] = [];
        try {
          const historico = await utils.financeiroV2.tituloHistoricoPagamentos.fetch({ tituloId: id });
          eventos = (historico.eventos ?? []) as EventoHistoricoPagamentoOficial[];
        } catch {
          eventos = [];
        }
        let anexos = anexosVazios;
        try {
          const complemento = await utils.financeiroV2.titulosComplementoReceita.fetch({ tituloId: id });
          anexos = {
            lancamento: (complemento.anexos ?? []).map(anexo => ({ ...anexo, parcelaId: anexo.parcelaId ?? null })),
            parcelas: (complemento.anexosDasParcelas ?? []).map(anexo => ({ ...anexo, parcelaId: anexo.parcelaId ?? null })),
          };
        } catch {
          anexos = anexosVazios;
        }
        const extra = detalhe as TituloV2DetalheOficial & { apropriacoes?: Array<{ categoriaId?: number | null }> };
        return { detalhe, eventos, anexos, categorias: idsCategoriaDaApropriacao(extra.apropriacoes ?? []) };
      }));
      if (ordem !== cargaSeq.current) return;
      setDetalhes(pares.map(par => par.detalhe) as TituloV2DetalheOficial[]);
      setPagamentos(Object.fromEntries(pares.map(par => [par.detalhe.id, par.eventos])));
      setAnexosPorTitulo(Object.fromEntries(pares.map(par => [par.detalhe.id, par.anexos])));
      setCategoriasPorTitulo(Object.fromEntries(pares.map(par => [par.detalhe.id, par.categorias])));
    } catch (erro) {
      if (ordem !== cargaSeq.current) return;
      setDetalhes(null);
      setCategoriasPorTitulo({});
      setPagamentos({});
      setAnexosPorTitulo({});
      setDetalheErro(erro instanceof Error ? erro.message : "Não foi possível carregar as contas a pagar.");
    } finally {
      if (ordem === cargaSeq.current) setDetalheLoading(false);
    }
  }, [utils]);

  useEffect(() => {
    if (!listQuery.data) return;
    void carregarDetalhes(listQuery.data);
  }, [listQuery.data, carregarDetalhes]);

  const atualizar = useCallback(async () => {
    const lista = await listQuery.refetch();
    if (lista.error) {
      toast.error("Não foi possível atualizar a listagem.");
      return;
    }
    if (lista.data) await carregarDetalhes(lista.data);
    toast.success("Listagem atualizada.");
  }, [carregarDetalhes, listQuery]);

  const { containerRef, state } = usePullToRefresh({
    onRefresh: atualizar,
    enabled: true,
  });

  useEffect(() => {
    const next = filtrosContasAPagarDaQuery(search, hojeISO);
    const proximoFiltro = filtroDaQuery(search);
    const destino = comRetornoConciliacao(caminhoListaPagar({ ...next, periodo: { tipo: "todas" } }, proximoFiltro), retornoConciliacaoDaQuery(search), search);
    const atual = search.startsWith("?") ? search : search ? `?${search}` : "";
    const destinoSearch = destino.includes("?") ? destino.slice(destino.indexOf("?")) : "";
    if (atual !== destinoSearch) {
      setLocation(destino, { replace: true });
      return;
    }
    setFiltros({ ...next, periodo: { tipo: "todas" } });
    setFiltroVencimento(proximoFiltro);
  }, [search, setLocation, hojeISO]);

  useEffect(() => {
    setPage(1);
  }, [filtros, pageSize]);

  const atualizarFiltro = (patch: Partial<FiltrosContasAPagar>) => {
    const next = { ...filtros, ...patch, periodo: { tipo: "todas" as const } };
    setFiltros(next);
    setLocation(comRetornoConciliacao(caminhoListaPagar(next, filtroVencimento), retornoConciliacao, search), { replace: true });
  };

  const definirFiltroVencimento = (proximo: FiltroVencimentoReceber) => {
    setFiltroVencimento(proximo);
    setLocation(comRetornoConciliacao(caminhoListaPagar(filtros, proximo), retornoConciliacao, search), { replace: true });
  };

  const abrirPainelPeriodo = () => {
    const rascunho = rascunhoPeriodo(filtroVencimento, hojeISO);
    setRascunhoDe(rascunho.de);
    setRascunhoAte(rascunho.ate);
    setPainelPeriodoAberto(true);
  };

  const aplicarPeriodo = () => {
    if (!rascunhoDe || !rascunhoAte) return;
    const de = rascunhoDe <= rascunhoAte ? rascunhoDe : rascunhoAte;
    const ate = rascunhoDe <= rascunhoAte ? rascunhoAte : rascunhoDe;
    definirFiltroVencimento({ modo: "personalizado", de, ate });
    setPainelPeriodoAberto(false);
  };

  const consultaDaLinha = () => new URLSearchParams(comRetornoConciliacao(caminhoListaPagar(filtros, filtroVencimento), retornoConciliacao, search).split("?")[1] ?? "");
  const alternarMarca = (chave: string) => {
    setMarcados(atual => {
      const proximo = new Set(atual);
      if (proximo.has(chave)) proximo.delete(chave);
      else proximo.add(chave);
      return proximo;
    });
  };

  const abrirLeitura = (linha: LinhaContasAPagar) => {
    const qs = consultaDaLinha().toString();
    if (linha.parcelaId != null) {
      setLocation(contasAPagarParcelaPath(linha.tituloId, linha.parcelaId, qs));
      return;
    }
    const base = contasAPagarDetalhePath(linha.tituloId);
    setLocation(qs ? `${base}?${qs}` : base);
  };

  const registrarPagamento = (linha: LinhaContasAPagar) => {
    if (!linhaPodeRegistrarPagamento(linha) || linha.parcelaId == null) return;
    const destino = contasAPagarParcelaPath(linha.tituloId, linha.parcelaId, consultaDaLinha().toString());
    const separador = destino.includes("?") ? "&" : "?";
    setLocation(`${destino}${separador}origem=pagar`);
  };

  const editarDespesa = (linha: LinhaContasAPagar) => {
    const params = consultaDaLinha();
    if (linha.parcelaId == null) {
      params.set("editar", "1");
      setLocation(`${contasAPagarDetalhePath(linha.tituloId)}?${params.toString()}`);
      return;
    }
    const destino = contasAPagarParcelaPath(linha.tituloId, linha.parcelaId, params.toString());
    setLocation(destino.includes("?") ? `${destino}&editar=1` : `${destino}?editar=1`);
  };

  const clonarDespesa = async (linha: LinhaContasAPagar) => {
    const titulo = detalhes?.find(item => item.id === linha.tituloId);
    if (!titulo) {
      toast.error("Aguarde a lista carregar para clonar.");
      return;
    }
    const apropriacoes = (titulo as TituloV2DetalheOficial & {
      apropriacoes?: Array<{ categoriaId?: number | null; centroCustoId?: number | null; valor: string | number }>;
    }).apropriacoes ?? [];
    let formaPagamento: string | null = null;
    let contaRecebimentoId: number | null = null;
    try {
      const complemento = await utils.financeiroV2.titulosComplementoReceita.fetch({ tituloId: linha.tituloId });
      formaPagamento = complemento.formaPagamento;
      contaRecebimentoId = complemento.contaRecebimentoId;
    } catch {
      formaPagamento = null;
      contaRecebimentoId = null;
    }
    guardarRascunhoDespesa(rascunhoCloneDaReceita({
      pessoaId: titulo.pessoaId,
      fazendaOrigemId: titulo.fazendaOrigemId,
      descricao: titulo.descricao,
      valorOriginal: titulo.valorOriginal,
      dataCompetencia: titulo.dataCompetencia,
      observacoes: titulo.observacoes,
      parcelas: titulo.parcelas,
      apropriacoes,
      formaPagamento,
      contaRecebimentoId,
    }));
    setLocation(caminhoNovaDespesa(search));
  };

  const abrirExclusao = (linha: LinhaContasAPagar) => {
    const nome = linha.descricao.trim() || "lançamento";
    const dataBr = linha.vencimento ? formatDateBR(linha.vencimento) : null;
    const detalhe = detalhes?.find(item => item.id === linha.tituloId) as (TituloV2DetalheOficial & {
      apropriacoes?: Array<{ valor: string | number }>;
    }) | undefined;
    if (detalhe && parcelaUnicaApagaLancamento({
      origemTipo: detalhe.origemTipo,
      estado: detalhe.estado,
      parcelas: detalhe.parcelas,
    })) {
      setAvisoExcluir({
        tituloId: linha.tituloId,
        parcelaId: linha.parcelaId,
        nome,
        data: null,
        podeExcluir: true,
        alvo: "lancamento",
      });
      return;
    }
    const podeExcluir = Boolean(
      linha.parcelaId != null
      && detalhe
      && parcelaPodeSerExcluida({
        recebida: parcelaTemRecebimento(linha),
        valorTitulo: detalhe.valorOriginal,
        valorParcela: linha.valor,
        categorias: (detalhe.apropriacoes ?? []).map(item => item.valor),
      }),
    );
    setAvisoExcluir({
      tituloId: linha.tituloId,
      parcelaId: linha.parcelaId,
      nome,
      data: dataBr && dataBr !== "—" ? dataBr : null,
      podeExcluir,
      alvo: "parcela",
    });
  };

  const abrirExclusaoLancamento = (linha: LinhaContasAPagar) => {
    if (!podeExcluirLancamentoDaLinha(linha)) return;
    setAvisoExcluir({
      tituloId: linha.tituloId,
      parcelaId: linha.parcelaId,
      nome: linha.descricao.trim() || "lançamento",
      data: null,
      podeExcluir: true,
      alvo: "lancamento",
    });
  };

  const confirmarExclusao = async () => {
    if (!avisoExcluir?.podeExcluir) return;
    const falhaPadrao = avisoExcluir.alvo === "lancamento"
      ? "Não foi possível excluir o lançamento."
      : "Não foi possível excluir a parcela.";
    try {
      if (avisoExcluir.alvo === "lancamento") {
        await excluirLancamento.mutateAsync({ tituloId: avisoExcluir.tituloId });
        toast.success("Lançamento excluído.");
      } else {
        if (avisoExcluir.parcelaId == null) return;
        await excluirParcela.mutateAsync({
          tituloId: avisoExcluir.tituloId,
          parcelaId: avisoExcluir.parcelaId,
        });
        toast.success("Parcela excluída.");
      }
      setAvisoExcluir(null);
      await utils.financeiroV2.titulosList.invalidate();
    } catch (erro) {
      const falha = erro as { message?: string };
      toast.error(falha.message?.trim() || falhaPadrao);
    }
  };

  const podeExcluirLancamentoDaLinha = (linha: LinhaContasAPagar) => {
    const detalhe = detalhes?.find(item => item.id === linha.tituloId);
    if (!detalhe) return false;
    return lancamentoPodeSerExcluido({
      origemTipo: detalhe.origemTipo,
      estado: detalhe.estado,
      parcelas: detalhe.parcelas,
    });
  };

  const acoesDaLinha = (linha: LinhaContasAPagar) => ({
    podePagar: linhaPodeRegistrarPagamento(linha),
    podeExcluir: !parcelaTemRecebimento(linha),
    podeExcluirLancamento: podeExcluirLancamentoDaLinha(linha),
  });

  const userId = user?.id;
  const linhas = useMemo(() => {
    if (!detalhes) return [];
    const doUsuario = typeof userId === "number"
      ? detalhesDoUsuarioAutenticado(detalhes, userId)
      : detalhes;
    return ordenarLinhasContasAPagar(
      filtrarLinhasContasAPagar(linhasDaListagemAPagar(doUsuario), { ...filtros, periodo: { tipo: "todas" } }, hojeISO)
        .filter(linha => linhaCabeNoFiltroVencimento(linha.vencimento, filtroVencimento, hojeISO)),
      vencimentoAsc,
    );
  }, [detalhes, filtroVencimento, filtros, hojeISO, userId, vencimentoAsc]);

  const pageItems = paginarContasAPagar(linhas, page, pageSize);
  const loading = listQuery.isLoading || detalheLoading || (listQuery.isSuccess && detalhes === null && !detalheErro);
  const erro = listQuery.error?.message ?? detalheErro;
  const resumoDaLinha = (linha: LinhaContasAPagar) => textoResumoSecundarioReceber(
    nomesCategoriaPorId(categoriasPorTitulo[linha.tituloId] ?? [], categorias),
    linha.fornecedor,
  );
  const orientarContaV2 = deveOrientarCadastroContaV2({
    carregando: contasV2.isLoading,
    erro: Boolean(contasV2.error),
    contas: contasV2.data as ContaFinanceiraV2Oficial[] | undefined,
  });
  const selecionadas = linhas.filter(linha => marcados.has(linha.key));
  const valorSelecionado = somarCaixaConciliacao(selecionadas);
  const diferenca = lupa.contexto ? diferencaConciliacao(lupa.contexto.valorBanco, valorSelecionado) : 0;
  const avisoConciliacao = lupa.erro || avisoDaSelecaoConciliacao({
    quantidade: selecionadas.length,
    diferenca,
    semParcela: selecionadas.some(linha => linha.parcelaId == null),
    parcial: selecionadas.some(linha => linhaParcialNaConciliacao(linha)),
  });
  const conciliarSelecao = () => {
    if (!lupa.contexto || avisoConciliacao !== "") return;
    const parcelas = selecionadas.flatMap(linha => (
      linha.parcelaId == null ? [] : [{ tituloId: linha.tituloId, parcelaId: linha.parcelaId }]
    ));
    if (parcelas.length !== selecionadas.length) return;
    lupa.setErro("");
    lupa.conciliar.mutate(
      { contaId: lupa.contexto.contaId, linhaBancoId: lupa.contexto.linhaBancoId, parcelas },
      {
        onSuccess: () => setLocation(lupa.contexto!.retorno),
        onError: falha => lupa.setErro(falha.message),
      },
    );
  };

  return (
    <AppLayout>
      <PullToRefreshIndicator
        pullDistance={state.pullDistance}
        isRefreshing={state.isRefreshing}
      />
      <div ref={containerRef}>
        {modoSelecao ? (
          <div className="mb-2">
            <VoltarConciliacao onVoltar={() => setLocation(retornoConciliacao)} />
          </div>
        ) : null}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h1 style={{ fontFamily: FONTE_LISTA, fontSize: "24px", fontWeight: 600, color: "#172033" }}>
            Contas a Pagar
          </h1>
          {modoSelecao ? null : (
            <div className="flex items-center gap-3 flex-wrap">
              <label className="relative block">
                <span className="material-icons pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-gray-400">search</span>
                <input
                  value={filtros.pesquisa}
                  onChange={evento => atualizarFiltro({ pesquisa: evento.target.value })}
                  placeholder="Pesquisar"
                  aria-label="Pesquisar"
                  className="min-h-[44px] w-56 rounded border border-gray-200 bg-white pl-10 pr-3 text-gray-700 outline-none focus:border-[#4ECDC4]"
                  style={estiloInfo}
                />
              </label>
              <button
                type="button"
                onClick={() => setLocation(caminhoNovaDespesa(search))}
                className="flex items-center justify-center gap-1 px-3 py-1.5 min-h-[44px] rounded text-white text-[11px] font-medium uppercase"
                style={{ backgroundColor: "#4ECDC4", fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
              >
                <span className="material-icons text-[14px]">add</span>
                Nova despesa
              </button>
            </div>
          )}
        </div>

        {orientarContaV2 ? (
          <div className="mb-3 rounded border border-amber-100 bg-amber-50/70 px-4 py-3 text-[13px] text-amber-900">
            <p>{MSG_SEM_CONTA_V2_ATIVA}</p>
            <button
              type="button"
              onClick={() => setLocation(FINANCEIRO_CONTAS_V2_PATH)}
              className="mt-1 font-semibold underline underline-offset-2"
              style={{ color: FD_PRIMARY, fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
            >
              Cadastrar conta do caixa
            </button>
          </div>
        ) : null}

        <div className="mb-3 flex w-full flex-wrap items-center gap-3">
          <div className="inline-flex items-center min-h-[44px] rounded border border-gray-200 bg-white">
            <button
              type="button"
              onClick={() => definirFiltroVencimento(deslocarFiltro(filtroVencimento, hojeISO, -1))}
              disabled={filtroVencimento.modo !== "mes" && filtroVencimento.modo !== "ano"}
              className="h-11 w-9 inline-flex items-center justify-center text-gray-600 hover:bg-gray-50 rounded-l disabled:opacity-40"
              aria-label="Mês anterior"
            >
              <span className="material-icons text-[18px]">chevron_left</span>
            </button>
            <Popover open={painelPeriodoAberto} onOpenChange={setPainelPeriodoAberto}>
              <PopoverAnchor asChild>
                <div className="inline-flex items-center">
                  {filtroVencimento.modo === "personalizado" ? (
                    <button
                      type="button"
                      onClick={abrirPainelPeriodo}
                      className="inline-flex h-11 min-w-[168px] items-center justify-center px-3 text-gray-800"
                      style={{ fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
                      aria-label="Ajustar período"
                    >
                      {rotuloFiltroVencimento(filtroVencimento)}
                    </button>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className={`inline-flex h-11 items-center justify-center gap-1 text-gray-800 ${filtroVencimento.modo === "personalizado" ? "w-9" : "min-w-[200px] px-3"}`}
                        style={{ fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
                        aria-label="Opções de vencimento"
                      >
                        {filtroVencimento.modo === "personalizado" ? null : rotuloFiltroVencimento(filtroVencimento)}
                        <span className="material-icons text-[18px] text-gray-500">expand_more</span>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-[220px] z-[100]">
                      {([
                        ["todas", "Todo o período"],
                        ["hoje", "Hoje"],
                        ["mes", "Este mês"],
                        ["ano", "Este ano"],
                        ["personalizado", "Período personalizado"],
                      ] as const).map(([modo, rotulo]) => (
                        <DropdownMenuItem
                          key={modo}
                          className="text-[13px] cursor-pointer"
                          onClick={() => {
                            if (modo === "hoje") definirFiltroVencimento({ modo: "hoje" });
                            else if (modo === "mes") definirFiltroVencimento(filtroVencimento.modo === "mes" ? filtroVencimento : mesDeHoje(hojeISO));
                            else if (modo === "ano") definirFiltroVencimento(filtroVencimento.modo === "ano" ? filtroVencimento : anoDeHoje(hojeISO));
                            else if (modo === "personalizado") window.setTimeout(abrirPainelPeriodo, 0);
                            else definirFiltroVencimento({ modo: "todas" });
                          }}
                        >
                          {rotulo}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </PopoverAnchor>
              <PopoverContent
                align="start"
                className="z-[100] w-auto p-4"
                onInteractOutside={evento => evento.preventDefault()}
                onFocusOutside={evento => evento.preventDefault()}
              >
                <div className="flex items-end gap-2">
                  <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: FONTE_LISTA }}>
                    Data inicial
                    <FormDatePicker variant="light" minHeight={42} value={rascunhoDe} onChange={setRascunhoDe} aria-label="Data inicial" />
                  </label>
                  <span className="pb-2 text-[13px] text-gray-500">até</span>
                  <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: FONTE_LISTA }}>
                    Data final
                    <FormDatePicker variant="light" minHeight={42} value={rascunhoAte} onChange={setRascunhoAte} aria-label="Data final" />
                  </label>
                </div>
                <div className="mt-4 flex items-center justify-end gap-2">
                  <button type="button" onClick={() => setPainelPeriodoAberto(false)} className="min-h-[36px] rounded border border-gray-200 bg-white px-3 text-[13px] text-gray-700">
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={aplicarPeriodo}
                    disabled={!rascunhoDe || !rascunhoAte}
                    className="min-h-[36px] rounded px-3 text-[13px] font-semibold text-white disabled:opacity-40"
                    style={{ backgroundColor: "#4ECDC4" }}
                  >
                    Aplicar filtro
                  </button>
                </div>
              </PopoverContent>
            </Popover>
            <button
              type="button"
              onClick={() => definirFiltroVencimento(deslocarFiltro(filtroVencimento, hojeISO, 1))}
              disabled={filtroVencimento.modo !== "mes" && filtroVencimento.modo !== "ano"}
              className="h-11 w-9 inline-flex items-center justify-center text-gray-600 hover:bg-gray-50 rounded-r disabled:opacity-40"
              aria-label="Próximo mês"
            >
              <span className="material-icons text-[18px]">chevron_right</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
              <div className="w-[240px] min-w-[180px]">
                <FormSelect
                  variant="light"
                  value={filtros.fazendaId || FILTER_EMPTY}
                  onChange={v => atualizarFiltro({ fazendaId: v === FILTER_EMPTY ? FILTRO_TODOS : v })}
                  placeholder="Todas as fazendas"
                  triggerClassName={listControlClass}
                >
                  <SelectItem value={FILTER_EMPTY}>Todas as fazendas</SelectItem>
                  {fazendas.map(fazenda => (
                    <SelectItem key={fazenda.id} value={String(fazenda.id)}>
                      {fazenda.nome}
                    </SelectItem>
                  ))}
                </FormSelect>
              </div>
              <div className="w-[160px] min-w-[140px]">
                <FormSelect
                  variant="light"
                  value={filtros.situacao || FILTRO_ATIVOS}
                  onChange={v => atualizarFiltro({ situacao: v || FILTRO_ATIVOS })}
                  placeholder="Situação"
                  triggerClassName={listControlClass}
                >
                  {opcoesSituacaoContasAPagar().map(opcao => (
                    <SelectItem key={opcao.value} value={opcao.value}>
                      {opcao.label}
                    </SelectItem>
                  ))}
                </FormSelect>
              </div>
            </div>
            <p className="ml-auto flex items-baseline gap-2" aria-label={modoSelecao && lupa.contexto ? "Valor buscado" : "Total do período"}>
              <span className="uppercase text-gray-500" style={estiloCabecalho}>{modoSelecao && lupa.contexto ? "Valor buscado" : "Total do período"}</span>
              <span className="tabular-nums text-gray-800" style={{ fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 }}>
                {modoSelecao && lupa.contexto ? formatarValorOficial(lupa.contexto.valorBanco) : formatarValorOficial(somarValoresLinhas(linhas))}
              </span>
            </p>
          </div>

          <div className="bg-white rounded shadow-sm border border-gray-100">
          {erro ? (
            <div className="px-4 py-16 text-center">
              <p className="text-[14px] font-medium text-gray-800">Não foi possível consultar as contas a pagar.</p>
              <p className="text-[12px] text-gray-500 mt-2">{erro}</p>
              <button
                type="button"
                onClick={() => void atualizar()}
                className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-white text-[12px] font-semibold"
                style={{ backgroundColor: FD_PRIMARY }}
              >
                Tentar de novo
              </button>
            </div>
          ) : (
            <>
              <div className="lg:hidden px-4 py-3 space-y-3">
                {loading ? (
                  <p className="py-10 text-center text-[13px] text-gray-400">Carregando contas a pagar...</p>
                ) : pageItems.length === 0 ? (
                  <p className="py-6 text-center text-gray-400" style={estiloInfo}>
                    {textoAvisoLista(filtros.pesquisa, filtroVencimento, filtros.situacao)}
                  </p>
                ) : (
                  <>
                    {pageItems.map(linha => (
                      <MobileCard
                        key={linha.key}
                        onClick={modoSelecao ? undefined : () => abrirLeitura(linha)}
                        title={(
                          <span className="inline-flex items-center gap-2">
                            {modoSelecao ? (
                              <input
                                type="checkbox"
                                className={caixaSelecaoClass}
                                checked={marcados.has(linha.key)}
                                aria-label={`Selecionar ${tituloResumoLinha(linha)}`}
                                onClick={evento => evento.stopPropagation()}
                                onChange={() => alternarMarca(linha.key)}
                              />
                            ) : null}
                            {tituloResumoLinha(linha)}
                            <ClipeAnexos arquivos={arquivosDaLinha(linha, anexosPorTitulo)} />
                          </span>
                        )}
                        subtitle={resumoDaLinha(linha)}
                        badge={
                          <span style={{ ...estiloInfo, color: corSituacaoLinha(linha, hojeISO) }}>
                            {rotuloSituacaoLinha(linha, hojeISO)}
                          </span>
                        }
                        fields={[
                          { label: "Vencimento", value: formatarVencimentoLinha(linha.vencimento) },
                          { label: "Pagamento", value: (() => {
                            const data = dataUltimoPagamentoDaParcela(pagamentos[linha.tituloId] ?? [], linha.parcelaId);
                            return data ? formatDateBR(data) : "—";
                          })() },
                          { label: "Total", value: formatarValorOficial(linha.valor), emphasis: true },
                        ]}
                        actions={modoSelecao ? [] : [
                          { icon: "edit", label: "Editar", onClick: () => editarDespesa(linha) },
                          { icon: "content_copy", label: "Clonar", onClick: () => { void clonarDespesa(linha); } },
                          ...(acoesDaLinha(linha).podePagar
                            ? [{ icon: "payments", label: ROTULO_REGISTRAR_PAGAMENTO, onClick: () => registrarPagamento(linha) }]
                            : []),
                          ...(acoesDaLinha(linha).podeExcluir
                            ? [{ icon: "delete", label: "Excluir", onClick: () => abrirExclusao(linha), variant: "danger" as const }]
                            : []),
                          ...(acoesDaLinha(linha).podeExcluirLancamento
                            ? [{ icon: "delete_forever", label: ROTULO_EXCLUIR_LANCAMENTO, onClick: () => abrirExclusaoLancamento(linha), variant: "danger" as const }]
                            : []),
                        ]}
                      />
                    ))}
                    <TablePaginationFooter
                      page={page}
                      pageSize={pageSize}
                      totalItems={linhas.length}
                      onPageChange={setPage}
                      onPageSizeChange={setPageSize}
                      itemLabel={linhas.length === 1 ? "lançamento" : "lançamentos"}
                      hideNavOnSinglePage
                    />
                  </>
                )}
              </div>

              <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full min-w-[860px] table-fixed border-collapse">
                    <colgroup>
                      {modoSelecao ? <col style={{ width: "4%" }} /> : null}
                      <col style={{ width: "14%" }} />
                      <col style={{ width: "14%" }} />
                      <col style={{ width: "28%" }} />
                      <col style={{ width: "14%" }} />
                      <col style={{ width: "12%" }} />
                      <col style={{ width: "6%" }} />
                      {modoSelecao ? null : <col style={{ width: "12%" }} />}
                    </colgroup>
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        {modoSelecao ? (
                          <th className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              className={caixaSelecaoClass}
                              checked={pageItems.length > 0 && pageItems.every(linha => marcados.has(linha.key))}
                              aria-label="Selecionar os lançamentos desta página"
                              onChange={() => {
                                const todos = pageItems.length > 0 && pageItems.every(linha => marcados.has(linha.key));
                                setMarcados(atual => {
                                  const proximo = new Set(atual);
                                  for (const linha of pageItems) {
                                    if (todos) proximo.delete(linha.key);
                                    else proximo.add(linha.key);
                                  }
                                  return proximo;
                                });
                              }}
                            />
                          </th>
                        ) : null}
                        {TABLE_COLUMNS.filter(col => !modoSelecao || col.key !== "acoes").map(col => (
                          <th
                            key={col.key}
                            aria-sort={col.key === "vencimento" ? (vencimentoAsc ? "ascending" : "descending") : undefined}
                            className={cn(
                              "px-3 py-2 align-middle text-gray-500 uppercase whitespace-nowrap",
                              col.align === "center" && "text-center",
                              col.align === "right" && "text-right",
                              col.align === "left" && "text-left",
                            )}
                            style={estiloCabecalho}
                          >
                            {col.key === "vencimento" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setVencimentoAsc(atual => !atual);
                                  setPage(1);
                                }}
                                className="inline-flex items-center justify-center gap-0.5 uppercase text-gray-500"
                                style={estiloCabecalho}
                                aria-label={vencimentoAsc ? "Mostrar o vencimento mais recente primeiro" : "Mostrar o vencimento mais antigo primeiro"}
                              >
                                {col.label}
                                <span className="material-icons text-[14px] leading-none text-gray-600" aria-hidden>
                                  {vencimentoAsc ? "arrow_drop_up" : "arrow_drop_down"}
                                </span>
                              </button>
                            ) : col.key === "anexo" ? <span className="sr-only">Anexo</span> : col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {loading && (
                        <tr>
                          <td colSpan={TABLE_COLUMNS.length} className="px-4 py-10 text-center text-gray-400">
                            Carregando contas a pagar...
                          </td>
                        </tr>
                      )}
                      {!loading && pageItems.length === 0 && (
                        <tr>
                          <td colSpan={TABLE_COLUMNS.length} className="px-3 py-6 text-center text-gray-400" style={estiloInfo}>
                            {textoAvisoLista(filtros.pesquisa, filtroVencimento, filtros.situacao)}
                          </td>
                        </tr>
                      )}
                      {!loading && pageItems.map(linha => {
                        const vencida = linhaVencida(linha, hojeISO);
                        const secundario = resumoDaLinha(linha);
                        const pagamento = dataUltimoPagamentoDaParcela(pagamentos[linha.tituloId] ?? [], linha.parcelaId);
                        return (
                          <tr key={linha.key} className="border-t border-gray-50 hover:bg-gray-50/50">
                            {modoSelecao ? (
                              <td className="px-3 py-2 text-center">
                                <input
                                  type="checkbox"
                                  className={caixaSelecaoClass}
                                  checked={marcados.has(linha.key)}
                                  aria-label={`Selecionar ${tituloResumoLinha(linha)}`}
                                  onChange={() => alternarMarca(linha.key)}
                                />
                              </td>
                            ) : null}
                            <td className={cn("px-3 py-2 text-center tabular-nums text-gray-700", vencida && "text-red-700 font-medium")} style={estiloInfo}>
                              {formatarVencimentoLinha(linha.vencimento)}
                            </td>
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={estiloInfo}>
                              {pagamento ? formatDateBR(pagamento) : "—"}
                            </td>
                            <td className="px-3 py-2 text-gray-700" style={estiloInfo}>
                              {modoSelecao ? (
                                <span className="block max-w-full truncate">{tituloResumoLinha(linha)}</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => abrirLeitura(linha)}
                                  className="block max-w-full truncate text-left text-[#0E7490] hover:underline"
                                >
                                  {tituloResumoLinha(linha)}
                                </button>
                              )}
                              {secundario ? (
                                <div className="truncate text-[12px] text-gray-500">{secundario}</div>
                              ) : null}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-gray-700" style={estiloInfo}>
                              {formatarValorOficial(linha.valor)}
                            </td>
                            <td className="px-3 py-2 text-center" style={estiloInfo}>
                              <span style={{ color: corSituacaoLinha(linha, hojeISO) }}>
                                {rotuloSituacaoLinha(linha, hojeISO)}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-center">
                              <ClipeAnexos arquivos={arquivosDaLinha(linha, anexosPorTitulo)} />
                            </td>
                            {modoSelecao ? null : (
                              <td className="px-3 py-2 text-center">
                                <AcoesPagar
                                  resumo={tituloResumoLinha(linha)}
                                  podePagar={acoesDaLinha(linha).podePagar}
                                  podeExcluir={acoesDaLinha(linha).podeExcluir}
                                  podeExcluirLancamento={acoesDaLinha(linha).podeExcluirLancamento}
                                  onEditar={() => editarDespesa(linha)}
                                  onClonar={() => { void clonarDespesa(linha); }}
                                  onPagar={() => registrarPagamento(linha)}
                                  onExcluir={() => abrirExclusao(linha)}
                                  onExcluirLancamento={() => abrirExclusaoLancamento(linha)}
                                />
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
              </div>
              {!loading && !erro && linhas.length > 0 ? (
                <div className="hidden border-t border-gray-200 lg:block">
                  <TablePaginationFooter
                    page={page}
                    pageSize={pageSize}
                    totalItems={linhas.length}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                    itemLabel={linhas.length === 1 ? "lançamento" : "lançamentos"}
                    hideNavOnSinglePage
                  />
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
      {modoSelecao && lupa.contexto && marcados.size > 0 ? (
        <BarraConciliacaoLupa
          valorBanco={lupa.contexto.valorBanco}
          valorSelecionado={valorSelecionado}
          diferenca={diferenca}
          aviso={avisoConciliacao}
          conciliando={lupa.conciliando}
          podeConciliar={avisoConciliacao === ""}
          onConciliar={conciliarSelecao}
        />
      ) : null}
      <ParcelaReceberAvisos
        aviso={avisoExcluir}
        enviando={excluirParcela.isPending || excluirLancamento.isPending}
        onFechar={() => { if (!excluirParcela.isPending && !excluirLancamento.isPending) setAvisoExcluir(null); }}
        onConfirmar={() => { void confirmarExclusao(); }}
      />
    </AppLayout>
  );
}


function arquivosDaLinha(linha: LinhaContasAPagar, mapa: Record<number, AnexosDoTitulo>): AnexoVisivelNaLinha[] {
  const grupo = mapa[linha.tituloId];
  return anexosVisiveisNaLinha({
    totalParcelas: linha.totalParcelas,
    parcelaId: linha.parcelaId,
    anexosLancamento: grupo?.lancamento ?? [],
    anexosDasParcelas: grupo?.parcelas ?? [],
  });
}

function rotuloAnexoLista(arquivo: AnexoVisivelNaLinha): string {
  const tipo = nomeTipoAnexoReceita(arquivo.tipo);
  return tipo ? `${arquivo.nomeOriginal} · ${tipo}` : arquivo.nomeOriginal;
}

function ClipeAnexos({ arquivos }: { arquivos: AnexoVisivelNaLinha[] }) {
  if (arquivos.length === 0) return null;
  const classe = "inline-flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-50 hover:text-[#0E7490]";
  const parar = (evento: { stopPropagation: () => void }) => evento.stopPropagation();
  if (arquivos.length === 1) {
    const arquivo = arquivos[0]!;
    const rotulo = rotuloAnexoLista(arquivo);
    return (
      <a href={arquivo.storagePath} target="_blank" rel="noreferrer" aria-label={rotulo} title={rotulo} className={classe} onClick={parar}>
        <Paperclip className="h-4 w-4" aria-hidden="true" />
      </a>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Anexos" title="Anexos" className={classe} onClick={parar}>
          <Paperclip className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[220px]">
        {arquivos.map(arquivo => {
          const tipo = nomeTipoAnexoReceita(arquivo.tipo);
          return (
            <DropdownMenuItem key={arquivo.id} asChild>
              <a
                href={arquivo.storagePath}
                target="_blank"
                rel="noreferrer"
                title={rotuloAnexoLista(arquivo)}
                className="w-full min-w-0 cursor-pointer flex-col items-start gap-0 py-1.5"
                onClick={parar}
              >
                <span className="block w-full min-w-0 truncate text-[13px] leading-4 text-[#374151]">{arquivo.nomeOriginal}</span>
                {tipo ? <span className="block w-full min-w-0 truncate text-[11px] leading-4 text-gray-500">{tipo}</span> : null}
              </a>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AcoesPagar({
  resumo,
  podePagar,
  podeExcluir,
  podeExcluirLancamento,
  onEditar,
  onClonar,
  onPagar,
  onExcluir,
  onExcluirLancamento,
}: {
  resumo: string;
  podePagar: boolean;
  podeExcluir: boolean;
  podeExcluirLancamento: boolean;
  onEditar: () => void;
  onClonar: () => void;
  onPagar: () => void;
  onExcluir: () => void;
  onExcluirLancamento: () => void;
}) {
  const nome = resumo.trim() || "lançamento";
  const item = "text-[12px] cursor-pointer gap-2 text-[#586168] focus:text-white data-[highlighted]:text-white";
  const parar = (evento: { stopPropagation: () => void }, acao: () => void) => {
    evento.stopPropagation();
    acao();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded text-gray-600 hover:bg-gray-100 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4ECDC4]"
          aria-label={`Ações de ${nome}`}
          onClick={evento => evento.stopPropagation()}
        >
          <span className="material-icons text-[20px]">more_vert</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" collisionPadding={8} className="min-w-[210px] z-[100]">
        <DropdownMenuItem className={item} onClick={evento => parar(evento, onEditar)}>
          <EditActionIcon size={16} style={{ color: "currentColor" }} />
          Editar
        </DropdownMenuItem>
        <DropdownMenuItem className={item} onClick={evento => parar(evento, onClonar)}>
          <CloneActionIcon size={16} style={{ color: "currentColor" }} />
          Clonar
        </DropdownMenuItem>
        {podePagar ? (
          <DropdownMenuItem className={item} onClick={evento => parar(evento, onPagar)}>
            <RecebimentoActionIcon size={16} style={{ color: "currentColor" }} />
            {ROTULO_REGISTRAR_PAGAMENTO}
          </DropdownMenuItem>
        ) : null}
        {podeExcluir ? (
          <DropdownMenuItem
            className="text-[12px] cursor-pointer gap-2 text-[#DC2626] focus:text-white data-[highlighted]:text-white"
            onClick={evento => parar(evento, onExcluir)}
          >
            <DeleteActionIcon size={16} style={{ color: "currentColor" }} />
            Excluir
          </DropdownMenuItem>
        ) : null}
        {podeExcluirLancamento ? (
          <DropdownMenuItem
            className="text-[12px] cursor-pointer gap-2 text-[#DC2626] focus:text-white data-[highlighted]:text-white"
            onClick={evento => parar(evento, onExcluirLancamento)}
          >
            <DeleteActionIcon size={16} style={{ color: "currentColor" }} />
            {ROTULO_EXCLUIR_LANCAMENTO}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
