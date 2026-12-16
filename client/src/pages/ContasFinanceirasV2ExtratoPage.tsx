import { useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import { useLocation, useParams } from "wouter";
import AppLayout from "@/components/AppLayout";
import TableHorizontalScroll from "@/components/TableHorizontalScroll";
import { FormDatePicker } from "@/components/FormFields";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import {
  MSG_EXTRATO_BANCO_PENDENTE_VAZIO,
  MSG_EXTRATO_BANCO_SEM_PAR,
  sugerirConciliacao,
  type ResumoExtratoBanco,
} from "@shared/extratoBanco";
import { periodoMesAnterior, periodoMesSeguinte, rotuloMesAno } from "@/lib/contasAPagarListagem";
import {
  intervaloFiltroVencimento,
  type FiltroVencimentoReceber,
} from "@/lib/contasAReceberListagem";
import {
  FINANCEIRO_CONTAS_V2_PATH,
  MSG_CONTAS_V2_CARREGANDO,
  MSG_CONTAS_V2_ERRO,
  ROTULO_CONTA_DA_EMPRESA,
  type ContaFinanceiraV2Oficial,
} from "@/lib/contasFinanceirasV2";
import {
  MSG_EXTRATO_V2_VAZIO,
  ordenarMovimentosExtrato,
  rotuloNaturezaExtrato,
  type ExtratoV2Oficial,
} from "@/lib/caixaBancosV2";

const FONTE = "'Inter', sans-serif";
const ID_ARQUIVO_EXTRATO = "extrato-banco-arquivo";
const estiloCabecalho = { fontFamily: FONTE, fontSize: "12px", fontWeight: 500 };
const estiloInfo = { fontFamily: FONTE, fontSize: "14px", fontWeight: 400 };

function formatarValorOficial(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(n * 100)));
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

function rotuloFiltroPeriodo(filtro: FiltroVencimentoReceber): string {
  if (filtro.modo === "todas") return "Todo o período";
  if (filtro.modo === "hoje") return "Hoje";
  if (filtro.modo === "mes") return rotuloMesAno(filtro.anoMes);
  if (filtro.modo === "ano") return filtro.ano;
  return rotuloIntervalo(filtro, "Período personalizado");
}

function lerArquivoEscolhido(evento: ChangeEvent<HTMLInputElement>, aoEscolher: (arquivo: File) => void) {
  evento.stopPropagation();
  const input = evento.currentTarget;
  const arquivo = input.files?.[0] ?? null;
  try {
    input.value = "";
  } catch {
    // Alguns navegadores recusam limpar o campo no mesmo instante da escolha.
  }
  input.blur();
  if (!arquivo) return;
  window.setTimeout(() => aoEscolher(arquivo), 0);
}

function frasePreviaExtrato(resumo: ResumoExtratoBanco): string | null {
  if (resumo.contaSituacao === "diverge" || resumo.novas > 0) return null;
  return "Esse arquivo já foi importado nesta conta.";
}

function textoBancoConta(conta?: Pick<ContaFinanceiraV2Oficial, "banco" | "agencia" | "numeroConta"> | null): string {
  const partes: string[] = [];
  const banco = conta?.banco?.trim();
  const agencia = conta?.agencia?.trim();
  const numero = conta?.numeroConta?.trim();
  if (banco) partes.push(banco);
  if (agencia) partes.push(`Ag. ${agencia}`);
  if (numero) partes.push(`Conta ${numero}`);
  return partes.join(" · ");
}

