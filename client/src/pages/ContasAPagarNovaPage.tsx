import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useLocation, useSearch } from "wouter";
import { Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormSelect, formCheckboxCls, formControlFlatCls } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Campo, CampoBusca, CampoValor } from "@/pages/ContasAReceberNovaPage";
import { formatDateInputLocal } from "@/lib/date-utils";
import { trpc } from "@/lib/trpc";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { MSG_FIN_FAZENDA_OBRIGATORIA } from "@shared/financeiroNucleo";
import { FORMAS_RECEITA, MAX_ANEXOS_RECEITA, TIPOS_ANEXO_RECEITA, mimeAnexoReceita } from "@shared/receitaComplemento";
import { contasAPagarVoltarPath } from "@/lib/contasAPagarListagem";
import { pedidoLancamentoDoExtrato } from "@/lib/caixaBancosV2";
import {
  MSG_DESPESA_CADASTRADA,
  MSG_DESPESA_OCUPADA,
  caminhoNovaDespesa,
  caminhoNovaFazendaDespesa,
  caminhoNovoFornecedorDespesa,
  caminhoRateioDespesa,
  categoriasParaDespesa,
  contrapartesDespesa,
  guardarRascunhoDespesa,
  lerRascunhoDespesaBruto,
  limparRascunhoDespesa,
  mensagemErroDespesaManual,
  novaChaveIdempotenciaTituloManual,
  validarDespesaManual,
} from "@/lib/contasAPagarDespesa";
import {
  MAX_PARCELAS_RECEITA,
  MSG_RECEITA_CATEGORIA,
  MSG_RECEITA_CATEGORIA_UNICA,
  MSG_RECEITA_CENTRO,
  MSG_RECEITA_CENTRO_UNICO,
  MSG_RECEITA_CENTROS,
  MSG_RECEITA_RATEIO,
  OPCAO_PARCELAMENTO_MAIS,
  PARCELA_RECEITA_LIVRE,
  PARCELAS_RECEITA,
  ajustarFazendaDaReceita,
  alternarRateioReceita,
  aplicarParcelamentoReceita,
  aplicarQuantidadeAcimaReceita,
  apropriacaoDaReceita,
  categoriasLivresNoRateio,
  completarReceitaComRetorno,
  centrosParaReceita,
  contasParaReceita,
  definirPorcentagemDaParte,
  definirPrimeiroVencimentoReceita,
  definirValorDaParte,
  definirValorNaSequenciaReceita,
  erroRateioReceita,
  nomeCategoriaReceita,
  opcaoParcelamentoReceita,
  parteRateioVazia,
  pedidosAnexoParcela,
  porcentagemDaParcela,
  rascunhoReceitaGuardado,
  rascunhoReceitaVazio,
  retornoReceitaAplicavel,
  redistribuirParcelasReceita,
  resumoCentrosDaCategoria,
  textoFormatadoValor,
  valorDaPorcentagemParcela,
  type AnexoReceitaRascunho,
  type RascunhoReceitaManual,
} from "@/lib/contasAReceberReceita";
import type { ErrosDespesaManual } from "@/lib/contasAPagarDespesa";

const FONTE_LISTA = "Inter, sans-serif";

function fazendaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("fazendaId")?.trim() ?? "";
}

function fornecedorDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(bruto);
  return params.get("fornecedorId")?.trim() || params.get("pessoaId")?.trim() || "";
}

type LinhaAnexo = {
  chave: string;
  tipo: string;
  nome: string;
  storagePath: string;
  tamanho: number | null;
};

function linhaAnexoVazia(): LinhaAnexo {
  return {
    chave: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    tipo: "outros",
    nome: "",
    storagePath: "",
    tamanho: null,
  };
}

