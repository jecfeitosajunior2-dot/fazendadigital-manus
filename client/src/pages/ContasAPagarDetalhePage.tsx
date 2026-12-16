import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import MobileCard from "@/components/MobileCard";
import TableHorizontalScroll from "@/components/TableHorizontalScroll";
import { FD_PRIMARY, FormInput, FormSelect } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/_core/hooks/useAuth";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { CampoValor } from "./ContasAReceberNovaPage";
import {
  TEXTO_A_DEFINIR,
  contasAPagarVoltarPath,
  idTituloContasAPagar,
  nomeFazendaDaLinha,
  rotuloOrigemTitulo,
  rotuloSituacaoLinha,
  tituloEstaCancelado,
  type ParcelaV2Oficial,
  type TituloV2DetalheOficial,
} from "@/lib/contasAPagarListagem";
import {
  MSG_ACESSO_NEGADO,
  MSG_CONDICAO_PAGAMENTO_A_DEFINIR,
  MSG_HISTORICO_PAGAMENTOS_CARREGANDO,
  MSG_HISTORICO_PAGAMENTOS_ERRO,
  MSG_NAO_E_CONTA_A_PAGAR,
  MSG_NENHUM_PAGAMENTO_REGISTRADO,
  MSG_TITULO_NAO_ENCONTRADO,
  deveMostrarHistoricoVazio,
  detalheVisivelParaUsuario,
  identificacaoTitulo,
  linkOrigemContasAPagar,
  mensagemErroHistoricoPagamentos,
  montarEventosHistoricoPagamentos,
  pagamentosVisiveisNaParcela,
  resumoOficialContasAPagar,
  rotuloParcelasHistorico,
  rotuloCondicaoPagamento,
  rotuloEstadoTitulo,
  rotuloSituacaoParcela,
  type EventoHistoricoPagamentoOficial,
} from "@/lib/contasAPagarDetalhe";
import { MSG_FIN_PARCELAS_SOMA } from "@shared/financeiroNucleo";
import { FORMAS_RECEITA, nomeTipoAnexoReceita } from "@shared/receitaComplemento";
import {
  nomeCategoriaReceita,
  rotuloParcelamentoReceita,
  type CategoriaReceitaOpcao,
  type CentroReceitaOpcao,
} from "@/lib/contasAReceberReceita";
import {
  MSG_CONDICAO_PAGAMENTO_ATUALIZADA,
  MSG_CONDICAO_PAGAMENTO_DEFINIDA,
  ROTULO_DEFINIR_CONDICAO,
  ROTULO_EDITAR_CONDICAO,
  acaoCondicaoPagamentoTitulo,
  aplicarModalidadeCondicao,
  aplicarQuantidadeParcelas,
  mensagemErroDefinirParcelas,
  rascunhoInicialDaCondicao,
  somaParcelasRascunho,
  validarCondicaoPagamento,
  type ErrosCondicaoPagamento,
  type RascunhoCondicaoPagamento,
} from "@/lib/contasAPagarCondicao";
import {
  MSG_PAGAMENTO_OCUPADO,
  MSG_PAGAMENTO_PENDENTE_RECUPERADA,
  MSG_PAGAMENTO_REGISTRADO,
  MSG_PAGAMENTO_RESULTADO_DESCONHECIDO,
  MSG_PAGAMENTO_RETRY_MESMA_CHAVE,
  ROTULO_CONFIRMAR_PAGAMENTO,
  ROTULO_REGISTRAR_PAGAMENTO,
  apagarPagamentoPendente,
  contasParaPagamentoDaFazenda,
  gravarPagamentoPendente,
  historicoSugerePagamentoDaPendencia,
  lerPagamentoPendente,
  mensagemErroPagamento,
  mensagemSituacaoPendencia,
  montarIntencaoPagamento,
  novaChaveIdempotenciaPagamento,
  pagamentoRecusaDefinitiva,
  pendenciaFoiRecuperada,
  podeRegistrarPagamentoParcela,
  rascunhoDeIntencaoPagamento,
  rascunhoInicialPagamento,
  validarPagamentoParcela,
  type ErrosPagamentoParcela,
  type IntencaoPagamentoV2,
  type RascunhoPagamentoParcela,
} from "@/lib/contasAPagarPagamento";
import {
  MSG_ESTORNO_ALCANCE_INCOMPLETO,
  MSG_ESTORNO_CHAVE_COLIDIU,
  MSG_ESTORNO_PENDENTE_RECUPERADA,
  MSG_ESTORNO_REGISTRADO,
  MSG_ESTORNO_RESULTADO_DESCONHECIDO,
  MSG_ESTORNO_RETRY_MESMA_CHAVE,
  MSG_ESTORNO_VARIOS_TITULOS,
  PREFIXO_CHAVE_ESTORNO,
  ROTULO_ESTORNAR_PAGAMENTO,
  apagarEstornoPendente,
  alcanceEstornoDaLiquidacao,
  estornoRecusaDefinitiva,
  gravarEstornoPendente,
  historicoSugereEstornoDaPendencia,
  linhasTitulosAlcanceEstorno,
  lerEstornoPendenteDoTitulo,
  mensagemBloqueioEstorno,
  mensagemErroEstorno,
  mensagemSituacaoPendenciaEstorno,
  montarIntencaoEstorno,
  novaChaveIdempotenciaEstorno,
  pendenciaEstornoFoiRecuperada,
  podeEstornarPagamento,
  respostaEstornoConfirmaIntencao,
  validarEstornoPagamento,
  type ErrosEstornoPagamento,
  type IntencaoEstornoV2,
} from "@/lib/contasAPagarEstorno";
import {
  FINANCEIRO_CONTAS_V2_PATH,
  MSG_SEM_CONTA_V2_ATIVA,
  deveOrientarCadastroContaV2,
  type ContaFinanceiraV2Oficial,
} from "@/lib/contasFinanceirasV2";
import { fromCentavos, toCentavos } from "@shared/financeiroMoeda";

function formatarValorOficial(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(n * 100)));
}

const fonteFicha = "'Inter', sans-serif";

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-gray-500" style={{ fontFamily: fonteFicha }}>{label}</div>
      <div className="text-[13px] text-gray-800 mt-0.5 break-words" style={{ fontFamily: fonteFicha }}>{value || "—"}</div>
    </div>
  );
}

function CampoResumo({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] text-gray-600">{label}</div>
      <div className="mt-1 text-[14px] text-gray-900 break-words">{value || "—"}</div>
    </div>
  );
}

type AbaFichaPagar = "dados" | "parcelas" | "pagamentos";

function abaDaFichaPagar(search: string): AbaFichaPagar {
  const aba = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("aba");
  if (aba === "parcelas" || aba === "pagamentos") return aba;
  return "dados";
}

function corSituacaoFicha(texto: string): string {
  if (texto === "Cancelado" || texto === "Pagamento estornado" || texto === "Estorno de pagamento") return "#6B7280";
  if (texto === "Quitada" || texto === "Liquidado" || texto === "Pagamento") return "#16A34A";
  if (texto === "Vencido" || texto === "Vencida") return "#DC2626";
  if (texto === "Parcial") return "#D97706";
  return "#0369A1";
}

function CampoFicha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[12px] text-gray-500">{rotulo}</p>
      <div className="mt-1 break-words text-[14px] text-gray-900">{children}</div>
    </div>
  );
}

function AbaFicha({
  id,
  atual,
  onClick,
  children,
}: {
  id: AbaFichaPagar;
  atual: AbaFichaPagar;
  onClick: (aba: AbaFichaPagar) => void;
  children: string;
}) {
  const ativa = atual === id;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={ativa}
      onClick={() => onClick(id)}
      className={`min-h-[44px] border-b-2 px-3 text-[14px] ${ativa ? "border-[#0E7490] text-[#0E7490] font-semibold" : "border-transparent text-gray-600 hover:text-gray-800"}`}
      style={{ fontFamily: fonteFicha }}
    >
      {children}
    </button>
  );
}