export default function ContasFinanceirasV2ExtratoPage() {
  const params = useParams<{ id?: string }>();
  const contaId = Number(params.id);
  const valida = Number.isInteger(contaId) && contaId > 0;
  const [, setLocation] = useLocation();
  const hojeISO = formatDateInputLocal();
  const [filtro, setFiltro] = useState<FiltroVencimentoReceber>(() => mesDeHoje(formatDateInputLocal()));
  const [painelPeriodoAberto, setPainelPeriodoAberto] = useState(false);
  const [rascunhoDe, setRascunhoDe] = useState("");
  const [rascunhoAte, setRascunhoAte] = useState("");
  const [aba, setAba] = useState<"transacoes" | "pendentes">("transacoes");
  const [importarAberto, setImportarAberto] = useState(false);
  const [arrastandoArquivo, setArrastandoArquivo] = useState(false);
  const [arquivoNome, setArquivoNome] = useState("");
  const [arquivoTexto, setArquivoTexto] = useState("");
  const intervalo = intervaloFiltroVencimento(filtro, hojeISO);
  const voltar = () => setLocation(FINANCEIRO_CONTAS_V2_PATH);

  const abrirPainelPeriodo = () => {
    const rascunho = rascunhoPeriodo(filtro, hojeISO);
    setRascunhoDe(rascunho.de);
    setRascunhoAte(rascunho.ate);
    setPainelPeriodoAberto(true);
  };

  const aplicarPeriodo = () => {
    if (!rascunhoDe || !rascunhoAte) return;
    const de = rascunhoDe <= rascunhoAte ? rascunhoDe : rascunhoAte;
    const ate = rascunhoDe <= rascunhoAte ? rascunhoAte : rascunhoDe;
    setFiltro({ modo: "personalizado", de, ate });
    setPainelPeriodoAberto(false);
  };

  const utils = trpc.useUtils();
  const contasQuery = trpc.financeiroV2.contasList.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const banco = trpc.financeiroV2.extratoBancoListar.useQuery(
    { contaId, de: intervalo?.de, ate: intervalo?.ate },
    { enabled: valida },
  );
  const vinculos = trpc.financeiroV2.extratoBancoVinculos.useQuery(
    { contaId },
    { enabled: valida },
  );
  const previa = trpc.financeiroV2.extratoBancoPrevia.useMutation();
  const importar = trpc.financeiroV2.extratoBancoImportar.useMutation();
  const conciliar = trpc.financeiroV2.extratoBancoConciliar.useMutation();
  const desfazer = trpc.financeiroV2.extratoBancoDesfazer.useMutation();
  const extrato = trpc.financeiroV2.movimentosExtrato.useQuery(
    { contaId, de: intervalo?.de || undefined, ate: intervalo?.ate || undefined },
    { enabled: valida },
  );

  const limparImportacao = () => {
    setArquivoNome("");
    setArquivoTexto("");
    setArrastandoArquivo(false);
    previa.reset();
    importar.reset();
  };

  const soltarArquivo = (evento: DragEvent<HTMLDivElement>) => {
    evento.preventDefault();
    setArrastandoArquivo(false);
    void escolherArquivo(evento.dataTransfer.files?.[0]);
  };

  const escolherArquivo = async (arquivo: File | undefined) => {
    if (!arquivo || !valida) return;
    const texto = await arquivo.text();
    setArquivoNome(arquivo.name);
    setArquivoTexto(texto);
    previa.mutate({ contaId, nomeArquivo: arquivo.name, texto });
  };

  const confirmarImportacao = () => {
    if (!valida || !arquivoTexto || previa.data?.contaSituacao === "diverge") return;
    importar.mutate(
      { contaId, nomeArquivo: arquivoNome || "extrato.ofx", texto: arquivoTexto },
      {
        onSuccess: async () => {
          await utils.financeiroV2.extratoBancoListar.invalidate();
          setImportarAberto(false);
          limparImportacao();
        },
      },
    );
  };

  const atualizarConciliacao = async () => {
    await Promise.all([
      utils.financeiroV2.extratoBancoListar.invalidate(),
      utils.financeiroV2.extratoBancoVinculos.invalidate(),
    ]);
  };

  const resumoImportacao = previa.data as ResumoExtratoBanco | undefined;
  const linhasBanco = banco.data ?? [];
  const extratoData = extrato.data as ExtratoV2Oficial | undefined;
  const movimentos = useMemo(
    () => ordenarMovimentosExtrato(extratoData?.movimentos ?? []),
    [extratoData?.movimentos],
  );
  const ligados = new Set(vinculos.data ?? []);
  const pendentes = linhasBanco.filter(linha => linha.movimentoId == null);
  const sugestoes = sugerirConciliacao(pendentes, movimentos, ligados);
  const recebimentosPeriodo = movimentos
    .filter(movimento => movimento.direcao === "entrada")
    .reduce((total, movimento) => total + (Number(movimento.valor) || 0), 0);
  const pagamentosPeriodo = movimentos
    .filter(movimento => movimento.direcao === "saida")
    .reduce((total, movimento) => total + (Number(movimento.valor) || 0), 0);
  const naoConciliados = movimentos
    .filter(movimento => !ligados.has(movimento.id))
    .reduce((total, movimento) => total + Math.abs(Number(movimento.valor) || 0), 0);
  const contas = (contasQuery.data ?? []) as ContaFinanceiraV2Oficial[];
  const conta = extratoData?.conta ?? contas.find(item => item.id === contaId);
  const fazendas = fazendasParaLancamento(fazendasQuery.data ?? []);
  const nomeFazenda = !conta
    ? ""
    : conta.fazendaId
      ? fazendas.find(fazenda => fazenda.id === conta.fazendaId)?.nome ?? ""
      : ROTULO_CONTA_DA_EMPRESA;
  const linhaConta = [conta ? textoBancoConta(conta) : "", nomeFazenda]
    .filter(Boolean)
    .join(" · ");

  return (
    <AppLayout>
      <div className="overflow-y-auto" style={{ maxHeight: "calc(100vh - 200px)" }}>
        <button
          type="button"
          onClick={voltar}
          className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        >
          <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
          <span className="text-[13px]">Voltar</span>
        </button>

        <div className="mb-3 flex flex-wrap items-start justify-between gap-3 bg-white border border-gray-200 rounded shadow-sm px-5 py-4">
          <div className="min-w-0">
            <h1 style={{ fontFamily: FONTE, fontSize: "24px", fontWeight: 600, color: "#172033" }}>
              {conta?.nome || "Extrato"}
            </h1>
            {linhaConta ? (
              <p className="mt-1 text-gray-500" style={estiloInfo}>{linhaConta}</p>
            ) : null}
          </div>
          <p className="flex items-baseline gap-2" aria-label="Saldo atual">
            <span className="uppercase text-gray-500" style={estiloCabecalho}>Saldo atual</span>
            <span className="tabular-nums text-gray-800" style={{ fontFamily: FONTE, fontSize: "16px", fontWeight: 600 }}>
              {extrato.isLoading || extrato.error ? "—" : formatarValorOficial(extratoData?.saldoAtual)}
            </span>
          </p>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center min-h-[44px] rounded border border-gray-200 bg-white">
            <button
              type="button"
              onClick={() => setFiltro(atual => deslocarFiltro(atual, hojeISO, -1))}
              disabled={filtro.modo !== "mes" && filtro.modo !== "ano"}
              className="h-11 w-9 inline-flex items-center justify-center text-gray-600 hover:bg-gray-50 rounded-l disabled:opacity-40"
              aria-label="Mês anterior"
            >
              <span className="material-icons text-[18px]">chevron_left</span>
            </button>
            <Popover open={painelPeriodoAberto} onOpenChange={setPainelPeriodoAberto}>
              <PopoverAnchor asChild>
                <div className="inline-flex items-center">
                  {filtro.modo === "personalizado" ? (
                    <button
                      type="button"
                      onClick={abrirPainelPeriodo}
                      className="inline-flex h-11 min-w-[168px] items-center justify-center px-3 text-gray-800"
                      style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
                      aria-label="Ajustar período"
                    >
                      {rotuloFiltroPeriodo(filtro)}
                    </button>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className={`inline-flex h-11 items-center justify-center gap-1 text-gray-800 ${filtro.modo === "personalizado" ? "w-9" : "min-w-[200px] px-3"}`}
                        style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
                        aria-label="Opções de período"
                      >
                        {filtro.modo === "personalizado" ? null : rotuloFiltroPeriodo(filtro)}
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
                            if (modo === "hoje") setFiltro({ modo: "hoje" });
                            else if (modo === "mes") setFiltro(filtro.modo === "mes" ? filtro : mesDeHoje(hojeISO));
                            else if (modo === "ano") setFiltro(filtro.modo === "ano" ? filtro : anoDeHoje(hojeISO));
                            else if (modo === "personalizado") window.setTimeout(abrirPainelPeriodo, 0);
                            else setFiltro({ modo: "todas" });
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
                  <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: FONTE }}>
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
                  <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: FONTE }}>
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
              onClick={() => setFiltro(atual => deslocarFiltro(atual, hojeISO, 1))}
              disabled={filtro.modo !== "mes" && filtro.modo !== "ano"}
              className="h-11 w-9 inline-flex items-center justify-center text-gray-600 hover:bg-gray-50 rounded-r disabled:opacity-40"
              aria-label="Próximo mês"
            >
              <span className="material-icons text-[18px]">chevron_right</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => { limparImportacao(); setImportarAberto(true); }}
            className="inline-flex min-h-[44px] items-center gap-1 rounded border border-gray-200 bg-white px-3 text-gray-700"
            style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
          >
            <span className="material-icons text-[16px]">upload_file</span>
            Importar extrato
          </button>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[
            { rotulo: "Pagamentos", valor: pagamentosPeriodo, cor: "#DC2626" },
            { rotulo: "Recebimentos", valor: recebimentosPeriodo, cor: "#16A34A" },
            { rotulo: "Valores não conciliados", valor: naoConciliados, cor: "#172033" },
            { rotulo: "Saldo atual", valor: extrato.isLoading || extrato.error ? null : Number(extratoData?.saldoAtual ?? 0), cor: "#172033" },
          ].map(card => (
            <div key={card.rotulo} className="rounded border border-gray-200 bg-white px-4 py-3">
              <p className="uppercase text-gray-500" style={estiloCabecalho}>{card.rotulo}</p>
              <p className="mt-1 tabular-nums" style={{ fontFamily: FONTE, fontSize: "16px", fontWeight: 600, color: card.cor }}>
                {card.valor == null ? "—" : formatarValorOficial(card.valor)}
              </p>
            </div>
          ))}
        </div>

        <div className="mb-3 flex gap-6 border-b border-gray-200">
          {([
            ["transacoes", "Transações"],
            ["pendentes", `Conciliações pendentes${pendentes.length > 0 ? ` ${pendentes.length}` : ""}`],
          ] as const).map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAba(id)}
              className={cn("min-h-[40px] border-b-2 px-1", aba === id ? "border-[#4ECDC4] text-[#0E7490]" : "border-transparent text-gray-500")}
              style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
            >
              {rotulo}
            </button>
          ))}
        </div>

        {aba === "transacoes" ? (
        <div className="bg-white rounded shadow-sm border border-gray-100">
          {!valida ? (
            <p className="px-4 py-10 text-center text-gray-600" style={estiloInfo}>Conta não encontrada.</p>
          ) : extrato.error ? (
            <p className="px-4 py-10 text-center text-gray-600" style={estiloInfo}>{extrato.error.message || MSG_CONTAS_V2_ERRO}</p>
          ) : (
            <TableHorizontalScroll fitWidth>
              <table className="w-full min-w-[720px] border-collapse">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    {["Data", "Descrição", "Origem", "Valor", "Situação"].map(coluna => (
                      <th
                        key={coluna}
                        className={cn("px-3 py-2 uppercase text-gray-500", coluna === "Valor" || coluna === "Situação" ? "text-right" : "text-left")}
                        style={estiloCabecalho}
                      >
                        {coluna}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {extrato.isLoading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_CONTAS_V2_CARREGANDO}</td>
                    </tr>
                  ) : movimentos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_EXTRATO_V2_VAZIO}</td>
                    </tr>
                  ) : movimentos.map(mov => (
                    <tr key={mov.id} className="border-t border-gray-50 hover:bg-gray-50/50">
                      <td className="px-3 py-2.5 text-gray-700" style={estiloInfo}>{formatDateBR(mov.dataMovimento)}</td>
                      <td className="px-3 py-2.5 text-gray-800" style={estiloInfo}>{mov.descricao}</td>
                      <td className="px-3 py-2.5 text-gray-600" style={estiloInfo}>{rotuloNaturezaExtrato(mov.natureza)}</td>
                      <td
                        className="px-3 py-2.5 text-right tabular-nums"
                        style={{ ...estiloInfo, color: mov.direcao === "entrada" ? "#16A34A" : "#DC2626" }}
                      >
                        {formatarValorOficial(mov.valor)}
                      </td>
                      <td className="px-3 py-2.5 text-right" style={estiloInfo}>
                        {ligados.has(mov.id) ? (
                          <span className="inline-flex items-center gap-2">
                            <span style={{ color: "#16A34A" }}>Conciliado</span>
                            <button
                              type="button"
                              className="text-[13px] text-gray-500 underline"
                              disabled={desfazer.isPending}
                              onClick={() => {
                                desfazer.mutate(
                                  { contaId, movimentoId: mov.id },
                                  { onSuccess: () => { void atualizarConciliacao(); } },
                                );
                              }}
                            >
                              Desfazer conciliação
                            </button>
                          </span>
                        ) : (
                          <span className="text-gray-400">A conferir</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableHorizontalScroll>
          )}
        </div>
        ) : (
        <div className="space-y-3">
          {!valida ? (
            <p className="rounded border border-gray-100 bg-white px-4 py-10 text-center text-gray-600" style={estiloInfo}>Conta não encontrada.</p>
          ) : banco.error ? (
            <p className="rounded border border-gray-100 bg-white px-4 py-10 text-center text-gray-600" style={estiloInfo}>{banco.error.message || MSG_CONTAS_V2_ERRO}</p>
          ) : banco.isLoading ? (
            <p className="rounded border border-gray-100 bg-white px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_CONTAS_V2_CARREGANDO}</p>
          ) : pendentes.length === 0 ? (
            <p className="rounded border border-gray-100 bg-white px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_EXTRATO_BANCO_PENDENTE_VAZIO}</p>
          ) : pendentes.map(linha => {
            const movimentoId = sugestoes.get(linha.id);
            const movimento = movimentos.find(item => item.id === movimentoId);
            return (
              <div key={linha.id} className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[1fr_140px_1fr]">
                <article className="rounded border border-gray-200 bg-white px-4 py-3">
                  <h2 className="uppercase text-gray-500" style={estiloCabecalho}>Do banco</h2>
                  <p className="mt-2 text-gray-500" style={estiloInfo}>{formatDateBR(linha.dataMovimento)}</p>
                  <p className="text-gray-800" style={estiloInfo}>{linha.descricao}</p>
                  <p className="mt-1 text-right tabular-nums" style={{ ...estiloInfo, color: linha.direcao === "entrada" ? "#16A34A" : "#DC2626" }}>
                    {formatarValorOficial(linha.valor)}
                  </p>
                </article>
                <div className="flex flex-col items-center justify-center gap-2">
                  {movimento ? (
                    <>
                      <span className="text-[12px] font-medium text-[#0E7490]">Encontramos</span>
                      <button
                        type="button"
                        disabled={conciliar.isPending}
                        onClick={() => {
                          conciliar.mutate(
                            { contaId, linhaBancoId: linha.id, movimentoId: movimento.id },
                            { onSuccess: () => { void atualizarConciliacao(); } },
                          );
                        }}
                        className="min-h-[36px] rounded px-3 text-[13px] font-semibold text-white disabled:opacity-40"
                        style={{ backgroundColor: "#4ECDC4" }}
                      >
                        Conciliar
                      </button>
                    </>
                  ) : null}
                </div>
                <article className="rounded border border-gray-200 bg-white px-4 py-3">
                  <h2 className="uppercase text-gray-500" style={estiloCabecalho}>Do sistema</h2>
                  {movimento ? (
                    <>
                      <p className="mt-2 text-gray-500" style={estiloInfo}>{formatDateBR(movimento.dataMovimento)}</p>
                      <p className="text-gray-800" style={estiloInfo}>{movimento.descricao}</p>
                      <p className="text-gray-500" style={estiloInfo}>{rotuloNaturezaExtrato(movimento.natureza)}</p>
                      <p className="mt-1 text-right tabular-nums" style={{ ...estiloInfo, color: movimento.direcao === "entrada" ? "#16A34A" : "#DC2626" }}>
                        {formatarValorOficial(movimento.valor)}
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-gray-400" style={estiloInfo}>{MSG_EXTRATO_BANCO_SEM_PAR}</p>
                  )}
                </article>
              </div>
            );
          })}
        </div>
        )}
      </div>
      <Dialog open={importarAberto} onOpenChange={aberto => { if (!aberto && !importar.isPending) { setImportarAberto(false); limparImportacao(); } }}>
        <DialogContent className="sm:max-w-3xl bg-white p-0 gap-0">
          <div className="border-b border-gray-100 px-5 py-4 pr-12">
            <DialogTitle className="text-[18px] font-semibold text-gray-900" style={{ fontFamily: FONTE }}>
              Importe seu extrato
            </DialogTitle>
            <DialogDescription className="sr-only">
              O arquivo do banco fica ao lado dos lançamentos. Ele não muda o saldo e não cria receita nem despesa.
            </DialogDescription>
          </div>
          <div className="px-5 py-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-lg bg-[#F4F7FB]" aria-hidden>
                <svg width="72" height="64" viewBox="0 0 72 64" fill="none">
                  <path d="M6 18h22l6 8h32v30a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V18Z" fill="#1D4ED8" />
                  <path d="M6 26h60v30a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V26Z" fill="#2563EB" />
                  <rect x="18" y="36" width="28" height="10" rx="2" fill="#EFF6FF" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-semibold text-gray-900" style={{ fontFamily: FONTE }}>
                  Importe um arquivo OFX ou CSV para esta conta
                </p>
                <ol className="mt-3 space-y-2 text-gray-700" style={estiloInfo}>
                  <li>
                    <span className="font-semibold text-[#0E7490]">1.</span>{" "}
                    Acesse o site do seu banco e exporte o extrato em OFX ou CSV, no período desejado.
                  </li>
                  <li>
                    <span className="font-semibold text-[#0E7490]">2.</span>{" "}
                    Depois de salvar o arquivo no computador, traga o extrato para esta conta.
                  </li>
                </ol>
                <p className="mt-3 text-[13px] text-gray-500" style={{ fontFamily: FONTE }}>
                  O arquivo fica ao lado dos lançamentos. Ele não muda o saldo e não cria receita nem despesa.
                </p>
              </div>
            </div>
            <div
              className={cn(
                "relative mt-5 flex min-h-[72px] flex-wrap items-center gap-3 rounded border border-dashed px-3 py-3",
                arrastandoArquivo ? "border-[#4ECDC4] bg-[#F0FDFA]" : "border-gray-300 bg-white",
              )}
              onDragOver={evento => { evento.preventDefault(); setArrastandoArquivo(true); }}
              onDragLeave={() => setArrastandoArquivo(false)}
              onDrop={soltarArquivo}
            >
              <button
                type="button"
                onClick={() => document.getElementById(ID_ARQUIVO_EXTRATO)?.click()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded border border-gray-300 bg-white px-3 text-gray-700"
                style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
              >
                <span className="material-icons text-[18px] text-gray-500">attach_file</span>
                Escolha um arquivo
              </button>
              <span className="text-gray-600" style={estiloInfo}>
                {arquivoNome || "Ou arraste-o para este espaço"}
              </span>
              <input
                id={ID_ARQUIVO_EXTRATO}
                type="file"
                accept=".ofx,.csv,.txt,text/csv"
                className="absolute h-0 w-0 opacity-0"
                tabIndex={-1}
                onChange={evento => lerArquivoEscolhido(evento, arquivo => { void escolherArquivo(arquivo); })}
              />
            </div>
            {previa.isPending ? <p className="mt-3 text-gray-400" style={estiloInfo}>{MSG_CONTAS_V2_CARREGANDO}</p> : null}
            {previa.error ? <p className="mt-3 text-gray-600" style={estiloInfo}>{previa.error.message}</p> : null}
            {resumoImportacao ? (
              <div className="mt-3 space-y-1 text-gray-700" style={estiloInfo}>
                {frasePreviaExtrato(resumoImportacao) ? <p>{frasePreviaExtrato(resumoImportacao)}</p> : null}
                {resumoImportacao.aviso ? <p className="text-gray-600">{resumoImportacao.aviso}</p> : null}
              </div>
            ) : null}
            {importar.error ? <p className="mt-3 text-gray-600" style={estiloInfo}>{importar.error.message}</p> : null}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-5 py-4">
            <button
              type="button"
              onClick={() => { setImportarAberto(false); limparImportacao(); }}
              disabled={importar.isPending}
              className="min-h-[40px] rounded border border-gray-300 bg-white px-4 text-[14px] text-gray-700 disabled:opacity-40"
              style={{ fontFamily: FONTE }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmarImportacao}
              disabled={!resumoImportacao || resumoImportacao.contaSituacao === "diverge" || resumoImportacao.novas === 0 || importar.isPending}
              className="min-h-[40px] rounded px-4 text-[14px] font-semibold text-white disabled:opacity-40"
              style={{ backgroundColor: "#16A34A", fontFamily: FONTE }}
            >
              {importar.isPending ? "Importando..." : "Importar extrato"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
