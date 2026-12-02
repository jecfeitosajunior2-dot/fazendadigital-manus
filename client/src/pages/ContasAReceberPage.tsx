import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { PullToRefreshIndicator } from "@/components/PullToRefreshIndicator";
import MobileCard from "@/components/MobileCard";
import { FD_PRIMARY, FormDatePicker } from "@/components/FormFields";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import type { TituloV2DetalheOficial, TituloV2ListaBruta } from "@/lib/contasAPagarListagem";
import {
  FINANCEIRO_CONTAS_A_RECEBER_PATH,
  TEXTO_A_DEFINIR,
  contasAReceberDetalhePath,
  filtrarLinhasContasAReceber,
  filtrosContasAReceberTodasDatas,
  idsTitulosAReceber,
  intervaloFiltroVencimento,
  linhaCabeNoFiltroVencimento,
  linhaVencida,
  linhasDaListagemAReceber,
  ordenarLinhasContasAReceber,
  periodoMesAnterior,
  periodoMesSeguinte,
  rotuloMesAno,
  rotuloSituacaoLinhaReceber,
  vencimentoOuSaldoADefinir,
  type FiltroVencimentoReceber,
  type LinhaContasAReceber,
  detalhesDoUsuarioAutenticado,
} from "@/lib/contasAReceberListagem";
import { dataUltimoRecebimentoDaParcela } from "@/lib/contasAReceberDetalhe";
import type { EventoHistoricoPagamentoOficial } from "@/lib/contasAPagarDetalhe";
import { caminhoNovaReceita } from "@/lib/contasAReceberReceita";

function paramsDaQuery(search: string): URLSearchParams {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(raw);
}

function pesquisaDaQuery(search: string): string {
  return paramsDaQuery(search).get("q")?.trim() ?? "";
}

function filtroDaQuery(search: string): FiltroVencimentoReceber {
  const params = paramsDaQuery(search);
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

function caminhoLista(pesquisa: string, filtro: FiltroVencimentoReceber): string {
  const params = new URLSearchParams();
  if (filtro.modo === "hoje") params.set("venc", "hoje");
  if (filtro.modo === "mes") params.set("venc", filtro.anoMes);
  if (filtro.modo === "ano") params.set("venc", filtro.ano);
  if (filtro.modo === "personalizado") {
    params.set("venc", "periodo");
    if (filtro.de) params.set("de", filtro.de);
    if (filtro.ate) params.set("ate", filtro.ate);
  }
  if (pesquisa.trim()) params.set("q", pesquisa.trim());
  const qs = params.toString();
  return qs ? `${FINANCEIRO_CONTAS_A_RECEBER_PATH}?${qs}` : FINANCEIRO_CONTAS_A_RECEBER_PATH;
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

const FONTE_LISTA = "'Inter', sans-serif";
const estiloCabecalho = { fontFamily: FONTE_LISTA, fontSize: "12px", fontWeight: 500 };
const estiloInfo = { fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 400 };

const TABLE_COLUMNS = [
  { key: "vencimento", label: "Vencimento", align: "center" as const },
  { key: "recebimento", label: "Recebimento", align: "center" as const },
  { key: "resumo", label: "Resumo do Lançamento", align: "left" as const },
  { key: "total", label: "Total", align: "right" as const },
  { key: "situacao", label: "Situação", align: "center" as const },
  { key: "acoes", label: "Ações", align: "center" as const },
];

function formatarValorOficial(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(n * 100)));
}

function somarValoresLinhas(linhas: LinhaContasAReceber[]): number {
  const centavos = linhas.reduce((soma, linha) => {
    const n = Number(linha.valor);
    if (!Number.isFinite(n)) return soma;
    return soma + Math.round(n * 100);
  }, 0);
  return centavos / 100;
}

function corSituacaoLinha(linha: LinhaContasAReceber): string {
  const texto = rotuloSituacaoLinhaReceber(linha);
  if (texto === "Cancelado") return "#6B7280";
  if (texto === "Recebida" || texto === "Liquidado") return "#16A34A";
  if (texto === "Vencido") return "#DC2626";
  if (texto === "Parcial") return "#D97706";
  return "#0369A1";
}

function formatarVencimentoLinha(vencimento: string | null): string {
  if (vencimentoOuSaldoADefinir(vencimento)) return TEXTO_A_DEFINIR;
  return formatDateBR(vencimento);
}

