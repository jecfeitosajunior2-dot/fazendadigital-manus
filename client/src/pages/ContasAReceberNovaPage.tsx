import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { ChevronDown, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormSelect, formCheckboxCls, formControlFlatCls } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatDateInputLocal } from "@/lib/date-utils";
import { trpc } from "@/lib/trpc";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { contasAReceberDetalhePath, filtrosContasAReceberTodasDatas } from "@/lib/contasAReceberListagem";
import { pedidoLancamentoDoExtrato } from "@/lib/caixaBancosV2";
import {
  FORMAS_RECEITA,
  MAX_ANEXOS_RECEITA,
  TIPOS_ANEXO_RECEITA,
  MSG_RECEITA_CADASTRADA,
  MSG_RECEITA_COMPLEMENTO_NAO_ENTROU,
  MSG_RECEITA_CATEGORIA,
  MSG_RECEITA_CATEGORIA_UNICA,
  MSG_RECEITA_CENTRO,
  MSG_RECEITA_CENTRO_UNICO,
  MSG_RECEITA_CENTROS,
  MSG_RECEITA_OCUPADA,
  MSG_RECEITA_RATEIO,
  MSG_RECEITA_RATEIO_NAO_ENTROU,
  ajustarFazendaDaReceita,
  alternarRateioReceita,
  MAX_PARCELAS_RECEITA,
  OPCAO_PARCELAMENTO_MAIS,
  PARCELA_RECEITA_LIVRE,
  PARCELAS_RECEITA,
  aplicarParcelamentoReceita,
  definirPrimeiroVencimentoReceita,
  aplicarQuantidadeAcimaReceita,
  opcaoParcelamentoReceita,
  porcentagemDaParcela,
  valorDaPorcentagemParcela,
  apropriacaoDaReceita,
  caminhoListaApartirDaReceita,
  caminhoNovaFazendaReceita,
  caminhoNovaPessoaReceita,
  caminhoNovaReceita,
  caminhoRateioCentros,
  categoriasParaReceita,
  categoriasLivresNoRateio,
  centrosParaReceita,
  contasParaReceita,
  completarReceitaComRetorno,
  retornoReceitaAplicavel,
  textoDigitandoValor,
  textoFormatadoValor,
  definirPorcentagemDaParte,
  definirValorNaSequenciaReceita,
  definirValorDaParte,
  guardarRascunhoReceita,
  lerRascunhoReceita,
  limparRascunhoReceita,
  mensagemErroReceitaManual,
  nomeCategoriaReceita,
  resumoCentrosDaCategoria,
  novaChaveIdempotenciaTituloManual,
  pagadoresAtivosReceita,
  parteRateioVazia,
  pedidosAnexoParcela,
  rascunhoReceitaVazio,
  redistribuirParcelasReceita,
  validarReceitaManual,
  type AnexoReceitaRascunho,
  type ErrosReceitaManual,
  type RascunhoReceitaManual,
} from "@/lib/contasAReceberReceita";

function pessoaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("pessoaId")?.trim() ?? "";
}

function pesquisaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("q")?.trim() ?? "";
}

function fazendaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("fazendaId")?.trim() ?? "";
}

