import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormSelect, formControlFlatCls } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { formatDateInputLocal } from "@/lib/date-utils";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { MSG_FIN_VALOR_POSITIVO } from "@shared/financeiroNucleo";
import {
  FORMAS_RECEITA,
  MAX_ANEXOS_RECEITA,
  MSG_RECEITA_COMPLEMENTO_NAO_ENTROU,
  TIPOS_ANEXO_RECEITA,
  nomeTipoAnexoReceita,
} from "@shared/receitaComplemento";
import {
  contasAReceberFichaPath,
  contasAReceberLancamentoPath,
  contasAReceberVoltarPath,
  idTituloContasAReceber,
  type TituloV2DetalheOficial,
} from "@/lib/contasAReceberListagem";
import {
  FINANCEIRO_CONTAS_A_PAGAR_PATH,
  contasAPagarFichaPath,
  contasAPagarLancamentoPath,
  contasAPagarVoltarPath,
} from "@/lib/contasAPagarListagem";
import {
  MSG_NAO_E_CONTA_A_RECEBER,
  MSG_TITULO_NAO_ENCONTRADO,
  rotuloSituacaoParcelaReceber,
} from "@/lib/contasAReceberDetalhe";
import {
  MSG_PARCELA_ATUALIZADA,
  MSG_PARCELA_FORA_DO_TITULO,
  ROTULO_EDITAR_PARCELA,
  mensagemErroDefinirParcelasReceber,
  parcelaTemRecebimento,
  totalQueAcompanhaParcela,
  valoresIniciaisDaParcela,
} from "@/lib/contasAReceberCondicao";
import { parseValorParcela } from "@/lib/contasAPagarCondicao";
import {
  nomeCategoriaReceita,
  rotuloParcelamentoReceita,
  type CategoriaReceitaOpcao,
  type CentroReceitaOpcao,
} from "@/lib/contasAReceberReceita";
import { Campo, CampoBusca, CampoValor } from "./ContasAReceberNovaPage";
import { DialogRecebimentoParcela } from "./ContasAReceberDetalhePage";
import type { ContaFinanceiraV2Oficial } from "@/lib/contasFinanceirasV2";
import { DialogPagamentoParcela } from "./ContasAPagarDetalhePage";
import {
  MSG_PAGAMENTO_REGISTRADO,
  MSG_PAGAMENTO_RESULTADO_DESCONHECIDO,
  MSG_PAGAMENTO_RETRY_MESMA_CHAVE,
  apagarPagamentoPendente,
  contasParaPagamentoDaFazenda,
  gravarPagamentoPendente,
  mensagemBloqueioPagamento,
  mensagemErroPagamento,
  montarIntencaoPagamento,
  novaChaveIdempotenciaPagamento,
  pagamentoRecusaDefinitiva,
  podeRegistrarPagamentoParcela,
  rascunhoInicialPagamento,
  validarPagamentoParcela,
  type ErrosPagamentoParcela,
  type IntencaoPagamentoV2,
  type RascunhoPagamentoParcela,
} from "@/lib/contasAPagarPagamento";
import {
  MSG_RECEBIMENTO_PENDENTE_RECUPERADA,
  MSG_RECEBIMENTO_REGISTRADO,
  MSG_RECEBIMENTO_RESULTADO_DESCONHECIDO,
  MSG_RECEBIMENTO_RETRY_MESMA_CHAVE,
  ROTULO_CONFIRMAR_RECEBIMENTO,
  apagarRecebimentoPendente,
  contasParaRecebimentoDaFazenda,
  gravarRecebimentoPendente,
  lerRecebimentoPendente,
  mensagemBloqueioRecebimento,
  mensagemErroRecebimento,
  montarIntencaoRecebimento,
  novaChaveIdempotenciaRecebimento,
  podeRegistrarRecebimentoParcela,
  rascunhoDeIntencaoRecebimento,
  rascunhoInicialRecebimento,
  recebimentoRecusaDefinitiva,
  validarRecebimentoParcela,
  type ErrosRecebimentoParcela,
  type IntencaoRecebimentoV2,
  type RascunhoRecebimentoParcela,
} from "@/lib/contasAReceberRecebimento";

type ApropriacaoLinha = {
  categoriaId?: number | null;
  centroCustoId?: number | null;
  valor: string | number;
};

type AnexoLinha = { chave: string; nome: string; storagePath: string; tipo: string; tamanho: number | null };

function linhaAnexoVazia(): AnexoLinha {
  return {
    chave: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    tipo: "documento_cobranca",
    nome: "",
    storagePath: "",
    tamanho: null,
  };
}

function textoTamanhoAnexo(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} Kb`;
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(".", ",")} Mb`;
}

