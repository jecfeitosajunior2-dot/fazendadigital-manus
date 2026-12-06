import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormSelect, formControlFlatCls } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { MSG_FIN_PARCELA_COM_RECEBIMENTO, MSG_FIN_VALOR_POSITIVO } from "@shared/financeiroNucleo";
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
  contasAReceberParcelaPath,
  contasAReceberVoltarPath,
  idTituloContasAReceber,
  type TituloV2DetalheOficial,
} from "@/lib/contasAReceberListagem";
import {
  MSG_NAO_E_CONTA_A_RECEBER,
  MSG_NENHUM_RECEBIMENTO_REGISTRADO,
  MSG_TITULO_NAO_ENCONTRADO,
  rotuloSituacaoEventoRecebimento,
  rotuloSituacaoParcelaReceber,
} from "@/lib/contasAReceberDetalhe";
import type { EventoHistoricoPagamentoOficial } from "@/lib/contasAPagarDetalhe";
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

export default function ContasAReceberParcelaPage() {
  const params = useParams<{ id: string; parcelaId: string }>();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const tituloId = idTituloContasAReceber(params.id);
  const parcelaId = idTituloContasAReceber(params.parcelaId);
  const hojeISO = formatDateInputLocal();
  const consultaVolta = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const veioDaFicha = consultaVolta.get("origem") === "ficha";
  const modoEditar = consultaVolta.get("editar") === "1";
  consultaVolta.delete("origem");
  const voltarPara = veioDaFicha && tituloId != null
    ? contasAReceberFichaPath(tituloId, consultaVolta.toString())
    : contasAReceberVoltarPath(search, hojeISO);
  const voltar = () => setLocation(voltarPara);
  const irParaLeitura = () => {
    if (tituloId == null || parcelaId == null) {
      voltar();
      return;
    }
    setLocation(contasAReceberParcelaPath(tituloId, parcelaId, search));
  };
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
  const hidratou = useRef(false);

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
  const historicoQuery = trpc.financeiroV2.tituloHistoricoPagamentos.useQuery(
    { tituloId: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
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
    const gravados = (complemento?.anexosParcela ?? []).map(anexo => ({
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
      irParaLeitura();
    },
    onError: erro => {
      toast.error(mensagemErroDefinirParcelasReceber(erro.data?.code, erro.message));
    },
  });

  const escolherArquivoDaLinha = async (chave: string, lista: FileList | null) => {
    const arquivo = lista?.[0];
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
    const variasParcelas = titulo.parcelas.length > 1;
    salvarParcela.mutate({
      tituloId: titulo.id,
      parcelaId: parcela.id,
      descricao: descricao.trim(),
      observacoes: observacoes.trim() || null,
      valorParcela: valorLido.valor,
      vencimento,
      formaPagamento: forma === "nenhuma" ? null : forma,
      contaRecebimentoId: contaId === "nenhuma" ? null : Number(contaId),
      ...(variasParcelas ? {
        anexos: anexos.filter(anexo => anexo.storagePath).map(anexo => ({
          nome: anexo.nome,
          storagePath: anexo.storagePath,
          tipo: anexo.tipo,
        })),
      } : {}),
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
  } else if (titulo.tipo !== "receber") {
    corpo = <Aviso texto={MSG_NAO_E_CONTA_A_RECEBER} />;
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
    const situacaoParcela = rotuloSituacaoParcelaReceber(parcela, titulo, hojeISO);
    const eventosDesta = ((historicoQuery.data?.eventos ?? []) as EventoHistoricoPagamentoOficial[])
      .filter(evento => (evento.alocacoesDesteTitulo ?? []).some(alocacao => alocacao.parcelaId === parcela.id));
    if (!modoEditar) {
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
          observacoes={titulo.observacoes ?? ""}
          anexosLancamento={complementoQuery.data?.anexos ?? []}
          anexosParcela={complementoQuery.data?.anexosParcela ?? []}
          eventos={eventosDesta}
          historicoCarregando={historicoQuery.isLoading}
          onVerLancamento={() => setLocation(contasAReceberFichaPath(titulo.id, search))}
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
            onClick={() => setLocation(contasAReceberLancamentoPath(titulo.id, parcela.id, search))}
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
            <Campo label="Cliente"><CaixaTravada texto={nomeCliente} /></Campo>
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
          {recebida ? <p className="text-[13px] text-amber-800">{MSG_FIN_PARCELA_COM_RECEBIMENTO}</p> : null}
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
              <FormSelect variant="light" value={forma} onChange={setForma} placeholder="Selecione">
                <SelectItem value="nenhuma">Selecione</SelectItem>
                {FORMAS_RECEITA.map(item => (
                  <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>
                ))}
              </FormSelect>
            </Campo>
            <Campo label="Conta de recebimento">
              <CampoBusca
                value={contaId === "nenhuma" ? "" : contaId}
                placeholder="Digite a conta"
                opcoes={contas.map(conta => ({ id: String(conta.id), nome: conta.nome }))}
                onChange={id => setContaId(id || "nenhuma")}
              />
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
              {(complementoQuery.data?.anexos ?? []).length > 0 ? (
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
              {variasParcelas ? (
              <div className="space-y-3">
                <p className="text-[13px] font-medium text-gray-700">Desta parcela</p>
              {anexos.map((linha, indice) => (
                <div key={linha.chave} className="flex flex-wrap items-end gap-3">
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
                    <label
                      className={`inline-flex h-[34px] items-center gap-2 rounded border border-gray-200 bg-white px-3 text-[13px] font-semibold ${guardarAnexo.isPending ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                      style={{ color: FD_PRIMARY }}
                    >
                      <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Escolher arquivo
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        className="sr-only"
                        disabled={guardarAnexo.isPending}
                        onChange={evento => {
                          void escolherArquivoDaLinha(linha.chave, evento.target.files);
                          evento.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  <div className="w-[220px] max-w-full">
                    {indice === 0 ? (
                      <Campo label="Tipo de anexo">
                        <FormSelect
                          variant="light"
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
              ) : null}
            </div>
          )}
          {erroGeral ? (
            <p className="text-[13px] text-red-600">{erroGeral}</p>
          ) : null}
        </div>

        <div className="pt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={irParaLeitura}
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
  observacoes,
  anexosLancamento,
  anexosParcela,
  eventos,
  historicoCarregando,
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
  observacoes: string;
  anexosLancamento: AnexoLeitura[];
  anexosParcela: AnexoLeitura[];
  eventos: EventoHistoricoPagamentoOficial[];
  historicoCarregando: boolean;
  onVerLancamento: () => void;
}) {
  const titulo = total > 1 ? `Detalhes da parcela ${numero}/${total}` : "Detalhes da parcela";
  return (
    <div className="space-y-5">
      <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
          {titulo}
        </h1>
        <button
          type="button"
          onClick={onVerLancamento}
          className="inline-flex items-center px-4 min-h-[44px] rounded-full border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
          style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
        >
          Ver o lançamento
        </button>
      </div>

      <section className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
        <h2 className="mb-4 text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
          Informações do lançamento
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CampoLeitura rotulo="Cliente">{cliente}</CampoLeitura>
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
          <CampoLeitura rotulo="Valor recebido">{recebido}</CampoLeitura>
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

      <section className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
        <h2 className="mb-3 text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
          Recebimentos
        </h2>
        {historicoCarregando ? (
          <p className="text-[13px] text-gray-400">Carregando histórico de recebimentos...</p>
        ) : eventos.length === 0 ? (
          <p className="text-[13px] text-gray-600">{MSG_NENHUM_RECEBIMENTO_REGISTRADO}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {eventos.map(evento => {
              const alocacao = evento.alocacoesDesteTitulo.find(item => item.parcelaNumero === numero);
              const valorEvento = alocacao ? dinheiroParcela(alocacao.valorCaixaAlocado) : dinheiroParcela(evento.valorAlocadoNesteTitulo);
              return (
                <li key={evento.liquidacaoId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
                  <span className="text-gray-800">{formatDateBR(evento.dataLiquidacao)}</span>
                  <span className="text-gray-600">{evento.contaNome || "—"}</span>
                  <span className="tabular-nums text-gray-800">{valorEvento}</span>
                  <span style={{ color: corSituacaoLeitura(rotuloSituacaoEventoRecebimento(evento)) }}>
                    {rotuloSituacaoEventoRecebimento(evento)}
                  </span>
                </li>
              );
            })}
          </ul>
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
  if (texto === "Cancelado" || texto === "Recebimento estornado" || texto === "Estorno de recebimento") return "#6B7280";
  if (texto === "Recebida" || texto === "Recebimento") return "#16A34A";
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
