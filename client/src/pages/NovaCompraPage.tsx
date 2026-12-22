import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import FazendaOverviewSelect from "@/components/FazendaOverviewSelect";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import {
  FD_PRIMARY,
  FormDatePicker,
  FormInput,
  FormLabel,
  FormNativeSelect,
  formControlFlatCls,
} from "@/components/FormFields";
import { FAZENDA_SELECT_PLACEHOLDER } from "@/components/ManejoPontualFormLayout";
import { formatCurrencyBrl, parseCurrencyBrl } from "@/lib/utils";
import {
  COMPRA_VENDA_COMPRAS_PATH,
  COMPRA_VENDA_COMPRA_NOVA_PATH,
  compraVendaCompraEditarPath,
} from "@/lib/compraVendaCompradores";
import { formatarMetricaPeso } from "@/lib/compraVendaResumo";
import { persistRebanhoFazendaId, readPersistedRebanhoFazendaId } from "@shared/animal-filter-types";
import { hojeISODate } from "@shared/animalBaixa";
import { CATEGORIAS_POR_SEXO, getCategoriasPorSexo } from "@shared/animal-types";
import {
  avaliarConfirmacaoCompraNaoIdentificados,
  FORMA_PRECIFICACAO_COMPRA_LABEL,
  MODO_IDENTIFICACAO_COMPRA_LEGADO,
  type FormaPrecificacaoCompra,
  type GrupoCompraValido,
  parsePrecoCompra,
} from "@shared/compraComercial";
import { CampoBusca } from "@/pages/ContasAReceberNovaPage";
import { trpc } from "@/lib/trpc";
import { VENDA_DOCUMENTO_MAX_BYTES } from "@shared/vendaDocumentos";
import {
  MSG_COMPRA_DEFINIR_DEPOIS_ORIENTACAO,
  validarCondicaoPagamentoCompra,
} from "@shared/compraFinanceiro";
import {
  alinharCondicaoNovaVendaAoTotal,
  aplicarCondicaoNovaVenda,
  aplicarQuantidadeParcelasNovaVenda,
  atualizarLinhaParcelaNovaVenda,
  CONDICAO_RECEBIMENTO_VENDA_OPCOES,
  formatarCentavosNovaVenda,
  formatarValorOficialNovaVenda,
  lerRascunhoCondicaoNovaVenda,
  mensagemDiferencaParcelasNovaVenda,
  parcelasDoRascunhoNovaVenda,
  resumoParcelasNovaVenda,
  rascunhoInicialCondicaoNovaVenda,
  type RascunhoCondicaoNovaVenda,
} from "@/lib/novaVendaCondicao";
import { formatarValorDigitadoDeOficial } from "@/lib/contasAPagarCondicao";

const DRAFT_KEY = "fd_compras_nova_form_draft";
const FONTE_LISTA = "Inter, sans-serif";
const estiloTitulo = { fontFamily: FONTE_LISTA, fontSize: "24px", fontWeight: 600 } as const;
const estiloSecao = { fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 } as const;
const estiloResumo = { fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 400 } as const;
const estiloBotao = { fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 } as const;

type TipoDocumentoCompra = "gta" | "nota_fiscal";

const arquivosPendentesNovaCompra: { gta: File | null; nota_fiscal: File | null } = {
  gta: null,
  nota_fiscal: null,
};

function lerArquivoEscolhido(
  evento: { currentTarget: HTMLInputElement; stopPropagation: () => void },
  aoEscolher: (arquivo: File) => void,
) {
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

function arquivoPdfValido(arquivo: File): string | null {
  const nome = arquivo.name.toLowerCase();
  const pdf = arquivo.type === "application/pdf" || nome.endsWith(".pdf");
  if (!pdf) return "Anexe um arquivo PDF.";
  if (arquivo.size > VENDA_DOCUMENTO_MAX_BYTES) return "O PDF deve ter no máximo 10 MB.";
  return null;
}

function lerArquivoBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(arquivo);
  });
}

type GrupoDraft = {
  key: string;
  categoria: string;
  sexo: "macho" | "femea";
  quantidade: string;
  pesoTotal: string;
  preco: string;
};