function textoParecido(valor: string): string {
  return valor.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

type LinhaAnexoReceita = {
  chave: string;
  tipo: string;
  nome: string;
  storagePath: string;
  tamanho: number | null;
};

function linhaAnexoVazia(): LinhaAnexoReceita {
  return {
    chave: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    tipo: "outros",
    nome: "",
    storagePath: "",
    tamanho: null,
  };
}

function linhasIniciaisAnexo(anexos: { nome: string; storagePath: string; tipo: string }[]): LinhaAnexoReceita[] {
  if (anexos.length === 0) return [linhaAnexoVazia()];
  return anexos.map(anexo => ({
    chave: anexo.storagePath,
    tipo: anexo.tipo || "outros",
    nome: anexo.nome,
    storagePath: anexo.storagePath,
    tamanho: null,
  }));
}

function reaisDoResumo(valor: string): string {
  const texto = valor.trim();
  if (!texto) return "0,00";
  const negativo = texto.startsWith("-");
  const formatado = textoFormatadoValor(negativo ? texto.slice(1) : texto);
  return `${negativo ? "-" : ""}${formatado || "0,00"}`;
}

function textoTamanhoAnexo(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} Kb`;
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(".", ",")} Mb`;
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

export default function ContasAReceberNovaPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const pedidoExtrato = pedidoLancamentoDoExtrato(search);
  const utils = trpc.useUtils();
  const utilsRef = useRef(utils);
  utilsRef.current = utils;
  const hojeISO = formatDateInputLocal();
  const [receita, setReceita] = useState<RascunhoReceitaManual>(() => {
    const base = lerRascunhoReceita() ?? rascunhoReceitaVazio(hojeISO);
    return base.modalidade === "a_definir" ? aplicarParcelamentoReceita(base, "unico") : base;
  });
  const retornoAplicado = useRef("");
  const pedidoRetorno = useRef("");
  const [errosReceita, setErrosReceita] = useState<ErrosReceitaManual>({});
  const [abaCondicao, setAbaCondicao] = useState<"observacoes" | "anexo">("observacoes");
  const [linhasAnexo, setLinhasAnexo] = useState<LinhaAnexoReceita[]>(() => linhasIniciaisAnexo(receita.anexos));
  const [textoMais, setTextoMais] = useState(() => (
    opcaoParcelamentoReceita(receita) === OPCAO_PARCELAMENTO_MAIS ? String(receita.quantidade) : ""
  ));
  const [percentualEditado, setPercentualEditado] = useState<Record<number, string>>({});
  const linhasAnexoRef = useRef(linhasAnexo);
  linhasAnexoRef.current = linhasAnexo;
  const chaveReceitaRef = useRef(novaChaveIdempotenciaTituloManual());
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const fazendas = fazendasQuery.data ?? [];
  const [fazendasVistasNoRetorno, setFazendasVistasNoRetorno] = useState<typeof fazendas>([]);
  const pessoasQuery = trpc.pessoas.list.useQuery();
  const pagadores = pagadoresAtivosReceita(pessoasQuery.data ?? []);
  const filtros = useMemo(
    () => ({ ...filtrosContasAReceberTodasDatas(hojeISO), pesquisa: pesquisaDaQuery(search) }),
    [hojeISO, search],
  );
  const criarReceita = trpc.financeiroV2.titulosCreateManual.useMutation();
  const criarEReceberExtrato = trpc.financeiroV2.tituloCreateELiquidarExtrato.useMutation();
  const guardarAnexo = trpc.financeiroV2.receitaAnexoGuardar.useMutation();
  const apropriarReceita = trpc.financeiroV2.titulosApropriar.useMutation();
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const contasQuery = trpc.financeiroV2.contasList.useQuery();
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery();
  const categorias = useMemo(
    () => categoriasParaReceita(categoriasQuery.data ?? []),
    [categoriasQuery.data],
  );
  const centros = useMemo(
    () => centrosParaReceita(centrosQuery.data ?? [], receita.fazendaOrigemId),
    [centrosQuery.data, receita.fazendaOrigemId],
  );
  const contas = useMemo(() => {
    const lista = contasParaReceita(contasQuery.data ?? [], receita.fazendaOrigemId);
    if (!pedidoExtrato || lista.some(conta => conta.id === pedidoExtrato.contaId)) return lista;
    const daConta = (contasQuery.data ?? []).find(conta => conta.id === pedidoExtrato.contaId);
    return daConta ? [daConta, ...lista] : lista;
  }, [contasQuery.data, receita.fazendaOrigemId, pedidoExtrato?.contaId]);
  const fazendaDaContaExtrato = pedidoExtrato
    ? ((contasQuery.data ?? []).find(conta => conta.id === pedidoExtrato.contaId)?.fazendaId ?? null)
    : null;

  useEffect(() => {
    limparRascunhoReceita();
  }, []);

  useEffect(() => {
    if (!pedidoExtrato) return;
    setReceita(atual => aplicarParcelamentoReceita({
      ...atual,
      descricao: pedidoExtrato.descricao,
      valorOriginal: pedidoExtrato.valorCampo,
      dataCompetencia: pedidoExtrato.data,
      contaRecebimentoId: String(pedidoExtrato.contaId),
    }, "avista"));
  }, [pedidoExtrato?.contaId, pedidoExtrato?.data, pedidoExtrato?.valorCampo, pedidoExtrato?.descricao]);

  useEffect(() => {
    if (!pedidoExtrato || !fazendaDaContaExtrato) return;
    setReceita(atual => atual.fazendaOrigemId
      ? atual
      : { ...atual, fazendaOrigemId: String(fazendaDaContaExtrato), contaRecebimentoId: String(pedidoExtrato.contaId) });
  }, [pedidoExtrato?.contaId, fazendaDaContaExtrato]);

  const fazendasAtivas = useMemo(() => {
    const base = fazendasParaLancamento(fazendas);
    const extras = fazendasParaLancamento(fazendasVistasNoRetorno).filter(
      fazenda => !base.some(item => item.id === fazenda.id),
    );
    return extras.length ? [...extras, ...base] : base;
  }, [fazendas, fazendasVistasNoRetorno]);
  useEffect(() => {
    const pessoaId = pessoaDaQuery(search);
    const fazendaId = fazendaDaQuery(search);
    const chave = `${pessoaId}|${fazendaId}`;
    if (!pessoaId && !fazendaId) {
      retornoAplicado.current = chave;
      return;
    }
    if (retornoAplicado.current === chave || pedidoRetorno.current === chave) return;
    pedidoRetorno.current = chave;
    let vivo = true;
    void (async () => {
      for (let tentativa = 0; tentativa < 3 && vivo; tentativa += 1) {
        try {
          const pessoasLista = pessoaId ? await utilsRef.current.pessoas.list.fetch(undefined, { staleTime: 0 }) : [];
          const fazendasLista = fazendaId ? await utilsRef.current.fazendas.list.fetch(undefined, { staleTime: 0 }) : [];
          if (!vivo || retornoAplicado.current === chave) return;
          const decisao = retornoReceitaAplicavel({
            pessoaId,
            fazendaId,
            pessoas: pagadoresAtivosReceita(pessoasLista),
            fazendas: fazendasParaLancamento(fazendasLista),
            pessoasProntas: true,
            fazendasProntas: true,
          });
          const pessoaOk = !pessoaId || Boolean(decisao.pessoaId);
          const fazendaOk = !fazendaId || Boolean(decisao.fazendaId);
          if (!decisao.esperar && pessoaOk && fazendaOk) {
            retornoAplicado.current = chave;
            if (fazendaId) setFazendasVistasNoRetorno(fazendasLista);
            setReceita(atual => completarReceitaComRetorno(atual, decisao));
            return;
          }
        } catch {
          // A lista pode falhar uma vez. A próxima tentativa busca de novo.
        }
        await new Promise(resolver => setTimeout(resolver, 400));
      }
      if (vivo) retornoAplicado.current = chave;
    })();
    return () => {
      vivo = false;
      if (retornoAplicado.current !== chave) pedidoRetorno.current = "";
    };
  }, [search]);

  useEffect(() => {
    if (centrosQuery.isLoading || contasQuery.isLoading) return;
    setReceita(atual => ajustarFazendaDaReceita(
      atual,
      atual.fazendaOrigemId,
      centrosQuery.data ?? [],
      contasQuery.data ?? [],
    ));
  }, [centrosQuery.data, centrosQuery.isLoading, contasQuery.data, contasQuery.isLoading]);

  const sairParaCadastro = (caminho: string) => {
    guardarRascunhoReceita(receita);
    setLocation(caminho);
  };

  const publicarAnexosParcela = (numero: number, lista: AnexoReceitaRascunho[]) => {
    setReceita(atual => ({
      ...atual,
      anexosParcelas: {
        ...(atual.anexosParcelas ?? {}),
        [numero]: lista.slice(0, MAX_ANEXOS_RECEITA),
      },
    }));
  };

  const escolherArquivoDaParcela = async (numero: number, arquivo: File | null) => {
    if (!arquivo) return;
    const atuais = (receita.anexosParcelas ?? {})[numero] ?? [];
    if (atuais.length >= MAX_ANEXOS_RECEITA) {
      toast.error("Dá para anexar até 5 arquivos.");
      return;
    }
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
      publicarAnexosParcela(numero, [
        ...atuais,
        { nome: salvo.nome, storagePath: salvo.storagePath, tipo: "documento_cobranca" },
      ]);
    } catch (erro) {
      const falha = erro as { message?: string };
      toast.error(falha.message || "Não foi possível guardar o anexo.");
    }
  };

  const clipeDaParcela = (numero: number) => {
    const anexos = (receita.anexosParcelas ?? {})[numero] ?? [];
    return (
      <div className="flex min-h-[34px] flex-wrap items-center gap-2">
        {anexos.map(anexo => (
          <span key={anexo.storagePath} className="inline-flex max-w-full items-center gap-1 rounded border border-gray-200 bg-white px-2 py-1 text-[12px] text-gray-800">
            <Paperclip className="h-3.5 w-3.5 shrink-0" style={{ color: FD_PRIMARY }} aria-hidden="true" />
            <a href={anexo.storagePath} target="_blank" rel="noreferrer" className="max-w-[120px] truncate font-semibold hover:underline" style={{ color: FD_PRIMARY }}>
              {anexo.nome}
            </a>
            <button
              type="button"
              aria-label={`Tirar boleto da parcela ${numero}`}
              className="text-gray-500 hover:text-gray-800"
              onClick={() => publicarAnexosParcela(numero, anexos.filter(item => item.storagePath !== anexo.storagePath))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        {anexos.length < MAX_ANEXOS_RECEITA ? (
          <div className="relative h-[34px] w-[34px] shrink-0">
            <button
              type="button"
              aria-label={`Anexar boleto da parcela ${numero}`}
              disabled={guardarAnexo.isPending}
              className="inline-flex h-[34px] w-[34px] items-center justify-center rounded border border-gray-200 bg-white disabled:opacity-50"
              style={{ color: FD_PRIMARY }}
              onClick={() => document.getElementById(`anexo-receita-parcela-${numero}`)?.click()}
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <input
              id={`anexo-receita-parcela-${numero}`}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              tabIndex={-1}
              className="absolute h-0 w-0 opacity-0"
              disabled={guardarAnexo.isPending}
              onChange={evento => lerArquivoEscolhido(evento, arquivo => {
                void escolherArquivoDaParcela(numero, arquivo);
              })}
            />
          </div>
        ) : null}
      </div>
    );
  };

  const publicarLinhasAnexo = (linhas: LinhaAnexoReceita[]) => {
    setLinhasAnexo(linhas);
    setReceita(atual => ({
      ...atual,
      anexos: linhas
        .filter(linha => linha.storagePath)
        .slice(0, MAX_ANEXOS_RECEITA)
        .map(linha => ({ nome: linha.nome, storagePath: linha.storagePath, tipo: linha.tipo || "outros" })),
    }));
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
      publicarLinhasAnexo(linhasAnexoRef.current.map(linha => (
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
    publicarLinhasAnexo(linhasAnexo.map(linha => (
      linha.chave === chave ? { ...linha, nome: "", storagePath: "", tamanho: null } : linha
    )));
  };

  const fecharLinhaAnexo = (chave: string) => {
    if (linhasAnexo.length <= 1) {
      publicarLinhasAnexo([{ ...linhaAnexoVazia(), chave }]);
      return;
    }
    publicarLinhasAnexo(linhasAnexo.filter(linha => linha.chave !== chave));
  };

  const adicionarLinhaAnexo = () => {
    if (linhasAnexo.length >= MAX_ANEXOS_RECEITA) {
      toast.error("Dá para anexar até 5 arquivos.");
      return;
    }
    publicarLinhasAnexo([...linhasAnexo, linhaAnexoVazia()]);
  };

  const voltar = () => {
    limparRascunhoReceita();
    setLocation(pedidoExtrato?.retorno ?? caminhoListaApartirDaReceita(search));
  };

  const salvando = criarReceita.isPending || criarEReceberExtrato.isPending || apropriarReceita.isPending || guardarAnexo.isPending;
  const avisoRateio = errosReceita.geral === MSG_RECEITA_RATEIO
    || errosReceita.geral === MSG_RECEITA_CATEGORIA
    || errosReceita.geral === MSG_RECEITA_CATEGORIA_UNICA
    || errosReceita.geral === MSG_RECEITA_CENTRO
    || errosReceita.geral === MSG_RECEITA_CENTRO_UNICO
    || errosReceita.geral === MSG_RECEITA_CENTROS
    ? errosReceita.geral
    : undefined;

  const enviarReceita = async () => {
    if (salvando) {
      toast.error(MSG_RECEITA_OCUPADA);
      return;
    }
    const validado = validarReceitaManual({ rascunho: receita, pagadores, fazendas });
    if (!validado.ok) {
      setErrosReceita(validado.erros);
      return;
    }
    setErrosReceita({});
    try {
      const anexosDasParcelas = pedidosAnexoParcela(receita);
      const anexosPedidos = receita.anexos.length + anexosDasParcelas.reduce((soma, item) => soma + item.anexos.length, 0);
      const parcelasBanco = validado.payload.parcelas ?? [];
      if (pedidoExtrato && parcelasBanco.length !== 1) {
        setErrosReceita({ geral: "O lançamento do banco fica em uma parcela, nesta conta.", linhas: {} });
        return;
      }
      const dadosCadastro = {
        ...validado.payload,
        formaPagamento: receita.formaPagamento || null,
        contaRecebimentoId: pedidoExtrato ? pedidoExtrato.contaId : (receita.contaRecebimentoId ? Number(receita.contaRecebimentoId) : null),
        anexos: receita.anexos,
        anexosParcelas: anexosDasParcelas,
        idempotencyKey: chaveReceitaRef.current,
      };
      const resultado = pedidoExtrato
        ? await criarEReceberExtrato.mutateAsync({
          ...dadosCadastro,
          contaRecebimentoId: pedidoExtrato.contaId,
          dataLiquidacao: pedidoExtrato.data,
          parcelas: parcelasBanco,
        })
        : await criarReceita.mutateAsync(dadosCadastro);
      const itens = apropriacaoDaReceita(receita);
      let rateioFalhou = false;
      if (resultado.id && itens.length > 0) {
        try {
          await apropriarReceita.mutateAsync({ tituloId: resultado.id, itens });
        } catch {
          rateioFalhou = true;
        }
      }
      const complementoFalhou = (receita.formaPagamento && resultado.formaSalva === false)
        || (receita.contaRecebimentoId && resultado.contaSalva === false)
        || (anexosPedidos > 0 && resultado.anexosSalvos !== anexosPedidos);
      if (rateioFalhou) toast.error(MSG_RECEITA_RATEIO_NAO_ENTROU);
      else if (complementoFalhou) toast.error(MSG_RECEITA_COMPLEMENTO_NAO_ENTROU);
      else toast.success(pedidoExtrato ? "Receita cadastrada e recebida nesta conta." : MSG_RECEITA_CADASTRADA);
      chaveReceitaRef.current = novaChaveIdempotenciaTituloManual();
      await utils.financeiroV2.titulosList.invalidate();
      limparRascunhoReceita();
      const incompleta = rateioFalhou || complementoFalhou;
      setLocation(
        pedidoExtrato
          ? pedidoExtrato.retorno
          : resultado.id && incompleta
            ? contasAReceberDetalhePath(resultado.id, filtros)
            : caminhoListaApartirDaReceita(search),
      );
    } catch (erro) {
      if (pedidoExtrato) chaveReceitaRef.current = novaChaveIdempotenciaTituloManual();
      const falha = erro as { data?: { code?: string }; message?: string };
      toast.error(mensagemErroReceitaManual(falha.data?.code, falha.message));
    }
  };

  const resumoRateio = resumoCentrosDaCategoria(
    receita.partes.map(parte => ({ centroCustoId: "", valor: parte.valor, porcentagem: "" })),
    receita.valorOriginal,
  );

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
        <form
          onSubmit={evento => {
            evento.preventDefault();
            enviarReceita();
          }}
        >
          <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4">
            <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
              Cadastrar Receita
            </h1>
          </div>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4 mb-5">
            <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
              Informações do lançamento
            </h2>
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
              <Campo label="Cliente" erro={errosReceita.pessoaId}>
                <CampoBusca
                  required
                  value={receita.pessoaId}
                  invalid={Boolean(errosReceita.pessoaId)}
                  placeholder="Digite o nome"
                  opcoes={pagadores.map(pessoa => ({ id: String(pessoa.id), nome: pessoa.nome }))}
                  cadastrarRotulo="Cadastrar parceiro"
                  onChange={pessoaId => setReceita(atual => ({ ...atual, pessoaId }))}
                  onCadastrar={() => sairParaCadastro(caminhoNovaPessoaReceita(caminhoNovaReceita(search)))}
                />
              </Campo>
              <Campo label="Fazenda" erro={errosReceita.fazendaOrigemId}>
                <CampoBusca
                  required
                  value={receita.fazendaOrigemId}
                  invalid={Boolean(errosReceita.fazendaOrigemId)}
                  placeholder="Digite a fazenda"
                  opcoes={fazendasAtivas.map(fazenda => ({ id: String(fazenda.id), nome: fazenda.nome }))}
                  cadastrarRotulo="Cadastrar fazenda"
                  onChange={fazendaOrigemId => setReceita(atual => ajustarFazendaDaReceita(
                    atual,
                    fazendaOrigemId,
                    centrosQuery.data ?? [],
                    contasQuery.data,
                  ))}
                  onCadastrar={() => sairParaCadastro(caminhoNovaFazendaReceita(caminhoNovaReceita(search)))}
                />
              </Campo>
              <Campo label="Data de emissão" erro={errosReceita.dataCompetencia}>
                <FormDatePicker
                  variant="light"
                  required
                  value={receita.dataCompetencia}
                  invalid={Boolean(errosReceita.dataCompetencia)}
                  onChange={dataCompetencia => setReceita(atual => ({ ...atual, dataCompetencia }))}
                />
              </Campo>
            </div>
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
              <Campo label="Descrição" erro={errosReceita.descricao}>
                <FormInput
                  variant="light"
                  required
                  value={receita.descricao}
                  invalid={Boolean(errosReceita.descricao)}
                  onChange={descricao => setReceita(atual => ({ ...atual, descricao }))}
                />
              </Campo>
              <Campo label="Centro de custo">
                {receita.rateio ? (
                  <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-400")} aria-disabled="true">
                    Digite o centro de custo
                  </div>
                ) : (
                  <CampoBusca
                    value={receita.centroCustoId}
                    placeholder="Digite o centro de custo"
                    opcoes={centros.map(centro => ({ id: String(centro.id), nome: centro.nome }))}
                    onChange={centroCustoId => setReceita(atual => ({ ...atual, centroCustoId }))}
                  />
                )}
              </Campo>
              <Campo label="Valor total" erro={errosReceita.valorOriginal}>
                <CampoValor
                  required
                  readOnly={Boolean(pedidoExtrato)}
                  value={receita.valorOriginal}
                  invalid={Boolean(errosReceita.valorOriginal)}
                  onChange={valorOriginal => {
                    setPercentualEditado({});
                    setReceita(atual => {
                      const proximo = redistribuirParcelasReceita({ ...atual, valorOriginal });
                      return {
                        ...proximo,
                        partes: proximo.partes.map(parte => definirValorDaParte(parte, parte.valor, valorOriginal)),
                      };
                    });
                  }}
                />
              </Campo>
            </div>
            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
              <Campo label="Categoria">
                {receita.rateio ? (
                  <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-400")} aria-disabled="true">
                    Digite a categoria
                  </div>
                ) : (
                  <CampoBusca
                    value={receita.categoriaId}
                    placeholder="Digite a categoria"
                    opcoes={categorias.map(categoria => ({
                      id: String(categoria.id),
                      nome: nomeCategoriaReceita(categoria, categoriasQuery.data ?? []),
                    }))}
                    onChange={categoriaId => setReceita(atual => ({ ...atual, categoriaId }))}
                  />
                )}
              </Campo>
              <label className="flex h-[34px] items-center gap-2 text-[13px] text-gray-700">
                <input
                  type="checkbox"
                  className={formCheckboxCls}
                  checked={receita.rateio}
                  onChange={evento => setReceita(atual => alternarRateioReceita(atual, evento.target.checked))}
                />
                Habilitar rateio
              </label>
            </div>
            {receita.rateio ? (
              <div className="space-y-4 border-t border-gray-200 pt-4">
                <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
                  Categoria e centro de custo
                </h2>
                <div className="hidden gap-4 text-[13px] font-medium text-gray-700 sm:grid sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]" style={{ fontFamily: "Inter, sans-serif" }}>
                  <span>Categoria</span>
                  <span>Valor</span>
                  <span>Porcentagem</span>
                  <span>Centro de custo</span>
                  <span />
                </div>
                {receita.partes.map((parte, indice) => (
                  <div key={indice} className="space-y-3">
                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]">
                      <Campo label="Categoria" rotuloMobile>
                        <CampoBusca
                          value={parte.categoriaId}
                          placeholder="Digite a categoria"
                          opcoes={categoriasLivresNoRateio(categorias.map(categoria => ({
                            id: String(categoria.id),
                            nome: nomeCategoriaReceita(categoria, categoriasQuery.data ?? []),
                          })), receita.partes, indice)}
                          onChange={categoriaId => setReceita(atual => ({
                            ...atual,
                            partes: atual.partes.map((item, posicao) => posicao === indice ? { ...item, categoriaId } : item),
                          }))}
                        />
                      </Campo>
                      <Campo label="Valor" rotuloMobile>
                        <CampoValor
                          value={parte.valor}
                          onChange={valor => setReceita(atual => ({
                            ...atual,
                            partes: atual.partes.map((item, posicao) => posicao === indice
                              ? definirValorDaParte(item, valor, atual.valorOriginal)
                              : item),
                          }))}
                        />
                      </Campo>
                      <Campo label="Porcentagem" rotuloMobile>
                        <div className={cn(formControlFlatCls, "flex items-center gap-1 bg-white")}>
                          <input
                            inputMode="decimal"
                            value={parte.porcentagem}
                            aria-label="Porcentagem"
                            className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800"
                            onChange={evento => {
                              const porcentagem = evento.target.value;
                              setReceita(atual => ({
                                ...atual,
                                partes: atual.partes.map((item, posicao) => posicao === indice
                                  ? definirPorcentagemDaParte(item, porcentagem, atual.valorOriginal)
                                  : item),
                              }));
                            }}
                          />
                          <span className="text-[13px] text-gray-500">%</span>
                        </div>
                      </Campo>
                      {parte.ratearCentros ? (
                        <Campo label="Centro de custo" rotuloMobile>
                          <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-700")}>
                            {parte.centros.length} centros
                          </div>
                        </Campo>
                      ) : (
                        <Campo label="Centro de custo" rotuloMobile>
                          <CampoBusca
                            value={parte.centroCustoId}
                            placeholder="Digite o centro de custo"
                            opcoes={centros.map(centro => ({ id: String(centro.id), nome: centro.nome }))}
                            onChange={centroCustoId => setReceita(atual => ({
                              ...atual,
                              partes: atual.partes.map((item, posicao) => posicao === indice ? { ...item, centroCustoId } : item),
                            }))}
                          />
                        </Campo>
                      )}
                      <div className="flex h-[34px] items-center gap-2">
                        <button
                          type="button"
                          className="text-[13px] font-semibold"
                          style={{ color: FD_PRIMARY }}
                          onClick={() => sairParaCadastro(caminhoRateioCentros(indice, search))}
                        >
                          Ratear centros
                        </button>
                        {receita.partes.length > 1 ? (
                          <button
                            type="button"
                            aria-label="Fechar categoria"
                            className="text-[13px] font-semibold text-gray-500 hover:text-gray-800"
                            onClick={() => setReceita(atual => ({
                              ...atual,
                              partes: atual.partes.filter((_, posicao) => posicao !== indice),
                            }))}
                          >
                            X
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className="text-[13px] font-semibold"
                  style={{ color: FD_PRIMARY }}
                  onClick={() => setReceita(atual => ({ ...atual, partes: [...atual.partes, parteRateioVazia()] }))}
                >
                  Adicionar categoria
                </button>
                <div className="flex justify-end gap-8 border-t border-gray-100 pt-3 text-[13px] text-gray-700">
                  <div className="text-right">
                    <span className="block text-gray-500">Restante do rateio</span>
                    <span>{resumoRateio.restantePorcentagem || "0"}% · R$ {reaisDoResumo(resumoRateio.restante)}</span>
                  </div>
                  <div className="text-right">
                    <span className="block text-gray-500">Total rateado</span>
                    <span className="font-semibold text-gray-900">R$ {reaisDoResumo(resumoRateio.totalRateado)}</span>
                  </div>
                </div>
                {avisoRateio ? <p className="text-[12px] text-red-600">{avisoRateio}</p> : null}
              </div>
            ) : null}
          </div>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4">
            <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
              Condição de pagamento
            </h2>
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)_minmax(0,1.2fr)]">
              <Campo label="Parcelamento">
                <FormSelect
                  variant="light"
                  disabled={Boolean(pedidoExtrato)}
                  value={opcaoParcelamentoReceita(receita)}
                  onChange={opcao => {
                    if (pedidoExtrato) return;
                    if (opcao === OPCAO_PARCELAMENTO_MAIS) setTextoMais(String(PARCELA_RECEITA_LIVRE));
                    setPercentualEditado({});
                    setReceita(atual => aplicarParcelamentoReceita(atual, opcao));
                  }}
                >
                  <SelectItem value="avista">À vista</SelectItem>
                  <SelectItem value="1">1x</SelectItem>
                  {PARCELAS_RECEITA.map(vezes => (
                    <SelectItem key={vezes} value={String(vezes)}>{vezes}x</SelectItem>
                  ))}
                  <SelectItem value={OPCAO_PARCELAMENTO_MAIS}>Mais de 12x</SelectItem>
                </FormSelect>
              </Campo>
              {receita.modalidade !== "a_definir" && receita.linhas[0] ? (
                <Campo label={receita.modalidade === "parcelado" ? "1º Vencimento" : "Vencimento"} erro={errosReceita.linhas?.[receita.linhas[0].numero]?.vencimento}>
                  <FormDatePicker
                    variant="light"
                    required
                    value={receita.linhas[0].vencimento}
                    invalid={Boolean(errosReceita.linhas?.[receita.linhas[0].numero]?.vencimento)}
                    onChange={vencimento => setReceita(atual => definirPrimeiroVencimentoReceita(atual, vencimento))}
                  />
                </Campo>
              ) : <div />}
              <Campo label="Forma de pagamento">
                <FormSelect
                  variant="light"
                  placeholder="Selecione"
                  value={receita.formaPagamento}
                  onChange={forma => setReceita(atual => ({ ...atual, formaPagamento: forma === "nenhuma" ? "" : forma }))}
                >
                  <SelectItem value="nenhuma">Selecione</SelectItem>
                  {FORMAS_RECEITA.map(forma => (
                    <SelectItem key={forma.id} value={forma.id}>{forma.nome}</SelectItem>
                  ))}
                </FormSelect>
              </Campo>
              <Campo label="Conta de recebimento">
                <CampoBusca
                  value={receita.contaRecebimentoId}
                  placeholder="Digite a conta"
                  opcoes={contas.map(conta => ({ id: String(conta.id), nome: conta.nome }))}
                  onChange={contaRecebimentoId => {
                    if (pedidoExtrato) return;
                    setReceita(atual => ({ ...atual, contaRecebimentoId }));
                  }}
                />
              </Campo>
            </div>
            {opcaoParcelamentoReceita(receita) === OPCAO_PARCELAMENTO_MAIS ? (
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
                      setPercentualEditado({});
                      const quantidade = Number(digits);
                      if (quantidade >= PARCELA_RECEITA_LIVRE && quantidade <= MAX_PARCELAS_RECEITA) {
                        setReceita(atual => aplicarQuantidadeAcimaReceita(atual, quantidade));
                      }
                    }}
                    onBlur={valor => {
                      const quantidade = Number(String(valor).replace(/\D/g, ""));
                      const ajustada = quantidade > MAX_PARCELAS_RECEITA
                        ? MAX_PARCELAS_RECEITA
                        : quantidade >= PARCELA_RECEITA_LIVRE
                          ? quantidade
                          : PARCELA_RECEITA_LIVRE;
                      setTextoMais(String(ajustada));
                      setPercentualEditado({});
                      setReceita(atual => aplicarQuantidadeAcimaReceita(atual, ajustada));
                    }}
                  />
                  <span className="mt-1 block text-[12px] text-gray-500">De {PARCELA_RECEITA_LIVRE} até {MAX_PARCELAS_RECEITA}</span>
                </Campo>
              </div>
            ) : null}
            {receita.modalidade === "parcelado" && receita.linhas.length > 1 ? (
              <div className="space-y-3">
                <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
                  Parcelas
                </h2>
                <div className="hidden gap-4 text-[13px] font-medium text-gray-700 sm:grid sm:grid-cols-[52px_180px_180px_140px_minmax(120px,1fr)]" style={{ fontFamily: "Inter, sans-serif" }}>
                  <span>Parcela</span>
                  <span>Vencimento</span>
                  <span>Valor</span>
                  <span>Porcentagem</span>
                  <span>Anexo</span>
                </div>
                {receita.linhas.map(linha => (
                  <div key={linha.numero} className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[52px_180px_180px_140px_minmax(120px,1fr)]">
                    <div>
                      <span className="mb-1.5 block text-[13px] font-medium text-gray-700 sm:hidden">Parcela</span>
                      <div className="flex h-[34px] items-center text-[13px] font-semibold text-gray-800">{linha.numero}</div>
                    </div>
                    <div>
                      <span className="mb-1.5 block text-[13px] font-medium text-gray-700 sm:hidden">Vencimento</span>
                      <FormDatePicker
                        variant="light"
                        required
                        value={linha.vencimento}
                        invalid={Boolean(errosReceita.linhas?.[linha.numero]?.vencimento)}
                        onChange={vencimento => setReceita(atual => (
                          linha.numero === 1
                            ? definirPrimeiroVencimentoReceita(atual, vencimento)
                            : {
                              ...atual,
                              linhas: atual.linhas.map(item => item.numero === linha.numero ? { ...item, vencimento } : item),
                            }
                        ))}
                      />
                      {errosReceita.linhas?.[linha.numero]?.vencimento ? (
                        <span className="mt-1 block text-[12px] text-red-600">{errosReceita.linhas[linha.numero]?.vencimento}</span>
                      ) : null}
                    </div>
                    <div>
                      <span className="mb-1.5 block text-[13px] font-medium text-gray-700 sm:hidden">Valor</span>
                      <CampoValor
                        value={linha.valor}
                        invalid={Boolean(errosReceita.linhas?.[linha.numero]?.valor)}
                        onChange={valor => {
                          setPercentualEditado(atual => {
                            const proximo = { ...atual };
                            for (const item of receita.linhas) {
                              if (item.numero >= linha.numero) delete proximo[item.numero];
                            }
                            return proximo;
                          });
                          setReceita(atual => definirValorNaSequenciaReceita(atual, linha.numero, valor));
                        }}
                      />
                      {errosReceita.linhas?.[linha.numero]?.valor ? (
                        <span className="mt-1 block text-[12px] text-red-600">{errosReceita.linhas[linha.numero]?.valor}</span>
                      ) : null}
                    </div>
                    <div>
                      <span className="mb-1.5 block text-[13px] font-medium text-gray-700 sm:hidden">Porcentagem</span>
                      <div className={cn(formControlFlatCls, "flex items-center gap-1 bg-white")}>
                        <input
                          inputMode="decimal"
                          value={percentualEditado[linha.numero] ?? porcentagemDaParcela(linha.valor, receita.valorOriginal)}
                          aria-label={`Porcentagem da parcela ${linha.numero}`}
                          className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800"
                          onChange={evento => {
                            const porcentagem = evento.target.value;
                            setPercentualEditado(atual => {
                              const proximo = { ...atual, [linha.numero]: porcentagem };
                              for (const item of receita.linhas) {
                                if (item.numero > linha.numero) delete proximo[item.numero];
                              }
                              return proximo;
                            });
                            const valor = valorDaPorcentagemParcela(porcentagem, receita.valorOriginal);
                            if (valor == null) return;
                            setReceita(atual => definirValorNaSequenciaReceita(atual, linha.numero, valor));
                          }}
                        />
                        <span className="text-[13px] text-gray-500">%</span>
                      </div>
                    </div>
                    <div>
                      <span className="mb-1.5 block text-[13px] font-medium text-gray-700 sm:hidden">Anexo</span>
                      {clipeDaParcela(linha.numero)}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex gap-6 border-b border-gray-200">
              <button
                type="button"
                className={`pb-2 text-[13px] font-semibold ${abaCondicao === "observacoes" ? "border-b-2 border-[#4ECDC4] text-[#4ECDC4]" : "text-gray-500"}`}
                onClick={() => setAbaCondicao("observacoes")}
              >
                Observações
              </button>
              <button
                type="button"
                className={`pb-2 text-[13px] font-semibold ${abaCondicao === "anexo" ? "border-b-2 border-[#4ECDC4] text-[#4ECDC4]" : "text-gray-500"}`}
                onClick={() => setAbaCondicao("anexo")}
              >
                Anexo
              </button>
            </div>
            {abaCondicao === "observacoes" ? (
              <textarea
                value={receita.observacoes}
                placeholder="Escreva uma observação"
                rows={4}
                className="w-full resize-y rounded border border-gray-200 px-3 py-2 text-[13px] text-gray-800 outline-none placeholder:text-gray-400"
                onChange={evento => setReceita(atual => ({ ...atual, observacoes: evento.target.value }))}
              />
            ) : (
              <div className="space-y-3">
                {linhasAnexo.map((linha, indice) => (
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
                        onClick={() => document.getElementById(`anexo-receita-${linha.chave}`)?.click()}
                      >
                        <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Escolher arquivo
                      </button>
                    )}
                    <input
                      id={`anexo-receita-${linha.chave}`}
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
                            onChange={tipo => publicarLinhasAnexo(linhasAnexo.map(item => item.chave === linha.chave ? { ...item, tipo } : item))}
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
                          onChange={tipo => publicarLinhasAnexo(linhasAnexo.map(item => item.chave === linha.chave ? { ...item, tipo } : item))}
                        >
                          {TIPOS_ANEXO_RECEITA.map(tipo => (
                            <SelectItem key={tipo.id} value={tipo.id}>{tipo.nome}</SelectItem>
                          ))}
                        </FormSelect>
                      )}
                    </div>
                    {linhasAnexo.length > 1 ? (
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
                  disabled={guardarAnexo.isPending || linhasAnexo.length >= MAX_ANEXOS_RECEITA}
                  onClick={adicionarLinhaAnexo}
                >
                  Adicionar arquivo
                </button>
              </div>
            )}
            {errosReceita.geral && !avisoRateio ? <p className="text-[12px] text-red-600">{errosReceita.geral}</p> : null}
          </div>
          <div className="pt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={voltar}
              disabled={salvando}
              className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              {salvando ? "Salvando..." : "Cadastrar"}
            </button>
          </div>
        </form>
      </div>
    </AppLayout>
  );
}

export function CampoBusca({
  opcoes,
  value,
  onChange,
  onCadastrar,
  cadastrarRotulo,
  placeholder,
  required,
  invalid,
}: {
  opcoes: { id: string; nome: string }[];
  value: string;
  onChange: (id: string) => void;
  onCadastrar?: () => void;
  cadastrarRotulo?: string;
  placeholder: string;
  required?: boolean;
  invalid?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [editando, setEditando] = useState(false);
  const escolhida = opcoes.find(opcao => opcao.id === value);
  const consulta = editando ? texto.trim() : "";
  const consultaNormal = textoParecido(consulta);
  const filtradas = opcoes.filter(opcao => textoParecido(opcao.nome).includes(consultaNormal));
  const jaCadastrada = consultaNormal.length > 0 && opcoes.some(opcao => textoParecido(opcao.nome) === consultaNormal);
  const mostrarCadastro = !jaCadastrada;

  return (
    <div
      className="relative"
      onBlur={evento => {
        const destino = evento.relatedTarget;
        if (destino instanceof Node && evento.currentTarget.contains(destino)) return;
        setAberto(false);
        setEditando(false);
      }}
    >
      <div
        className={cn(
          formControlFlatCls,
          "flex items-center gap-2 bg-white",
          required && !invalid && "border-l-[3px] border-l-[#4ECDC4]",
          invalid && "border-red-500 border-l-[3px] border-l-red-500",
        )}
      >
        <input
          type="text"
          value={editando ? texto : (escolhida?.nome ?? "")}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-expanded={aberto}
          className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800 placeholder:text-gray-400"
          onFocus={() => setAberto(true)}
          onChange={evento => {
            setTexto(evento.target.value);
            setEditando(true);
            setAberto(true);
            if (value) onChange("");
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Abrir lista"
          className="shrink-0 text-gray-500"
          onMouseDown={evento => evento.preventDefault()}
          onClick={() => setAberto(atual => !atual)}
        >
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>
      {aberto ? (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded border border-gray-200 bg-white shadow-md">
          <ul className="max-h-48 overflow-auto py-1">
            {filtradas.map(opcao => (
              <li key={opcao.id}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-[13px] text-gray-800 hover:bg-gray-50"
                  onMouseDown={evento => evento.preventDefault()}
                  onClick={() => {
                    onChange(opcao.id);
                    setEditando(false);
                    setAberto(false);
                  }}
                >
                  {opcao.nome}
                </button>
              </li>
            ))}
            {filtradas.length === 0 ? (
              <li className="px-3 py-2 text-[12px] text-gray-500">Nenhum cadastro com esse nome.</li>
            ) : null}
          </ul>
          {mostrarCadastro && onCadastrar && cadastrarRotulo ? (
            <button
              type="button"
              className="w-full border-t border-gray-100 px-3 py-2 text-left text-[13px] font-semibold hover:bg-gray-50"
              style={{ color: FD_PRIMARY }}
              onMouseDown={evento => evento.preventDefault()}
              onClick={onCadastrar}
            >
              {cadastrarRotulo}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function CampoValor({
  value,
  onChange,
  onBlur,
  invalid,
  required,
  readOnly,
  autoComplete,
}: {
  value: string;
  onChange: (valor: string) => void;
  onBlur?: (valor: string) => void;
  invalid?: boolean;
  required?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
}) {
  const [focado, setFocado] = useState(false);
  const exibido = focado ? textoDigitandoValor(value) : (value.trim() ? textoFormatadoValor(value) : "");
  return (
    <div className={cn(
      formControlFlatCls,
      "flex items-center gap-1 bg-white",
      required && !invalid && "border-l-[3px] border-l-[#4ECDC4]",
      invalid && "border-red-500 border-l-[3px] border-l-red-500",
    )}>
      <span className="shrink-0 text-[13px] text-gray-500">R$</span>
      <input
        inputMode="decimal"
        autoComplete={autoComplete}
        name={autoComplete === "off" ? "saldo-abertura-conta" : undefined}
        readOnly={readOnly}
        value={exibido}
        placeholder="0,00"
        aria-invalid={invalid || undefined}
        className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800 placeholder:text-gray-400"
        onFocus={() => setFocado(true)}
        onChange={evento => onChange(textoDigitandoValor(evento.target.value))}
        onBlur={evento => {
          setFocado(false);
          const formatado = textoFormatadoValor(evento.target.value);
          if (formatado !== value) onChange(formatado);
          onBlur?.(formatado);
        }}
      />
    </div>
  );
}

export function Campo({ label, erro, children, rotuloMobile = false }: { label: string; erro?: string; children: ReactNode; rotuloMobile?: boolean }) {
  return (
    <div className="block min-w-0">
      <span className={cn("mb-1.5 block text-[13px] font-medium text-gray-700", rotuloMobile && "sm:hidden")} style={{ fontFamily: "Inter, sans-serif" }}>{label}</span>
      {children}
      {erro ? <span className="mt-1 block text-[12px] text-red-600">{erro}</span> : null}
    </div>
  );
}
