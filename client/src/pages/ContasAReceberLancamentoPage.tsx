import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormSelect, formCheckboxCls, formControlFlatCls } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { formatDateInputLocal } from "@/lib/date-utils";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { centavosNaProporcao, fromCentavos, toCentavos } from "@shared/financeiroMoeda";
import { MSG_FIN_FAZENDA_OBRIGATORIA, MSG_FIN_VALOR_POSITIVO } from "@shared/financeiroNucleo";
import {
  MAX_ANEXOS_RECEITA,
  MSG_RECEITA_COMPLEMENTO_NAO_ENTROU,
  TIPOS_ANEXO_RECEITA,
} from "@shared/receitaComplemento";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { formatarValorDigitadoDeOficial, parseValorParcela } from "@/lib/contasAPagarCondicao";
import {
  contasAReceberFichaPath,
  contasAReceberParcelaPath,
  contasAReceberVoltarPath,
  idTituloContasAReceber,
  type TituloV2DetalheOficial,
} from "@/lib/contasAReceberListagem";
import {
  FINANCEIRO_CONTAS_A_PAGAR_PATH,
  contasAPagarFichaPath,
  contasAPagarParcelaPath,
  contasAPagarVoltarPath,
} from "@/lib/contasAPagarListagem";
import {
  MSG_DESPESA_FORNECEDOR,
  categoriasParaDespesa,
  fornecedoresAtivosDespesa,
} from "@/lib/contasAPagarDespesa";
import {
  MSG_NAO_E_CONTA_A_RECEBER,
  MSG_TITULO_NAO_ENCONTRADO,
} from "@/lib/contasAReceberDetalhe";
import { parcelaTemRecebimento } from "@/lib/contasAReceberCondicao";
import {
  MSG_RECEITA_CATEGORIA,
  MSG_RECEITA_CATEGORIA_UNICA,
  MSG_RECEITA_DATA,
  MSG_RECEITA_PAGADOR,
  MSG_RECEITA_RATEIO,
  categoriasParaReceita,
  categoriasLivresNoRateio,
  definirPorcentagemDaParte,
  definirValorDaParte,
  erroRateioReceita,
  juntarApropriacoesPorCategoria,
  nomeCategoriaReceita,
  MAX_PARCELAS_RECEITA,
  OPCAO_PARCELAMENTO_MAIS,
  PARCELA_RECEITA_LIVRE,
  PARCELAS_RECEITA,
  pagadoresAtivosReceita,
  parteRateioVazia,
  resumoCentrosDaCategoria,
  rotuloParcelamentoReceita,
  type CategoriaReceitaOpcao,
  type CentroReceitaOpcao,
  type ParteRateioReceita,
  type RascunhoReceitaManual,
} from "@/lib/contasAReceberReceita";
import { Campo, CampoBusca, CampoValor } from "./ContasAReceberNovaPage";

const ROTULO = "Editar lançamento";
const MSG_SALVO = "Lançamento atualizado.";

type LinhaApropriacao = {
  categoriaId?: number | null;
  centroCustoId?: number | null;
  valor: string | number;
};

type LinhaAnexo = { chave: string; tipo: string; nome: string; storagePath: string; tamanho: number | null };