function linhasIniciaisAnexo(anexos: { nome: string; storagePath: string; tipo: string }[]): LinhaAnexo[] {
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

function rascunhoInicial(hojeISO: string): RascunhoReceitaManual {
  const guardado = rascunhoReceitaGuardado(lerRascunhoDespesaBruto());
  const base = guardado ?? rascunhoReceitaVazio(hojeISO);
  return base.modalidade === "a_definir" ? aplicarParcelamentoReceita(base, "avista") : base;
}

export default function ContasAPagarNovaPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const pedidoExtrato = pedidoLancamentoDoExtrato(search);
  const utils = trpc.useUtils();
  const hojeISO = formatDateInputLocal();
  const [despesa, setDespesa] = useState<RascunhoReceitaManual>(() => rascunhoInicial(hojeISO));
  const [errosDespesa, setErrosDespesa] = useState<ErrosDespesaManual>({});
  const [aba, setAba] = useState<"observacoes" | "anexo">("observacoes");
  const [linhasAnexo, setLinhasAnexo] = useState<LinhaAnexo[]>(() => linhasIniciaisAnexo(despesa.anexos));
  const [textoMais, setTextoMais] = useState(() => (
    opcaoParcelamentoReceita(despesa) === OPCAO_PARCELAMENTO_MAIS ? String(despesa.quantidade) : ""
  ));
  const [percentualEditado, setPercentualEditado] = useState<Record<number, string>>({});
  const linhasAnexoRef = useRef(linhasAnexo);
  linhasAnexoRef.current = linhasAnexo;
  const chaveDespesaRef = useRef(novaChaveIdempotenciaTituloManual());
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const fazendas = fazendasQuery.data ?? [];
  const [fazendasVistas, setFazendasVistas] = useState<typeof fazendas>([]);
  const fazendasLancamento = useMemo(() => {
    const base = fazendasParaLancamento(fazendas);
    const extras = fazendasParaLancamento(fazendasVistas).filter(
      fazenda => !base.some(item => item.id === fazenda.id),
    );
    return extras.length ? [...extras, ...base] : base;
  }, [fazendas, fazendasVistas]);
  const utilsRef = useRef(utils);
  utilsRef.current = utils;
  const retornoAplicado = useRef("");
  const pedidoRetorno = useRef("");
  useEffect(() => {
    const pessoaId = fornecedorDaQuery(search);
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
      let fazendaPronta = "";
      for (let tentativa = 0; tentativa < 3 && vivo; tentativa += 1) {
        try {
          const pessoasLista = pessoaId ? await utilsRef.current.pessoas.list.fetch(undefined, { staleTime: 0 }) : [];
          const fazendasLista = fazendaId ? await utilsRef.current.fazendas.list.fetch(undefined, { staleTime: 0 }) : [];
          if (!vivo || retornoAplicado.current === chave) return;
          const decisao = retornoReceitaAplicavel({
            pessoaId,
            fazendaId,
            pessoas: contrapartesDespesa(pessoasLista),
            fazendas: fazendasParaLancamento(fazendasLista),
            pessoasProntas: true,
            fazendasProntas: true,
          });
          const pessoaOk = !pessoaId || Boolean(decisao.pessoaId);
          const fazendaOk = !fazendaId || Boolean(decisao.fazendaId);
          if (decisao.fazendaId) fazendaPronta = decisao.fazendaId;
          if (!decisao.esperar && pessoaOk && fazendaOk) {
            retornoAplicado.current = chave;
            if (fazendaId) setFazendasVistas(fazendasLista);
            setDespesa(atual => completarReceitaComRetorno(atual, decisao));
            return;
          }
        } catch {
          // A lista pode falhar uma vez. A próxima tentativa busca de novo.
        }
        await new Promise(resolver => setTimeout(resolver, 400));
      }
      if (vivo && fazendaPronta && retornoAplicado.current !== chave) {
        setDespesa(atual => completarReceitaComRetorno(atual, { fazendaId: fazendaPronta }));
      }
      if (vivo) retornoAplicado.current = chave;
    })();
    return () => {
      vivo = false;
      if (retornoAplicado.current !== chave) pedidoRetorno.current = "";
    };
  }, [search]);
  const pessoasQuery = trpc.pessoas.list.useQuery();
  const fornecedores = contrapartesDespesa(pessoasQuery.data ?? []);
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const contasQuery = trpc.financeiroV2.contasList.useQuery();
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery();
  const categorias = useMemo(
    () => categoriasParaDespesa(categoriasQuery.data ?? []),
    [categoriasQuery.data],
  );
  const centros = useMemo(
    () => centrosParaReceita(centrosQuery.data ?? [], despesa.fazendaOrigemId),
    [centrosQuery.data, despesa.fazendaOrigemId],
  );
  const contas = useMemo(() => {
    const lista = contasParaReceita(contasQuery.data ?? [], despesa.fazendaOrigemId);
    if (!pedidoExtrato || lista.some(conta => conta.id === pedidoExtrato.contaId)) return lista;
    const daConta = (contasQuery.data ?? []).find(conta => conta.id === pedidoExtrato.contaId);
    return daConta ? [daConta, ...lista] : lista;
  }, [contasQuery.data, despesa.fazendaOrigemId, pedidoExtrato?.contaId]);
  const fazendaDaContaExtrato = pedidoExtrato
    ? ((contasQuery.data ?? []).find(conta => conta.id === pedidoExtrato.contaId)?.fazendaId ?? null)
    : null;
  const guardarAnexo = trpc.financeiroV2.receitaAnexoGuardar.useMutation();
  const criarDespesa = trpc.financeiroV2.titulosCreateManual.useMutation();
  const criarEPagarExtrato = trpc.financeiroV2.tituloCreateELiquidarExtrato.useMutation();
  const apropriarDespesa = trpc.financeiroV2.titulosApropriar.useMutation();

  const voltar = () => {
    limparRascunhoDespesa();
    setLocation(pedidoExtrato?.retorno ?? contasAPagarVoltarPath(search, hojeISO));
  };

  useEffect(() => {
    if (!pedidoExtrato) return;
    setDespesa(atual => aplicarParcelamentoReceita({
      ...atual,
      descricao: pedidoExtrato.descricao,
      valorOriginal: pedidoExtrato.valorCampo,
      dataCompetencia: pedidoExtrato.data,
      contaRecebimentoId: String(pedidoExtrato.contaId),
    }, "avista"));
  }, [pedidoExtrato?.contaId, pedidoExtrato?.data, pedidoExtrato?.valorCampo, pedidoExtrato?.descricao]);

  useEffect(() => {
    if (!pedidoExtrato || !fazendaDaContaExtrato) return;
    setDespesa(atual => atual.fazendaOrigemId
      ? atual
      : { ...atual, fazendaOrigemId: String(fazendaDaContaExtrato), contaRecebimentoId: String(pedidoExtrato.contaId) });
  }, [pedidoExtrato?.contaId, fazendaDaContaExtrato]);

  const publicarLinhasAnexo = (linhas: LinhaAnexo[]) => {
    linhasAnexoRef.current = linhas;
    setLinhasAnexo(linhas);
    setDespesa(atual => ({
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
      const salvo = await guardarAnexo.mutateAsync({ nome: arquivo.name, mime: mimeAnexoReceita(arquivo.type, arquivo.name), dados });
      publicarLinhasAnexo(linhasAnexoRef.current.map(linha => (
        linha.chave === chave
          ? { ...linha, nome: salvo.nome, storagePath: salvo.storagePath, tamanho: arquivo.size }
          : linha
      )));
    } catch (erro) {
      const texto = erro instanceof Error ? erro.message : "";
      toast.error(texto || "Não foi possível guardar o anexo.");
    }
  };

  const publicarAnexosParcela = (numero: number, lista: AnexoReceitaRascunho[]) => {
    setDespesa(atual => ({
      ...atual,
      anexosParcelas: {
        ...(atual.anexosParcelas ?? {}),
        [numero]: lista.slice(0, MAX_ANEXOS_RECEITA),
      },
    }));
  };

  const escolherArquivoDaParcela = async (numero: number, arquivo: File | null) => {
    if (!arquivo) return;
    const atuais = (despesa.anexosParcelas ?? {})[numero] ?? [];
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
      const salvo = await guardarAnexo.mutateAsync({ nome: arquivo.name, mime: mimeAnexoReceita(arquivo.type, arquivo.name), dados });
      publicarAnexosParcela(numero, [
        ...atuais,
        { nome: salvo.nome, storagePath: salvo.storagePath, tipo: "documento_cobranca" },
      ]);
    } catch (erro) {
      const texto = erro instanceof Error ? erro.message : "";
      toast.error(texto || "Não foi possível guardar o anexo.");
    }
  };

  const clipeDaParcela = (numero: number) => {
    const anexos = (despesa.anexosParcelas ?? {})[numero] ?? [];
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
              aria-label={`Tirar anexo da parcela ${numero}`}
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
              aria-label={`Anexar arquivo da parcela ${numero}`}
              disabled={guardarAnexo.isPending}
              className="inline-flex h-[34px] w-[34px] items-center justify-center rounded border border-gray-200 bg-white disabled:opacity-50"
              style={{ color: FD_PRIMARY }}
              onClick={() => document.getElementById(`anexo-parcela-${numero}`)?.click()}
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <input
              id={`anexo-parcela-${numero}`}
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

  const salvando = criarDespesa.isPending || criarEPagarExtrato.isPending || apropriarDespesa.isPending;
  const avisoRateio = errosDespesa.geral === MSG_RECEITA_RATEIO
    || errosDespesa.geral === MSG_RECEITA_CATEGORIA
    || errosDespesa.geral === MSG_RECEITA_CATEGORIA_UNICA
    || errosDespesa.geral === MSG_RECEITA_CENTRO
    || errosDespesa.geral === MSG_RECEITA_CENTRO_UNICO
    || errosDespesa.geral === MSG_RECEITA_CENTROS
    ? errosDespesa.geral
    : undefined;

  const enviarDespesa = async () => {
    if (salvando) {
      toast.error(MSG_DESPESA_OCUPADA);
      return;
    }
    const validado = validarDespesaManual({ rascunho: despesa, fornecedores, fazendas: fazendasLancamento });
    if (!validado.ok || !despesa.fazendaOrigemId.trim()) {
      setErrosDespesa({
        ...(validado.ok ? { linhas: {} } : validado.erros),
        ...(despesa.fazendaOrigemId.trim() ? {} : { fazendaOrigemId: MSG_FIN_FAZENDA_OBRIGATORIA }),
      });
      return;
    }
    const rateio = erroRateioReceita(despesa);
    if (rateio) {
      setErrosDespesa({ geral: rateio, linhas: {} });
      return;
    }
    setErrosDespesa({});
    try {
      const anexosDasParcelas = pedidosAnexoParcela(despesa);
      const anexosPedidos = despesa.anexos.length + anexosDasParcelas.reduce((soma, item) => soma + item.anexos.length, 0);
      const parcelasBanco = validado.payload.parcelas ?? [];
      if (pedidoExtrato && (parcelasBanco.length !== 1 || !despesa.contaRecebimentoId)) {
        setErrosDespesa({ geral: "O lançamento do banco fica em uma parcela, nesta conta.", linhas: {} });
        return;
      }
      const dadosCadastro = {
        ...validado.payload,
        formaPagamento: despesa.formaPagamento || null,
        contaRecebimentoId: pedidoExtrato ? pedidoExtrato.contaId : (despesa.contaRecebimentoId ? Number(despesa.contaRecebimentoId) : null),
        anexos: despesa.anexos,
        anexosParcelas: anexosDasParcelas,
        idempotencyKey: chaveDespesaRef.current,
      };
      const resultado = pedidoExtrato
        ? await criarEPagarExtrato.mutateAsync({
          ...dadosCadastro,
          contaRecebimentoId: pedidoExtrato.contaId,
          dataLiquidacao: pedidoExtrato.data,
          parcelas: parcelasBanco,
        })
        : await criarDespesa.mutateAsync(dadosCadastro);
      const itens = apropriacaoDaReceita(despesa);
      let rateioFalhou = false;
      if (resultado.id && itens.length > 0) {
        try {
          await apropriarDespesa.mutateAsync({ tituloId: resultado.id, itens });
        } catch {
          rateioFalhou = true;
        }
      }
      const complementoFalhou = (despesa.formaPagamento && resultado.formaSalva === false)
        || (despesa.contaRecebimentoId && resultado.contaSalva === false)
        || (anexosPedidos > 0 && resultado.anexosSalvos !== anexosPedidos);
      if (rateioFalhou) toast.error("A despesa foi salva, mas o rateio não entrou.");
      else if (complementoFalhou) toast.error("A despesa foi salva, mas forma, conta ou anexo não entrou.");
      else toast.success(pedidoExtrato ? "Despesa cadastrada e paga nesta conta." : MSG_DESPESA_CADASTRADA);
      chaveDespesaRef.current = novaChaveIdempotenciaTituloManual();
      limparRascunhoDespesa();
      await utils.financeiroV2.titulosList.invalidate();
      setLocation(pedidoExtrato?.retorno ?? contasAPagarVoltarPath(search, hojeISO));
    } catch (erro) {
      if (pedidoExtrato) chaveDespesaRef.current = novaChaveIdempotenciaTituloManual();
      const falha = erro as { data?: { code?: string }; message?: string };
      toast.error(mensagemErroDespesaManual(falha.data?.code, falha.message));
    }
  };

  const resumoRateio = resumoCentrosDaCategoria(
    despesa.partes.map(parte => ({ centroCustoId: "", valor: parte.valor, porcentagem: "" })),
    despesa.valorOriginal,
  );

  return (
    <AppLayout>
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
          void enviarDespesa();
        }}
      >
        <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4">
          <h1 className="text-gray-900" style={{ fontFamily: FONTE_LISTA, fontSize: "24px", fontWeight: 600 }}>
            Cadastrar Despesa
          </h1>
        </div>
        <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4 mb-5">
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 }}>
            Informações do lançamento
          </h2>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label="Fornecedor" erro={errosDespesa.pessoaId}>
              <CampoBusca
                required
                value={despesa.pessoaId}
                invalid={Boolean(errosDespesa.pessoaId)}
                placeholder="Digite o nome"
                opcoes={fornecedores.map(pessoa => ({ id: String(pessoa.id), nome: pessoa.nome }))}
                cadastrarRotulo="Cadastrar parceiro"
                onChange={pessoaId => setDespesa(atual => ({ ...atual, pessoaId }))}
                onCadastrar={() => {
                  guardarRascunhoDespesa(despesa);
                  setLocation(caminhoNovoFornecedorDespesa(caminhoNovaDespesa(search)));
                }}
              />
            </Campo>
            <Campo label="Fazenda" erro={errosDespesa.fazendaOrigemId}>
              <CampoBusca
                required
                value={despesa.fazendaOrigemId}
                invalid={Boolean(errosDespesa.fazendaOrigemId)}
                placeholder="Digite a fazenda"
                opcoes={fazendasLancamento.map(fazenda => ({ id: String(fazenda.id), nome: fazenda.nome }))}
                cadastrarRotulo="Cadastrar fazenda"
                onChange={fazendaOrigemId => setDespesa(atual => ajustarFazendaDaReceita(
                  atual,
                  fazendaOrigemId,
                  centrosQuery.data ?? [],
                  contasQuery.data,
                ))}
                onCadastrar={() => {
                  guardarRascunhoDespesa(despesa);
                  setLocation(caminhoNovaFazendaDespesa(caminhoNovaDespesa(search)));
                }}
              />
            </Campo>
            <Campo label="Data de emissão" erro={errosDespesa.dataCompetencia}>
              <FormDatePicker
                variant="light"
                required
                value={despesa.dataCompetencia}
                invalid={Boolean(errosDespesa.dataCompetencia)}
                onChange={dataCompetencia => setDespesa(atual => ({ ...atual, dataCompetencia }))}
              />
            </Campo>
          </div>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
            <Campo label="Descrição" erro={errosDespesa.descricao}>
              <FormInput
                variant="light"
                required
                value={despesa.descricao}
                invalid={Boolean(errosDespesa.descricao)}
                onChange={descricao => setDespesa(atual => ({ ...atual, descricao }))}
              />
            </Campo>
            <Campo label="Centro de custo">
              {despesa.rateio ? (
                <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-400")} aria-disabled="true">
                  Digite o centro de custo
                </div>
              ) : (
                <CampoBusca
                  value={despesa.centroCustoId}
                  placeholder="Digite o centro de custo"
                  opcoes={centros.map(centro => ({ id: String(centro.id), nome: centro.nome }))}
                  onChange={centroCustoId => setDespesa(atual => ({ ...atual, centroCustoId }))}
                />
              )}
            </Campo>
            <Campo label="Valor total" erro={errosDespesa.valorOriginal}>
              <CampoValor
                required
                readOnly={Boolean(pedidoExtrato)}
                value={despesa.valorOriginal}
                invalid={Boolean(errosDespesa.valorOriginal)}
                onChange={valorOriginal => {
                  setPercentualEditado({});
                  setDespesa(atual => {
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
              {despesa.rateio ? (
                <div className={cn(formControlFlatCls, "flex items-center bg-gray-50 text-[13px] text-gray-400")} aria-disabled="true">
                  Digite a categoria
                </div>
              ) : (
                <CampoBusca
                  value={despesa.categoriaId}
                  placeholder="Digite a categoria"
                  opcoes={categorias.map(categoria => ({
                    id: String(categoria.id),
                    nome: nomeCategoriaReceita(categoria, categoriasQuery.data ?? []),
                  }))}
                  onChange={categoriaId => setDespesa(atual => ({ ...atual, categoriaId }))}
                />
              )}
            </Campo>
            <label className="flex h-[34px] items-center gap-2 text-[13px] text-gray-700">
              <input
                type="checkbox"
                className={formCheckboxCls}
                checked={despesa.rateio}
                onChange={evento => setDespesa(atual => alternarRateioReceita(atual, evento.target.checked))}
              />
              Habilitar rateio
            </label>
          </div>
          {despesa.rateio ? (
            <div className="space-y-4 border-t border-gray-200 pt-4">
              <h2 className="text-[#4ECDC4]" style={{ fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 }}>
                Categoria e centro de custo
              </h2>
              <div className="hidden gap-4 text-[13px] font-medium text-gray-700 sm:grid sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]" style={{ fontFamily: FONTE_LISTA }}>
                <span>Categoria</span>
                <span>Valor</span>
                <span>Porcentagem</span>
                <span>Centro de custo</span>
                <span />
              </div>
              {despesa.partes.map((parte, indice) => (
                <div key={indice} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]">
                  <Campo label="Categoria" rotuloMobile>
                    <CampoBusca
                      value={parte.categoriaId}
                      placeholder="Digite a categoria"
                      opcoes={categoriasLivresNoRateio(categorias.map(categoria => ({
                        id: String(categoria.id),
                        nome: nomeCategoriaReceita(categoria, categoriasQuery.data ?? []),
                      })), despesa.partes, indice)}
                      onChange={categoriaId => setDespesa(atual => ({
                        ...atual,
                        partes: atual.partes.map((item, posicao) => posicao === indice ? { ...item, categoriaId } : item),
                      }))}
                    />
                  </Campo>
                  <Campo label="Valor" rotuloMobile>
                    <CampoValor
                      value={parte.valor}
                      onChange={valor => setDespesa(atual => ({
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
                          setDespesa(atual => ({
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
                        onChange={centroCustoId => setDespesa(atual => ({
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
                      onClick={() => {
                        guardarRascunhoDespesa(despesa);
                        setLocation(caminhoRateioDespesa(indice, search));
                      }}
                    >
                      Ratear centros
                    </button>
                    {despesa.partes.length > 1 ? (
                      <button
                        type="button"
                        aria-label="Fechar categoria"
                        className="text-[13px] font-semibold text-gray-500 hover:text-gray-800"
                        onClick={() => setDespesa(atual => ({
                          ...atual,
                          partes: atual.partes.filter((_, posicao) => posicao !== indice),
                        }))}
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
                onClick={() => setDespesa(atual => ({ ...atual, partes: [...atual.partes, parteRateioVazia()] }))}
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
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 }}>
            Condição de pagamento
          </h2>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)_minmax(0,1.2fr)]">
            <Campo label="Parcelamento">
              <FormSelect
                variant="light"
                modal={false}
                disabled={Boolean(pedidoExtrato)}
                value={opcaoParcelamentoReceita(despesa)}
                onChange={opcao => {
                  if (pedidoExtrato) return;
                  if (opcao === OPCAO_PARCELAMENTO_MAIS) setTextoMais(String(PARCELA_RECEITA_LIVRE));
                  setPercentualEditado({});
                  setDespesa(atual => aplicarParcelamentoReceita(atual, opcao));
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
            {despesa.modalidade !== "a_definir" && despesa.linhas[0] ? (
              <Campo label={despesa.modalidade === "parcelado" ? "1º Vencimento" : "Vencimento"} erro={errosDespesa.linhas?.[despesa.linhas[0].numero]?.vencimento}>
                <FormDatePicker
                  variant="light"
                  required
                  value={despesa.linhas[0].vencimento}
                  invalid={Boolean(errosDespesa.linhas?.[despesa.linhas[0].numero]?.vencimento)}
                  onChange={vencimento => setDespesa(atual => definirPrimeiroVencimentoReceita(atual, vencimento))}
                />
              </Campo>
            ) : <div />}
            <Campo label="Forma de pagamento">
              <FormSelect
                variant="light"
                modal={false}
                placeholder="Selecione"
                value={despesa.formaPagamento}
                onChange={forma => setDespesa(atual => ({ ...atual, formaPagamento: forma === "nenhuma" ? "" : forma }))}
              >
                <SelectItem value="nenhuma">Selecione</SelectItem>
                {FORMAS_RECEITA.map(forma => (
                  <SelectItem key={forma.id} value={forma.id}>{forma.nome}</SelectItem>
                ))}
              </FormSelect>
            </Campo>
            <Campo label="Conta de pagamento">
              <CampoBusca
                value={despesa.contaRecebimentoId}
                placeholder="Digite a conta"
                opcoes={contas.map(conta => ({ id: String(conta.id), nome: conta.nome }))}
                onChange={contaRecebimentoId => {
                  if (pedidoExtrato) return;
                  setDespesa(atual => ({ ...atual, contaRecebimentoId }));
                }}
              />
            </Campo>
          </div>
          {opcaoParcelamentoReceita(despesa) === OPCAO_PARCELAMENTO_MAIS ? (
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
                      setDespesa(atual => aplicarQuantidadeAcimaReceita(atual, quantidade));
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
                    setDespesa(atual => aplicarQuantidadeAcimaReceita(atual, ajustada));
                  }}
                />
                <span className="mt-1 block text-[12px] text-gray-500">De {PARCELA_RECEITA_LIVRE} até {MAX_PARCELAS_RECEITA}</span>
              </Campo>
            </div>
          ) : null}
          {despesa.modalidade === "parcelado" && despesa.linhas.length > 1 ? (
            <div className="space-y-3">
              <h2 className="text-[#4ECDC4]" style={{ fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 }}>
                Parcelas
              </h2>
              <div className="hidden gap-4 text-[13px] font-medium text-gray-700 sm:grid sm:grid-cols-[52px_180px_180px_140px_minmax(120px,1fr)]" style={{ fontFamily: FONTE_LISTA }}>
                <span>Parcela</span>
                <span>Vencimento</span>
                <span>Valor</span>
                <span>Porcentagem</span>
                <span>Anexo</span>
              </div>
              {despesa.linhas.map(linha => (
                <div key={linha.numero} className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[52px_180px_180px_140px_minmax(120px,1fr)]">
                  <div className="flex h-[34px] items-center text-[13px] font-semibold text-gray-800">{linha.numero}</div>
                  <FormDatePicker
                    variant="light"
                    required
                    value={linha.vencimento}
                    invalid={Boolean(errosDespesa.linhas?.[linha.numero]?.vencimento)}
                    onChange={vencimento => setDespesa(atual => (
                      linha.numero === 1
                        ? definirPrimeiroVencimentoReceita(atual, vencimento)
                        : {
                          ...atual,
                          linhas: atual.linhas.map(item => item.numero === linha.numero ? { ...item, vencimento } : item),
                        }
                    ))}
                  />
                  <CampoValor
                    value={linha.valor}
                    invalid={Boolean(errosDespesa.linhas?.[linha.numero]?.valor)}
                    onChange={valor => {
                      setPercentualEditado(atual => {
                        const proximo = { ...atual };
                        for (const item of despesa.linhas) {
                          if (item.numero >= linha.numero) delete proximo[item.numero];
                        }
                        return proximo;
                      });
                      setDespesa(atual => definirValorNaSequenciaReceita(atual, linha.numero, valor));
                    }}
                  />
                  <div className={cn(formControlFlatCls, "flex items-center gap-1 bg-white")}>
                    <input
                      inputMode="decimal"
                      value={percentualEditado[linha.numero] ?? porcentagemDaParcela(linha.valor, despesa.valorOriginal)}
                      aria-label={`Porcentagem da parcela ${linha.numero}`}
                      className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800"
                      onChange={evento => {
                        const porcentagem = evento.target.value;
                        setPercentualEditado(atual => {
                          const proximo = { ...atual, [linha.numero]: porcentagem };
                          for (const item of despesa.linhas) {
                            if (item.numero > linha.numero) delete proximo[item.numero];
                          }
                          return proximo;
                        });
                        const valor = valorDaPorcentagemParcela(porcentagem, despesa.valorOriginal);
                        if (valor == null) return;
                        setDespesa(atual => definirValorNaSequenciaReceita(atual, linha.numero, valor));
                      }}
                    />
                    <span className="text-[13px] text-gray-500">%</span>
                  </div>
                  {clipeDaParcela(linha.numero)}
                </div>
              ))}
            </div>
          ) : null}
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
              value={despesa.observacoes}
              placeholder="Escreva uma observação"
              rows={4}
              className="w-full resize-y rounded border border-gray-200 px-3 py-2 text-[13px] text-gray-800 outline-none placeholder:text-gray-400"
              onChange={evento => setDespesa(atual => ({ ...atual, observacoes: evento.target.value }))}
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
                          onClick={() => publicarLinhasAnexo(linhasAnexo.map(item => item.chave === linha.chave ? { ...item, nome: "", storagePath: "", tamanho: null } : item))}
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
                        onClick={() => document.getElementById(`anexo-despesa-${linha.chave}`)?.click()}
                      >
                        <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Escolher arquivo
                      </button>
                    )}
                    <input
                      id={`anexo-despesa-${linha.chave}`}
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
                      onClick={() => publicarLinhasAnexo(linhasAnexo.filter(item => item.chave !== linha.chave))}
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
                onClick={() => {
                  if (linhasAnexo.length >= MAX_ANEXOS_RECEITA) {
                    toast.error("Dá para anexar até 5 arquivos.");
                    return;
                  }
                  publicarLinhasAnexo([...linhasAnexo, linhaAnexoVazia()]);
                }}
              >
                Adicionar arquivo
              </button>
            </div>
          )}
          {errosDespesa.geral && !avisoRateio ? <p className="text-[12px] text-red-600">{errosDespesa.geral}</p> : null}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              style={{ fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
              disabled={salvando}
              onClick={voltar}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: FD_PRIMARY, fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
            >
              {salvando ? "Salvando..." : "Cadastrar"}
            </button>
          </div>
        </div>
      </form>
    </AppLayout>
  );
}