function formatarDataRecebimento(data: string | null): string {
  if (!data) return "—";
  return formatDateBR(data);
}

function textoAvisoLista(pesquisa: string, filtro: FiltroVencimentoReceber): string {
  if (pesquisa.trim()) return "Nenhuma conta a receber encontrada.";
  if (filtro.modo === "hoje") return "Nenhuma conta a receber com vencimento hoje.";
  if (filtro.modo === "mes") return `Nenhuma conta a receber com vencimento em ${rotuloMesAno(filtro.anoMes)}.`;
  if (filtro.modo === "ano") return `Nenhuma conta a receber com vencimento em ${filtro.ano}.`;
  if (filtro.modo !== "todas") return "Nenhuma conta a receber nesse período.";
  return "Nenhuma conta a receber cadastrada.";
}

export default function ContasAReceberPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const utils = trpc.useUtils();
  const hojeISO = formatDateInputLocal();
  const [pesquisa, setPesquisa] = useState(() => pesquisaDaQuery(search));
  const [filtroVencimento, setFiltroVencimento] = useState<FiltroVencimentoReceber>(() => filtroDaQuery(search));
  const [painelPeriodoAberto, setPainelPeriodoAberto] = useState(false);
  const [rascunhoDe, setRascunhoDe] = useState("");
  const [rascunhoAte, setRascunhoAte] = useState("");
  const filtros = useMemo(
    () => ({ ...filtrosContasAReceberTodasDatas(hojeISO), pesquisa }),
    [hojeISO, pesquisa],
  );
  const [detalhes, setDetalhes] = useState<TituloV2DetalheOficial[] | null>(null);
  const [recebimentos, setRecebimentos] = useState<Record<number, EventoHistoricoPagamentoOficial[]>>({});
  const [detalheErro, setDetalheErro] = useState<string | null>(null);
  const [detalheLoading, setDetalheLoading] = useState(false);
  const cargaSeq = useRef(0);

  const listQuery = trpc.financeiroV2.titulosList.useQuery();

  const carregarDetalhes = useCallback(async (titulos: TituloV2ListaBruta[]) => {
    const ordem = ++cargaSeq.current;
    const ids = idsTitulosAReceber(titulos);
    setDetalheLoading(true);
    setDetalheErro(null);
    try {
      if (ids.length === 0) {
        if (ordem === cargaSeq.current) {
          setDetalhes([]);
          setRecebimentos({});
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
        return { detalhe, eventos };
      }));
      if (ordem !== cargaSeq.current) return;
      setDetalhes(pares.map(par => par.detalhe) as TituloV2DetalheOficial[]);
      setRecebimentos(Object.fromEntries(pares.map(par => [par.detalhe.id, par.eventos])));
    } catch (erro) {
      if (ordem !== cargaSeq.current) return;
      setDetalhes(null);
      setRecebimentos({});
      setDetalheErro(erro instanceof Error ? erro.message : "Não foi possível carregar as contas a receber.");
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
    const params = paramsDaQuery(search);
    const q = params.get("q")?.trim() ?? "";
    const proximoFiltro = filtroDaQuery(search);
    const destino = caminhoLista(q, proximoFiltro);
    const atual = search.startsWith("?") ? search : search ? `?${search}` : "";
    const destinoSearch = destino.includes("?") ? destino.slice(destino.indexOf("?")) : "";
    if (atual !== destinoSearch) {
      setLocation(destino, { replace: true });
      return;
    }
    setPesquisa(q);
    setFiltroVencimento(proximoFiltro);
  }, [search, setLocation]);

  const definirFiltroVencimento = (proximo: FiltroVencimentoReceber) => {
    setFiltroVencimento(proximo);
    setLocation(caminhoLista(pesquisa, proximo), { replace: true });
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

  const abrirDetalhe = (tituloId: number) => {
    const base = contasAReceberDetalhePath(tituloId);
    const qs = caminhoLista(pesquisa, filtroVencimento).split("?")[1];
    setLocation(qs ? `${base}?${qs}` : base);
  };

  const userId = user?.id;
  const linhas = useMemo(() => {
    if (!detalhes) return [];
    const doUsuario = typeof userId === "number"
      ? detalhesDoUsuarioAutenticado(detalhes, userId)
      : detalhes;
    return ordenarLinhasContasAReceber(
      filtrarLinhasContasAReceber(linhasDaListagemAReceber(doUsuario), filtros, hojeISO)
        .filter(linha => linhaCabeNoFiltroVencimento(linha.vencimento, filtroVencimento, hojeISO)),
    );
  }, [detalhes, filtroVencimento, filtros, hojeISO, userId]);

  const loading = listQuery.isLoading || detalheLoading || (listQuery.isSuccess && detalhes === null && !detalheErro);
  const avisoLista = textoAvisoLista(pesquisa, filtroVencimento);
  const erro = listQuery.error?.message ?? detalheErro;
  const textoTotalPeriodo = erro || loading ? "—" : formatarValorOficial(somarValoresLinhas(linhas));

  return (
    <AppLayout>
      <PullToRefreshIndicator
        pullDistance={state.pullDistance}
        isRefreshing={state.isRefreshing}
      />
      <div
        ref={containerRef}
        className="overflow-y-auto"
        style={{ maxHeight: "calc(100vh - 200px)" }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h1 style={{ fontFamily: "'Inter', sans-serif", fontSize: "24px", fontWeight: 600, color: "#172033" }}>
            Contas a Receber
          </h1>
          <div className="flex items-center gap-3 flex-wrap">
            <label className="relative block">
              <span className="material-icons pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-gray-400">search</span>
              <input
                value={pesquisa}
                onChange={evento => setPesquisa(evento.target.value)}
                placeholder="Pesquisar descrição"
                aria-label="Pesquisar descrição"
                className="min-h-[44px] w-56 rounded border border-gray-200 bg-white pl-10 pr-3 text-gray-700 outline-none focus:border-[#4ECDC4]"
                style={{ fontFamily: "'Inter', sans-serif", fontSize: "14px", fontWeight: 400 }}
              />
            </label>
            <button
              type="button"
              onClick={() => setLocation(caminhoNovaReceita(search))}
              className="flex items-center justify-center gap-1 px-3 py-1.5 min-h-[44px] rounded text-white text-[11px] font-medium uppercase"
              style={{ backgroundColor: "#4ECDC4", fontFamily: "'Inter', sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              <span className="material-icons text-[14px]">add</span>
              Nova receita
            </button>
          </div>
        </div>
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
                      style={{ fontFamily: "'Inter', sans-serif", fontSize: "14px", fontWeight: 600 }}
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
                        style={{ fontFamily: "'Inter', sans-serif", fontSize: "14px", fontWeight: 600 }}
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
                  <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: "'Inter', sans-serif" }}>
                    Data inicial
                    <FormDatePicker
                      variant="light"
                      minHeight={42}
                      value={rascunhoDe}
                      onChange={setRascunhoDe}
                      aria-label="Data inicial"
                    />
                  </label>
                  <span className="pb-2 text-[13px] text-gray-500">até</span>
                  <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: "'Inter', sans-serif" }}>
                    Data final
                    <FormDatePicker
                      variant="light"
                      minHeight={42}
                      value={rascunhoAte}
                      onChange={setRascunhoAte}
                      aria-label="Data final"
                    />
                  </label>
                </div>
                <div className="mt-4 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPainelPeriodoAberto(false)}
                    className="min-h-[36px] rounded border border-gray-200 bg-white px-3 text-[13px] text-gray-700"
                  >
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
          <p className="ml-auto flex items-baseline gap-2" aria-label="Total do período">
            <span className="uppercase text-gray-500" style={estiloCabecalho}>Total do período</span>
            <span className="tabular-nums text-gray-800" style={{ fontFamily: "'Inter', sans-serif", fontSize: "16px", fontWeight: 600 }}>
              {textoTotalPeriodo}
            </span>
          </p>
        </div>
        <div className="bg-white rounded shadow-sm border border-gray-100">
          {erro ? (
            <div className="px-4 py-16 text-center">
              <p className="text-[14px] font-medium text-gray-800">Não foi possível consultar as contas a receber.</p>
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
                  <p className="py-10 text-center text-[13px] text-gray-400">Carregando contas a receber...</p>
                ) : linhas.length === 0 ? (
                  <p className="p-8 text-center text-gray-400" style={{ fontFamily: "'Inter', sans-serif", fontSize: "14px", fontWeight: 400 }}>
                    {avisoLista}
                  </p>
                ) : (
                  <>
                    {linhas.map(linha => {
                      const recebimento = dataUltimoRecebimentoDaParcela(recebimentos[linha.tituloId] ?? [], linha.parcelaId);
                      return (
                      <MobileCard
                        key={linha.key}
                        onClick={() => abrirDetalhe(linha.tituloId)}
                        title={linha.descricao || "Sem resumo"}
                        subtitle={formatarVencimentoLinha(linha.vencimento)}
                        badge={
                          <span className="text-[12px] font-medium" style={{ color: corSituacaoLinha(linha) }}>
                            {rotuloSituacaoLinhaReceber(linha)}
                          </span>
                        }
                        fields={[
                          { label: "Recebimento", value: formatarDataRecebimento(recebimento) },
                          { label: "Total", value: formatarValorOficial(linha.valor), emphasis: true },
                        ]}
                      />
                      );
                    })}
                  </>
                )}
              </div>

              <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full min-w-[860px] table-fixed border-collapse">
                    <colgroup>
                      <col style={{ width: "14%" }} />
                      <col style={{ width: "14%" }} />
                      <col style={{ width: "34%" }} />
                      <col style={{ width: "14%" }} />
                      <col style={{ width: "12%" }} />
                      <col style={{ width: "12%" }} />
                    </colgroup>
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        {TABLE_COLUMNS.map(col => (
                          <th
                            key={col.key}
                            className={cn(
                              "px-3 py-2 align-middle text-gray-500 uppercase whitespace-nowrap",
                              col.align === "center" && "text-center",
                              col.align === "right" && "text-right",
                              col.align === "left" && "text-left",
                            )}
                            style={estiloCabecalho}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {loading && (
                        <tr>
                          <td colSpan={TABLE_COLUMNS.length} className="px-4 py-10 text-center text-gray-400">
                            Carregando contas a receber...
                          </td>
                        </tr>
                      )}
                      {!loading && linhas.length === 0 && (
                        <tr>
                          <td
                            colSpan={TABLE_COLUMNS.length}
                            className="px-3 py-6 text-center text-gray-400"
                            style={{ fontFamily: "'Inter', sans-serif", fontSize: "14px", fontWeight: 400 }}
                          >
                            {avisoLista}
                          </td>
                        </tr>
                      )}
                      {!loading && linhas.map(linha => {
                        const vencida = linhaVencida(linha, hojeISO);
                        const recebimento = dataUltimoRecebimentoDaParcela(recebimentos[linha.tituloId] ?? [], linha.parcelaId);
                        return (
                          <tr
                            key={linha.key}
                            className="border-t border-gray-50 hover:bg-gray-50/50 cursor-pointer"
                            onClick={() => abrirDetalhe(linha.tituloId)}
                          >
                            <td className={cn("px-3 py-2 text-center tabular-nums text-gray-700", vencida && "text-red-700 font-medium")} style={estiloInfo}>
                              {formatarVencimentoLinha(linha.vencimento)}
                            </td>
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={estiloInfo}>
                              {formatarDataRecebimento(recebimento)}
                            </td>
                            <td className="px-3 py-2 text-gray-700" style={estiloInfo}>
                              <div className="truncate">{linha.descricao || "—"}</div>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-gray-700" style={estiloInfo}>
                              {formatarValorOficial(linha.valor)}
                            </td>
                            <td className="px-3 py-2 text-center" style={estiloInfo}>
                              <span style={{ color: corSituacaoLinha(linha) }}>
                                {rotuloSituacaoLinhaReceber(linha)}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-center">
                              <AcoesReceber
                                resumo={linha.descricao}
                                onAbrir={() => abrirDetalhe(linha.tituloId)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
              </div>
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

function AcoesReceber({ resumo, onAbrir }: { resumo: string; onAbrir: () => void }) {
  const nome = resumo.trim() || "lançamento";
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
      <DropdownMenuContent align="end" side="bottom" collisionPadding={8} className="min-w-[150px] z-[100]">
        <DropdownMenuItem
          className="text-[12px] cursor-pointer gap-2 text-[#586168] focus:text-white data-[highlighted]:text-white"
          onClick={evento => {
            evento.stopPropagation();
            onAbrir();
          }}
        >
          Abrir
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