function linhaAnexoVazia(): LinhaAnexo {
  return {
    chave: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    tipo: "outros",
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

function apropriacoesDoTitulo(titulo: TituloV2DetalheOficial): LinhaApropriacao[] {
  const extra = titulo as TituloV2DetalheOficial & { apropriacoes?: LinhaApropriacao[] };
  return extra.apropriacoes ?? [];
}

function textoData(iso: string | null | undefined): string {
  const dia = (iso ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return "—";
  const [ano, mes, d] = dia.split("-");
  return `${d}/${mes}/${ano}`;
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

export default function ContasAReceberLancamentoPage() {
  const params = useParams<{ id: string }>();
  const search = useSearch();
  const [pathname, setLocation] = useLocation();
  const ehPagar = pathname.startsWith(FINANCEIRO_CONTAS_A_PAGAR_PATH);
  const tituloId = idTituloContasAReceber(params.id);
  const hojeISO = formatDateInputLocal();
  const consultaBusca = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const parcelaOrigem = idTituloContasAReceber(consultaBusca.get("parcela") ?? undefined);
  const veioDaFicha = consultaBusca.get("origem") === "ficha";
  consultaBusca.delete("parcela");
  consultaBusca.delete("origem");
  const fichaPath = ehPagar ? contasAPagarFichaPath : contasAReceberFichaPath;
  const parcelaPath = ehPagar ? contasAPagarParcelaPath : contasAReceberParcelaPath;
  const voltarLista = ehPagar ? contasAPagarVoltarPath : contasAReceberVoltarPath;
  const leituraParcela = parcelaOrigem != null && tituloId != null
    ? parcelaPath(tituloId, parcelaOrigem, consultaBusca.toString())
    : null;
  const voltarPara = leituraParcela != null
    ? `${leituraParcela}${leituraParcela.includes("?") ? "&" : "?"}editar=1`
    : veioDaFicha && tituloId != null
      ? fichaPath(tituloId, consultaBusca.toString())
      : voltarLista(consultaBusca.toString(), hojeISO);
  const voltar = () => setLocation(voltarPara);
  const utils = trpc.useUtils();
  const [rateio, setRateio] = useState(false);
  const [categoriaId, setCategoriaId] = useState("");
  const [centroId, setCentroId] = useState("");
  const [partes, setPartes] = useState<ParteRateioReceita[]>([]);
  const [pessoaId, setPessoaId] = useState("");
  const [fazendaId, setFazendaId] = useState("");
  const [dataCompetencia, setDataCompetencia] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valorTexto, setValorTexto] = useState("");
  const [quantidade, setQuantidade] = useState(1);
  const [textoMais, setTextoMais] = useState("");
  const [erro, setErro] = useState("");
  const [anexos, setAnexos] = useState<LinhaAnexo[]>([linhaAnexoVazia()]);
  const hidratou = useRef(false);
  const baseRateio = useRef<{ totalCentavos: number; partes: ParteRateioReceita[] } | null>(null);
  const numeroVolta = useRef<number | null>(null);

  const consulta = trpc.financeiroV2.titulosGet.useQuery(
    { id: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const pessoasQuery = trpc.pessoas.list.useQuery();
  const complementoQuery = trpc.financeiroV2.titulosComplementoReceita.useQuery(
    { tituloId: tituloId ?? 0 },
    { enabled: tituloId != null },
  );
  const guardarAnexo = trpc.financeiroV2.receitaAnexoGuardar.useMutation();
  const titulo = consulta.data as TituloV2DetalheOficial | undefined;
  const apropriacoes = titulo ? apropriacoesDoTitulo(titulo) : [];

  const lembrarBase = (total: string, linhas: ParteRateioReceita[]) => {
    const lido = parseValorParcela(total);
    if (!lido.ok) return;
    baseRateio.current = { totalCentavos: toCentavos(lido.valor), partes: linhas };
  };

  const gravarPartes = (linhas: ParteRateioReceita[], total = valorTexto) => {
    setPartes(linhas);
    lembrarBase(total, linhas);
  };

  const partesNoNovoTotal = (total: string): ParteRateioReceita[] => {
    const lido = parseValorParcela(total);
    const base = baseRateio.current;
    if (!lido.ok || !base || base.totalCentavos <= 0) return base?.partes ?? partes;
    const novoTotal = toCentavos(lido.valor);
    if (novoTotal === base.totalCentavos) return base.partes;
    const origem = base.partes.map(parte => {
      const valor = parseValorParcela(parte.valor);
      return valor.ok ? toCentavos(valor.valor) : 0;
    });
    const novos = centavosNaProporcao(origem, novoTotal);
    return base.partes.map((parte, indice) => definirValorDaParte(
      parte,
      formatarValorDigitadoDeOficial(fromCentavos(novos[indice] ?? 0)),
      total,
    ));
  };

  useEffect(() => {
    if (!titulo || !complementoQuery.isSuccess || hidratou.current) return;
    hidratou.current = true;
    const totalInicial = formatarValorDigitadoDeOficial(titulo.valorOriginal);
    setPessoaId(String(titulo.pessoaId));
    setFazendaId(titulo.fazendaOrigemId ? String(titulo.fazendaOrigemId) : "");
    setDataCompetencia(String(titulo.dataCompetencia).slice(0, 10));
    setDescricao(titulo.descricao);
    setValorTexto(totalInicial);
    const vezes = Math.max(1, titulo.parcelas.length);
    setQuantidade(vezes);
    setTextoMais(vezes >= PARCELA_RECEITA_LIVRE ? String(vezes) : "");
    const gravados = (complementoQuery.data?.anexos ?? []).map(anexo => ({
      chave: String(anexo.id),
      nome: anexo.nomeOriginal,
      storagePath: anexo.storagePath,
      tipo: anexo.tipo || "outros",
      tamanho: null as number | null,
    }));
    setAnexos(gravados.length > 0 ? gravados : [linhaAnexoVazia()]);
    const juntas = juntarApropriacoesPorCategoria(apropriacoes);
    if (juntas.length > 1) {
      const mapeadas = juntas.map(linha => definirValorDaParte(
        parteRateioVazia(linha.categoriaId, linha.centroCustoId),
        linha.valor,
        totalInicial,
      ));
      setRateio(true);
      setPartes(mapeadas);
      baseRateio.current = { totalCentavos: toCentavos(titulo.valorOriginal), partes: mapeadas };
      return;
    }
    const linha = juntas[0];
    setCategoriaId(linha?.categoriaId ?? "");
    setCentroId(linha?.centroCustoId ?? "");
  }, [apropriacoes, complementoQuery.data, complementoQuery.isSuccess, titulo]);

  const salvarLancamento = trpc.financeiroV2.titulosAtualizarLancamentoReceita.useMutation({
    onSuccess: async (salvo) => {
      const prontos = anexos.filter(item => item.storagePath);
      if (prontos.length > 0 && salvo.anexosSalvos !== prontos.length) {
        toast.error(MSG_RECEITA_COMPLEMENTO_NAO_ENTROU);
      } else {
        toast.success(MSG_SALVO);
      }
      await Promise.all([
        utils.financeiroV2.titulosGet.invalidate(),
        utils.financeiroV2.titulosList.invalidate(),
        utils.financeiroV2.titulosComplementoReceita.invalidate(),
      ]);
      const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
      const abertoPelaFicha = params.get("origem") === "ficha" && parcelaOrigem == null;
      params.delete("parcela");
      params.delete("origem");
      if (abertoPelaFicha && tituloId != null) {
        setLocation(fichaPath(tituloId, params.toString()));
        return;
      }
      const destino = salvo.parcelas.find(item => item.id === parcelaOrigem)
        ?? salvo.parcelas.find(item => item.numero === numeroVolta.current)
        ?? salvo.parcelas[0];
      if (destino && tituloId != null) {
        setLocation(parcelaPath(tituloId, destino.id, params.toString()));
        return;
      }
      setLocation(voltarPara);
    },
    onError: falha => {
      toast.error(falha.message || "Não foi possível atualizar o lançamento.");
    },
  });

  const listaCategorias = (categoriasQuery.data ?? []) as CategoriaReceitaOpcao[];
  const categorias = ehPagar
    ? categoriasParaDespesa(listaCategorias)
    : categoriasParaReceita(listaCategorias);
  const centros = ((centrosQuery.data ?? []) as CentroReceitaOpcao[])
    .filter(centro => centro.ativo)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const nomeFazenda = (fazendasQuery.data ?? []).find(fazenda => String(fazenda.id) === fazendaId)?.nome
    || (fazendasQuery.data ?? []).find(fazenda => fazenda.id === titulo?.fazendaOrigemId)?.nome
    || "—";
  const totalTexto = valorTexto || (titulo ? formatarValorDigitadoDeOficial(titulo.valorOriginal) : "");
  const pessoasLista = pessoasQuery.data ?? [];
  const pagadores = ehPagar
    ? fornecedoresAtivosDespesa(pessoasLista.filter(pessoa => pessoa.tipo === "fornecedor"))
    : pagadoresAtivosReceita(pessoasLista);
  const opcoesCategoria = categorias.map(categoria => ({
    id: String(categoria.id),
    nome: nomeCategoriaReceita(categoria, (categoriasQuery.data ?? []) as CategoriaReceitaOpcao[]),
  }));
  const opcoesCentro = centros.map(centro => ({ id: String(centro.id), nome: centro.nome }));
  const resumo = resumoCentrosDaCategoria(
    partes.map(parte => ({ centroCustoId: "", valor: parte.valor, porcentagem: "" })),
    totalTexto,
  );

  const salvar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!titulo || salvarLancamento.isPending) return;
    const descricaoLimpa = descricao.trim();
    if (!descricaoLimpa) {
      setErro("Informe a descrição.");
      return;
    }
    if (!pessoaId) {
      setErro(ehPagar ? MSG_DESPESA_FORNECEDOR : MSG_RECEITA_PAGADOR);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataCompetencia)) {
      setErro(MSG_RECEITA_DATA);
      return;
    }
    const valor = parseValorParcela(valorTexto);
    if (!valor.ok) {
      setErro(MSG_FIN_VALOR_POSITIVO);
      return;
    }
    if (quantidade < 1 || quantidade > 60) {
      setErro("Informe o parcelamento.");
      return;
    }
    if (!fazendaId) {
      setErro(MSG_FIN_FAZENDA_OBRIGATORIA);
      return;
    }
    const linhas = rateio ? partesNoNovoTotal(valorTexto) : [];
    let itens: Array<{ valor: number; categoriaId: number; centroCustoId: number | null }>;
    if (!rateio) {
      if (!categoriaId) {
        setErro("Informe a categoria.");
        return;
      }
      itens = [{
        valor: valor.valor,
        categoriaId: Number(categoriaId),
        centroCustoId: centroId ? Number(centroId) : null,
      }];
    } else {
      const aviso = erroRateioReceita({
        rateio: true,
        valorOriginal: valorTexto,
        partes: linhas,
      } as RascunhoReceitaManual);
      if (aviso) {
        setErro(aviso === MSG_RECEITA_CATEGORIA || aviso === MSG_RECEITA_CATEGORIA_UNICA ? aviso : MSG_RECEITA_RATEIO);
        return;
      }
      itens = linhas.flatMap(parte => {
        const lido = parseValorParcela(parte.valor);
        if (!lido.ok || !parte.categoriaId) return [];
        return [{
          valor: lido.valor,
          categoriaId: Number(parte.categoriaId),
          centroCustoId: parte.centroCustoId ? Number(parte.centroCustoId) : null,
        }];
      });
    }
    setErro("");
    numeroVolta.current = titulo.parcelas.find(item => item.id === parcelaOrigem)?.numero ?? null;
    salvarLancamento.mutate({
      tituloId: titulo.id,
      descricao: descricaoLimpa,
      pessoaId: Number(pessoaId),
      dataCompetencia,
      valorOriginal: valor.valor,
      quantidadeParcelas: quantidade,
      fazendaOrigemId: Number(fazendaId),
      itens,
      anexos: anexos.filter(item => item.storagePath).map(item => ({
        nome: item.nome,
        storagePath: item.storagePath,
        tipo: item.tipo,
      })),
    });
  };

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
    } catch (falha) {
      const erroAnexo = falha as { message?: string };
      toast.error(erroAnexo.message || "Não foi possível guardar o anexo.");
    }
  };

  const ligarRateio = (ligado: boolean) => {
    setRateio(ligado);
    if (!ligado) return;
    if (partes.length > 0) {
      lembrarBase(totalTexto, partes);
      return;
    }
    gravarPartes([definirValorDaParte(parteRateioVazia(categoriaId, centroId), totalTexto, totalTexto)], totalTexto);
  };

  let corpo: ReactNode;
  if (tituloId == null) {
    corpo = <Aviso texto={MSG_TITULO_NAO_ENCONTRADO} />;
  } else if (consulta.isLoading) {
    corpo = <Aviso texto="Preparando formulário..." />;
  } else if (consulta.isError || !titulo) {
    corpo = <Aviso texto={MSG_TITULO_NAO_ENCONTRADO} />;
  } else if (ehPagar ? titulo.tipo !== "pagar" : titulo.tipo !== "receber") {
    corpo = <Aviso texto={ehPagar ? "Este registro não é uma conta a pagar." : MSG_NAO_E_CONTA_A_RECEBER} />;
  } else {
    const travado = titulo.parcelas.some(parcela => parcelaTemRecebimento(parcela));
    const primeiraParcela = [...titulo.parcelas].sort((a, b) => a.numero - b.numero)[0];
    const textoParcelamento = rotuloParcelamentoReceita({
      quantidade,
      dataCompetencia: dataCompetencia || titulo.dataCompetencia,
      vencimento: primeiraParcela?.vencimento,
    });
    const opcaoUnica = textoParcelamento === "1x" ? "1" : "avista";
    const opcoesCliente = pagadores.map(pessoa => ({ id: String(pessoa.id), nome: pessoa.nome }));
    if (pessoaId && !opcoesCliente.some(opcao => opcao.id === pessoaId)) {
      opcoesCliente.unshift({ id: pessoaId, nome: titulo.contraparteNomeSnapshot || (ehPagar ? "Fornecedor" : "Cliente") });
    }
    const opcoesFazenda = fazendasParaLancamento(fazendasQuery.data ?? []).map(fazenda => ({
      id: String(fazenda.id),
      nome: fazenda.nome,
    }));
    if (fazendaId && !opcoesFazenda.some(opcao => opcao.id === fazendaId)) {
      opcoesFazenda.unshift({ id: fazendaId, nome: nomeFazenda === "—" ? "Fazenda" : nomeFazenda });
    }
    corpo = (
      <form onSubmit={salvar} noValidate>
        <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4">
          <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
            {ROTULO}
          </h1>
        </div>
        <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4">
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Informações do lançamento
          </h2>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label={ehPagar ? "Fornecedor" : "Cliente"} erro={erro === (ehPagar ? MSG_DESPESA_FORNECEDOR : MSG_RECEITA_PAGADOR) ? erro : undefined}>
              {travado ? <CaixaTravada texto={titulo.contraparteNomeSnapshot || "—"} /> : (
                <CampoBusca required value={pessoaId} placeholder="Digite o nome" opcoes={opcoesCliente} onChange={setPessoaId} />
              )}
            </Campo>
            <Campo label="Fazenda" erro={erro === MSG_FIN_FAZENDA_OBRIGATORIA ? erro : undefined}>
              {travado ? <CaixaTravada texto={nomeFazenda} /> : (
                <CampoBusca required value={fazendaId} placeholder="Digite a fazenda" opcoes={opcoesFazenda} onChange={setFazendaId} />
              )}
            </Campo>
            <Campo label="Data de emissão" erro={erro === MSG_RECEITA_DATA ? erro : undefined}>
              {travado ? <CaixaTravada texto={textoData(dataCompetencia || titulo.dataCompetencia)} /> : (
                <FormDatePicker variant="light" required value={dataCompetencia} onChange={setDataCompetencia} />
              )}
            </Campo>
          </div>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label="Descrição" erro={erro === "Informe a descrição." ? erro : undefined}>
              <FormInput variant="light" required value={descricao} onChange={setDescricao} />
            </Campo>
            <Campo label="Parcelamento">
              {travado ? <CaixaTravada texto={textoParcelamento} /> : (
                <FormSelect
                  variant="light"
                  value={quantidade >= PARCELA_RECEITA_LIVRE ? OPCAO_PARCELAMENTO_MAIS : quantidade > 1 ? String(quantidade) : opcaoUnica}
                  onChange={opcao => {
                    if (opcao === OPCAO_PARCELAMENTO_MAIS) {
                      const atual = quantidade >= PARCELA_RECEITA_LIVRE ? quantidade : PARCELA_RECEITA_LIVRE;
                      setQuantidade(atual);
                      setTextoMais(String(atual));
                      return;
                    }
                    if (opcao === "avista" || opcao === "1") {
                      setQuantidade(1);
                      return;
                    }
                    setQuantidade(Number(opcao));
                  }}
                >
                  <SelectItem value="avista">À vista</SelectItem>
                  <SelectItem value="1">1x</SelectItem>
                  {PARCELAS_RECEITA.map(vezes => (
                    <SelectItem key={vezes} value={String(vezes)}>{vezes}x</SelectItem>
                  ))}
                  <SelectItem value={OPCAO_PARCELAMENTO_MAIS}>Mais de 12x</SelectItem>
                </FormSelect>
              )}
            </Campo>
            <Campo label="Valor total">
              {travado ? <CaixaTravada texto={formatCurrencyBrl(String(toCentavos(titulo.valorOriginal)))} /> : (
                <CampoValor
                  required
                  value={valorTexto}
                  onChange={setValorTexto}
                  onBlur={formatado => {
                    setValorTexto(formatado);
                    if (!rateio) return;
                    setPartes(partesNoNovoTotal(formatado));
                  }}
                />
              )}
            </Campo>
          </div>
          {!travado && quantidade >= PARCELA_RECEITA_LIVRE ? (
            <div className="w-[180px] max-w-full">
              <Campo label="Quantidade">
                <FormInput
                  variant="light"
                  inputMode="numeric"
                  value={textoMais}
                  onChange={valor => {
                    const digits = valor.replace(/\D/g, "").slice(0, 2);
                    if (digits !== "" && Number(digits) > MAX_PARCELAS_RECEITA) return;
                    setTextoMais(digits);
                    const lida = Number(digits);
                    if (lida >= PARCELA_RECEITA_LIVRE && lida <= MAX_PARCELAS_RECEITA) setQuantidade(lida);
                  }}
                  onBlur={valor => {
                    const lida = Number(String(valor).replace(/\D/g, ""));
                    const ajustada = lida > MAX_PARCELAS_RECEITA
                      ? MAX_PARCELAS_RECEITA
                      : lida >= PARCELA_RECEITA_LIVRE
                        ? lida
                        : PARCELA_RECEITA_LIVRE;
                    setTextoMais(String(ajustada));
                    setQuantidade(ajustada);
                  }}
                />
                <span className="mt-1 block text-[12px] text-gray-500">De {PARCELA_RECEITA_LIVRE} até {MAX_PARCELAS_RECEITA}</span>
              </Campo>
            </div>
          ) : null}
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label="Categoria">
              {rateio ? <CaixaTravada texto="Digite a categoria" /> : (
                <CampoBusca value={categoriaId} placeholder="Digite a categoria" opcoes={opcoesCategoria} onChange={setCategoriaId} />
              )}
            </Campo>
            <Campo label="Centro de custo">
              {rateio ? <CaixaTravada texto="Digite o centro de custo" /> : (
                <CampoBusca value={centroId} placeholder="Digite o centro de custo" opcoes={opcoesCentro} onChange={setCentroId} />
              )}
            </Campo>
            <label className="flex h-[34px] items-center gap-2 text-[13px] text-gray-700">
              <input type="checkbox" className={formCheckboxCls} checked={rateio} onChange={evento => ligarRateio(evento.target.checked)} />
              Habilitar rateio
            </label>
          </div>
          {rateio ? (
            <div className="space-y-4 border-t border-gray-200 pt-4">
              <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
                Categoria e centro de custo
              </h2>
              <div className="hidden gap-4 text-[13px] font-medium text-gray-700 sm:grid sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]">
                <span>Categoria</span>
                <span>Valor</span>
                <span>Porcentagem</span>
                <span>Centro de custo</span>
                <span />
              </div>
              {partes.map((parte, indice) => (
                <div key={indice} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]">
                  <Campo label="Categoria" rotuloMobile>
                    <CampoBusca
                      value={parte.categoriaId}
                      placeholder="Digite a categoria"
                      opcoes={categoriasLivresNoRateio(opcoesCategoria, partes, indice)}
                      onChange={id => gravarPartes(partes.map((item, posicao) => posicao === indice ? { ...item, categoriaId: id } : item))}
                    />
                  </Campo>
                  <Campo label="Valor" rotuloMobile>
                    <CampoValor
                      value={parte.valor}
                      onChange={valor => gravarPartes(partes.map((item, posicao) => posicao === indice ? definirValorDaParte(item, valor, totalTexto) : item))}
                    />
                  </Campo>
                  <Campo label="Porcentagem" rotuloMobile>
                    <div className={cn(formControlFlatCls, "flex items-center gap-1 bg-white")}>
                      <input
                        inputMode="decimal"
                        value={parte.porcentagem}
                        aria-label={`Porcentagem ${indice + 1}`}
                        className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800"
                        onChange={evento => gravarPartes(partes.map((item, posicao) => posicao === indice
                          ? definirPorcentagemDaParte(item, evento.target.value, totalTexto)
                          : item))}
                      />
                      <span className="text-[13px] text-gray-500">%</span>
                    </div>
                  </Campo>
                  <Campo label="Centro de custo" rotuloMobile>
                    <CampoBusca
                      value={parte.centroCustoId}
                      placeholder="Digite o centro de custo"
                      opcoes={opcoesCentro}
                      onChange={id => gravarPartes(partes.map((item, posicao) => posicao === indice ? { ...item, centroCustoId: id } : item))}
                    />
                  </Campo>
                  <div className="flex h-[34px] items-center">
                    {partes.length > 1 ? (
                      <button
                        type="button"
                        aria-label="Fechar categoria"
                        className="text-[13px] font-semibold text-gray-500 hover:text-gray-800"
                        onClick={() => gravarPartes(partes.filter((_, posicao) => posicao !== indice))}
                      >
                        X
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="text-[13px] font-semibold"
                style={{ color: FD_PRIMARY }}
                onClick={() => gravarPartes([...partes, parteRateioVazia()])}
              >
                Adicionar categoria
              </button>
              <div className="flex justify-end gap-8 border-t border-gray-100 pt-3 text-[13px] text-gray-700">
                <div className="text-right">
                  <span className="block text-gray-500">Restante do rateio</span>
                  <span>{resumo.restantePorcentagem || "0"}% · R$ {resumo.restante || "0,00"}</span>
                </div>
                <div className="text-right">
                  <span className="block text-gray-500">Total rateado</span>
                  <span className="font-semibold text-gray-900">R$ {resumo.totalRateado || "0,00"}</span>
                </div>
              </div>
            </div>
          ) : null}
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Anexo
          </h2>
          <div className="space-y-3">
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
                        onClick={() => setAnexos(atual => atual.map(item => item.chave === linha.chave ? { ...item, nome: "", storagePath: "", tamanho: null } : item))}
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
                      onClick={() => document.getElementById(`anexo-lancamento-${linha.chave}`)?.click()}
                    >
                      <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Escolher arquivo
                    </button>
                  )}
                  <input
                    id={`anexo-lancamento-${linha.chave}`}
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
                        value={linha.tipo || "outros"}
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
                      value={linha.tipo || "outros"}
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
                    onClick={() => setAnexos(atual => atual.length <= 1 ? [{ ...linhaAnexoVazia(), chave: linha.chave }] : atual.filter(item => item.chave !== linha.chave))}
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
              onClick={() => {
                if (anexos.length >= MAX_ANEXOS_RECEITA) return;
                setAnexos(atual => [...atual, linhaAnexoVazia()]);
              }}
            >
              Adicionar arquivo
            </button>
          </div>
          {erro ? <p className="text-[13px] text-red-600">{erro}</p> : null}
        </div>
        <div className="pt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={voltar}
            className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition-colors"
            style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            Voltar
          </button>
          <button
            type="submit"
            disabled={salvarLancamento.isPending}
            className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 transition-opacity disabled:opacity-50"
            style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            {salvarLancamento.isPending ? "Salvando..." : "Salvar"}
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

function CaixaTravada({ texto }: { texto: string }) {
  return (
    <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-400")} aria-disabled="true">
      {texto || "—"}
    </div>
  );
}

function Aviso({ texto }: { texto: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded shadow-sm p-8 text-center text-gray-500 text-[13px]">
      {texto}
    </div>
  );
}