function apropriacoesDoTitulo(titulo: TituloV2DetalheOficial): ApropriacaoLinha[] {
  const extra = titulo as TituloV2DetalheOficial & { apropriacoes?: ApropriacaoLinha[] };
  return extra.apropriacoes ?? [];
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

export default function ContasAReceberParcelaPage() {
  const params = useParams<{ id: string; parcelaId: string }>();
  const search = useSearch();
  const [pathname, setLocation] = useLocation();
  const ehPagar = pathname.startsWith(FINANCEIRO_CONTAS_A_PAGAR_PATH);
  const { user } = useAuth();
  const tituloId = idTituloContasAReceber(params.id);
  const parcelaId = idTituloContasAReceber(params.parcelaId);
  const hojeISO = formatDateInputLocal();
  const consultaVolta = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const veioDaFicha = consultaVolta.get("origem") === "ficha";
  const veioParaReceber = consultaVolta.get("origem") === "receber";
  const veioParaPagar = ehPagar && consultaVolta.get("origem") === "pagar";
  const modoEditar = consultaVolta.get("editar") === "1";
  consultaVolta.delete("origem");
  const fichaPath = ehPagar ? contasAPagarFichaPath : contasAReceberFichaPath;
  const lancamentoPath = ehPagar ? contasAPagarLancamentoPath : contasAReceberLancamentoPath;
  const voltarLista = ehPagar ? contasAPagarVoltarPath : contasAReceberVoltarPath;
  const voltarPara = veioDaFicha && tituloId != null
    ? fichaPath(tituloId, consultaVolta.toString())
    : voltarLista(search, hojeISO);
  const voltar = () => setLocation(voltarPara);
  const utils = trpc.useUtils();
  const [valor, setValor] = useState("");
  const [vencimento, setVencimento] = useState("");
  const [descricao, setDescricao] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [forma, setForma] = useState("nenhuma");
  const [contaId, setContaId] = useState("nenhuma");
  const [anexos, setAnexos] = useState<AnexoLinha[]>([linhaAnexoVazia()]);
  const [erroValor, setErroValor] = useState("");
  const [erroGeral, setErroGeral] = useState("");
  const [aba, setAba] = useState<"observacoes" | "anexo">("observacoes");
  const [recebimentoAberto, setRecebimentoAberto] = useState(false);
  const [rascunhoRecebimento, setRascunhoRecebimento] = useState<RascunhoRecebimentoParcela | null>(null);
  const [errosRecebimento, setErrosRecebimento] = useState<ErrosRecebimentoParcela>({});
  const [chaveRecebimento, setChaveRecebimento] = useState("");
  const [intencaoRecebimento, setIntencaoRecebimento] = useState<IntencaoRecebimentoV2 | null>(null);
  const [resultadoDesconhecido, setResultadoDesconhecido] = useState(false);
  const [bloqueioRecebimento, setBloqueioRecebimento] = useState(false);
  const [avisoRecebimento, setAvisoRecebimento] = useState("");
  const [pagamentoAberto, setPagamentoAberto] = useState(false);
  const [rascunhoPagamento, setRascunhoPagamento] = useState<RascunhoPagamentoParcela | null>(null);
  const [errosPagamento, setErrosPagamento] = useState<ErrosPagamentoParcela>({});
  const [chavePagamento, setChavePagamento] = useState("");
  const [intencaoPagamento, setIntencaoPagamento] = useState<IntencaoPagamentoV2 | null>(null);
  const [resultadoDesconhecidoPagamento, setResultadoDesconhecidoPagamento] = useState(false);
  const [bloqueioPagamento, setBloqueioPagamento] = useState(false);
  const [avisoPagamento, setAvisoPagamento] = useState("");
  const hidratou = useRef(false);
  const preparouRecebimento = useRef(false);
  const enviandoRecebimentoRef = useRef(false);
  const preparouPagamento = useRef(false);
  const enviandoPagamentoRef = useRef(false);
  const consulta = trpc.financeiroV2.titulosGet.useQuery(
    { id: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
  const complementoQuery = trpc.financeiroV2.titulosComplementoReceita.useQuery(
    { tituloId: tituloId ?? 0, parcelaId: parcelaId ?? undefined },
    { enabled: tituloId != null && parcelaId != null },
  );
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery();
  const contasQuery = trpc.financeiroV2.contasList.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const guardarAnexo = trpc.financeiroV2.receitaAnexoGuardar.useMutation();
  const titulo = consulta.data as TituloV2DetalheOficial | undefined;
  const parcela = titulo?.parcelas.find(item => item.id === parcelaId) ?? null;
  const apropriacoes = titulo ? apropriacoesDoTitulo(titulo) : [];

  useEffect(() => {
    if (!parcela || !titulo || !complementoQuery.isSuccess || hidratou.current) return;
    hidratou.current = true;
    const iniciais = valoresIniciaisDaParcela(parcela);
    setValor(iniciais.valor);
    setVencimento(iniciais.vencimento);
    setDescricao(titulo.descricao);
    setObservacoes(titulo.observacoes ?? "");
    const complemento = complementoQuery.data;
    setForma(complemento?.formaPagamento || "nenhuma");
    setContaId(complemento?.contaRecebimentoId ? String(complemento.contaRecebimentoId) : "nenhuma");
    const fonte = titulo.parcelas.length > 1 ? (complemento?.anexosParcela ?? []) : (complemento?.anexos ?? []);
    const gravados = fonte.map(anexo => ({
      chave: String(anexo.id),
      nome: anexo.nomeOriginal,
      storagePath: anexo.storagePath,
      tipo: anexo.tipo || "outros",
      tamanho: null as number | null,
    }));
    setAnexos(gravados.length > 0 ? gravados : [linhaAnexoVazia()]);
  }, [complementoQuery.data, complementoQuery.isSuccess, parcela, titulo]);

  const valorLido = parcela ? parseValorParcela(valor) : { ok: false as const };
  const totalCentavos = parcela && valorLido.ok
    ? totalQueAcompanhaParcela(titulo!.valorOriginal, parcela.valorOriginal, valorLido.valor)
    : null;
  const recebida = parcela ? parcelaTemRecebimento(parcela) : false;
  const receberParcela = trpc.financeiroV2.liquidacaoReceber.useMutation();
  const pagarParcela = trpc.financeiroV2.liquidacaoPagar.useMutation();

  const contasDoRecebimento = (contasQuery.data ?? []) as ContaFinanceiraV2Oficial[];
  const contasAtivasRecebimento = (ehPagar ? contasParaPagamentoDaFazenda : contasParaRecebimentoDaFazenda)(
    contasDoRecebimento,
    user?.id,
    titulo?.fazendaOrigemId,
  );
  const contaEscolhidaId = contasAtivasRecebimento.some(conta => String(conta.id) === contaId) ? contaId : "";

  const abrirInformarRecebimento = () => {
    if (!titulo || !parcela) return;
    const persistido = typeof user?.id === "number"
      ? lerRecebimentoPendente({ userId: user.id, tituloId: titulo.id })
      : null;
    if (persistido && persistido.parcelaId !== parcela.id) {
      const texto = MSG_RECEBIMENTO_PENDENTE_RECUPERADA;
      toast.error(texto);
      setAvisoRecebimento(texto);
      return;
    }
    if (persistido) {
      setIntencaoRecebimento(persistido);
      setChaveRecebimento(persistido.chave);
      setResultadoDesconhecido(true);
      setRascunhoRecebimento(rascunhoDeIntencaoRecebimento(persistido));
      setErrosRecebimento({ geral: MSG_RECEBIMENTO_PENDENTE_RECUPERADA });
      setRecebimentoAberto(true);
      return;
    }
    const pode = podeRegistrarRecebimentoParcela({
      titulo,
      parcela,
      contasAtivas: contasAtivasRecebimento,
      userId: user?.id,
      ocupado: bloqueioRecebimento || recebimentoAberto,
    });
    if (!pode.ok) {
      if (veioParaReceber && pode.motivo === "recebida") {
        voltar();
        return;
      }
      const texto = mensagemBloqueioRecebimento(pode.motivo);
      toast.error(texto);
      setAvisoRecebimento(texto);
      return;
    }
    setAvisoRecebimento("");
    setRascunhoRecebimento(rascunhoInicialRecebimento({
      parcela,
      dataLiquidacao: hojeISO,
      contaId: contasAtivasRecebimento.length === 1 ? contasAtivasRecebimento[0]!.id : null,
      formaId: complementoQuery.data?.formaPagamento || "",
    }));
    const chaveNova = novaChaveIdempotenciaRecebimento();
    setChaveRecebimento(chaveNova);
    setIntencaoRecebimento(null);
    setResultadoDesconhecido(false);
    setErrosRecebimento({});
    setRecebimentoAberto(true);
  };

  useEffect(() => {
    if (!veioParaReceber || preparouRecebimento.current) return;
    if (!titulo || !parcela || typeof user?.id !== "number") return;
    if (complementoQuery.isLoading || contasQuery.isLoading) return;
    preparouRecebimento.current = true;
    abrirInformarRecebimento();
  }, [veioParaReceber, titulo, parcela, user?.id, complementoQuery.isLoading, contasQuery.isLoading]);

  const abrirRegistrarPagamento = () => {
    if (!titulo || !parcela) return;
    const pode = podeRegistrarPagamentoParcela({
      titulo,
      parcela,
      contasAtivas: contasAtivasRecebimento,
      userId: user?.id,
      ocupado: bloqueioPagamento || pagamentoAberto,
    });
    if (!pode.ok) {
      if (veioParaPagar && pode.motivo === "quitada") {
        voltar();
        return;
      }
      const texto = mensagemBloqueioPagamento(pode.motivo);
      toast.error(texto);
      setAvisoPagamento(texto);
      return;
    }
    setAvisoPagamento("");
    const formaSalva = complementoQuery.data?.formaPagamento ?? "";
    setRascunhoPagamento(rascunhoInicialPagamento({
      parcela,
      dataLiquidacao: hojeISO,
      contaId: contasAtivasRecebimento.length === 1 ? contasAtivasRecebimento[0]!.id : null,
      formaPagamento: FORMAS_RECEITA.some(item => item.id === formaSalva) ? formaSalva : "",
    }));
    setChavePagamento(novaChaveIdempotenciaPagamento());
    setIntencaoPagamento(null);
    setResultadoDesconhecidoPagamento(false);
    setErrosPagamento({});
    setPagamentoAberto(true);
  };

  useEffect(() => {
    if (!veioParaPagar || preparouPagamento.current) return;
    if (!titulo || !parcela || typeof user?.id !== "number") return;
    if (complementoQuery.isLoading || contasQuery.isLoading) return;
    preparouPagamento.current = true;
    abrirRegistrarPagamento();
  }, [veioParaPagar, titulo, parcela, user?.id, complementoQuery.isLoading, contasQuery.isLoading]);

  const confirmarPagamento = async () => {
    if (!titulo || !parcela || !rascunhoPagamento) return;
    if (enviandoPagamentoRef.current || pagarParcela.isPending) return;
    const validado = validarPagamentoParcela({
      titulo,
      parcela,
      contas: contasAtivasRecebimento,
      userId: user?.id,
      rascunho: rascunhoPagamento,
      idempotencyKey: chavePagamento,
      ocupado: false,
      resultadoDesconhecido: resultadoDesconhecidoPagamento,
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
    if (typeof user?.id === "number") gravarPagamentoPendente({ userId: user.id, intencao });
    try {
      await pagarParcela.mutateAsync(validado.payload);
      if (typeof user?.id === "number") apagarPagamentoPendente({ userId: user.id, tituloId: titulo.id });
      toast.success(MSG_PAGAMENTO_REGISTRADO);
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.titulosList.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.contasList.invalidate(),
      ]);
      if (veioParaPagar) {
        voltar();
        return;
      }
      setPagamentoAberto(false);
      setRascunhoPagamento(null);
      setIntencaoPagamento(null);
      setResultadoDesconhecidoPagamento(false);
      setChavePagamento("");
    } catch (erro) {
      const codigo = erro && typeof erro === "object" && "data" in erro
        ? (erro as { data?: { code?: string } }).data?.code
        : undefined;
      const mensagem = erro instanceof Error ? erro.message : undefined;
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.contasList.invalidate(),
      ]);
      if (!pagamentoRecusaDefinitiva(codigo)) {
        setResultadoDesconhecidoPagamento(true);
        if (typeof user?.id === "number") gravarPagamentoPendente({ userId: user.id, intencao });
        setErrosPagamento({ geral: MSG_PAGAMENTO_RETRY_MESMA_CHAVE });
        toast.message(MSG_PAGAMENTO_RESULTADO_DESCONHECIDO);
      } else {
        if (typeof user?.id === "number") apagarPagamentoPendente({ userId: user.id, tituloId: titulo.id });
        setResultadoDesconhecidoPagamento(false);
        setIntencaoPagamento(null);
        setChavePagamento(novaChaveIdempotenciaPagamento());
        setErrosPagamento({ geral: mensagemErroPagamento(codigo, mensagem) });
        toast.error(mensagemErroPagamento(codigo, mensagem));
      }
    } finally {
      enviandoPagamentoRef.current = false;
      setBloqueioPagamento(false);
    }
  };

  const confirmarRecebimento = async () => {
    if (!titulo || !parcela || !rascunhoRecebimento) return;
    if (enviandoRecebimentoRef.current || receberParcela.isPending) return;
    const validado = validarRecebimentoParcela({
      titulo,
      parcela,
      contas: contasAtivasRecebimento,
      userId: user?.id,
      rascunho: rascunhoRecebimento,
      idempotencyKey: chaveRecebimento,
      ocupado: false,
      resultadoDesconhecido,
      intencao: intencaoRecebimento,
    });
    if (!validado.ok) {
      setErrosRecebimento(validado.erros);
      return;
    }
    setErrosRecebimento({});
    if (enviandoRecebimentoRef.current) return;
    enviandoRecebimentoRef.current = true;
    setBloqueioRecebimento(true);
    const intencao = montarIntencaoRecebimento(titulo.id, validado.payload);
    setIntencaoRecebimento(intencao);
    setChaveRecebimento(validado.payload.idempotencyKey);
    if (typeof user?.id === "number") gravarRecebimentoPendente({ userId: user.id, intencao });
    try {
      await receberParcela.mutateAsync(validado.payload);
      if (typeof user?.id === "number") apagarRecebimentoPendente({ userId: user.id, tituloId: titulo.id });
      toast.success(MSG_RECEBIMENTO_REGISTRADO);
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.titulosList.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.contasList.invalidate(),
      ]);
      if (veioParaReceber) {
        voltar();
        return;
      }
      setRecebimentoAberto(false);
      setRascunhoRecebimento(null);
      setIntencaoRecebimento(null);
      setResultadoDesconhecido(false);
      setChaveRecebimento("");
    } catch (erro) {
      const codigo = erro && typeof erro === "object" && "data" in erro
        ? (erro as { data?: { code?: string } }).data?.code
        : undefined;
      const mensagem = erro instanceof Error ? erro.message : undefined;
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
        utils.financeiroV2.contasList.invalidate(),
      ]);
      if (!recebimentoRecusaDefinitiva(codigo)) {
        setResultadoDesconhecido(true);
        if (typeof user?.id === "number") gravarRecebimentoPendente({ userId: user.id, intencao });
        setErrosRecebimento({ geral: MSG_RECEBIMENTO_RETRY_MESMA_CHAVE });
        toast.message(MSG_RECEBIMENTO_RESULTADO_DESCONHECIDO);
      } else {
        if (typeof user?.id === "number") apagarRecebimentoPendente({ userId: user.id, tituloId: titulo.id });
        setResultadoDesconhecido(false);
        setIntencaoRecebimento(null);
        const chaveNova = novaChaveIdempotenciaRecebimento();
        setChaveRecebimento(chaveNova);
        setErrosRecebimento({ geral: mensagemErroRecebimento(codigo, mensagem) });
        toast.error(mensagemErroRecebimento(codigo, mensagem));
      }
    } finally {
      enviandoRecebimentoRef.current = false;
      setBloqueioRecebimento(false);
    }
  };

  const salvarParcela = trpc.financeiroV2.titulosAtualizarParcelaReceita.useMutation({
    onSuccess: async resultado => {
      const anexosProntos = anexos.filter(item => item.storagePath);
      const complementoFalhou = (forma !== "nenhuma" && resultado.formaSalva === false)
        || (contaId !== "nenhuma" && resultado.contaSalva === false)
        || (anexosProntos.length > 0 && resultado.anexosSalvos !== anexosProntos.length);
      toast.success(MSG_PARCELA_ATUALIZADA);
      if (complementoFalhou) toast.error(MSG_RECEITA_COMPLEMENTO_NAO_ENTROU);
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.titulosList.invalidate(),
        utils.financeiroV2.titulosComplementoReceita.invalidate(),
        utils.financeiroV2.tituloHistoricoPagamentos.invalidate(),
      ]);
      voltar();
    },
    onError: erro => {
      toast.error(mensagemErroDefinirParcelasReceber(erro.data?.code, erro.message));
    },
  });

  const escolherArquivoDaLinha = async (chave: string, arquivo: File | null) => {
    if (!arquivo) return;
    try {
      const dados = await new Promise<string>((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onload = () => {
          const texto = String(leitor.result ?? "");
          resolve(texto.includes(",") ? texto.slice(texto.indexOf(",") + 1) : texto);
        };
        leitor.onerror = () => reject(leitor.error);
        leitor.readAsDataURL(arquivo);
      });
      const salvo = await guardarAnexo.mutateAsync({ nome: arquivo.name, mime: arquivo.type, dados });
      setAnexos(atual => atual.map(linha => (
        linha.chave === chave
          ? { ...linha, nome: salvo.nome, storagePath: salvo.storagePath, tamanho: arquivo.size }
          : linha
      )));
    } catch (erro) {
      const falha = erro as { message?: string };
      toast.error(falha.message || "Não foi possível guardar o anexo.");
    }
  };

  const limparArquivoDaLinha = (chave: string) => {
    setAnexos(atual => atual.map(linha => (
      linha.chave === chave ? { ...linha, nome: "", storagePath: "", tamanho: null } : linha
    )));
  };

  const fecharLinhaAnexo = (chave: string) => {
    setAnexos(atual => {
      if (atual.length <= 1) return [{ ...linhaAnexoVazia(), chave }];
      return atual.filter(linha => linha.chave !== chave);
    });
  };

  const adicionarLinhaAnexo = () => {
    if (anexos.length >= MAX_ANEXOS_RECEITA) {
      toast.error("Dá para anexar até 5 arquivos.");
      return;
    }
    setAnexos(atual => [...atual, linhaAnexoVazia()]);
  };

  const salvar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!titulo || !parcela || salvarParcela.isPending) return;
    if (!descricao.trim()) {
      setErroGeral("Informe a descrição.");
      return;
    }
    if (!valorLido.ok || totalCentavos == null) {
      setErroValor(MSG_FIN_VALOR_POSITIVO);
      return;
    }
    setErroValor("");
    setErroGeral("");
    salvarParcela.mutate({
      tituloId: titulo.id,
      parcelaId: parcela.id,
      descricao: descricao.trim(),
      observacoes: observacoes.trim() || null,
      valorParcela: valorLido.valor,
      vencimento,
      formaPagamento: forma === "nenhuma" ? null : forma,
      contaRecebimentoId: contaEscolhidaId
        ? Number(contaEscolhidaId)
        : contasQuery.isSuccess || contaId === "nenhuma" ? null : Number(contaId),
      anexos: anexos.filter(anexo => anexo.storagePath).map(anexo => ({
        nome: anexo.nome,
        storagePath: anexo.storagePath,
        tipo: anexo.tipo,
      })),
    });
  };

  const contas = (contasQuery.data ?? []).filter(conta => conta.ativa);
  const nomeFazenda = (fazendasQuery.data ?? []).find(fazenda => fazenda.id === titulo?.fazendaOrigemId)?.nome || "—";
  const categoriasDistintas = new Set(apropriacoes.map(linha => linha.categoriaId).filter((id): id is number => typeof id === "number"));
  const textoCategorias = categoriasDistintas.size === 0
    ? "Nenhuma informada"
    : categoriasDistintas.size === 1
      ? (() => {
          const categoria = (categoriasQuery.data ?? []).find(item => (item as CategoriaReceitaOpcao).id === [...categoriasDistintas][0]) as CategoriaReceitaOpcao | undefined;
          return categoria ? nomeCategoriaReceita(categoria, (categoriasQuery.data ?? []) as CategoriaReceitaOpcao[]) : "1 categoria";
        })()
      : `${categoriasDistintas.size} categorias`;
  const centrosDistintos = new Set(apropriacoes.map(linha => linha.centroCustoId).filter((id): id is number => typeof id === "number"));
  const textoCentros = centrosDistintos.size === 0
    ? "—"
    : centrosDistintos.size === 1
      ? ((centrosQuery.data ?? []) as CentroReceitaOpcao[]).find(centro => centro.id === [...centrosDistintos][0])?.nome || "1 centro de custo"
      : `${centrosDistintos.size} centros de custo`;

  let corpo: ReactNode;
  if (tituloId == null || parcelaId == null) {
    corpo = <Aviso texto={MSG_PARCELA_FORA_DO_TITULO} />;
  } else if (consulta.isLoading || complementoQuery.isLoading) {
    corpo = <Aviso texto="Preparando formulário..." />;
  } else if (consulta.isError || !titulo) {
    corpo = <Aviso texto={MSG_TITULO_NAO_ENCONTRADO} />;
  } else if (ehPagar ? titulo.tipo !== "pagar" : titulo.tipo !== "receber") {
    corpo = <Aviso texto={ehPagar ? "Este registro não é uma conta a pagar." : MSG_NAO_E_CONTA_A_RECEBER} />;
  } else if (!parcela) {
    corpo = <Aviso texto={MSG_PARCELA_FORA_DO_TITULO} />;
  } else {
    const nomeCliente = titulo.contraparteNomeSnapshot || "—";
    const emissao = textoData(titulo.dataCompetencia);
    const primeira = [...titulo.parcelas].sort((a, b) => a.numero - b.numero)[0];
    const parcelamento = rotuloParcelamentoReceita({
      quantidade: titulo.parcelas.length,
      dataCompetencia: titulo.dataCompetencia,
      vencimento: primeira?.vencimento,
    });
    const variasParcelas = titulo.parcelas.length > 1;
    const formaId = complementoQuery.data?.formaPagamento || "";
    const formaNome = FORMAS_RECEITA.find(item => item.id === formaId)?.nome || "—";
    const contaNome = contas.find(conta => conta.id === (complementoQuery.data?.contaRecebimentoId ?? -1))?.nome || "—";
    const situacaoReceber = rotuloSituacaoParcelaReceber(parcela, titulo, hojeISO);
    const situacaoParcela = ehPagar && situacaoReceber === "Recebida" ? "Quitada" : situacaoReceber;
    if (!modoEditar && veioParaReceber) {
      corpo = rascunhoRecebimento ? (
        <DialogRecebimentoParcela
          embutido
          aberto
          titulo={titulo}
          parcela={parcela}
          rascunho={rascunhoRecebimento}
          contasAtivas={contasAtivasRecebimento}
          erros={errosRecebimento}
          travado={resultadoDesconhecido}
          salvando={receberParcela.isPending || bloqueioRecebimento}
          onFechar={voltar}
          onChange={setRascunhoRecebimento}
          onConfirmar={() => { void confirmarRecebimento(); }}
        />
      ) : (
        <Aviso texto={avisoRecebimento || "Preparando o recebimento..."} />
      );
    } else if (!modoEditar && veioParaPagar) {
      corpo = rascunhoPagamento ? (
        <DialogPagamentoParcela
          embutido
          aberto
          titulo={titulo}
          parcela={parcela}
          rascunho={rascunhoPagamento}
          contasAtivas={contasAtivasRecebimento}
          erros={errosPagamento}
          travado={resultadoDesconhecidoPagamento}
          salvando={pagarParcela.isPending || bloqueioPagamento}
          onFechar={voltar}
          onChange={setRascunhoPagamento}
          onConfirmar={() => { void confirmarPagamento(); }}
        />
      ) : (
        <Aviso texto={avisoPagamento || "Preparando o pagamento..."} />
      );
    } else if (!modoEditar) {
      corpo = (
        <PainelLeituraParcela
          numero={parcela.numero}
          total={titulo.parcelas.length}
          cliente={nomeCliente}
          categoria={textoCategorias}
          centro={textoCentros}
          fazenda={nomeFazenda}
          emissao={emissao}
          parcelamento={parcelamento}
          descricao={titulo.descricao}
          vencimento={textoData(parcela.vencimento)}
          valor={dinheiroParcela(parcela.valorOriginal)}
          forma={formaNome}
          conta={contaNome}
          situacao={situacaoParcela}
          recebido={dinheiroParcela(parcela.principalLiquidado)}
          rotuloPessoa={ehPagar ? "Fornecedor" : "Cliente"}
          rotuloRecebido={ehPagar ? "Valor pago" : "Valor recebido"}
          observacoes={titulo.observacoes ?? ""}
          anexosLancamento={complementoQuery.data?.anexos ?? []}
          anexosParcela={complementoQuery.data?.anexosParcela ?? []}
          onVerLancamento={() => setLocation(fichaPath(titulo.id, search))}
        />
      );
    } else corpo = (
      <form onSubmit={salvar} noValidate>
        <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
            {ROTULO_EDITAR_PARCELA}
          </h1>
          <button
            type="button"
            onClick={() => setLocation(lancamentoPath(titulo.id, parcela.id, search))}
            className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-full border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
            style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            Editar lançamento
          </button>
        </div>
        <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4 mb-5">
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Informações do lançamento
          </h2>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label={ehPagar ? "Fornecedor" : "Cliente"}><CaixaTravada texto={nomeCliente} /></Campo>
            <Campo label="Fazenda"><CaixaTravada texto={nomeFazenda} /></Campo>
            <Campo label="Data de emissão"><CaixaTravada texto={emissao} /></Campo>
          </div>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label="Descrição" erro={erroGeral === "Informe a descrição." ? erroGeral : undefined}>
              <FormInput variant="light" required value={descricao} onChange={setDescricao} />
            </Campo>
            <Campo label="Categorias">
              <CaixaTravada texto={textoCategorias} />
            </Campo>
            <Campo label="Valor da parcela" erro={erroValor}>
              {recebida ? <CaixaTravada texto={valor ? `R$ ${valor}` : "—"} /> : (
                <CampoValor value={valor} onChange={setValor} required invalid={Boolean(erroValor)} />
              )}
            </Campo>
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4">
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Condição de pagamento
          </h2>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)_minmax(0,1.2fr)]">
            <Campo label="Parcelamento"><CaixaTravada texto={parcelamento} /></Campo>
            <Campo label="Vencimento">
              {recebida ? <CaixaTravada texto={textoData(vencimento)} /> : (
                <FormDatePicker variant="light" required aria-label="Vencimento" value={vencimento} onChange={setVencimento} />
              )}
            </Campo>
            <Campo label="Forma de pagamento">
              {recebida ? <CaixaTravada texto={formaNome} /> : (
                <FormSelect variant="light" value={forma} onChange={setForma} placeholder="Selecione">
                  <SelectItem value="nenhuma">Selecione</SelectItem>
                  {FORMAS_RECEITA.map(item => (
                    <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>
                  ))}
                </FormSelect>
              )}
            </Campo>
            <Campo label={ehPagar ? "Conta de pagamento" : "Conta de recebimento"}>
              {recebida ? <CaixaTravada texto={contaNome} /> : (
                <CampoBusca
                  value={contaEscolhidaId}
                  placeholder="Digite a conta"
                  opcoes={contasAtivasRecebimento.map(conta => ({ id: String(conta.id), nome: conta.nome }))}
                  onChange={id => setContaId(id || "nenhuma")}
                />
              )}
            </Campo>
          </div>
          <div className="flex gap-6 border-b border-gray-200">
            <button
              type="button"
              className={`pb-2 text-[13px] font-semibold ${aba === "observacoes" ? "border-b-2 border-[#4ECDC4] text-[#4ECDC4]" : "text-gray-500"}`}
              onClick={() => setAba("observacoes")}
            >
              Observações
            </button>
            <button
              type="button"
              className={`pb-2 text-[13px] font-semibold ${aba === "anexo" ? "border-b-2 border-[#4ECDC4] text-[#4ECDC4]" : "text-gray-500"}`}
              onClick={() => setAba("anexo")}
            >
              Anexo
            </button>
          </div>
          {aba === "observacoes" ? (
            <textarea
              value={observacoes}
              placeholder="Escreva uma observação"
              rows={4}
              className="w-full resize-y rounded border border-gray-200 px-3 py-2 text-[13px] text-gray-800 outline-none placeholder:text-gray-400"
              onChange={evento => setObservacoes(evento.target.value)}
            />
          ) : (
            <div className="space-y-4">
              {variasParcelas && (complementoQuery.data?.anexos ?? []).length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[13px] font-medium text-gray-700">Do lançamento</p>
                  <ul className="space-y-1">
                    {(complementoQuery.data?.anexos ?? []).map(anexo => (
                      <li key={anexo.id}>
                        <a
                          href={anexo.storagePath}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex max-w-full items-center gap-2 text-[13px] font-semibold hover:underline"
                          style={{ color: FD_PRIMARY }}
                        >
                          <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {anexo.nomeOriginal}{nomeTipoAnexoReceita(anexo.tipo) ? ` · ${nomeTipoAnexoReceita(anexo.tipo)}` : ""}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="space-y-3">
                {variasParcelas ? <p className="text-[13px] font-medium text-gray-700">Desta parcela</p> : null}
              {anexos.map((linha, indice) => (
                <div key={linha.chave} className="flex flex-wrap items-end gap-3">
                  <div className="relative h-[34px] max-w-full">
                    {linha.storagePath ? (
                      <div className="inline-flex h-[34px] max-w-full items-center gap-2 rounded border border-gray-200 bg-white px-3 text-[13px] text-gray-800">
                        <Paperclip className="h-4 w-4 shrink-0" style={{ color: FD_PRIMARY }} aria-hidden="true" />
                        <a
                          href={linha.storagePath}
                          target="_blank"
                          rel="noreferrer"
                          className="max-w-[240px] truncate font-semibold hover:underline"
                          style={{ color: FD_PRIMARY }}
                        >
                          {linha.nome}{linha.tamanho != null ? ` (${textoTamanhoAnexo(linha.tamanho)})` : ""}
                        </a>
                        <button
                          type="button"
                          aria-label={`Tirar arquivo ${linha.nome}`}
                          className="text-gray-500 hover:text-gray-800"
                          onClick={() => limparArquivoDaLinha(linha.chave)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={guardarAnexo.isPending}
                        className="inline-flex h-[34px] items-center gap-2 rounded border border-gray-200 bg-white px-3 text-[13px] font-semibold disabled:opacity-50"
                        style={{ color: FD_PRIMARY }}
                        onClick={() => document.getElementById(`anexo-parcela-${linha.chave}`)?.click()}
                      >
                        <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Escolher arquivo
                      </button>
                    )}
                    <input
                      id={`anexo-parcela-${linha.chave}`}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                      tabIndex={-1}
                      className="absolute h-0 w-0 opacity-0"
                      disabled={guardarAnexo.isPending}
                      onChange={evento => lerArquivoEscolhido(evento, arquivo => {
                        void escolherArquivoDaLinha(linha.chave, arquivo);
                      })}
                    />
                  </div>
                  <div className="w-[220px] max-w-full">
                    {indice === 0 ? (
                      <Campo label="Tipo de anexo">
                        <FormSelect
                          variant="light"
                          modal={false}
                          side="top"
                          value={linha.tipo || "documento_cobranca"}
                          onChange={tipo => setAnexos(atual => atual.map(item => item.chave === linha.chave ? { ...item, tipo } : item))}
                        >
                          {TIPOS_ANEXO_RECEITA.map(tipo => (
                            <SelectItem key={tipo.id} value={tipo.id}>{tipo.nome}</SelectItem>
                          ))}
                        </FormSelect>
                      </Campo>
                    ) : (
                      <FormSelect
                        variant="light"
                        modal={false}
                        side="top"
                        value={linha.tipo || "documento_cobranca"}
                        onChange={tipo => setAnexos(atual => atual.map(item => item.chave === linha.chave ? { ...item, tipo } : item))}
                      >
                        {TIPOS_ANEXO_RECEITA.map(tipo => (
                          <SelectItem key={tipo.id} value={tipo.id}>{tipo.nome}</SelectItem>
                        ))}
                      </FormSelect>
                    )}
                  </div>
                  {anexos.length > 1 ? (
                    <button
                      type="button"
                      aria-label={linha.nome ? `Fechar anexo ${linha.nome}` : "Fechar linha"}
                      className="mb-1.5 text-[13px] text-gray-500 hover:text-gray-800"
                      onClick={() => fecharLinhaAnexo(linha.chave)}
                    >
                      X
                    </button>
                  ) : null}
                </div>
              ))}
              <button
                type="button"
                className="text-[13px] font-semibold disabled:opacity-50"
                style={{ color: FD_PRIMARY }}
                disabled={guardarAnexo.isPending || anexos.length >= MAX_ANEXOS_RECEITA}
                onClick={adicionarLinhaAnexo}
              >
                Adicionar arquivo
              </button>
              </div>
            </div>
          )}
          {erroGeral ? (
            <p className="text-[13px] text-red-600">{erroGeral}</p>
          ) : null}
        </div>

        <div className="pt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={voltar}
            className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition-colors"
            style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={salvarParcela.isPending || guardarAnexo.isPending}
            className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 transition-opacity disabled:opacity-50"
            style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            {salvarParcela.isPending ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <AppLayout>
      <div className="receita-formulario">
      <button
        type="button"
        onClick={voltar}
        className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
      >
        <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
        <span className="text-[13px]">Voltar</span>
      </button>
      {corpo}
      {titulo && parcela && !veioParaReceber ? (
        <DialogRecebimentoParcela
          aberto={recebimentoAberto}
          titulo={titulo}
          parcela={parcela}
          rascunho={rascunhoRecebimento}
          contasAtivas={contasAtivasRecebimento}
          erros={errosRecebimento}
          travado={resultadoDesconhecido}
          salvando={receberParcela.isPending || bloqueioRecebimento}
          onFechar={() => {
            if (receberParcela.isPending || bloqueioRecebimento) return;
            setRecebimentoAberto(false);
          }}
          onChange={setRascunhoRecebimento}
          onConfirmar={() => { void confirmarRecebimento(); }}
        />
      ) : null}
      </div>
    </AppLayout>
  );
}

type AnexoLeitura = { id: number; nomeOriginal: string; storagePath: string; tipo: string | null };

function PainelLeituraParcela({
  numero,
  total,
  cliente,
  categoria,
  centro,
  fazenda,
  emissao,
  parcelamento,
  descricao,
  vencimento,
  valor,
  forma,
  conta,
  situacao,
  recebido,
  rotuloPessoa = "Cliente",
  rotuloRecebido = "Valor recebido",
  observacoes,
  anexosLancamento,
  anexosParcela,
  onInformarRecebimento,
  onVerLancamento,
}: {
  numero: number;
  total: number;
  cliente: string;
  categoria: string;
  centro: string;
  fazenda: string;
  emissao: string;
  parcelamento: string;
  descricao: string;
  vencimento: string;
  valor: string;
  forma: string;
  conta: string;
  situacao: string;
  recebido: string;
  rotuloPessoa?: string;
  rotuloRecebido?: string;
  observacoes: string;
  anexosLancamento: AnexoLeitura[];
  anexosParcela: AnexoLeitura[];
  onInformarRecebimento?: () => void;
  onVerLancamento?: () => void;
}) {
  const titulo = total > 1 ? `Detalhes da parcela ${numero}/${total}` : "Detalhes da parcela";
  return (
    <div className="space-y-5">
      <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
          {titulo}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {onInformarRecebimento ? (
            <button
              type="button"
              onClick={onInformarRecebimento}
              className="inline-flex items-center px-4 min-h-[44px] rounded-full text-gray-800 hover:opacity-90"
              style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              {ROTULO_CONFIRMAR_RECEBIMENTO}
            </button>
          ) : null}
          {onVerLancamento ? (
            <button
              type="button"
              onClick={onVerLancamento}
              className="inline-flex items-center px-4 min-h-[44px] rounded-full border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
              style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              Ver o lançamento
            </button>
          ) : null}
        </div>
      </div>

      <section className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
        <h2 className="mb-4 text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
          Informações do lançamento
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CampoLeitura rotulo={rotuloPessoa}>{cliente}</CampoLeitura>
          <CampoLeitura rotulo="Categoria">{categoria}</CampoLeitura>
          <CampoLeitura rotulo="Centro de custo">{centro}</CampoLeitura>
          <CampoLeitura rotulo="Fazenda">{fazenda}</CampoLeitura>
          <CampoLeitura rotulo="Data de emissão">{emissao}</CampoLeitura>
          <CampoLeitura rotulo="Parcelamento">{parcelamento}</CampoLeitura>
        </div>
      </section>

      <section className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
        <h2 className="mb-4 text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
          Esta parcela
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CampoLeitura rotulo="Parcela">{total > 1 ? `${numero}/${total}` : "1"}</CampoLeitura>
          <CampoLeitura rotulo="Vencimento">{vencimento}</CampoLeitura>
          <CampoLeitura rotulo="Descrição">{descricao || "—"}</CampoLeitura>
          <CampoLeitura rotulo="Forma de pagamento">{forma}</CampoLeitura>
          <CampoLeitura rotulo="Conta">{conta}</CampoLeitura>
          <CampoLeitura rotulo="Situação">
            <span style={{ color: corSituacaoLeitura(situacao) }}>{situacao}</span>
          </CampoLeitura>
          <CampoLeitura rotulo="Valor da parcela">{valor}</CampoLeitura>
          <CampoLeitura rotulo={rotuloRecebido}>{recebido}</CampoLeitura>
        </div>
      </section>

      {observacoes.trim() ? (
        <section className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
          <h2 className="mb-2 text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Observações
          </h2>
          <p className="whitespace-pre-line text-[14px] text-gray-800">{observacoes}</p>
        </section>
      ) : null}

      <section className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4">
        <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
          Anexos
        </h2>
        {anexosLancamento.length === 0 && anexosParcela.length === 0 ? (
          <p className="text-[13px] text-gray-600">Nenhum anexo.</p>
        ) : (
          <>
            {anexosLancamento.length > 0 ? <ListaAnexosLeitura titulo="Do lançamento" itens={anexosLancamento} /> : null}
            {anexosParcela.length > 0 ? <ListaAnexosLeitura titulo="Desta parcela" itens={anexosParcela} /> : null}
          </>
        )}
      </section>
    </div>
  );
}

function ListaAnexosLeitura({ titulo, itens }: { titulo: string; itens: AnexoLeitura[] }) {
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-gray-700">{titulo}</p>
      <ul className="space-y-1">
        {itens.map(anexo => (
          <li key={anexo.id}>
            <a
              href={anexo.storagePath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-2 text-[13px] font-semibold hover:underline"
              style={{ color: FD_PRIMARY }}
            >
              <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {anexo.nomeOriginal}{nomeTipoAnexoReceita(anexo.tipo) ? ` · ${nomeTipoAnexoReceita(anexo.tipo)}` : ""}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CampoLeitura({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[12px] text-gray-500">{rotulo}</p>
      <div className="mt-1 text-[14px] text-gray-900 break-words">{children}</div>
    </div>
  );
}

function corSituacaoLeitura(texto: string): string {
  if (texto === "Cancelado" || texto === "Recebimento estornado" || texto === "Estorno de recebimento" || texto === "Pagamento estornado" || texto === "Estorno de pagamento") return "#6B7280";
  if (texto === "Recebida" || texto === "Recebimento" || texto === "Quitada" || texto === "Pagamento") return "#16A34A";
  if (texto === "Vencida") return "#DC2626";
  if (texto === "Parcial") return "#D97706";
  return "#0369A1";
}

function dinheiroParcela(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(n * 100)));
}

function CaixaTravada({ texto }: { texto: string }) {
  return (
    <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-400")} aria-disabled="true">
      {texto || "—"}
    </div>
  );
}

function textoData(iso: string | null | undefined): string {
  const dia = (iso ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return "—";
  const [ano, mes, d] = dia.split("-");
  return `${d}/${mes}/${ano}`;
}

function Aviso({ texto }: { texto: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded shadow-sm p-8 text-center text-gray-500 text-[13px]">
      {texto}
    </div>
  );
}