export default function ContasAPagarDetalhePage() {
  const params = useParams<{ id: string }>();
  const search = useSearch();
  const [pathname, setLocation] = useLocation();
  const { user } = useAuth();
  const tituloId = idTituloContasAPagar(params.id);
  const hojeISO = formatDateInputLocal();
  const voltarPara = contasAPagarVoltarPath(search, hojeISO);

  const utils = trpc.useUtils();
  const [formAberto, setFormAberto] = useState(false);
  const [modoEdicao, setModoEdicao] = useState(false);
  const [rascunho, setRascunho] = useState<RascunhoCondicaoPagamento | null>(null);
  const [errosCondicao, setErrosCondicao] = useState<ErrosCondicaoPagamento>({});
  const [pagamentoAberto, setPagamentoAberto] = useState(false);
  const [parcelaPagamento, setParcelaPagamento] = useState<ParcelaV2Oficial | null>(null);
  const [rascunhoPagamento, setRascunhoPagamento] = useState<RascunhoPagamentoParcela | null>(null);
  const [errosPagamento, setErrosPagamento] = useState<ErrosPagamentoParcela>({});
  const [chavePagamento, setChavePagamento] = useState("");
  const [intencaoPagamento, setIntencaoPagamento] = useState<IntencaoPagamentoV2 | null>(null);
  const [resultadoDesconhecido, setResultadoDesconhecido] = useState(false);
  const [bloqueioPagamento, setBloqueioPagamento] = useState(false);
  const enviandoPagamentoRef = useRef(false);
  const pendenciaChaveRestauradaRef = useRef<string | null>(null);
  const chaveIniciadaNestaSessaoRef = useRef<string | null>(null);
  const [estornoAberto, setEstornoAberto] = useState(false);
  const [eventoEstorno, setEventoEstorno] = useState<EventoHistoricoPagamentoOficial | null>(null);
  const [dataEstorno, setDataEstorno] = useState("");
  const [errosEstorno, setErrosEstorno] = useState<ErrosEstornoPagamento>({});
  const [chaveEstorno, setChaveEstorno] = useState("");
  const [intencaoEstorno, setIntencaoEstorno] = useState<IntencaoEstornoV2 | null>(null);
  const [resultadoDesconhecidoEstorno, setResultadoDesconhecidoEstorno] = useState(false);
  const [bloqueioEstorno, setBloqueioEstorno] = useState(false);
  const enviandoEstornoRef = useRef(false);
  const pendenciaEstornoRestauradaRef = useRef<string | null>(null);
  const chaveEstornoSessaoRef = useRef<string | null>(null);

  const consulta = trpc.financeiroV2.titulosGet.useQuery(
    { id: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
  const historico = trpc.financeiroV2.tituloHistoricoPagamentos.useQuery(
    { tituloId: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
  const contasV2 = trpc.financeiroV2.contasList.useQuery();
  const complementoQuery = trpc.financeiroV2.titulosComplementoReceita.useQuery(
    { tituloId: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const fazendas = fazendasQuery.data ?? [];
  const definirParcelas = trpc.financeiroV2.titulosDefinirParcelas.useMutation({
    onSuccess: async () => {
      toast.success(modoEdicao ? MSG_CONDICAO_PAGAMENTO_ATUALIZADA : MSG_CONDICAO_PAGAMENTO_DEFINIDA);
      setFormAberto(false);
      setRascunho(null);
      setErrosCondicao({});
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.titulosList.invalidate(),
      ]);
    },
    onError: erro => {
      toast.error(mensagemErroDefinirParcelas(erro.data?.code, erro.message));
    },
  });
  const pagarParcela = trpc.financeiroV2.liquidacaoPagar.useMutation();
  const estornarPagamento = trpc.financeiroV2.liquidacaoEstornar.useMutation();

  useEffect(() => {
    if (typeof user?.id !== "number" || tituloId == null) return;
    const persistido = lerPagamentoPendente({ userId: user.id, tituloId });
    if (!persistido) return;
    if (!pendenciaFoiRecuperada({
      persistido,
      chaveIniciadaNestaSessao: chaveIniciadaNestaSessaoRef.current,
    })) return;
    const tituloAtual = consulta.data as TituloV2DetalheOficial | undefined;
    const parcela = tituloAtual?.parcelas.find(item => item.id === persistido.parcelaId) ?? null;
    if (pendenciaChaveRestauradaRef.current !== persistido.chave) {
      pendenciaChaveRestauradaRef.current = persistido.chave;
      setIntencaoPagamento(persistido);
      setChavePagamento(persistido.chave);
      setResultadoDesconhecido(true);
      setRascunhoPagamento(rascunhoDeIntencaoPagamento(persistido));
      setPagamentoAberto(true);
      setErrosPagamento({ geral: MSG_PAGAMENTO_PENDENTE_RECUPERADA });
      void Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.contasList.invalidate(),
      ]);
    }
    if (parcela) setParcelaPagamento(parcela);
  }, [consulta.data, tituloId, user?.id, utils]);

  useEffect(() => {
    if (typeof user?.id !== "number" || tituloId == null) return;
    const eventos = (historico.data?.eventos ?? []) as EventoHistoricoPagamentoOficial[];
    const persistido = lerEstornoPendenteDoTitulo({
      userId: user.id,
      tituloId,
      liquidacaoIds: eventos.map(item => item.liquidacaoId),
    });
    if (!persistido) return;
    if (!pendenciaEstornoFoiRecuperada({
      persistido,
      chaveIniciadaNestaSessao: chaveEstornoSessaoRef.current,
    })) return;
    const evento = eventos.find(item => item.liquidacaoId === persistido.liquidacaoId) ?? null;
    if (pendenciaEstornoRestauradaRef.current !== persistido.chave) {
      pendenciaEstornoRestauradaRef.current = persistido.chave;
      setIntencaoEstorno(persistido);
      setChaveEstorno(persistido.chave);
      setResultadoDesconhecidoEstorno(true);
      setDataEstorno(persistido.payload.dataLiquidacao);
      setEstornoAberto(true);
      setErrosEstorno({ geral: MSG_ESTORNO_PENDENTE_RECUPERADA });
      void Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.contasList.invalidate(),
      ]);
    }
    if (evento) setEventoEstorno(evento);
  }, [historico.data, tituloId, user?.id, utils]);

  const voltar = () => setLocation(voltarPara);

  if (tituloId == null) {
    return (
      <EstadoDetalhe
        titulo="Título não encontrado"
        mensagem={MSG_TITULO_NAO_ENCONTRADO}
        onVoltar={voltar}
      />
    );
  }

  if (consulta.isLoading) {
    return (
      <AppLayout>
        <BotaoVoltar onClick={voltar} />
        <p className="px-4 py-16 text-center text-[13px] text-gray-400">Carregando detalhes da conta a pagar...</p>
      </AppLayout>
    );
  }

  if (consulta.error) {
    const codigo = consulta.error.data?.code;
    const acessoNegado = codigo === "FORBIDDEN";
    const naoEncontrado = codigo === "NOT_FOUND";
    const mensagem = acessoNegado
      ? MSG_ACESSO_NEGADO
      : naoEncontrado
        ? MSG_TITULO_NAO_ENCONTRADO
        : consulta.error.message || MSG_TITULO_NAO_ENCONTRADO;
    return (
      <EstadoDetalhe
        titulo={acessoNegado ? "Acesso negado" : naoEncontrado ? "Título não encontrado" : "Não foi possível abrir o título"}
        mensagem={mensagem}
        onVoltar={voltar}
      />
    );
  }

  const titulo = consulta.data as TituloV2DetalheOficial | undefined;
  if (!titulo) {
    return (
      <EstadoDetalhe titulo="Título não encontrado" mensagem={MSG_TITULO_NAO_ENCONTRADO} onVoltar={voltar} />
    );
  }

  const visivel = detalheVisivelParaUsuario(titulo, user?.id);
  if (!visivel.ok) {
    return (
      <EstadoDetalhe
        titulo={visivel.motivo === "acesso" ? "Acesso negado" : "Conta a pagar"}
        mensagem={visivel.motivo === "acesso" ? MSG_ACESSO_NEGADO : MSG_NAO_E_CONTA_A_PAGAR}
        onVoltar={voltar}
      />
    );
  }

  const resumo = resumoOficialContasAPagar(titulo);
  const origemLink = linkOrigemContasAPagar(titulo.origemTipo, titulo.origemId);
  const parcelas = [...titulo.parcelas].sort((a, b) => a.numero - b.numero);
  const situacao = rotuloSituacaoLinha(titulo);
  const textoPago = resumo.totalPago == null ? TEXTO_A_DEFINIR : formatarValorOficial(resumo.totalPago);
  const textoSaldo = tituloEstaCancelado(titulo)
    ? "Não pendente"
    : resumo.saldoAberto == null
      ? TEXTO_A_DEFINIR
      : formatarValorOficial(resumo.saldoAberto);
  const orientarContaV2 = deveOrientarCadastroContaV2({
    carregando: contasV2.isLoading,
    erro: Boolean(contasV2.error),
    contas: contasV2.data as ContaFinanceiraV2Oficial[] | undefined,
  });
  const acaoCondicao = acaoCondicaoPagamentoTitulo(titulo, user?.id);
  const contasAtivas = contasParaPagamentoDaFazenda(
    (contasV2.data ?? []) as ContaFinanceiraV2Oficial[],
    user?.id,
    titulo.fazendaOrigemId,
  );
  const ocupadoPagamento = bloqueioPagamento
    || enviandoPagamentoRef.current
    || pagarParcela.isPending
    || definirParcelas.isPending
    || formAberto
    || bloqueioEstorno
    || enviandoEstornoRef.current
    || estornarPagamento.isPending
    || estornoAberto;
  const persistidoTitulo = typeof user?.id === "number"
    ? lerPagamentoPendente({ userId: user.id, tituloId: titulo.id })
    : null;
  const pendenteTitulo = persistidoTitulo ?? (resultadoDesconhecido ? intencaoPagamento : null);
  const pendenciaRecuperada = pendenciaFoiRecuperada({
    persistido: persistidoTitulo,
    chaveIniciadaNestaSessao: chaveIniciadaNestaSessaoRef.current,
  });
  const situacaoPendencia = pendenteTitulo
    ? historicoSugerePagamentoDaPendencia({
      intencao: pendenteTitulo,
      eventos: historico.data?.eventos as EventoHistoricoPagamentoOficial[] | undefined,
      historicoCarregando: historico.isLoading,
      historicoComErro: Boolean(historico.error),
    })
    : null;
  const eventosHistorico = (historico.data?.eventos ?? []) as EventoHistoricoPagamentoOficial[];
  const persistidoEstorno = typeof user?.id === "number"
    ? lerEstornoPendenteDoTitulo({
      userId: user.id,
      tituloId: titulo.id,
      liquidacaoIds: eventosHistorico.map(item => item.liquidacaoId),
    })
    : null;
  const pendenteEstorno = persistidoEstorno ?? (resultadoDesconhecidoEstorno ? intencaoEstorno : null);
  const pendenciaEstornoRecuperada = pendenciaEstornoFoiRecuperada({
    persistido: persistidoEstorno,
    chaveIniciadaNestaSessao: chaveEstornoSessaoRef.current,
  });
  const situacaoPendenciaEstorno = pendenteEstorno
    ? historicoSugereEstornoDaPendencia({
      intencao: pendenteEstorno,
      eventos: eventosHistorico,
      historicoCarregando: historico.isLoading,
      historicoComErro: Boolean(historico.error),
    })
    : null;

  const abrirCondicao = () => {
    if (acaoCondicao.tipo === "nenhuma" || ocupadoPagamento || pagamentoAberto || pendenteTitulo || pendenteEstorno) return;
    setModoEdicao(acaoCondicao.tipo === "editar");
    setRascunho(rascunhoInicialDaCondicao(titulo));
    setErrosCondicao({});
    setFormAberto(true);
  };

  const abrirPagamento = (parcela: ParcelaV2Oficial) => {
    if (pendenteEstorno) {
      toast.error(pendenciaEstornoRecuperada ? MSG_ESTORNO_PENDENTE_RECUPERADA : MSG_PAGAMENTO_OCUPADO);
      return;
    }
    if (pendenteTitulo) {
      if (pendenteTitulo.parcelaId !== parcela.id) {
        toast.error(pendenciaRecuperada ? MSG_PAGAMENTO_PENDENTE_RECUPERADA : MSG_PAGAMENTO_OCUPADO);
        return;
      }
      setParcelaPagamento(parcela);
      setIntencaoPagamento(pendenteTitulo);
      setChavePagamento(pendenteTitulo.chave);
      setResultadoDesconhecido(true);
      setRascunhoPagamento(rascunhoDeIntencaoPagamento(pendenteTitulo));
      setErrosPagamento({
        geral: situacaoPendencia ? mensagemSituacaoPendencia(situacaoPendencia) : MSG_PAGAMENTO_RETRY_MESMA_CHAVE,
      });
      setPagamentoAberto(true);
      return;
    }
    const pode = podeRegistrarPagamentoParcela({
      titulo,
      parcela,
      contasAtivas,
      userId: user?.id,
      ocupado: ocupadoPagamento || pagamentoAberto,
    });
    if (!pode.ok) {
      if (pode.motivo === "ocupado" || pode.motivo === "pendente") toast.error(MSG_PAGAMENTO_OCUPADO);
      return;
    }
    setParcelaPagamento(parcela);
    setRascunhoPagamento(rascunhoInicialPagamento({
      parcela,
      dataLiquidacao: hojeISO,
      contaId: contasAtivas.length === 1 ? contasAtivas[0]!.id : null,
    }));
    const chaveNova = novaChaveIdempotenciaPagamento();
    chaveIniciadaNestaSessaoRef.current = chaveNova;
    setChavePagamento(chaveNova);
    setIntencaoPagamento(null);
    setResultadoDesconhecido(false);
    setErrosPagamento({});
    setPagamentoAberto(true);
  };

  const atualizarAposPagamento = async () => {
    await Promise.all([
      utils.financeiroV2.titulosGet.invalidate(),
      utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
      utils.financeiroV2.contasList.invalidate(),
      utils.financeiroV2.titulosList.invalidate(),
    ]);
  };

  const confirmarPagamento = async () => {
    if (!rascunhoPagamento || !parcelaPagamento) return;
    if (enviandoPagamentoRef.current || pagarParcela.isPending) return;
    const validado = validarPagamentoParcela({
      titulo,
      parcela: parcelaPagamento,
      contas: contasAtivas,
      userId: user?.id,
      rascunho: rascunhoPagamento,
      idempotencyKey: chavePagamento,
      ocupado: false,
      resultadoDesconhecido,
      intencao: intencaoPagamento,
    });
    if (!validado.ok) {
      setErrosPagamento(validado.erros);
      return;
    }
    setErrosPagamento({});
    if (enviandoPagamentoRef.current) return;
    enviandoPagamentoRef.current = true;
    setBloqueioPagamento(true);
    const intencao = montarIntencaoPagamento(titulo.id, validado.payload);
    setIntencaoPagamento(intencao);
    setChavePagamento(validado.payload.idempotencyKey);
    if (typeof user?.id === "number") {
      gravarPagamentoPendente({ userId: user.id, intencao });
    }
    try {
      await pagarParcela.mutateAsync(validado.payload);
      if (typeof user?.id === "number") apagarPagamentoPendente({ userId: user.id, tituloId: titulo.id });
      pendenciaChaveRestauradaRef.current = null;
      chaveIniciadaNestaSessaoRef.current = null;
      toast.success(MSG_PAGAMENTO_REGISTRADO);
      setPagamentoAberto(false);
      setParcelaPagamento(null);
      setRascunhoPagamento(null);
      setIntencaoPagamento(null);
      setResultadoDesconhecido(false);
      setChavePagamento("");
      await atualizarAposPagamento();
    } catch (erro) {
      const codigo = erro && typeof erro === "object" && "data" in erro
        ? (erro as { data?: { code?: string } }).data?.code
        : undefined;
      const mensagem = erro instanceof Error ? erro.message : undefined;
      await atualizarAposPagamento();
      if (!pagamentoRecusaDefinitiva(codigo)) {
        setResultadoDesconhecido(true);
        if (typeof user?.id === "number") gravarPagamentoPendente({ userId: user.id, intencao });
        setErrosPagamento({ geral: MSG_PAGAMENTO_RETRY_MESMA_CHAVE });
        toast.message(MSG_PAGAMENTO_RESULTADO_DESCONHECIDO);
      } else {
        if (typeof user?.id === "number") apagarPagamentoPendente({ userId: user.id, tituloId: titulo.id });
        pendenciaChaveRestauradaRef.current = null;
        setResultadoDesconhecido(false);
        setIntencaoPagamento(null);
        const chaveNova = novaChaveIdempotenciaPagamento();
        chaveIniciadaNestaSessaoRef.current = chaveNova;
        setChavePagamento(chaveNova);
        setErrosPagamento({ geral: mensagemErroPagamento(codigo, mensagem) });
        toast.error(mensagemErroPagamento(codigo, mensagem));
      }
    } finally {
      enviandoPagamentoRef.current = false;
      setBloqueioPagamento(false);
    }
  };

  const abrirEstorno = (oficial: EventoHistoricoPagamentoOficial) => {
    if (pendenteTitulo || pagamentoAberto) {
      toast.error(pendenciaRecuperada ? MSG_PAGAMENTO_PENDENTE_RECUPERADA : MSG_PAGAMENTO_OCUPADO);
      return;
    }
    if (pendenteEstorno) {
      if (pendenteEstorno.liquidacaoId !== oficial.liquidacaoId) {
        toast.error(pendenciaEstornoRecuperada ? MSG_ESTORNO_PENDENTE_RECUPERADA : MSG_PAGAMENTO_OCUPADO);
        return;
      }
      const evento = eventosHistorico.find(item => item.liquidacaoId === pendenteEstorno.liquidacaoId) ?? oficial;
      setEventoEstorno(evento);
      setIntencaoEstorno(pendenteEstorno);
      setChaveEstorno(pendenteEstorno.chave);
      setResultadoDesconhecidoEstorno(true);
      setDataEstorno(pendenteEstorno.payload.dataLiquidacao);
      setErrosEstorno({
        geral: situacaoPendenciaEstorno
          ? mensagemSituacaoPendenciaEstorno(situacaoPendenciaEstorno)
          : MSG_ESTORNO_RETRY_MESMA_CHAVE,
      });
      setEstornoAberto(true);
      return;
    }
    const pode = podeEstornarPagamento({
      titulo,
      evento: oficial,
      userId: user?.id,
      ocupado: ocupadoPagamento && !estornoAberto,
    });
    if (!pode.ok) {
      toast.error(mensagemBloqueioEstorno(pode.motivo));
      return;
    }
    const alcance = alcanceEstornoDaLiquidacao(oficial);
    setEventoEstorno(oficial);
    setDataEstorno(hojeISO);
    const chaveNova = novaChaveIdempotenciaEstorno();
    if (!chaveNova.startsWith(PREFIXO_CHAVE_ESTORNO)) return;
    chaveEstornoSessaoRef.current = chaveNova;
    setChaveEstorno(chaveNova);
    setIntencaoEstorno(null);
    setResultadoDesconhecidoEstorno(false);
    setErrosEstorno(alcance.ok ? {} : { geral: MSG_ESTORNO_ALCANCE_INCOMPLETO });
    setEstornoAberto(true);
  };

  const confirmarEstorno = async () => {
    if (!eventoEstorno) return;
    if (enviandoEstornoRef.current || estornarPagamento.isPending) return;
    const validado = validarEstornoPagamento({
      titulo,
      evento: eventoEstorno,
      contas: (contasV2.data ?? []) as ContaFinanceiraV2Oficial[],
      userId: user?.id,
      dataLiquidacao: dataEstorno,
      idempotencyKey: chaveEstorno,
      ocupado: false,
      resultadoDesconhecido: resultadoDesconhecidoEstorno,
      intencao: intencaoEstorno,
    });
    if (!validado.ok) {
      setErrosEstorno(validado.erros);
      return;
    }
    setErrosEstorno({});
    if (enviandoEstornoRef.current) return;
    enviandoEstornoRef.current = true;
    setBloqueioEstorno(true);
    const intencao = montarIntencaoEstorno(titulo.id, validado.payload, validado.snapshot);
    setIntencaoEstorno(intencao);
    setChaveEstorno(validado.payload.idempotencyKey);
    if (typeof user?.id === "number") gravarEstornoPendente({ userId: user.id, intencao });
    try {
      const resposta = await estornarPagamento.mutateAsync(validado.payload);
      const respostaId = resposta && typeof resposta === "object" && "id" in resposta
        ? Number((resposta as { id: unknown }).id)
        : null;
      if (Number.isInteger(respostaId) && !respostaEstornoConfirmaIntencao({
        liquidacaoOriginalId: validado.payload.liquidacaoId,
        respostaId,
      })) {
        setResultadoDesconhecidoEstorno(true);
        setErrosEstorno({ geral: MSG_ESTORNO_CHAVE_COLIDIU });
        toast.error(MSG_ESTORNO_CHAVE_COLIDIU);
        return;
      }
      if (typeof user?.id === "number") {
        apagarEstornoPendente({ userId: user.id, liquidacaoId: validado.payload.liquidacaoId });
      }
      pendenciaEstornoRestauradaRef.current = null;
      chaveEstornoSessaoRef.current = null;
      toast.success(MSG_ESTORNO_REGISTRADO);
      setEstornoAberto(false);
      setEventoEstorno(null);
      setIntencaoEstorno(null);
      setResultadoDesconhecidoEstorno(false);
      setChaveEstorno("");
      await atualizarAposPagamento();
    } catch (erro) {
      const codigo = erro && typeof erro === "object" && "data" in erro
        ? (erro as { data?: { code?: string } }).data?.code
        : undefined;
      const mensagem = erro instanceof Error ? erro.message : undefined;
      await atualizarAposPagamento();
      if (!estornoRecusaDefinitiva(codigo)) {
        setResultadoDesconhecidoEstorno(true);
        if (typeof user?.id === "number") gravarEstornoPendente({ userId: user.id, intencao });
        setErrosEstorno({ geral: MSG_ESTORNO_RETRY_MESMA_CHAVE });
        toast.message(MSG_ESTORNO_RESULTADO_DESCONHECIDO);
      } else {
        if (typeof user?.id === "number") {
          apagarEstornoPendente({ userId: user.id, liquidacaoId: validado.payload.liquidacaoId });
        }
        pendenciaEstornoRestauradaRef.current = null;
        setResultadoDesconhecidoEstorno(false);
        setIntencaoEstorno(null);
        const chaveNova = novaChaveIdempotenciaEstorno();
        chaveEstornoSessaoRef.current = chaveNova;
        setChaveEstorno(chaveNova);
        setErrosEstorno({ geral: mensagemErroEstorno(codigo, mensagem) });
        toast.error(mensagemErroEstorno(codigo, mensagem));
      }
    } finally {
      enviandoEstornoRef.current = false;
      setBloqueioEstorno(false);
    }
  };

  const confirmarCondicao = () => {
    if (!rascunho) return;
    const validado = validarCondicaoPagamento({ titulo, userId: user?.id, rascunho });
    if (!validado.ok) {
      setErrosCondicao(validado.erros);
      return;
    }
    setErrosCondicao({});
    definirParcelas.mutate(validado.payload);
  };

  const abaFicha = abaDaFichaPagar(search);
  const nomeFazenda = nomeFazendaDaLinha(titulo.fazendaOrigemId, fazendas);
  const condicao = parcelas.length === 0
    ? rotuloCondicaoPagamento(titulo)
    : rotuloParcelamentoReceita({
      quantidade: parcelas.length,
      dataCompetencia: titulo.dataCompetencia,
      vencimento: parcelas[0]?.vencimento,
    });
  const complemento = complementoQuery.data;
  const apropriacoesFicha = (titulo as TituloV2DetalheOficial & {
    apropriacoes?: Array<{ categoriaId?: number | null; centroCustoId?: number | null }>;
  }).apropriacoes ?? [];
  const categoriasFicha = (categoriasQuery.data ?? []) as CategoriaReceitaOpcao[];
  const centrosFicha = (centrosQuery.data ?? []) as CentroReceitaOpcao[];
  const idsCategoria = [...new Set(apropriacoesFicha.map(linha => linha.categoriaId).filter((id): id is number => typeof id === "number"))];
  const textoCategoria = idsCategoria.length === 0
    ? "—"
    : idsCategoria.length === 1
      ? (() => {
          const categoria = categoriasFicha.find(item => item.id === idsCategoria[0]);
          return categoria ? nomeCategoriaReceita(categoria, categoriasFicha) : "1 categoria";
        })()
      : `${idsCategoria.length} categorias`;
  const idsCentro = [...new Set(apropriacoesFicha.map(linha => linha.centroCustoId).filter((id): id is number => typeof id === "number"))];
  const textoCentro = idsCentro.length === 0
    ? "—"
    : idsCentro.length === 1
      ? centrosFicha.find(centro => centro.id === idsCentro[0])?.nome || "1 centro de custo"
      : `${idsCentro.length} centros de custo`;
  const pagamentosDaParcela = pagamentosVisiveisNaParcela(eventosHistorico);
  const qtdPagamentos = historico.isLoading ? "…" : String(pagamentosDaParcela.length);
  const irAba = (proxima: AbaFichaPagar) => {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    if (proxima === "dados") params.delete("aba");
    else params.set("aba", proxima);
    const qs = params.toString();
    setLocation(qs ? `${pathname}?${qs}` : pathname);
  };

  const fecharEstorno = () => {
    if (bloqueioEstorno || estornarPagamento.isPending) return;
    setEstornoAberto(false);
    if (!resultadoDesconhecidoEstorno) setEventoEstorno(null);
  };
  if (estornoAberto) {
    return (
      <AppLayout>
        <button
          type="button"
          onClick={fecharEstorno}
          className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        >
          <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
          <span className="text-[13px]">Voltar</span>
        </button>
        <DialogEstornoPagamento
          embutido
          aberto
          evento={eventoEstorno}
          dataLiquidacao={dataEstorno}
          erros={errosEstorno}
          travado={resultadoDesconhecidoEstorno}
          salvando={bloqueioEstorno || estornarPagamento.isPending}
          onFechar={fecharEstorno}
          onChangeData={nova => {
            if (resultadoDesconhecidoEstorno) return;
            setDataEstorno(nova);
          }}
          onConfirmar={() => void confirmarEstorno()}
        />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <BotaoVoltar onClick={voltar} />
      <div className="bg-white border border-gray-200 rounded shadow-sm mb-4">
        <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-gray-900" style={{ fontFamily: fonteFicha, fontSize: "24px", fontWeight: 600, color: "#172033" }}>
              {identificacaoTitulo(titulo)}
            </h1>
            <p className="mt-2 text-gray-600" style={{ fontFamily: fonteFicha, fontSize: "14px" }}>
              {titulo.contraparteNomeSnapshot || "Fornecedor não informado"}
              {nomeFazenda !== "—" ? (
                <>
                  <span className="mx-2 text-gray-300">·</span>
                  {nomeFazenda}
                </>
              ) : null}
              <span className="mx-2 text-gray-300">·</span>
              <span style={{ color: corSituacaoFicha(situacao) }}>{situacao}</span>
            </p>
          </div>
        </div>
        <div className="px-5 flex flex-wrap gap-2 border-t border-gray-100" role="tablist">
          <AbaFicha atual={abaFicha} id="dados" onClick={irAba}>Dados do lançamento</AbaFicha>
          <AbaFicha atual={abaFicha} id="parcelas" onClick={irAba}>{`Parcelas (${parcelas.length})`}</AbaFicha>
          <AbaFicha atual={abaFicha} id="pagamentos" onClick={irAba}>{`Pagamentos (${qtdPagamentos})`}</AbaFicha>
        </div>
      </div>

        {pendenciaRecuperada ? (
          <div className="px-4 py-3 border-b border-amber-100 bg-amber-50/70 text-[13px] text-amber-900">
            <p>{MSG_PAGAMENTO_PENDENTE_RECUPERADA}</p>
            {situacaoPendencia ? (
              <p className="mt-1 text-[12px]">{mensagemSituacaoPendencia(situacaoPendencia)}</p>
            ) : null}
          </div>
        ) : null}

        {pendenciaEstornoRecuperada ? (
          <div className="px-4 py-3 border-b border-amber-100 bg-amber-50/70 text-[13px] text-amber-900">
            <p>{MSG_ESTORNO_PENDENTE_RECUPERADA}</p>
            {situacaoPendenciaEstorno ? (
              <p className="mt-1 text-[12px]">{mensagemSituacaoPendenciaEstorno(situacaoPendenciaEstorno)}</p>
            ) : null}
          </div>
        ) : null}

        {orientarContaV2 ? (
          <div className="px-4 py-3 border-b border-amber-100 bg-amber-50/70 text-[13px] text-amber-900">
            <p>{MSG_SEM_CONTA_V2_ATIVA}</p>
            <button
              type="button"
              onClick={() => setLocation(FINANCEIRO_CONTAS_V2_PATH)}
              className="mt-1 text-[12px] font-semibold underline underline-offset-2"
              style={{ color: FD_PRIMARY }}
            >
              Cadastrar conta do caixa
            </button>
          </div>
        ) : null}

      {abaFicha === "dados" ? (
        <section className="space-y-5">
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
            <h2 className="mb-4 text-[#4ECDC4]" style={{ fontFamily: fonteFicha, fontSize: "16px", fontWeight: 600 }}>
              Informações do lançamento
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <CampoFicha rotulo="Fornecedor">{titulo.contraparteNomeSnapshot || "—"}</CampoFicha>
              <CampoFicha rotulo="Fazenda">{nomeFazenda}</CampoFicha>
              <CampoFicha rotulo="Data de emissão">{formatDateBR(titulo.dataCompetencia)}</CampoFicha>
              <CampoFicha rotulo="Descrição">{titulo.descricao.trim() || "—"}</CampoFicha>
              <CampoFicha rotulo="Categoria">{textoCategoria}</CampoFicha>
              <CampoFicha rotulo="Centro de custo">{textoCentro}</CampoFicha>
            </div>
            {origemLink ? (
              <div className="mt-4 grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <CampoFicha rotulo="Origem">{rotuloOrigemTitulo(titulo.origemTipo)}</CampoFicha>
                <CampoFicha rotulo="Referência">
                  <a
                    href={origemLink.href}
                    onClick={evento => {
                      evento.preventDefault();
                      setLocation(origemLink.href);
                    }}
                    className="font-semibold text-[#0E7490] hover:underline"
                  >
                    {origemLink.label}
                  </a>
                </CampoFicha>
              </div>
            ) : null}
          </div>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
            <h2 className="mb-4 text-[#4ECDC4]" style={{ fontFamily: fonteFicha, fontSize: "16px", fontWeight: 600 }}>
              Condição de pagamento
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <CampoFicha rotulo="Parcelamento">{condicao}</CampoFicha>
              <CampoFicha rotulo="Valor total">{formatarValorOficial(titulo.valorOriginal)}</CampoFicha>
              <CampoFicha rotulo="Situação">
                <span style={{ color: corSituacaoFicha(resumo.situacaoExibida) }}>{resumo.situacaoExibida}</span>
              </CampoFicha>
              <CampoFicha rotulo="Valor pago">{textoPago}</CampoFicha>
              <CampoFicha rotulo="Saldo a pagar">{textoSaldo}</CampoFicha>
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-5">
            <div>
              <h2 className="mb-2 text-[#4ECDC4]" style={{ fontFamily: fonteFicha, fontSize: "16px", fontWeight: 600 }}>
                Observações
              </h2>
              <p className="whitespace-pre-line text-[14px] text-gray-800">{titulo.observacoes?.trim() || "—"}</p>
            </div>
            <div>
              <h2 className="mb-3 text-[#4ECDC4]" style={{ fontFamily: fonteFicha, fontSize: "16px", fontWeight: 600 }}>
                Anexo
              </h2>
              {complemento && complemento.anexos.length > 0 ? (
                <ul className="space-y-2">
                  {complemento.anexos.map(anexo => (
                    <li key={anexo.id}>
                      <a
                        href={anexo.storagePath}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[14px] font-semibold hover:underline"
                        style={{ color: FD_PRIMARY }}
                      >
                        {anexo.nomeOriginal}{nomeTipoAnexoReceita(anexo.tipo) ? ` · ${nomeTipoAnexoReceita(anexo.tipo)}` : ""}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-gray-600">Nenhum anexo.</p>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {abaFicha === "parcelas" ? (
        <section className="bg-white border border-gray-200 rounded shadow-sm p-5">
          {parcelas.length === 0 ? (
            <p className="text-[13px] text-gray-600">{MSG_CONDICAO_PAGAMENTO_A_DEFINIR}</p>
          ) : (
            <>
              <div className="lg:hidden space-y-3">
                {parcelas.map(parcela => {
                  const situacaoParcela = rotuloSituacaoParcela(parcela, titulo, hojeISO);
                  return (
                    <MobileCard
                      key={parcela.id}
                      title={`Parcela ${parcela.numero}`}
                      subtitle={formatDateBR(parcela.vencimento)}
                      badge={
                        <span className="text-[12px] font-medium" style={{ color: corSituacaoFicha(situacaoParcela) }}>
                          {situacaoParcela}
                        </span>
                      }
                      fields={[
                        { label: "Valor da parcela", value: formatarValorOficial(parcela.valorOriginal), emphasis: true },
                        { label: "Valor pago", value: formatarValorOficial(parcela.principalLiquidado) },
                        { label: "Saldo a pagar", value: formatarValorOficial(parcela.saldoPrincipal), emphasis: true },
                      ]}
                    />
                  );
                })}
              </div>
              <div className="hidden lg:block">
                <TableHorizontalScroll fitWidth>
                  <table className="w-full min-w-[820px] border-collapse">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        {[
                          { rotulo: "Parcela", align: "text-center" },
                          { rotulo: "Vencimento", align: "text-center" },
                          { rotulo: "Valor da parcela", align: "text-center" },
                          { rotulo: "Valor pago", align: "text-center" },
                          { rotulo: "Saldo a pagar", align: "text-center" },
                          { rotulo: "Situação", align: "text-center" },
                        ].map(col => (
                          <th
                            key={col.rotulo}
                            className={cn("px-3 py-2 text-gray-500 uppercase whitespace-nowrap", col.align)}
                            style={{ fontFamily: fonteFicha, fontSize: "12px", fontWeight: 500 }}
                          >
                            {col.rotulo}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {parcelas.map(parcela => {
                        const situacaoParcela = rotuloSituacaoParcela(parcela, titulo, hojeISO);
                        const infoParcela = { fontFamily: fonteFicha, fontSize: "14px", fontWeight: 400 };
                        return (
                          <tr key={parcela.id} className="border-t border-gray-50 hover:bg-gray-50/50">
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={infoParcela}>{parcela.numero}</td>
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={infoParcela}>{formatDateBR(parcela.vencimento)}</td>
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={infoParcela}>{formatarValorOficial(parcela.valorOriginal)}</td>
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={infoParcela}>{formatarValorOficial(parcela.principalLiquidado)}</td>
                            <td className="px-3 py-2 text-center tabular-nums text-gray-700" style={infoParcela}>{formatarValorOficial(parcela.saldoPrincipal)}</td>
                            <td className="px-3 py-2 text-center" style={infoParcela}>
                              <span style={{ color: corSituacaoFicha(situacaoParcela) }}>{situacaoParcela}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableHorizontalScroll>
              </div>
            </>
          )}
        </section>
      ) : null}

      {abaFicha === "pagamentos" ? (
        <section className="bg-white border border-gray-200 rounded shadow-sm p-5">
          <SecaoHistoricoPagamentos
            semTitulo
            mostrarParcela={parcelas.length > 1}
            carregando={historico.isLoading}
            erro={historico.error ? {
              codigo: historico.error.data?.code,
              mensagem: historico.error.message,
            } : null}
            eventos={pagamentosDaParcela}
            onEstornar={abrirEstorno}
            mostrarEstorno={oficial => podeEstornarPagamento({
              titulo,
              evento: oficial,
              userId: user?.id,
              ocupado: ocupadoPagamento && !estornoAberto,
              pendenteOutraLiquidacao: Boolean(pendenteEstorno && pendenteEstorno.liquidacaoId !== oficial.liquidacaoId),
            }).ok || (pendenteEstorno?.liquidacaoId === oficial.liquidacaoId)}
          />
        </section>
      ) : null}

      <DialogCondicaoPagamento
        aberto={formAberto}
        modoEdicao={modoEdicao}
        titulo={titulo}
        rascunho={rascunho}
        erros={errosCondicao}
        salvando={definirParcelas.isPending}
        onFechar={() => {
          if (!definirParcelas.isPending) setFormAberto(false);
        }}
        onChange={setRascunho}
        onConfirmar={confirmarCondicao}
      />

      <DialogPagamentoParcela
        aberto={pagamentoAberto}
        titulo={titulo}
        parcela={parcelaPagamento}
        rascunho={rascunhoPagamento}
        contasAtivas={contasAtivas}
        erros={errosPagamento}
        travado={resultadoDesconhecido}
        salvando={bloqueioPagamento || pagarParcela.isPending}
        onFechar={() => {
          if (bloqueioPagamento || pagarParcela.isPending) return;
          setPagamentoAberto(false);
          if (!resultadoDesconhecido) {
            setParcelaPagamento(null);
            setRascunhoPagamento(null);
          }
        }}
        onChange={novo => {
          if (resultadoDesconhecido) return;
          setRascunhoPagamento(novo);
        }}
        onConfirmar={() => void confirmarPagamento()}
      />

    </AppLayout>
  );
}

function valorDigitadoPagamentoVisivel(valor: string): string {
  const normalizado = valor.trim().replace(/\./g, "").replace(",", ".");
  const numero = Number(normalizado);
  if (!valor.trim() || !Number.isFinite(numero)) return "—";
  return formatarValorOficial(numero);
}

export function DialogPagamentoParcela({
  aberto,
  titulo,
  parcela,
  rascunho,
  contasAtivas,
  erros,
  travado,
  salvando,
  onFechar,
  onChange,
  onConfirmar,
  embutido = false,
}: {
  aberto: boolean;
  titulo: TituloV2DetalheOficial;
  parcela: ParcelaV2Oficial | null;
  rascunho: RascunhoPagamentoParcela | null;
  contasAtivas: ContaFinanceiraV2Oficial[];
  erros: ErrosPagamentoParcela;
  travado: boolean;
  salvando: boolean;
  onFechar: () => void;
  onChange: (rascunho: RascunhoPagamentoParcela) => void;
  onConfirmar: () => void;
  /** A página de informar pagamento mostra o formulário direto, sem a janela por cima da ficha. */
  embutido?: boolean;
}) {
  const somenteLeitura = travado || salvando;
  const formaId = rascunho?.formaPagamento ?? "";
  const totalParcelas = Math.max(titulo.parcelas.length, 1);
  const valorParcela = parcela ? formatarValorOficial(parcela.valorOriginal) : "—";
  const totalPago = rascunho ? valorDigitadoPagamentoVisivel(rascunho.valor) : "—";
  const letraTitulo = { fontFamily: fonteFicha, fontSize: "20px", fontWeight: 600 } as const;
  const letraSecao = { fontFamily: fonteFicha, fontSize: "16px", fontWeight: 600 } as const;
  const letraCampo = { fontFamily: fonteFicha, fontSize: "13px" } as const;
  const letraMiudo = { fontFamily: fonteFicha, fontSize: "12px" } as const;
  const letraValor = { fontFamily: fonteFicha, fontSize: "22px", fontWeight: 600 } as const;
  const cabecalho = (
    <div className="px-5 py-4 border-b border-gray-100">
      {embutido ? (
        <h1 className="text-gray-900" style={letraTitulo}>{ROTULO_REGISTRAR_PAGAMENTO}</h1>
      ) : (
        <DialogTitle className="text-gray-900" style={letraTitulo}>{ROTULO_REGISTRAR_PAGAMENTO}</DialogTitle>
      )}
      {embutido ? null : (
        <DialogDescription className="sr-only">
          Informe a data, a forma, a conta e o valor deste pagamento.
        </DialogDescription>
      )}
    </div>
  );
  const formulario = parcela && rascunho ? (
    <form
      className="px-5 py-4 space-y-4"
      onSubmit={evento => {
        evento.preventDefault();
        onConfirmar();
      }}
    >
      <section className="rounded border border-gray-200 px-4 py-4">
        <h2 className="mb-4 text-[#4ECDC4]" style={letraSecao}>Informações do lançamento</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Info label="Fornecedor" value={titulo.contraparteNomeSnapshot || "—"} />
          <Info label="Vencimento" value={formatDateBR(parcela.vencimento)} />
          <Info label="Parcela" value={`${parcela.numero}/${totalParcelas}`} />
          <Info label="Descrição" value={titulo.descricao.trim() || "—"} />
        </div>
        <div className="mt-4 text-right">
          <div className="text-gray-500" style={letraMiudo}>Valor da parcela</div>
          <div className="text-gray-900 tabular-nums" style={letraValor}>{valorParcela}</div>
        </div>
      </section>
      <section className="rounded border border-gray-200 px-4 py-4 space-y-4">
        <h2 className="text-[#4ECDC4]" style={letraSecao}>Informações do pagamento</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block min-w-0">
            <span className="block text-gray-600 mb-1" style={letraCampo}>Valor da parcela</span>
            <div className="flex h-10 items-center rounded border border-gray-200 bg-gray-50 px-3 text-[14px] text-gray-700 tabular-nums">{valorParcela}</div>
          </label>
          <label className="block min-w-0">
            <span className="block text-gray-600 mb-1" style={letraCampo}>Data do pagamento</span>
            <FormInput
              variant="light"
              required
              type="date"
              readOnly={somenteLeitura}
              value={rascunho.dataLiquidacao}
              invalid={Boolean(erros.dataLiquidacao)}
              onChange={dataLiquidacao => onChange({ ...rascunho, dataLiquidacao })}
            />
            {erros.dataLiquidacao ? <span className="block text-[11px] text-red-600 mt-1">{erros.dataLiquidacao}</span> : null}
          </label>
          <label className="block min-w-0">
            <span className="block text-gray-600 mb-1" style={letraCampo}>Forma de pagamento</span>
            <FormSelect
              variant="light"
              modal={false}
              disabled={somenteLeitura}
              value={formaId || "nenhuma"}
              placeholder="Selecione"
              onChange={proxima => onChange({ ...rascunho, formaPagamento: proxima === "nenhuma" ? "" : proxima })}
            >
              <SelectItem value="nenhuma">Selecione</SelectItem>
              {FORMAS_RECEITA.map(item => (
                <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>
              ))}
            </FormSelect>
          </label>
          <label className="block min-w-0">
            <span className="block text-gray-600 mb-1" style={letraCampo}>Conta</span>
            <FormSelect
              variant="light"
              required
              modal={false}
              disabled={somenteLeitura}
              value={rascunho.contaId}
              invalid={Boolean(erros.contaId)}
              placeholder="Selecione a conta"
              onChange={contaId => onChange({ ...rascunho, contaId })}
            >
              {contasAtivas.map(conta => (
                <SelectItem key={conta.id} value={String(conta.id)}>{conta.nome}</SelectItem>
              ))}
            </FormSelect>
            {erros.contaId ? <span className="block text-[11px] text-red-600 mt-1">{erros.contaId}</span> : null}
          </label>
          <label className="block min-w-0">
            <span className="block text-gray-600 mb-1" style={letraCampo}>Valor pago</span>
            <CampoValor
              required
              readOnly={somenteLeitura}
              value={rascunho.valor}
              invalid={Boolean(erros.valor)}
              onChange={valor => onChange({ ...rascunho, valor })}
            />
            {erros.valor ? <span className="block text-[11px] text-red-600 mt-1">{erros.valor}</span> : null}
          </label>
        </div>
        <div className="text-right">
          <div className="text-gray-500" style={letraMiudo}>Total pago</div>
          <div className="text-gray-900 tabular-nums" style={letraValor}>{totalPago}</div>
        </div>
      </section>
      {erros.geral ? <p className="text-[12px] text-red-600">{erros.geral}</p> : null}
      {travado ? <p className="text-[12px] text-amber-800">{MSG_PAGAMENTO_RESULTADO_DESCONHECIDO}</p> : null}
      <div className="pt-4 flex justify-end gap-3">
        <button
          type="button"
          className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 disabled:opacity-50"
          style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          onClick={onFechar}
          disabled={salvando}
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={salvando}
          className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
        >
          {salvando ? "Registrando..." : travado ? "Tentar de novo" : ROTULO_CONFIRMAR_PAGAMENTO}
        </button>
      </div>
    </form>
  ) : null;
  if (embutido) {
    return (
      <div className="bg-white border border-gray-200 rounded shadow-sm">
        {cabecalho}
        {formulario}
      </div>
    );
  }
  return (
    <Dialog open={aberto} onOpenChange={abertoAgora => { if (!abertoAgora) onFechar(); }}>
      <DialogContent className="max-w-5xl bg-white p-0 gap-0 max-h-[92vh] overflow-y-auto">
        {cabecalho}
        {formulario}
      </DialogContent>
    </Dialog>
  );
}

function DialogEstornoPagamento({
  aberto,
  evento,
  dataLiquidacao,
  erros,
  travado,
  salvando,
  onFechar,
  onChangeData,
  onConfirmar,
  embutido = false,
}: {
  aberto: boolean;
  evento: EventoHistoricoPagamentoOficial | null;
  dataLiquidacao: string;
  erros: ErrosEstornoPagamento;
  travado: boolean;
  salvando: boolean;
  onFechar: () => void;
  onChangeData: (data: string) => void;
  onConfirmar: () => void;
  /** A página de estorno mostra o formulário direto, sem a janela por cima da ficha. */
  embutido?: boolean;
}) {
  const somenteLeitura = travado || salvando;
  const alcance = evento ? alcanceEstornoDaLiquidacao(evento) : null;
  const bloqueadoAlcance = alcance != null && !alcance.ok;
  const variosTitulos = alcance?.ok === true && alcance.abrangencia === "varios_titulos";
  const botao = "px-6 py-2 rounded-full uppercase tracking-wide disabled:opacity-50";
  const letraBotao = { fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 } as const;
  const conteudo = (
    <>
        <div className="px-5 py-4 border-b border-gray-100">
          {embutido ? (
            <h1 className="text-[20px] font-semibold text-gray-900">{ROTULO_ESTORNAR_PAGAMENTO}</h1>
          ) : (
            <DialogTitle className="text-[20px] font-semibold text-gray-900">{ROTULO_ESTORNAR_PAGAMENTO}</DialogTitle>
          )}
          {travado && embutido ? (
            <p className="text-[13px] text-gray-500 mt-1">{MSG_ESTORNO_RETRY_MESMA_CHAVE}</p>
          ) : null}
          {!embutido ? (
            <DialogDescription className={travado ? "text-[13px] text-gray-500 mt-1" : "sr-only"}>
              {travado ? MSG_ESTORNO_RETRY_MESMA_CHAVE : "Informe a data do estorno deste pagamento."}
            </DialogDescription>
          ) : null}
        </div>
        {evento ? (
          <form
            className="px-5 py-4 space-y-4"
            onSubmit={eventoForm => {
              eventoForm.preventDefault();
              if (!bloqueadoAlcance) onConfirmar();
            }}
          >
            <section className="rounded border border-gray-200 px-4 py-4">
              <h2 className="mb-4 text-[16px] font-semibold text-[#4ECDC4]">Pagamento original</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <CampoResumo label="Data do pagamento" value={formatDateBR(evento.dataLiquidacao)} />
                <CampoResumo label="Conta" value={evento.contaNome.trim() || "—"} />
                <CampoResumo label="Parcelas" value={rotuloParcelasHistorico(evento.alocacoesDesteTitulo)} />
                <CampoResumo label="Valor neste título" value={formatarValorOficial(evento.valorAlocadoNesteTitulo)} />
              </div>
              <div className="mt-4 text-right">
                <div className="text-[12px] text-gray-500">Valor total pago</div>
                <div className="text-[22px] font-semibold text-gray-900 tabular-nums">{formatarValorOficial(evento.valorMovimentado)}</div>
              </div>
            </section>
            {alcance?.ok === true ? (
              <div className="text-[13px] text-gray-700 space-y-1">
                {linhasTitulosAlcanceEstorno(alcance.titulos).map(titulo => (
                  <p key={titulo.tituloId}>
                    {titulo.rotulo}
                    {": "}
                    {formatarValorOficial(titulo.valorAlocado)}
                  </p>
                ))}
              </div>
            ) : null}
            {variosTitulos ? (
              <p className="text-[13px] text-amber-900 bg-amber-50 border border-amber-100 rounded px-3 py-2">
                {MSG_ESTORNO_VARIOS_TITULOS}
              </p>
            ) : null}
            {bloqueadoAlcance ? (
              <p className="text-[13px] text-red-700">{MSG_ESTORNO_ALCANCE_INCOMPLETO}</p>
            ) : null}
            <label className="block min-w-0 max-w-xs">
              <span className="block text-[13px] text-gray-600 mb-1">Data do estorno</span>
              <FormInput
                variant="light"
                required
                type="date"
                readOnly={somenteLeitura || bloqueadoAlcance}
                value={dataLiquidacao}
                invalid={Boolean(erros.dataLiquidacao)}
                onChange={onChangeData}
              />
              {erros.dataLiquidacao ? <span className="block text-[11px] text-red-600 mt-1">{erros.dataLiquidacao}</span> : null}
            </label>
            {erros.geral ? <p className="text-[12px] text-red-600">{erros.geral}</p> : null}
            {travado ? <p className="text-[12px] text-amber-800">{MSG_ESTORNO_RESULTADO_DESCONHECIDO}</p> : null}
            <div className="pt-4 flex justify-end gap-3">
              <button
                type="button"
                className={`${botao} bg-white border border-gray-300 text-gray-800 hover:bg-gray-50`}
                style={letraBotao}
                onClick={onFechar}
                disabled={salvando}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando || bloqueadoAlcance}
                className={`${botao} text-white bg-red-700 hover:bg-red-800`}
                style={letraBotao}
              >
                {salvando ? "Estornando..." : travado ? "Tentar de novo" : "Estornar"}
              </button>
            </div>
          </form>
        ) : null}
    </>
  );
  if (embutido) {
    return (
      <div className="bg-white border border-gray-200 rounded shadow-sm">
        {conteudo}
      </div>
    );
  }
  return (
    <Dialog open={aberto} onOpenChange={abertoAgora => { if (!abertoAgora) onFechar(); }}>
      <DialogContent className="max-w-3xl bg-white p-0 gap-0 max-h-[92vh] overflow-y-auto">
        {conteudo}
      </DialogContent>
    </Dialog>
  );
}

function DialogCondicaoPagamento({
  aberto,
  modoEdicao,
  titulo,
  rascunho,
  erros,
  salvando,
  onFechar,
  onChange,
  onConfirmar,
}: {
  aberto: boolean;
  modoEdicao: boolean;
  titulo: TituloV2DetalheOficial;
  rascunho: RascunhoCondicaoPagamento | null;
  erros: ErrosCondicaoPagamento;
  salvando: boolean;
  onFechar: () => void;
  onChange: (rascunho: RascunhoCondicaoPagamento) => void;
  onConfirmar: () => void;
}) {
  const soma = rascunho ? somaParcelasRascunho(rascunho.linhas) : { ok: false, valores: [], somaCentavos: NaN };
  const originalCentavos = toCentavos(titulo.valorOriginal);
  const somaBate = soma.ok && soma.somaCentavos === originalCentavos;

  return (
    <Dialog open={aberto} onOpenChange={abertoAgora => { if (!abertoAgora) onFechar(); }}>
      <DialogContent className="max-w-lg bg-white p-0 gap-0 max-h-[90vh] overflow-y-auto">
        <div className="px-4 py-3 border-b border-gray-100">
          <DialogTitle className="text-[16px] font-semibold text-gray-900">
            {modoEdicao ? ROTULO_EDITAR_CONDICAO : ROTULO_DEFINIR_CONDICAO}
          </DialogTitle>
          <DialogDescription className="text-[12px] text-gray-500 mt-1">
            {modoEdicao
              ? "As parcelas atuais serão substituídas. Só é possível alterar se ainda não houver pagamento."
              : "Informe o vencimento. O valor vem do título. Isso não registra pagamento."}
          </DialogDescription>
        </div>
        {rascunho ? (
          <form
            className="px-4 py-4 space-y-4"
            onSubmit={evento => {
              evento.preventDefault();
              onConfirmar();
            }}
          >
            <div className="flex flex-wrap gap-2">
              {(["unico", "parcelado"] as const).map(modalidade => {
                const ativa = rascunho.modalidade === modalidade;
                return (
                  <button
                    key={modalidade}
                    type="button"
                    className={cn(
                      "h-9 px-3 rounded-lg text-[12px] font-semibold border",
                      ativa ? "text-white border-transparent" : "text-gray-700 border-gray-200 bg-white",
                    )}
                    style={ativa ? { backgroundColor: FD_PRIMARY } : undefined}
                    onClick={() => onChange(aplicarModalidadeCondicao(rascunho, modalidade, titulo.valorOriginal))}
                  >
                    {modalidade === "unico" ? "Pagamento único" : "Parcelado"}
                  </button>
                );
              })}
            </div>

            <p className="text-[13px] text-gray-800">
              Valor do título: <strong className="tabular-nums">{formatarValorOficial(titulo.valorOriginal)}</strong>
            </p>

            {rascunho.modalidade === "unico" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className="block text-[10px] uppercase tracking-wide text-gray-500 mb-1">Valor</span>
                  <p className="text-[13px] font-medium tabular-nums text-gray-900 py-2">
                    {formatarValorOficial(titulo.valorOriginal)}
                  </p>
                </label>
                <label className="block min-w-0">
                  <span className="block text-[10px] uppercase tracking-wide text-gray-500 mb-1">Vencimento</span>
                  <FormInput
                    variant="light"
                    required
                    type="date"
                    value={rascunho.linhas[0]?.vencimento ?? ""}
                    invalid={Boolean(erros.linhas?.[1]?.vencimento)}
                    onChange={vencimento => onChange({
                      ...rascunho,
                      linhas: [{ numero: 1, valor: rascunho.linhas[0]?.valor ?? "", vencimento }],
                    })}
                  />
                  {erros.linhas?.[1]?.vencimento ? (
                    <span className="block text-[11px] text-red-600 mt-1">{erros.linhas[1].vencimento}</span>
                  ) : null}
                </label>
              </div>
            ) : (
              <>
                <label className="block max-w-[160px]">
                  <span className="block text-[10px] uppercase tracking-wide text-gray-500 mb-1">Quantidade de parcelas</span>
                  <FormInput
                    variant="light"
                    required
                    inputMode="numeric"
                    value={String(rascunho.quantidade)}
                    invalid={Boolean(erros.quantidade)}
                    onChange={valor => {
                      const quantidade = Number.parseInt(valor.replace(/\D/g, ""), 10);
                      if (!Number.isFinite(quantidade)) return;
                      if (quantidade <= 1) {
                        onChange(aplicarModalidadeCondicao(rascunho, "unico", titulo.valorOriginal));
                        return;
                      }
                      onChange(aplicarQuantidadeParcelas(rascunho, quantidade, titulo.valorOriginal));
                    }}
                  />
                  {erros.quantidade ? <span className="block text-[11px] text-red-600 mt-1">{erros.quantidade}</span> : null}
                </label>
                <div className="space-y-3">
                  {rascunho.linhas.map(linha => (
                    <div key={linha.numero} className="grid grid-cols-1 sm:grid-cols-[56px_1fr_1fr] gap-3 items-end">
                      <p className="text-[13px] font-medium text-gray-800 pb-2">#{linha.numero}</p>
                      <label className="block min-w-0">
                        <span className="block text-[10px] uppercase tracking-wide text-gray-500 mb-1">Valor</span>
                        <FormInput
                          variant="light"
                          required
                          inputMode="decimal"
                          value={linha.valor}
                          invalid={Boolean(erros.linhas?.[linha.numero]?.valor)}
                          onChange={valor => onChange({
                            ...rascunho,
                            linhas: rascunho.linhas.map(atual => atual.numero === linha.numero ? { ...atual, valor } : atual),
                          })}
                        />
                        {erros.linhas?.[linha.numero]?.valor ? (
                          <span className="block text-[11px] text-red-600 mt-1">{erros.linhas[linha.numero]?.valor}</span>
                        ) : null}
                      </label>
                      <label className="block min-w-0">
                        <span className="block text-[10px] uppercase tracking-wide text-gray-500 mb-1">Vencimento</span>
                        <FormInput
                          variant="light"
                          required
                          type="date"
                          value={linha.vencimento}
                          invalid={Boolean(erros.linhas?.[linha.numero]?.vencimento)}
                          onChange={vencimento => onChange({
                            ...rascunho,
                            linhas: rascunho.linhas.map(atual => atual.numero === linha.numero ? { ...atual, vencimento } : atual),
                          })}
                        />
                        {erros.linhas?.[linha.numero]?.vencimento ? (
                          <span className="block text-[11px] text-red-600 mt-1">{erros.linhas[linha.numero]?.vencimento}</span>
                        ) : null}
                      </label>
                    </div>
                  ))}
                </div>
                <p className={cn("text-[12px]", somaBate ? "text-gray-600" : "text-red-600")}>
                  Soma das parcelas: {soma.ok ? formatarValorOficial(fromCentavos(soma.somaCentavos)) : "—"}
                  {" · "}
                  {somaBate ? "igual ao título" : MSG_FIN_PARCELAS_SOMA}
                </p>
              </>
            )}

            {erros.geral ? <p className="text-[12px] text-red-600">{erros.geral}</p> : null}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="h-9 px-3 rounded-lg border border-gray-200 text-[12px] font-medium text-gray-700"
                onClick={onFechar}
                disabled={salvando}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando}
                className="h-9 px-3 rounded-lg text-[12px] font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: FD_PRIMARY }}
              >
                {salvando ? "Salvando..." : "Confirmar"}
              </button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function numerosParcelasPagamento(alocacoes: Array<{ parcelaNumero: number }>): string {
  const numeros = [...new Set(alocacoes.map(alocacao => alocacao.parcelaNumero))].sort((a, b) => a - b);
  return numeros.length === 0 ? "—" : numeros.join(", ");
}

function SecaoHistoricoPagamentos({
  semTitulo = false,
  mostrarParcela,
  carregando,
  erro,
  eventos,
  onEstornar,
  mostrarEstorno,
}: {
  semTitulo?: boolean;
  mostrarParcela: boolean;
  carregando: boolean;
  erro: { codigo?: string; mensagem?: string } | null;
  eventos: EventoHistoricoPagamentoOficial[] | undefined;
  onEstornar: (evento: EventoHistoricoPagamentoOficial) => void;
  mostrarEstorno: (evento: EventoHistoricoPagamentoOficial) => boolean;
}) {
  const oficiais = Array.isArray(eventos) ? eventos : [];
  const linhas = montarEventosHistoricoPagamentos(oficiais);
  const eventoOficial = (id: number) => oficiais.find(item => item.liquidacaoId === id);
  const vazio = deveMostrarHistoricoVazio({
    carregando,
    erro: erro != null,
    eventos,
  });
  const temAcaoEstorno = oficiais.some(oficial => mostrarEstorno(oficial));
  const mensagemErro = erro
    ? mensagemErroHistoricoPagamentos(erro.codigo, erro.mensagem)
    : MSG_HISTORICO_PAGAMENTOS_ERRO;
  const infoPagamento = { fontFamily: fonteFicha, fontSize: "14px", fontWeight: 400 } as const;
  const colunas = [
    ...(mostrarParcela ? ["Parcela"] : []),
    "Data",
    "Conta",
    "Valor",
    "Situação",
    ...(temAcaoEstorno ? ["Estornar"] : []),
  ];

  return (
    <div>
      {semTitulo ? null : <h2 className="text-[13px] font-semibold text-[#4ECDC4] mb-3">Pagamentos</h2>}
      {carregando ? (
        <p className="text-[13px] text-gray-400">{MSG_HISTORICO_PAGAMENTOS_CARREGANDO}</p>
      ) : erro ? (
        <p className="text-[13px] text-gray-600">{mensagemErro}</p>
      ) : vazio ? (
        <p className="text-[13px] text-gray-600">{MSG_NENHUM_PAGAMENTO_REGISTRADO}</p>
      ) : (
        <>
          <div className="lg:hidden space-y-3">
            {linhas.map(evento => {
              const oficial = eventoOficial(evento.liquidacaoId);
              return (
              <MobileCard
                key={evento.liquidacaoId}
                title={(
                  <span className={evento.efetivo ? undefined : "text-gray-400"}>
                    {formatDateBR(evento.dataLiquidacao)}
                  </span>
                )}
                subtitle={evento.contaNome}
                fields={[
                  ...(mostrarParcela ? [{ label: "Parcela", value: numerosParcelasPagamento(evento.alocacoes) }] : []),
                  { label: "Valor", value: formatarValorOficial(evento.valorNesteTitulo), emphasis: evento.efetivo },
                  {
                    label: "Situação",
                    value: (
                      <span style={{ color: corSituacaoFicha(evento.situacao) }}>{evento.situacao}</span>
                    ),
                  },
                ]}
                actions={oficial && mostrarEstorno(oficial) ? [{
                  icon: "undo",
                  label: ROTULO_ESTORNAR_PAGAMENTO,
                  variant: "danger",
                  onClick: () => onEstornar(oficial),
                }] : []}
              />
              );
            })}
          </div>
          <div className="hidden lg:block">
            <TableHorizontalScroll fitWidth>
              <table className="w-full border-collapse">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    {colunas.map(coluna => (
                      <th
                        key={coluna}
                        className="px-3 py-2 text-center text-gray-500 uppercase whitespace-nowrap"
                        style={{ fontFamily: fonteFicha, fontSize: "12px", fontWeight: 500 }}
                      >
                        {coluna}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map(evento => {
                    const oficial = eventoOficial(evento.liquidacaoId);
                    const corLinha = evento.efetivo ? "text-gray-700" : "text-gray-400";
                    return (
                    <tr key={evento.liquidacaoId} className="border-t border-gray-50 hover:bg-gray-50/50">
                      {mostrarParcela ? (
                        <td className={cn("px-3 py-2 text-center tabular-nums", corLinha)} style={infoPagamento}>{numerosParcelasPagamento(evento.alocacoes)}</td>
                      ) : null}
                      <td className={cn("px-3 py-2 text-center tabular-nums", corLinha)} style={infoPagamento}>{formatDateBR(evento.dataLiquidacao)}</td>
                      <td className={cn("px-3 py-2 text-center", corLinha)} style={infoPagamento}>{evento.contaNome}</td>
                      <td className={cn("px-3 py-2 text-center tabular-nums", corLinha)} style={infoPagamento}>{formatarValorOficial(evento.valorNesteTitulo)}</td>
                      <td className="px-3 py-2 text-center" style={infoPagamento}>
                        <span style={{ color: corSituacaoFicha(evento.situacao) }}>{evento.situacao}</span>
                      </td>
                      {temAcaoEstorno ? (
                        <td className="px-3 py-2 text-center">
                          {oficial && mostrarEstorno(oficial) ? (
                            <button
                              type="button"
                              className="text-[14px] font-semibold text-red-700 hover:underline"
                              style={{ fontFamily: fonteFicha }}
                              onClick={() => onEstornar(oficial)}
                            >
                              {ROTULO_ESTORNAR_PAGAMENTO}
                            </button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableHorizontalScroll>
          </div>
        </>
      )}
    </div>
  );
}

function BotaoVoltar({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
      aria-label="Voltar para Contas a Pagar"
    >
      <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
      <span className="text-[13px]" style={{ fontFamily: fonteFicha }}>Voltar</span>
    </button>
  );
}

function EstadoDetalhe({
  titulo,
  mensagem,
  onVoltar,
}: {
  titulo: string;
  mensagem: string;
  onVoltar: () => void;
}) {
  return (
    <AppLayout>
      <BotaoVoltar onClick={onVoltar} />
      <div className="bg-white rounded border border-gray-200 shadow-sm max-w-xl px-4 py-12 text-center">
        <p className="text-[16px] font-semibold text-gray-800">{titulo}</p>
        <p className="text-[13px] text-gray-500 mt-2">{mensagem}</p>
      </div>
    </AppLayout>
  );
}