type CompraDraft = {
  fazendaId: string;
  data: string;
  fornecedorId: string;
  referencia: string;
  forma: FormaPrecificacaoCompra;
  preco: string;
  frete: string;
  outros: string;
  grupos: GrupoDraft[];
  condicaoPagamento?: unknown;
};

function novoGrupo(sexo: "macho" | "femea" = "macho"): GrupoDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    categoria: CATEGORIAS_POR_SEXO.Macho[0] ?? "Bezerro",
    sexo,
    quantidade: "",
    pesoTotal: "",
    preco: "",
  };
}

function gruposDoRascunho(grupos: GrupoDraft[] | undefined): GrupoDraft[] {
  if (!grupos?.length) return [novoGrupo()];
  return grupos.map(grupo => ({
    ...novoGrupo(grupo.sexo === "femea" ? "femea" : "macho"),
    ...grupo,
    preco: grupo.preco ?? "",
  }));
}

function formatMoney(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function moedaDoNumero(valor: number | null | undefined) {
  if (valor == null || !Number.isFinite(valor) || valor <= 0) return "";
  return formatCurrencyBrl(String(Math.round(valor * 100)));
}

function pesoDoNumero(valor: number | null | undefined) {
  if (valor == null || !Number.isFinite(valor) || valor <= 0) return "";
  return String(valor).replace(".", ",");
}

export default function NovaCompraPage() {
  const [, setLocation] = useLocation();
  const params = useParams<{ id?: string }>();
  const compraId = Number(params.id);
  const editando = Number.isInteger(compraId) && compraId > 0;
  const utils = trpc.useUtils();
  const detalheQuery = trpc.compras.get.useQuery(
    { id: compraId },
    { enabled: editando },
  );
  const { data: fazendasConta = [] } = trpc.fazendas.list.useQuery();
  const fazendas = fazendasParaLancamento(fazendasConta);
  const { data: fornecedores = [] } = trpc.pessoas.list.useQuery({ tipo: "fornecedor" });

  const fazendaInicial = useMemo(() => {
    const ids = fazendas.map(f => f.id);
    return readPersistedRebanhoFazendaId(ids) || (fazendas.length === 1 ? String(fazendas[0]!.id) : "");
  }, [fazendas]);

  const [fazendaId, setFazendaId] = useState("");
  const [data, setData] = useState(hojeISODate());
  const [fornecedorId, setFornecedorId] = useState("");
  const [referencia, setReferencia] = useState("");
  const [forma, setForma] = useState<FormaPrecificacaoCompra>("kg");
  const [frete, setFrete] = useState("");
  const [outros, setOutros] = useState("");
  const [grupos, setGrupos] = useState<GrupoDraft[]>([novoGrupo()]);
  const [condicaoPagamento, setCondicaoPagamento] = useState<RascunhoCondicaoNovaVenda>(
    rascunhoInicialCondicaoNovaVenda,
  );
  const [hidratou, setHidratou] = useState(!editando);
  const [arquivoGta, setArquivoGta] = useState<File | null>(arquivosPendentesNovaCompra.gta);
  const [arquivoNf, setArquivoNf] = useState<File | null>(arquivosPendentesNovaCompra.nota_fiscal);
  const anexarMut = trpc.compras.documentosAnexar.useMutation();

  useEffect(() => {
    if (!editando && !fazendaId && fazendaInicial) setFazendaId(fazendaInicial);
  }, [editando, fazendaId, fazendaInicial]);

  useEffect(() => {
    const busca = new URLSearchParams(window.location.search);
    const novoFornecedorId = busca.get("fornecedorId");
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (raw) {
      try {
        const draft = JSON.parse(raw) as CompraDraft;
        setFazendaId(draft.fazendaId);
        setData(draft.data);
        setFornecedorId(draft.fornecedorId);
        setReferencia(draft.referencia);
        setForma(draft.forma === "cabeca" ? "cabeca" : "kg");
        setFrete(draft.frete);
        setOutros(draft.outros);
        setGrupos(gruposDoRascunho(draft.grupos).map(grupo => ({
          ...grupo,
          preco: grupo.preco || draft.preco || "",
        })));
        setCondicaoPagamento(lerRascunhoCondicaoNovaVenda(draft.condicaoPagamento));
        setHidratou(true);
      } catch {
        /* rascunho inválido */
      }
      sessionStorage.removeItem(DRAFT_KEY);
    }
    if (novoFornecedorId) {
      setFornecedorId(novoFornecedorId);
      busca.delete("fornecedorId");
      const qs = busca.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
  }, []);

  useEffect(() => {
    const detalhe = detalheQuery.data;
    if (!editando || hidratou || !detalhe) return;
    setFazendaId(detalhe.fazendaId != null ? String(detalhe.fazendaId) : "");
    setData(String(detalhe.data).slice(0, 10));
    setFornecedorId(detalhe.fornecedorId != null ? String(detalhe.fornecedorId) : "");
    setReferencia(detalhe.referencia ?? "");
    setForma(detalhe.formaPrecificacao === "cabeca" ? "cabeca" : "kg");
    setFrete(moedaDoNumero(detalhe.valores.frete));
    setOutros(moedaDoNumero(detalhe.valores.outrosCustos));
    setGrupos(
      detalhe.grupos.length
        ? detalhe.grupos.map(grupo => ({
            key: `grupo-${grupo.id}`,
            categoria: grupo.categoria,
            sexo: grupo.sexo === "femea" ? "femea" : "macho",
            quantidade: String(grupo.quantidade || ""),
            pesoTotal: pesoDoNumero(grupo.pesoTotal),
            preco: moedaDoNumero(grupo.precoUnitario),
          }))
        : [novoGrupo()],
    );
    const financeiro = detalheQuery.data.financeiro;
    if (financeiro?.condicao) {
      const linhas = financeiro.parcelas.map(parcela => ({
        numero: parcela.numero,
        vencimento: parcela.vencimento,
        valor: formatarValorDigitadoDeOficial(parcela.valorOriginal),
      }));
      setCondicaoPagamento({
        condicao: financeiro.condicao,
        vencimentoPrazo: financeiro.condicao === "a_prazo" ? (linhas[0]?.vencimento ?? "") : "",
        quantidadeParcelas: Math.max(2, linhas.length || 2),
        linhas,
      });
    }
    setHidratou(true);
  }, [detalheQuery.data, editando, hidratou]);

  const fazendaNum = fazendaId ? Number(fazendaId) : 0;

  const unicaFazenda = fazendas.length === 1;
  const nomeFazenda = fazendas.find(f => String(f.id) === fazendaId)?.nome ?? "";

  const mudarFazenda = (id: string) => {
    setFazendaId(id);
    const n = Number(id);
    if (n > 0) persistRebanhoFazendaId(id);
  };

  const escolherDocumento = (tipo: TipoDocumentoCompra, arquivo: File) => {
    const erro = arquivoPdfValido(arquivo);
    if (erro) {
      toast.error(erro);
      return;
    }
    if (tipo === "gta") {
      arquivosPendentesNovaCompra.gta = arquivo;
      setArquivoGta(arquivo);
      return;
    }
    arquivosPendentesNovaCompra.nota_fiscal = arquivo;
    setArquivoNf(arquivo);
  };

  const enviarDocumentos = async (idCompra: number, existentes: Array<{ tipo: string }>) => {
    const pares: Array<{ tipo: TipoDocumentoCompra; arquivo: File | null }> = [
      { tipo: "gta", arquivo: arquivoGta },
      { tipo: "nota_fiscal", arquivo: arquivoNf },
    ];
    for (const par of pares) {
      if (!par.arquivo) continue;
      const data = await lerArquivoBase64(par.arquivo);
      await anexarMut.mutateAsync({
        compraId: idCompra,
        tipo: par.tipo,
        data,
        nomeOriginal: par.arquivo.name,
        mimeType: par.arquivo.type || undefined,
        substituir: existentes.some(doc => doc.tipo === par.tipo),
      });
    }
    arquivosPendentesNovaCompra.gta = null;
    arquivosPendentesNovaCompra.nota_fiscal = null;
  };

  const irCadastrarFornecedor = () => {
    arquivosPendentesNovaCompra.gta = arquivoGta;
    arquivosPendentesNovaCompra.nota_fiscal = arquivoNf;
    sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        fazendaId, data, fornecedorId, referencia, forma, preco: grupos[0]?.preco ?? "", frete, outros,
        grupos,
        condicaoPagamento,
      } satisfies CompraDraft),
    );
    const retorno = editando ? compraVendaCompraEditarPath(compraId) : COMPRA_VENDA_COMPRA_NOVA_PATH;
    setLocation(`/financeiro/pessoas?novo=fornecedor&retorno=${encodeURIComponent(retorno)}`);
  };

  const avaliacao = useMemo(
    () =>
      avaliarConfirmacaoCompraNaoIdentificados({
        fazendaId: fazendaNum,
        fornecedorId: Number(fornecedorId) || 0,
        data,
        formaPrecificacao: forma,
        precoUnitario: parsePrecoCompra(parseCurrencyBrl(grupos[0]?.preco ?? "")),
        frete: parseCurrencyBrl(frete) || 0,
        outrosCustos: parseCurrencyBrl(outros) || 0,
        modoIdentificacao: MODO_IDENTIFICACAO_COMPRA_LEGADO,
        grupos: grupos.map(g => ({
          categoria: g.categoria,
          sexo: g.sexo,
          quantidade: g.quantidade,
          pesoTotal: g.pesoTotal,
          precoUnitario: g.preco.trim() ? parseCurrencyBrl(g.preco) : "",
        })),
      }),
    [fazendaNum, fornecedorId, data, forma, frete, outros, grupos],
  );

  const totalOficialCondicao = avaliacao.ok ? avaliacao.calculado.custoTotal : null;

  useEffect(() => {
    setCondicaoPagamento(prev => {
      const next = alinharCondicaoNovaVendaAoTotal(prev, {
        dataVenda: data,
        valorTotal: totalOficialCondicao,
      });
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [data, totalOficialCondicao]);

  const resumoParcelas = resumoParcelasNovaVenda(totalOficialCondicao, condicaoPagamento.linhas);

  const confirmarMut = trpc.compras.confirmarNaoIdentificados.useMutation({
    onError: e => toast.error(e.message),
  });
  const atualizarMut = trpc.compras.atualizarNaoIdentificados.useMutation({
    onError: e => toast.error(e.message),
  });
  const salvando = confirmarMut.isPending || atualizarMut.isPending || anexarMut.isPending;

  const confirmar = async () => {
    if (!avaliacao.ok) {
      toast.error(avaliacao.message);
      return;
    }
    const calc = avaliacao.calculado;
    const condicaoOk = validarCondicaoPagamentoCompra({
      data,
      valorTotal: calc.custoTotal,
      condicao: condicaoPagamento.condicao,
      parcelas: parcelasDoRascunhoNovaVenda(condicaoPagamento),
    });
    if (!condicaoOk.ok) {
      toast.error(condicaoOk.message);
      return;
    }
    const payload = {
      fazendaId: fazendaNum,
      data,
      fornecedorId: Number(fornecedorId),
      referencia: referencia.trim() || undefined,
      formaPrecificacao: forma,
      precoUnitario: calc.precoUnitario,
      frete: calc.frete,
      outrosCustos: calc.outrosCustos,
      modoIdentificacao: MODO_IDENTIFICACAO_COMPRA_LEGADO,
      grupos: calc.grupos.map((g: GrupoCompraValido) => ({
        categoria: g.categoria,
        sexo: g.sexo,
        quantidade: g.quantidade,
        pesoTotal: g.pesoTotal,
        precoUnitario: g.precoUnitario,
      })),
      condicao: condicaoOk.condicao,
      parcelas: condicaoOk.parcelas,
    };

    if (editando) {
      await atualizarMut.mutateAsync({ id: compraId, ...payload });
      try {
        await enviarDocumentos(compraId, detalheQuery.data?.documentos ?? []);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "A compra foi salva, mas o PDF não foi anexado.");
      }
      toast.success("Compra atualizada.");
      await Promise.all([
        utils.compras.list.invalidate(),
        utils.compras.get.invalidate({ id: compraId }),
      ]);
    } else {
      const salva = await confirmarMut.mutateAsync(payload);
      try {
        await enviarDocumentos(salva.compraId, []);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "A compra foi salva, mas o PDF não foi anexado.");
      }
      toast.success("Compra confirmada.");
      await utils.compras.list.invalidate();
    }
    setLocation(COMPRA_VENDA_COMPRAS_PATH);
  };

  const atualizarGrupo = (key: string, patch: Partial<GrupoDraft>) => {
    setGrupos(prev => prev.map(g => (g.key === key ? { ...g, ...patch } : g)));
  };

  const adicionarGrupo = () => {
    setGrupos(prev => [...prev, { ...novoGrupo(), preco: prev[0]?.preco ?? "" }]);
  };

  const removerGrupo = (key: string) => {
    setGrupos(prev => (prev.length === 1 ? prev : prev.filter(g => g.key !== key)));
  };

  if (editando && (detalheQuery.isLoading || !hidratou)) {
    return (
      <AppLayout>
        <p className="text-[14px] text-gray-400">Carregando...</p>
      </AppLayout>
    );
  }

  if (editando && (detalheQuery.error || !detalheQuery.data)) {
    return (
      <AppLayout>
        <p className="text-[14px] text-gray-500">Compra não encontrada.</p>
      </AppLayout>
    );
  }

  if (editando && detalheQuery.data && !detalheQuery.data.podeCancelar) {
    return (
      <AppLayout>
        <p className="text-[14px] text-gray-500">Esta compra já tem animal vinculado e não pode ser editada.</p>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <button
        type="button"
        onClick={() => setLocation(COMPRA_VENDA_COMPRAS_PATH)}
        className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        aria-label="Voltar"
      >
        <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">
          arrow_back
        </span>
        <span className="text-[13px]" style={{ fontFamily: FONTE_LISTA }}>Voltar</span>
      </button>

      <div className="space-y-5 pb-10">
        <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-4">
          <h1 className="text-gray-900" style={estiloTitulo}>
            {editando ? "Editar Compra" : "Nova Compra"}
          </h1>
        </div>

        <div className="relative z-20 bg-white border border-gray-200 rounded shadow-sm">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="text-[#4ECDC4]" style={estiloSecao}>Dados da Compra</h2>
          </div>
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(10.5rem,12rem)] gap-3 items-start">
              {unicaFazenda && fazendaId && nomeFazenda ? (
                <div className="min-w-0">
                  <FormLabel>Fazenda de destino</FormLabel>
                  <FormInput variant="light" value={nomeFazenda} onChange={() => {}} readOnly />
                </div>
              ) : (
                <div className="min-w-0">
                  <FormLabel required>Fazenda de destino</FormLabel>
                  <FazendaOverviewSelect
                    value={fazendaId}
                    onChange={mudarFazenda}
                    fazendas={fazendas}
                    emptyLabel={FAZENDA_SELECT_PLACEHOLDER}
                    required
                  />
                </div>
              )}
              <div className="min-w-0">
                <FormLabel required>Data da compra</FormLabel>
                <FormDatePicker value={data} onChange={setData} required minHeight={34} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <FormLabel required>Fornecedor</FormLabel>
                <CampoBusca
                  required
                  value={fornecedorId}
                  placeholder="Digite o nome"
                  opcoes={fornecedores.map(f => ({ id: String(f.id), nome: f.nome }))}
                  cadastrarRotulo="Cadastrar fornecedor"
                  onChange={setFornecedorId}
                  onCadastrar={irCadastrarFornecedor}
                />
              </div>
              <div>
                <FormLabel>Referência da compra</FormLabel>
                <FormInput
                  variant="light"
                  value={referencia}
                  onChange={setReferencia}
                  placeholder="NF, contrato ou referência interna"
                />
              </div>
              <div>
                <FormLabel required>Forma de precificação</FormLabel>
                <FormNativeSelect
                  variant="light"
                  value={forma}
                  onChange={v => setForma(v === "cabeca" ? "cabeca" : "kg")}
                  options={[
                    { value: "kg", label: FORMA_PRECIFICACAO_COMPRA_LABEL.kg },
                    { value: "cabeca", label: FORMA_PRECIFICACAO_COMPRA_LABEL.cabeca },
                  ]}
                  required
                />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
                <h2 className="text-[#4ECDC4]" style={estiloSecao}>Composição dos Animais</h2>
                <button
                  type="button"
                  onClick={adicionarGrupo}
                  className="text-[#4ECDC4] hover:underline"
                  style={estiloBotao}
                >
                  + Adicionar grupo
                </button>
              </div>
              <div className="p-5 space-y-3">
                {grupos.map(grupo => {
                  const sexoLabel = grupo.sexo === "femea" ? "Fêmea" : "Macho";
                  const categorias = getCategoriasPorSexo(sexoLabel);
                  return (
                    <div key={grupo.key} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end border border-gray-100 rounded-lg p-3">
                      <div className="sm:col-span-2">
                        <FormLabel required>Sexo</FormLabel>
                        <FormNativeSelect
                          variant="light"
                          value={grupo.sexo}
                          onChange={v => {
                            const sexo = v === "femea" ? "femea" : "macho";
                            const cats = getCategoriasPorSexo(sexo === "femea" ? "Fêmea" : "Macho");
                            atualizarGrupo(grupo.key, { sexo, categoria: cats[0] ?? "" });
                          }}
                          options={[
                            { value: "macho", label: "Macho" },
                            { value: "femea", label: "Fêmea" },
                          ]}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <FormLabel required>Categoria</FormLabel>
                        <FormNativeSelect
                          variant="light"
                          value={grupo.categoria}
                          onChange={v => atualizarGrupo(grupo.key, { categoria: v })}
                          options={categorias.map(c => ({ value: c, label: c }))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <FormLabel required>Quantidade</FormLabel>
                        <FormInput
                          variant="light"
                          value={grupo.quantidade}
                          onChange={v => atualizarGrupo(grupo.key, { quantidade: v.replace(/[^\d]/g, "") })}
                          placeholder="0"
                          inputMode="numeric"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <FormLabel required={forma === "kg"}>Peso total (kg)</FormLabel>
                        <FormInput
                          variant="light"
                          value={grupo.pesoTotal}
                          onChange={v => atualizarGrupo(grupo.key, { pesoTotal: v })}
                          placeholder={forma === "kg" ? "Obrigatório" : "Opcional"}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <FormLabel required>{forma === "kg" ? "Preço por kg" : "Preço por cabeça"}</FormLabel>
                        <input
                          value={grupo.preco}
                          onChange={e => atualizarGrupo(grupo.key, { preco: formatCurrencyBrl(e.target.value) })}
                          placeholder="R$ 0,00"
                          className={`${formControlFlatCls} bg-white outline-none placeholder:text-gray-400`}
                        />
                      </div>
                      <div className="sm:col-span-1 flex justify-start">
                        <button
                          type="button"
                          onClick={() => removerGrupo(grupo.key)}
                          className="p-2 text-gray-400 hover:text-red-500"
                          title="Excluir grupo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="text-[#4ECDC4]" style={estiloSecao}>Valores da Aquisição</h2>
              </div>
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <FormLabel>Frete</FormLabel>
                    <input
                      value={frete}
                      onChange={e => setFrete(formatCurrencyBrl(e.target.value))}
                      placeholder="R$ 0,00"
                      className={`${formControlFlatCls} bg-white outline-none placeholder:text-gray-400`}
                    />
                  </div>
                  <div>
                    <FormLabel>Outros custos</FormLabel>
                    <input
                      value={outros}
                      onChange={e => setOutros(formatCurrencyBrl(e.target.value))}
                      placeholder="R$ 0,00"
                      className={`${formControlFlatCls} bg-white outline-none placeholder:text-gray-400`}
                    />
                  </div>
                </div>

                {avaliacao.ok ? (
                  <div className="border border-gray-100 rounded-lg p-4 text-gray-700 space-y-1.5" style={estiloResumo}>
                    <div className="flex justify-between gap-4">
                      <span>Animais</span>
                      <span className="font-medium tabular-nums">{avaliacao.calculado.quantidadeTotal}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Peso</span>
                      <span className="tabular-nums">
                        {avaliacao.calculado.pesoTotal != null
                          ? formatarMetricaPeso({ kind: "known", value: avaliacao.calculado.pesoTotal })
                          : "—"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Valor dos animais</span>
                      <span className="font-medium tabular-nums">{formatMoney(avaliacao.calculado.valorAnimais)}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Frete</span>
                      <span className="tabular-nums">{formatMoney(avaliacao.calculado.frete)}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Outros custos</span>
                      <span className="tabular-nums">{formatMoney(avaliacao.calculado.outrosCustos)}</span>
                    </div>
                    <div className="flex justify-between gap-4 pt-2 border-t border-gray-100 text-gray-900 font-semibold">
                      <span>Custo total</span>
                      <span className="tabular-nums">{formatMoney(avaliacao.calculado.custoTotal)}</span>
                    </div>
                    <div className="flex justify-between gap-4 text-gray-500 pt-1">
                      <span>Custo médio/cabeça</span>
                      <span className="tabular-nums">
                        {avaliacao.calculado.custoMedioCabeca != null
                          ? formatMoney(avaliacao.calculado.custoMedioCabeca)
                          : "—"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4 text-gray-500">
                      <span>Custo médio/kg</span>
                      <span className="tabular-nums">
                        {avaliacao.calculado.custoMedioKg != null
                          ? formatMoney(avaliacao.calculado.custoMedioKg)
                          : "—"}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded shadow-sm">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="text-[#4ECDC4]" style={estiloSecao}>Condições de pagamento</h2>
              </div>
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap gap-2">
                  {CONDICAO_RECEBIMENTO_VENDA_OPCOES.map(opcao => {
                    const ativa = condicaoPagamento.condicao === opcao.value;
                    return (
                      <button
                        key={opcao.value}
                        type="button"
                        onClick={() => setCondicaoPagamento(prev => aplicarCondicaoNovaVenda(prev, opcao.value, {
                          dataVenda: data,
                          valorTotal: totalOficialCondicao,
                        }))}
                        className={`px-3 py-1.5 rounded-full text-[13px] font-semibold border transition-colors ${
                          ativa
                            ? "bg-[#4ECDC4] text-gray-900 border-[#4ECDC4]"
                            : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
                        }`}
                        aria-pressed={ativa}
                      >
                        {opcao.label}
                      </button>
                    );
                  })}
                </div>

                {condicaoPagamento.condicao === "a_vista" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <FormLabel>Valor total</FormLabel>
                      <FormInput
                        variant="light"
                        readOnly
                        value={formatarValorOficialNovaVenda(totalOficialCondicao)}
                        onChange={() => {}}
                      />
                    </div>
                    <div>
                      <FormLabel>Parcelas</FormLabel>
                      <FormInput variant="light" readOnly value="1" onChange={() => {}} />
                    </div>
                    <div>
                      <FormLabel>Vencimento</FormLabel>
                      <FormInput
                        variant="light"
                        readOnly
                        value={data.split("-").reverse().join("/")}
                        onChange={() => {}}
                      />
                    </div>
                  </div>
                ) : null}

                {condicaoPagamento.condicao === "a_prazo" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <FormLabel>Valor total</FormLabel>
                      <FormInput
                        variant="light"
                        readOnly
                        value={formatarValorOficialNovaVenda(totalOficialCondicao)}
                        onChange={() => {}}
                      />
                    </div>
                    <div>
                      <FormLabel required>Vencimento</FormLabel>
                      <FormDatePicker
                        value={condicaoPagamento.linhas[0]?.vencimento ?? ""}
                        onChange={v => setCondicaoPagamento(prev => atualizarLinhaParcelaNovaVenda(prev, 1, "vencimento", v))}
                        minHeight={34}
                      />
                    </div>
                  </div>
                ) : null}

                {condicaoPagamento.condicao === "parcelado" ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <FormLabel required>Quantidade de parcelas</FormLabel>
                        <input
                          type="number"
                          min={2}
                          max={60}
                          value={condicaoPagamento.quantidadeParcelas}
                          onChange={e => setCondicaoPagamento(prev => aplicarQuantidadeParcelasNovaVenda(
                            prev,
                            Number(e.target.value),
                            totalOficialCondicao,
                          ))}
                          className={`${formControlFlatCls} bg-white outline-none`}
                        />
                      </div>
                      <div>
                        <FormLabel>Total parcelado</FormLabel>
                        <FormInput
                          variant="light"
                          readOnly
                          value={formatarCentavosNovaVenda(resumoParcelas.somaCentavos)}
                          onChange={() => {}}
                        />
                      </div>
                      <div>
                        <FormLabel>Diferença</FormLabel>
                        <FormInput
                          variant="light"
                          readOnly
                          value={formatarCentavosNovaVenda(resumoParcelas.restanteCentavos)}
                          onChange={() => {}}
                        />
                      </div>
                    </div>
                    {mensagemDiferencaParcelasNovaVenda(resumoParcelas.restanteCentavos) ? (
                      <p className="text-[12px] text-amber-800">{mensagemDiferencaParcelasNovaVenda(resumoParcelas.restanteCentavos)}</p>
                    ) : null}
                    <div className="border border-gray-100 rounded overflow-x-auto bg-white">
                      <table className="w-full text-[13px]">
                        <thead className="bg-gray-50 border-b border-gray-200">
                          <tr>
                            <th className="px-3 py-2 text-left text-[12px] font-medium text-gray-500">Nº</th>
                            <th className="px-3 py-2 text-left text-[12px] font-medium text-gray-500">Vencimento</th>
                            <th className="px-3 py-2 text-right text-[12px] font-medium text-gray-500">Valor</th>
                          </tr>
                        </thead>
                        <tbody>
                          {condicaoPagamento.linhas.map(linha => (
                            <tr key={linha.numero} className="border-t border-gray-50">
                              <td className="px-3 py-1.5 text-gray-700">{linha.numero}</td>
                              <td className="px-3 py-1.5">
                                <FormDatePicker
                                  value={linha.vencimento}
                                  onChange={v => setCondicaoPagamento(prev => atualizarLinhaParcelaNovaVenda(prev, linha.numero, "vencimento", v))}
                                  minHeight={34}
                                />
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  value={linha.valor}
                                  onChange={e => setCondicaoPagamento(prev => atualizarLinhaParcelaNovaVenda(prev, linha.numero, "valor", e.target.value))}
                                  className="w-full text-right border border-gray-200 rounded px-2 py-1"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                {condicaoPagamento.condicao === "definir_depois" ? (
                  <p className="text-[13px] text-gray-600 leading-relaxed">
                    {MSG_COMPRA_DEFINIR_DEPOIS_ORIENTACAO}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded shadow-sm">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="text-[#4ECDC4]" style={estiloSecao}>Documentos</h2>
              </div>
              <div className="p-5 space-y-3">
                {([
                  { tipo: "gta" as const, label: "GTA", arquivo: arquivoGta },
                  { tipo: "nota_fiscal" as const, label: "Nota Fiscal", arquivo: arquivoNf },
                ]).map(slot => {
                  const existente = detalheQuery.data?.documentos?.find(doc => doc.tipo === slot.tipo);
                  const inputId = `nova-compra-anexo-${slot.tipo}`;
                  return (
                    <div key={slot.tipo} className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[12px] text-gray-500">{slot.label}</p>
                        <p className="text-[14px] font-medium text-gray-800 truncate">
                          {slot.arquivo?.name || existente?.nomeOriginal || "Nenhum arquivo anexado"}
                        </p>
                      </div>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => document.getElementById(inputId)?.click()}
                          className="px-3 min-h-[32px] rounded-lg border border-gray-200 text-[13px] font-medium text-gray-700 hover:bg-gray-50"
                        >
                          {slot.arquivo || existente ? "Trocar PDF" : "Anexar PDF"}
                        </button>
                        <input
                          id={inputId}
                          type="file"
                          accept="application/pdf,.pdf"
                          tabIndex={-1}
                          className="absolute h-0 w-0 opacity-0"
                          onChange={evento => lerArquivoEscolhido(evento, arquivo => escolherDocumento(slot.tipo, arquivo))}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

        <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setLocation(COMPRA_VENDA_COMPRAS_PATH)}
            disabled={salvando}
            className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            style={estiloBotao}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={salvando}
            onClick={() => void confirmar()}
            className="inline-flex items-center px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 disabled:opacity-50 transition-opacity hover:opacity-90"
            style={{ backgroundColor: FD_PRIMARY, ...estiloBotao }}
          >
            {salvando ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Salvando...
              </>
            ) : (
              editando ? "Salvar alterações" : "Confirmar Compra"
            )}
          </button>
        </div>
      </div>
    </AppLayout>
  );
}
