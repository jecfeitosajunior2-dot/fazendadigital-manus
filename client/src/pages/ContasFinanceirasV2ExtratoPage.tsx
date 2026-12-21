import { Fragment, forwardRef, useImperativeHandle, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { useConfirm } from "@/components/ConfirmDialog";
import { CorrigirSaldoInicialDialog } from "@/components/CorrigirSaldoInicialDialog";
import TableHorizontalScroll from "@/components/TableHorizontalScroll";
import { FormDatePicker, FormInput, FormLabel } from "@/components/FormFields";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { CampoBusca, CampoValor } from "@/pages/ContasAReceberNovaPage";
import {
  categoriasParaDespesa,
  contrapartesDespesa,
  novaChaveIdempotenciaTituloManual,
  type FornecedorDespesaV2,
} from "@/lib/contasAPagarDespesa";
import {
  categoriasParaReceita,
  centrosParaReceita,
  nomeCategoriaReceita,
  pagadoresAtivosReceita,
  type CategoriaReceitaOpcao,
  type CentroReceitaOpcao,
} from "@/lib/contasAReceberReceita";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import {
  MSG_EXTRATO_BANCO_PENDENTE_VAZIO,
  decodificarTextoExtrato,
  diaSeguinteExtrato,
  lerSaldoInicialExtrato,
  sugerirConciliacao,
  type ResumoExtratoBanco,
} from "@shared/extratoBanco";
import { movimentoAnteriorAAbertura } from "@shared/financeiroNucleo";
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
  caminhoCadastroParceiroDaConciliacao,
  caminhoListaDaLupaPendente,
  contasDestinoTransferencia,
  contasParaTransferenciaNaFazenda,
  guardarRascunhoLancamentoConciliacao,
  lerRascunhoLancamentoConciliacao,
  limparRascunhoLancamentoConciliacao,
  movimentosVisiveisNoExtrato,
  novaChaveIdempotenciaTransferencia,
  ordenarMovimentosExtrato,
  pedidoTransferenciaDaLinhaPendente,
  resumoSistemaConciliacao,
  retornoParceiroDaConciliacao,
  rotuloContaTransferenciaPendente,
  rotuloNaturezaExtrato,
  rotuloTransferenciaExtrato,
  textoVisivelExtratoBanco,
  validarTransferenciaCaixaV2,
  type ExtratoV2Oficial,
  type MovimentoExtratoV2,
  type RascunhoLancamentoConciliacao,
} from "@/lib/caixaBancosV2";

const FONTE = "'Inter', sans-serif";
const ID_ARQUIVO_EXTRATO = "extrato-banco-arquivo";
const estiloCabecalho = { fontFamily: FONTE, fontSize: "12px", fontWeight: 500 };
const estiloInfo = { fontFamily: FONTE, fontSize: "14px", fontWeight: 400 };

function diaSemanaExtrato(iso: string): string {
  const dias = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  const partes = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!partes) return "";
  const data = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  const nome = dias[data.getUTCDay()] ?? "";
  return nome ? nome.charAt(0).toUpperCase() + nome.slice(1) : "";
}

function formatarValorOficial(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(Math.abs(n) * 100)));
}

function textoValorComSinal(valor: number, saida: boolean): string {
  const texto = formatarValorOficial(valor);
  if (texto === "—") return texto;
  return saida || valor < 0 ? `−${texto}` : texto;
}

function partesDescricaoExtrato(descricao: string): { titulo: string; detalhe: string } {
  const partes = descricao.split("|").map(parte => parte.trim()).filter(Boolean);
  if (partes.length <= 1) return { titulo: descricao.trim() || "Lançamento", detalhe: "" };
  return { titulo: partes[0], detalhe: partes.slice(1).join(" · ") };
}

function detalheTransacao(descricao: string, natureza: string, nomeConta = ""): { titulo: string; detalhe: string } {
  const partes = partesDescricaoExtrato(descricao);
  if (natureza.startsWith("transferencia")) {
    const rotulo = rotuloTransferenciaExtrato(natureza, nomeConta);
    const soONome = /^transfer[eê]ncia$/i.test(partes.titulo.trim());
    return {
      titulo: soONome ? rotulo : partes.titulo,
      detalhe: soONome ? "" : rotulo,
    };
  }
  const origem = rotuloNaturezaExtrato(natureza);
  const mostraOrigem = origem && origem.toLowerCase() !== partes.titulo.toLowerCase();
  return {
    titulo: partes.titulo,
    detalhe: [mostraOrigem ? origem : "", partes.detalhe].filter(Boolean).join(" · "),
  };
}

function nomeContaDaTransferencia(movimento: MovimentoExtratoV2, contas: readonly ContaFinanceiraV2Oficial[]): string {
  if (!movimento.contaContraparteId) return "";
  return contas.find(conta => conta.id === movimento.contaContraparteId)?.nome ?? "";
}

function gruposDoExtrato(movimentos: MovimentoExtratoV2[]): { data: string; itens: MovimentoExtratoV2[] }[] {
  const grupos: { data: string; itens: MovimentoExtratoV2[] }[] = [];
  for (const movimento of movimentos) {
    const data = movimento.dataMovimento.slice(0, 10);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.data === data) ultimo.itens.push(movimento);
    else grupos.push({ data, itens: [movimento] });
  }
  return grupos;
}

function somaDoDia(itens: readonly MovimentoExtratoV2[]): number {
  return itens.reduce((total, movimento) => {
    const valor = Number(movimento.valor) || 0;
    return total + (movimento.direcao === "saida" ? -valor : valor);
  }, 0);
}

function saldoNoFimDoDia(
  grupos: readonly { data: string; itens: readonly MovimentoExtratoV2[] }[],
  saldoAtual: number,
): Map<string, number> {
  const saldos = new Map<string, number>();
  let saldo = saldoAtual;
  for (let indice = grupos.length - 1; indice >= 0; indice -= 1) {
    saldos.set(grupos[indice].data, saldo);
    saldo -= somaDoDia(grupos[indice].itens);
  }
  return saldos;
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

async function textoDoArquivoExtrato(arquivo: File): Promise<string> {
  return decodificarTextoExtrato(new Uint8Array(await arquivo.arrayBuffer()));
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

function textoSaldoDoArquivo(valor: string | null): string {
  if (!valor) return "";
  const negativo = valor.startsWith("-");
  const [inteiro, frac = "00"] = valor.replace("-", "").split(".");
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negativo ? "-" : ""}${milhar},${frac.padEnd(2, "0").slice(0, 2)}`;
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

type LinhaBancoPendente = {
  id: number;
  dataMovimento: string;
  direcao: "entrada" | "saida";
  valor: string;
  descricao: string;
  ignorada?: boolean;
};

type PessoaOpcao = { id: number; nome: string };

function nomePessoaLista(pessoa: { nome?: string | null; nomeFantasia?: string | null; razaoSocial?: string | null }): string {
  return pessoa.nome?.trim() || pessoa.nomeFantasia?.trim() || pessoa.razaoSocial?.trim() || "Pessoa";
}

type PedidoLancamentoPendente = {
  pessoaId: number;
  descricao: string;
  categoriaId: number | null;
  centroCustoId: number | null;
  idempotencyKey: string;
};

type PedidoTransferenciaPendente = {
  contaOutraId: number;
  descricao: string;
  idempotencyKey: string;
};

type FormularioLancamentoHandle = {
  pedido: () => PedidoLancamentoPendente | null;
  falhou: (mensagem: string) => void;
};

type FormularioTransferenciaHandle = {
  pedido: () => PedidoTransferenciaPendente | null;
  falhou: (mensagem: string) => void;
};

const FormularioLancamentoPendente = forwardRef<FormularioLancamentoHandle, {
  linha: LinhaBancoPendente;
  pessoas: PessoaOpcao[];
  categorias: { id: string; nome: string }[];
  centros: { id: string; nome: string }[];
  fazendaId: number | null;
  pessoaInicial?: string;
  rascunho?: RascunhoLancamentoConciliacao | null;
  onCadastrarParceiro: (rascunho: Omit<RascunhoLancamentoConciliacao, "contaId" | "linhaId">) => void;
}>(function FormularioLancamentoPendente({
  linha,
  pessoas,
  categorias,
  centros,
  fazendaId,
  pessoaInicial,
  rascunho,
  onCadastrarParceiro,
}, ref) {
  const entrada = linha.direcao === "entrada";
  const [pessoaId, setPessoaId] = useState(() => pessoaInicial || rascunho?.pessoaId || "");
  const [descricao, setDescricao] = useState(() => rascunho?.descricao || textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento));
  const [categoriaId, setCategoriaId] = useState(() => rascunho?.categoriaId || "");
  const [centroCustoId, setCentroCustoId] = useState(() => rascunho?.centroCustoId || "");
  const [erro, setErro] = useState("");
  const chaveRef = useRef(novaChaveIdempotenciaTituloManual());

  useImperativeHandle(ref, () => ({
    pedido: () => {
      const pessoa = Number(pessoaId);
      const texto = descricao.trim();
      if (!Number.isInteger(pessoa) || pessoa <= 0) {
        setErro(entrada ? "Informe o cliente." : "Informe o fornecedor.");
        return null;
      }
      if (!texto) {
        setErro("Informe a descrição.");
        return null;
      }
      if (entrada && !fazendaId) {
        setErro("Esta conta precisa de uma fazenda para lançar.");
        return null;
      }
      setErro("");
      return {
        pessoaId: pessoa,
        descricao: texto,
        categoriaId: categoriaId ? Number(categoriaId) : null,
        centroCustoId: centroCustoId ? Number(centroCustoId) : null,
        idempotencyKey: chaveRef.current,
      };
    },
    falhou: (mensagem: string) => {
      chaveRef.current = novaChaveIdempotenciaTituloManual();
      setErro(mensagem);
    },
  }));

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="grid grid-cols-1 gap-2">
        <div className="min-w-0">
          <FormLabel required>{entrada ? "Cliente" : "Fornecedor"}</FormLabel>
          <CampoBusca
            required
            value={pessoaId}
            invalid={Boolean(erro) && !pessoaId}
            placeholder="Digite o nome"
            opcoes={pessoas.map(pessoa => ({ id: String(pessoa.id), nome: pessoa.nome }))}
            cadastrarRotulo="Cadastrar parceiro"
            onChange={setPessoaId}
            onCadastrar={() => onCadastrarParceiro({ pessoaId, descricao, categoriaId, centroCustoId })}
          />
        </div>
        <div className="min-w-0">
          <FormLabel required>Descrição</FormLabel>
          <FormInput variant="light" value={descricao} onChange={setDescricao} />
        </div>
        <div className="min-w-0">
          <FormLabel>Centro de custo</FormLabel>
          <CampoBusca
            value={centroCustoId}
            placeholder="Digite o centro de custo"
            opcoes={centros}
            onChange={setCentroCustoId}
          />
        </div>
        <div className="min-w-0">
          <FormLabel>Categoria</FormLabel>
          <CampoBusca
            value={categoriaId}
            placeholder="Digite a categoria"
            opcoes={categorias}
            onChange={setCategoriaId}
          />
        </div>
      </div>
      {erro ? <p className="text-[12px] text-red-600">{erro}</p> : null}
    </div>
  );
});

const FormularioTransferenciaPendente = forwardRef<FormularioTransferenciaHandle, {
  linha: LinhaBancoPendente;
  contas: readonly ContaFinanceiraV2Oficial[];
}>(function FormularioTransferenciaPendente({
  linha,
  contas,
}, ref) {
  const [contaOutraId, setContaOutraId] = useState("");
  const [descricao, setDescricao] = useState(() => textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento));
  const [erro, setErro] = useState("");
  const chaveRef = useRef(novaChaveIdempotenciaTransferencia());
  const rotuloConta = rotuloContaTransferenciaPendente(linha.direcao);

  useImperativeHandle(ref, () => ({
    pedido: () => {
      const outra = Number(contaOutraId);
      const texto = descricao.trim();
      if (!Number.isInteger(outra) || outra <= 0) {
        setErro(linha.direcao === "entrada" ? "Informe a conta de origem." : "Informe a conta de destino.");
        return null;
      }
      if (!texto) {
        setErro("Informe a descrição.");
        return null;
      }
      setErro("");
      return {
        contaOutraId: outra,
        descricao: texto,
        idempotencyKey: chaveRef.current,
      };
    },
    falhou: (mensagem: string) => {
      chaveRef.current = novaChaveIdempotenciaTransferencia();
      setErro(mensagem);
    },
  }));

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="min-w-0">
        <FormLabel required>Descrição</FormLabel>
        <FormInput variant="light" value={descricao} onChange={setDescricao} />
      </div>
      <div className="min-w-0">
        <FormLabel required>{rotuloConta}</FormLabel>
        <CampoBusca
          required
          value={contaOutraId}
          invalid={Boolean(erro) && !contaOutraId}
          placeholder="Digite a conta"
          opcoes={contas.map(conta => ({ id: String(conta.id), nome: conta.nome }))}
          onChange={setContaOutraId}
        />
      </div>
      {erro ? <p className="text-[12px] text-red-600">{erro}</p> : null}
    </div>
  );
});

function LinhaConciliacaoPendente({
  linha,
  movimentoSugerido,
  pessoas,
  contas,
  contasTransferencia,
  pessoasFormulario,
  categorias,
  centros,
  fazendaId,
  dataAbertura,
  ocupado,
  salvando,
  pessoaInicial,
  rascunho,
  onConciliar,
  onNaoLancar,
  onSalvar,
  onSalvarTransferencia,
  onPesquisar,
  onCadastrarParceiro,
}: {
  linha: LinhaBancoPendente;
  movimentoSugerido?: MovimentoExtratoV2;
  pessoas: PessoaOpcao[];
  contas: readonly ContaFinanceiraV2Oficial[];
  contasTransferencia: readonly ContaFinanceiraV2Oficial[];
  pessoasFormulario: PessoaOpcao[];
  categorias: { id: string; nome: string }[];
  centros: { id: string; nome: string }[];
  fazendaId: number | null;
  dataAbertura: string;
  ocupado: boolean;
  salvando: boolean;
  pessoaInicial?: string;
  rascunho?: RascunhoLancamentoConciliacao | null;
  onConciliar: (movimentoId: number) => void;
  onNaoLancar: () => void;
  onSalvar: (pedido: PedidoLancamentoPendente) => Promise<void>;
  onSalvarTransferencia: (pedido: PedidoTransferenciaPendente) => Promise<void>;
  onPesquisar: () => void;
  onCadastrarParceiro: (rascunho: Omit<RascunhoLancamentoConciliacao, "contaId" | "linhaId">) => void;
}) {
  const antesDaAbertura = Boolean(dataAbertura) && movimentoAnteriorAAbertura(linha.dataMovimento, dataAbertura);
  const alvoId = movimentoSugerido?.id ?? null;
  const [modoTransferencia, setModoTransferencia] = useState(false);
  const lancamentoRef = useRef<FormularioLancamentoHandle>(null);
  const transferenciaRef = useRef<FormularioTransferenciaHandle>(null);

  const conciliarOuGravar = async () => {
    if (ocupado || salvando) return;
    if (alvoId != null) {
      onConciliar(alvoId);
      return;
    }
    if (antesDaAbertura) return;
    try {
      if (modoTransferencia) {
        const pedido = transferenciaRef.current?.pedido();
        if (!pedido) return;
        await onSalvarTransferencia(pedido);
        return;
      }
      const pedido = lancamentoRef.current?.pedido();
      if (!pedido) return;
      await onSalvar(pedido);
    } catch (falha) {
      const mensagem = falha instanceof Error ? falha.message : "Não consegui gravar este lançamento.";
      if (modoTransferencia) transferenciaRef.current?.falhou(mensagem);
      else lancamentoRef.current?.falhou(mensagem);
    }
  };

  return (
    <article className="grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="flex h-full min-h-[108px] min-w-0 flex-col rounded border border-gray-200 bg-white p-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-gray-800" style={estiloInfo}>
            {formatDateBR(linha.dataMovimento)}
            <span className="ml-2 text-gray-500">{diaSemanaExtrato(linha.dataMovimento)}</span>
          </p>
          <p className="shrink-0 tabular-nums" style={{ ...estiloInfo, color: linha.direcao === "entrada" ? "#16A34A" : "#DC2626" }}>
            {linha.direcao === "entrada" ? formatarValorOficial(linha.valor) : textoValorComSinal(Number(linha.valor), true)}
          </p>
        </div>
        <p className="mt-auto line-clamp-2 pt-3 text-gray-800" style={estiloInfo} title={textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento)}>{textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento)}</p>
        <button
          type="button"
          disabled={ocupado}
          onClick={onNaoLancar}
          className="mt-2 self-start text-[13px] text-gray-500 underline disabled:opacity-40"
          style={{ fontFamily: FONTE }}
        >
          Não lançar
        </button>
      </div>
      <div className="flex items-center justify-center">
        <button
          type="button"
          disabled={ocupado || salvando || (alvoId == null && antesDaAbertura)}
          onClick={() => { void conciliarOuGravar(); }}
          className={cn(
            "min-h-[36px] rounded px-3 text-[13px] font-semibold text-white",
            (ocupado || salvando || (alvoId == null && antesDaAbertura)) && "cursor-not-allowed opacity-40",
          )}
          style={{ backgroundColor: "#4ECDC4" }}
        >
          {salvando ? "Conciliando..." : "Conciliar"}
        </button>
      </div>
      <div className="flex h-full min-h-[108px] min-w-0 flex-col items-start rounded border border-gray-200 bg-white p-3">
        <div className="mb-2 flex w-full justify-end">
          <button
            type="button"
            disabled={ocupado}
            aria-label="Pesquisar"
            onClick={onPesquisar}
            className="flex h-8 w-8 items-center justify-center rounded text-gray-500 hover:bg-gray-50 disabled:opacity-40"
          >
            <span className="material-icons text-[18px]">search</span>
          </button>
        </div>
        {movimentoSugerido ? (
          <div className="w-full">
            <div className="flex items-start justify-between gap-3">
              <p className="text-gray-800" style={estiloInfo}>
                {formatDateBR(movimentoSugerido.dataMovimento)}
                <span className="ml-2 text-gray-500">{diaSemanaExtrato(movimentoSugerido.dataMovimento)}</span>
              </p>
              <p className="shrink-0 tabular-nums" style={{ ...estiloInfo, color: movimentoSugerido.direcao === "entrada" ? "#16A34A" : "#DC2626" }}>
                {movimentoSugerido.direcao === "entrada" ? formatarValorOficial(movimentoSugerido.valor) : textoValorComSinal(Number(movimentoSugerido.valor), true)}
              </p>
            </div>
            <p className="mt-3 line-clamp-2 text-gray-800" style={estiloInfo}>
              {resumoSistemaConciliacao(
                movimentoSugerido.natureza,
                movimentoSugerido.descricao,
                pessoas.find(pessoa => pessoa.id === movimentoSugerido.contrapartePessoaId)?.nome ?? "",
                nomeContaDaTransferencia(movimentoSugerido, contas),
              )}
            </p>
          </div>
        ) : (
          <div className="flex w-full flex-col gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                disabled={antesDaAbertura || salvando}
                onClick={() => setModoTransferencia(false)}
                className={cn(
                  "min-h-[32px] border-b-2 px-0 text-[13px] disabled:opacity-40",
                  modoTransferencia ? "border-transparent text-gray-500" : "border-[#4ECDC4] text-[#0E7490]",
                )}
                style={{ fontFamily: FONTE, fontWeight: 600 }}
              >
                Novo lançamento
              </button>
              <button
                type="button"
                disabled={antesDaAbertura || salvando}
                onClick={() => setModoTransferencia(true)}
                className={cn(
                  "min-h-[32px] border-b-2 px-0 text-[13px] disabled:opacity-40",
                  modoTransferencia ? "border-[#4ECDC4] text-[#0E7490]" : "border-transparent text-gray-500",
                )}
                style={{ fontFamily: FONTE, fontWeight: 600 }}
              >
                Nova transferência
              </button>
            </div>
            <div className={modoTransferencia ? "hidden" : "w-full"}>
              <FormularioLancamentoPendente
                ref={lancamentoRef}
                linha={linha}
                pessoas={pessoasFormulario}
                categorias={categorias}
                centros={centros}
                fazendaId={fazendaId}
                pessoaInicial={pessoaInicial}
                rascunho={rascunho}
                onCadastrarParceiro={onCadastrarParceiro}
              />
            </div>
            <div className={modoTransferencia ? "w-full" : "hidden"}>
              <FormularioTransferenciaPendente
                ref={transferenciaRef}
                linha={linha}
                contas={contasTransferencia}
              />
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function ContasFinanceirasV2ExtratoPage() {
  const { user } = useAuth();
  const params = useParams<{ id?: string }>();
  const contaId = Number(params.id);
  const valida = Number.isInteger(contaId) && contaId > 0;
  const [, setLocation] = useLocation();
  const search = useSearch();
  const confirm = useConfirm();
  const hojeISO = formatDateInputLocal();
  const [filtro, setFiltro] = useState<FiltroVencimentoReceber>(() => mesDeHoje(formatDateInputLocal()));
  const [painelPeriodoAberto, setPainelPeriodoAberto] = useState(false);
  const [rascunhoDe, setRascunhoDe] = useState("");
  const [rascunhoAte, setRascunhoAte] = useState("");
  const [aba, setAba] = useState<"transacoes" | "pendentes">(() => (
    new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("aba") === "pendentes" ? "pendentes" : "transacoes"
  ));
  const [corrigirSaldoAberto, setCorrigirSaldoAberto] = useState(false);
  const [importarAberto, setImportarAberto] = useState(false);
  const [erroConciliacao, setErroConciliacao] = useState("");
  const [loteAberto, setLoteAberto] = useState(false);
  const [loteRodando, setLoteRodando] = useState(false);
  const [diasAbertos, setDiasAbertos] = useState<ReadonlySet<string>>(() => new Set());
  const [dataAsc, setDataAsc] = useState(true);
  const [arrastandoArquivo, setArrastandoArquivo] = useState(false);
  const [arquivoNome, setArquivoNome] = useState("");
  const [arquivoTexto, setArquivoTexto] = useState("");
  const [saldoInformado, setSaldoInformado] = useState("");
  const [dataSaldoInformada, setDataSaldoInformada] = useState("");
  const [erroSaldoImportacao, setErroSaldoImportacao] = useState("");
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
  const pessoasQuery = trpc.pessoas.list.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery();
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery();
  const lancarExtrato = trpc.financeiroV2.tituloCreateELiquidarExtrato.useMutation();
  const apropriarExtrato = trpc.financeiroV2.titulosApropriar.useMutation();
  const transferirExtrato = trpc.financeiroV2.transferenciaCreate.useMutation();
  const estornarTransferencia = trpc.financeiroV2.transferenciaEstornar.useMutation();
  const banco = trpc.financeiroV2.extratoBancoListar.useQuery(
    { contaId, de: intervalo?.de, ate: intervalo?.ate },
    { enabled: valida },
  );
  const bancoTodo = trpc.financeiroV2.extratoBancoListar.useQuery(
    { contaId },
    { enabled: valida },
  );
  const primeiraImportacao = bancoTodo.isSuccess && (bancoTodo.data ?? []).length === 0;
  const extratoJaImportado = bancoTodo.isSuccess && (bancoTodo.data ?? []).length > 0;
  const vinculos = trpc.financeiroV2.extratoBancoVinculos.useQuery(
    { contaId },
    { enabled: valida },
  );
  const previa = trpc.financeiroV2.extratoBancoPrevia.useMutation();
  const importar = trpc.financeiroV2.extratoBancoImportar.useMutation();
  const conciliar = trpc.financeiroV2.extratoBancoConciliar.useMutation();
  const desfazer = trpc.financeiroV2.extratoBancoDesfazer.useMutation();
  const naoLancar = trpc.financeiroV2.extratoBancoNaoLancar.useMutation();
  const voltarPendente = trpc.financeiroV2.extratoBancoVoltarPendente.useMutation();
  const extrato = trpc.financeiroV2.movimentosExtrato.useQuery(
    { contaId, de: intervalo?.de || undefined, ate: intervalo?.ate || undefined },
    { enabled: valida },
  );
  const limparImportacao = () => {
    setArquivoNome("");
    setArquivoTexto("");
    setSaldoInformado("");
    setDataSaldoInformada("");
    setErroSaldoImportacao("");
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
    const texto = await textoDoArquivoExtrato(arquivo);
    setArquivoNome(arquivo.name);
    setArquivoTexto(texto);
    setErroSaldoImportacao("");
    previa.mutate(
      { contaId, nomeArquivo: arquivo.name, texto },
      {
        onSuccess: resumo => {
          setSaldoInformado(textoSaldoDoArquivo(resumo.saldoFinal));
          setDataSaldoInformada(resumo.dataSaldoFinal ?? "");
        },
      },
    );
  };

  const confirmarImportacao = () => {
    if (!valida || !arquivoTexto || previa.data?.contaSituacao === "diverge") return;
    const saldoTexto = primeiraImportacao ? saldoInformado.trim() : "";
    const saldoNumero = saldoTexto ? lerSaldoInicialExtrato(saldoTexto) : null;
    if (saldoTexto && (saldoNumero == null || !diaSeguinteExtrato(dataSaldoInformada))) {
      setErroSaldoImportacao("Informe o saldo do banco no fim do extrato.");
      return;
    }
    setErroSaldoImportacao("");
    importar.mutate(
      {
        contaId,
        nomeArquivo: arquivoNome || "extrato.ofx",
        texto: arquivoTexto,
        saldoFinal: saldoTexto || undefined,
        dataSaldoFinal: saldoTexto ? dataSaldoInformada : undefined,
      },
      {
        onSuccess: async () => {
          await Promise.all([
            utils.financeiroV2.extratoBancoListar.invalidate(),
            utils.financeiroV2.movimentosExtrato.invalidate(),
            utils.financeiroV2.contasList.invalidate(),
          ]);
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
      utils.financeiroV2.movimentosExtrato.invalidate(),
      utils.financeiroV2.contasList.invalidate(),
    ]);
  };

  const pedirDesfazer = async (movimentoId: number) => {
    await confirm({
      title: "Desfazer conciliação?",
      description: "A linha do banco volta para Conciliações pendentes. O lançamento continua na conta.",
      confirmText: "Desfazer",
      cancelText: "Manter conciliado",
      variant: "warning",
      onConfirm: async () => {
        await desfazer.mutateAsync({ contaId, movimentoId });
        await atualizarConciliacao();
      },
    });
  };

  const pedirEstornarTransferencia = async (transferenciaId: number) => {
    await confirm({
      title: "Estornar esta transferência?",
      description: "O valor volta para a conta de origem e sai da conta de destino. Se a linha do banco estiver conciliada, ela volta para as pendentes.",
      confirmText: "Estornar",
      cancelText: "Manter transferência",
      variant: "warning",
      onConfirm: async () => {
        await estornarTransferencia.mutateAsync({
          transferenciaId,
          idempotencyKey: novaChaveIdempotenciaTransferencia(),
          dataTransferencia: hojeISO,
        });
        await atualizarConciliacao();
      },
    });
  };

  const pedirNaoLancar = async (linhaBancoId: number) => {
    await confirm({
      title: "Não lançar esta linha?",
      description: "A linha sai das pendentes. Nenhum lançamento é criado e o saldo da conta não muda.",
      confirmText: "Não lançar",
      cancelText: "Manter pendente",
      variant: "warning",
      onConfirm: async () => {
        await naoLancar.mutateAsync({ contaId, linhaBancoId });
        await atualizarConciliacao();
      },
    });
  };

  const pedirVoltarPendente = async (linhaBancoId: number) => {
    await confirm({
      title: "Voltar esta linha para as pendentes?",
      description: "A linha volta para Conciliações pendentes e o saldo da conta não muda.",
      confirmText: "Voltar",
      cancelText: "Manter de fora",
      variant: "warning",
      onConfirm: async () => {
        await voltarPendente.mutateAsync({ contaId, linhaBancoId });
        await atualizarConciliacao();
      },
    });
  };

  const conciliarLinha = (linhaId: number, movimentoId: number) => {
    setErroConciliacao("");
    conciliar.mutate(
      { contaId, linhaBancoId: linhaId, movimentoId },
      {
        onSuccess: () => { void atualizarConciliacao(); },
        onError: erro => setErroConciliacao(erro.message),
      },
    );
  };
  const conciliarDepoisDeGravar = async (linhaId: number, movimentoId: number) => {
    try {
      await conciliar.mutateAsync({ contaId, linhaBancoId: linhaId, movimentoId });
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : "Não consegui conciliar esta linha.";
      setErroConciliacao(mensagem);
      toast.error("O lançamento foi gravado, mas a conciliação não entrou.");
    }
    await atualizarConciliacao();
  };

  const resumoImportacao = previa.data as ResumoExtratoBanco | undefined;
  const linhasBanco = banco.data ?? [];
  const extratoData = extrato.data as ExtratoV2Oficial | undefined;
  const movimentos = useMemo(
    () => ordenarMovimentosExtrato(extratoData?.movimentos ?? []),
    [extratoData?.movimentos],
  );
  const movimentosVisiveis = useMemo(
    () => movimentosVisiveisNoExtrato(movimentos),
    [movimentos],
  );
  const gruposExtrato = useMemo(() => gruposDoExtrato(movimentos), [movimentos]);
  const gruposVisiveis = useMemo(() => gruposDoExtrato(movimentosVisiveis), [movimentosVisiveis]);
  const gruposNaTela = useMemo(() => {
    if (dataAsc) return gruposVisiveis;
    return [...gruposVisiveis].reverse().map(grupo => ({ ...grupo, itens: [...grupo.itens].reverse() }));
  }, [gruposVisiveis, dataAsc]);
  const saldoPorDia = useMemo(() => {
    const saldoAtual = Number(extratoData?.saldoAtual);
    const periodoAlcancaoHoje = !intervalo?.ate || intervalo.ate >= hojeISO;
    if (!periodoAlcancaoHoje || !Number.isFinite(saldoAtual)) return null;
    return saldoNoFimDoDia(gruposExtrato, saldoAtual);
  }, [extratoData?.saldoAtual, gruposExtrato, intervalo?.ate, hojeISO]);
  const ligados = new Set(vinculos.data ?? []);
  const pendentes = linhasBanco.filter(linha => linha.movimentoId == null && !linha.ignorada);
  const naoLancadas = linhasBanco.filter(linha => linha.movimentoId == null && linha.ignorada);
  const sugestoes = sugerirConciliacao(pendentes, movimentosVisiveis, ligados);
  const encontradas = pendentes.filter(linha => sugestoes.has(linha.id));
  const somaEncontradas = encontradas.reduce((total, linha) => total + Math.abs(Number(linha.valor) || 0), 0);
  const recebimentosPeriodo = movimentosVisiveis
    .filter(movimento => movimento.direcao === "entrada")
    .reduce((total, movimento) => total + (Number(movimento.valor) || 0), 0);
  const pagamentosPeriodo = movimentosVisiveis
    .filter(movimento => movimento.direcao === "saida")
    .reduce((total, movimento) => total + (Number(movimento.valor) || 0), 0);
  const naoConciliados = movimentosVisiveis
    .filter(movimento => !ligados.has(movimento.id))
    .reduce((total, movimento) => total + Math.abs(Number(movimento.valor) || 0), 0);
  const contas = (contasQuery.data ?? []) as ContaFinanceiraV2Oficial[];
  const pessoasBrutas = (pessoasQuery.data ?? []) as Array<{ id: number; nome?: string | null; nomeFantasia?: string | null; razaoSocial?: string | null; ativo?: boolean | null; tipo?: string | null }>;
  const pessoas = pessoasBrutas.map(pessoa => ({ id: pessoa.id, nome: nomePessoaLista(pessoa) }));
  const pessoasCadastro: FornecedorDespesaV2[] = pessoasBrutas.map(pessoa => ({
    id: pessoa.id,
    nome: nomePessoaLista(pessoa),
    ativo: pessoa.ativo,
    tipo: pessoa.tipo,
  }));
  const ocupadoConciliacao = conciliar.isPending || naoLancar.isPending || voltarPendente.isPending || loteRodando || lancarExtrato.isPending || apropriarExtrato.isPending || transferirExtrato.isPending;
  const retornoParceiro = retornoParceiroDaConciliacao(search);
  const rascunhoLancamento = lerRascunhoLancamentoConciliacao();

  const conciliarEncontradas = async () => {
    if (encontradas.length < 2 || loteRodando) return;
    setLoteRodando(true);
    setErroConciliacao("");
    let falhas = 0;
    for (const linha of encontradas) {
      const movimentoId = sugestoes.get(linha.id);
      if (!movimentoId) continue;
      try {
        await conciliar.mutateAsync({ contaId, linhaBancoId: linha.id, movimentoId });
      } catch (erro) {
        falhas += 1;
        setErroConciliacao(erro instanceof Error ? erro.message : "Não consegui conciliar esta linha.");
      }
    }
    await atualizarConciliacao();
    setLoteRodando(false);
    setLoteAberto(false);
    if (falhas > 0) setErroConciliacao(`Não consegui conciliar ${falhas} de ${encontradas.length}.`);
  };
  const conta = extratoData?.conta ?? contas.find(item => item.id === contaId);
  const fazendaIdConta = conta?.fazendaId ?? null;
  const categoriasReceita = categoriasParaReceita((categoriasQuery.data ?? []) as CategoriaReceitaOpcao[]);
  const categoriasDespesa = categoriasParaDespesa((categoriasQuery.data ?? []) as CategoriaReceitaOpcao[]);
  const centrosConta = centrosParaReceita((centrosQuery.data ?? []) as CentroReceitaOpcao[], fazendaIdConta ? String(fazendaIdConta) : "");
  const salvarLancamentoPendente = async (linha: LinhaBancoPendente, pedido: PedidoLancamentoPendente) => {
    const valor = Math.abs(Number(linha.valor));
    if (!Number.isFinite(valor) || valor <= 0) throw new Error("O valor do banco precisa ser maior que zero.");
    const resultado = await lancarExtrato.mutateAsync({
      tipo: linha.direcao === "entrada" ? "receber" : "pagar",
      pessoaId: pedido.pessoaId,
      descricao: pedido.descricao,
      dataCompetencia: linha.dataMovimento,
      valorOriginal: valor,
      fazendaOrigemId: fazendaIdConta,
      parcelas: [{ numero: 1, vencimento: linha.dataMovimento, valorOriginal: valor }],
      idempotencyKey: pedido.idempotencyKey,
      contaRecebimentoId: contaId,
      dataLiquidacao: linha.dataMovimento,
    });
    if (fazendaIdConta && (pedido.categoriaId || pedido.centroCustoId)) {
      try {
        await apropriarExtrato.mutateAsync({
          tituloId: resultado.id,
          itens: [{
            valor,
            fazendaId: fazendaIdConta,
            categoriaId: pedido.categoriaId,
            centroCustoId: pedido.centroCustoId,
          }],
        });
      } catch {
        toast.error("O lançamento foi salvo, mas a categoria ou o centro de custo não entrou.");
      }
    }
    if (!resultado.movimentoId) throw new Error("O lançamento foi gravado, mas a conciliação não entrou.");
    toast.success(linha.direcao === "entrada" ? "Receita cadastrada e recebida nesta conta." : "Despesa cadastrada e paga nesta conta.");
    limparRascunhoLancamentoConciliacao();
    await utils.financeiroV2.titulosList.invalidate();
    await conciliarDepoisDeGravar(linha.id, resultado.movimentoId);
  };
  const contasTransferencia = contasDestinoTransferencia(
    contasParaTransferenciaNaFazenda(
      contas,
      user?.id,
      fazendaIdConta ? String(fazendaIdConta) : "todas",
      Boolean(fazendaIdConta),
    ),
    String(contaId),
  );
  const salvarTransferenciaPendente = async (linha: LinhaBancoPendente, pedido: PedidoTransferenciaPendente) => {
    const validado = validarTransferenciaCaixaV2(
      pedidoTransferenciaDaLinhaPendente(linha, contaId, pedido.contaOutraId, pedido.descricao),
      contas,
      user?.id,
    );
    if (!validado.ok) {
      const mensagem = validado.erros.contaOrigemId || validado.erros.contaDestinoId || validado.erros.valor || validado.erros.dataTransferencia || "Não consegui gravar esta transferência.";
      throw new Error(mensagem);
    }
    const criada = await transferirExtrato.mutateAsync({
      ...validado.payload,
      idempotencyKey: pedido.idempotencyKey,
    });
    const movimentoId = linha.direcao === "entrada" ? criada.movimentoDestinoId : criada.movimentoOrigemId;
    if (!movimentoId) throw new Error("A transferência foi gravada, mas a conciliação não entrou.");
    toast.success("Transferência cadastrada.");
    await utils.financeiroV2.contasList.invalidate();
    await conciliarDepoisDeGravar(linha.id, movimentoId);
  };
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
          <div className="flex flex-col items-end gap-2">
            <p className="flex items-baseline gap-2" aria-label="Saldo atual">
              <span className="uppercase text-gray-500" style={estiloCabecalho}>Saldo atual</span>
              <span className="tabular-nums text-gray-800" style={{ fontFamily: FONTE, fontSize: "16px", fontWeight: 600 }}>
                {extrato.isLoading || extrato.error ? "—" : formatarValorOficial(extratoData?.saldoAtual)}
              </span>
            </p>
            <button
              type="button"
              disabled={!conta || conta.saldoAbertura == null || extratoData?.saldoAtual == null}
              onClick={() => setCorrigirSaldoAberto(true)}
              className="text-[13px] font-semibold text-[#4ECDC4] disabled:opacity-40"
              style={{ fontFamily: FONTE }}
            >
              Corrigir saldo inicial
            </button>
          </div>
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
              <table className="w-full min-w-[860px] border-collapse">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    {([
                      ["data", "Data"],
                      ["transacao", "Transação"],
                      ["valor", "Valor"],
                      ["situacao", "Situação"],
                    ] as const).map(([id, rotulo]) => (
                      <th
                        key={id}
                        aria-sort={id === "data" ? (dataAsc ? "ascending" : "descending") : undefined}
                        className="px-3 py-2 text-center uppercase text-gray-500"
                        style={estiloCabecalho}
                      >
                        {id === "data" ? (
                          <button
                            type="button"
                            onClick={() => setDataAsc(atual => !atual)}
                            className="inline-flex items-center justify-center gap-0.5 uppercase text-gray-500"
                            style={estiloCabecalho}
                            aria-label={dataAsc ? "Mostrar a data mais recente primeiro" : "Mostrar a data mais antiga primeiro"}
                          >
                            {rotulo}
                            <span className="material-icons text-[14px] leading-none text-gray-600" aria-hidden>
                              {dataAsc ? "arrow_drop_up" : "arrow_drop_down"}
                            </span>
                          </button>
                        ) : rotulo}
                      </th>
                    ))}
                    <th className="w-10 px-2 py-2 text-center" aria-label="Anexo" />
                    <th className="px-3 py-2 text-center uppercase text-gray-500" style={estiloCabecalho}>Desfazer conciliação</th>
                  </tr>
                </thead>
                <tbody>
                  {extrato.isLoading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_CONTAS_V2_CARREGANDO}</td>
                    </tr>
                  ) : movimentosVisiveis.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_EXTRATO_V2_VAZIO}</td>
                    </tr>
                  ) : gruposNaTela.map(grupo => {
                    const soma = somaDoDia(grupo.itens);
                    const aberto = diasAbertos.has(grupo.data);
                    const saldoDia = saldoPorDia?.get(grupo.data);
                    return (
                    <Fragment key={grupo.data}>
                      <tr
                        className="cursor-pointer bg-[#E8F6F8]"
                        tabIndex={0}
                        aria-expanded={aberto}
                        onClick={() => {
                          setDiasAbertos(atual => {
                            const proximo = new Set(atual);
                            if (proximo.has(grupo.data)) proximo.delete(grupo.data);
                            else proximo.add(grupo.data);
                            return proximo;
                          });
                        }}
                        onKeyDown={evento => {
                          if (evento.key !== "Enter" && evento.key !== " ") return;
                          evento.preventDefault();
                          setDiasAbertos(atual => {
                            const proximo = new Set(atual);
                            if (proximo.has(grupo.data)) proximo.delete(grupo.data);
                            else proximo.add(grupo.data);
                            return proximo;
                          });
                        }}
                      >
                        <td className="px-3 py-2 text-center align-middle">
                          <span className="inline-flex items-center justify-center gap-1 text-gray-800" style={{ ...estiloInfo, fontWeight: 600 }}>
                            <span className="material-icons text-[18px] text-gray-600">{aberto ? "expand_less" : "expand_more"}</span>
                            {formatDateBR(grupo.data)}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center align-middle text-gray-800" style={{ ...estiloInfo, fontWeight: 600 }}>Saldo do dia</td>
                        <td className="px-3 py-2 text-center align-middle tabular-nums text-gray-800" style={{ ...estiloInfo, fontWeight: 600 }}>
                          {textoValorComSinal(saldoDia ?? soma, (saldoDia ?? soma) < 0)}
                        </td>
                        <td />
                        <td aria-label="Anexo" />
                        <td />
                      </tr>
                      {aberto ? grupo.itens.map(mov => {
                        const partes = detalheTransacao(mov.descricao, mov.natureza, nomeContaDaTransferencia(mov, contas));
                        const conciliado = ligados.has(mov.id);
                        return (
                        <tr key={mov.id} className="border-t border-gray-50 hover:bg-gray-50/50">
                          <td className="px-3 py-2.5 text-center align-middle text-gray-500" style={estiloInfo}>{formatDateBR(mov.dataMovimento)}</td>
                          <td className="px-3 py-2.5 text-center align-middle">
                            <p className="text-gray-500" style={estiloInfo}>{partes.titulo}</p>
                            {partes.detalhe ? <p className="text-gray-500" style={estiloCabecalho}>{partes.detalhe}</p> : null}
                          </td>
                          <td
                            className="px-3 py-2.5 text-center align-middle tabular-nums"
                            style={{ ...estiloInfo, color: mov.direcao === "entrada" ? "#16A34A" : "#DC2626" }}
                          >
                            {textoValorComSinal(Number(mov.valor) || 0, mov.direcao === "saida")}
                          </td>
                          <td className="px-3 py-2.5 text-center align-middle" style={estiloInfo}>
                            {conciliado ? (
                              <span className="inline-flex rounded px-2 py-0.5 text-[12px] font-medium" style={{ backgroundColor: "#DCFCE7", color: "#16A34A" }}>Conciliado</span>
                            ) : (
                              <span className="text-gray-400">Pendente</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-center align-middle" aria-label="Anexo" />
                          <td className="px-3 py-2.5 text-center align-middle" style={estiloInfo}>
                            <div className="flex flex-col items-center gap-1">
                              {conciliado && !mov.transferenciaId ? (
                                <button
                                  type="button"
                                  className="text-[13px] text-gray-500 underline"
                                  disabled={desfazer.isPending}
                                  onClick={() => { void pedirDesfazer(mov.id); }}
                                >
                                  Desfazer conciliação
                                </button>
                              ) : null}
                              {mov.transferenciaId ? (
                                <button
                                  type="button"
                                  className="text-[13px] text-gray-500 underline"
                                  disabled={estornarTransferencia.isPending}
                                  onClick={() => { void pedirEstornarTransferencia(mov.transferenciaId!); }}
                                >
                                  Estornar
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                        );
                      }) : null}
                    </Fragment>
                    );
                  })}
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
          ) : pendentes.length === 0 && naoLancadas.length === 0 ? (
            <p className="rounded border border-gray-100 bg-white px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_EXTRATO_BANCO_PENDENTE_VAZIO}</p>
          ) : (
            <>
              {pendentes.length === 0 ? (
                <p className="rounded border border-gray-100 bg-white px-4 py-10 text-center text-gray-400" style={estiloInfo}>{MSG_EXTRATO_BANCO_PENDENTE_VAZIO}</p>
              ) : (
                <>
                  {encontradas.length > 1 ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={ocupadoConciliacao}
                        onClick={() => setLoteAberto(true)}
                        className="min-h-[36px] rounded px-3 text-[13px] font-semibold text-white disabled:opacity-40"
                        style={{ backgroundColor: "#4ECDC4" }}
                      >
                        Conciliar as encontradas
                      </button>
                    </div>
                  ) : null}
                  {erroConciliacao ? <p className="text-gray-600" style={estiloInfo}>{erroConciliacao}</p> : null}
                  {pendentes.map(linha => {
                    const movimentoId = sugestoes.get(linha.id);
                    const movimento = movimentosVisiveis.find(item => item.id === movimentoId);
                    return (
                      <LinhaConciliacaoPendente
                        key={linha.id}
                        linha={linha}
                        movimentoSugerido={movimento}
                        pessoas={pessoas}
                        contas={contas}
                        contasTransferencia={contasTransferencia}
                        pessoasFormulario={(linha.direcao === "entrada" ? pagadoresAtivosReceita(pessoasCadastro) : contrapartesDespesa(pessoasCadastro)).map(pessoa => ({ id: pessoa.id, nome: pessoa.nome }))}
                        categorias={(linha.direcao === "entrada" ? categoriasReceita : categoriasDespesa).map(categoria => ({
                          id: String(categoria.id),
                          nome: nomeCategoriaReceita(categoria, (categoriasQuery.data ?? []) as CategoriaReceitaOpcao[]),
                        }))}
                        centros={centrosConta.map(centro => ({ id: String(centro.id), nome: centro.nome }))}
                        fazendaId={fazendaIdConta}
                        dataAbertura={conta?.dataSaldoAbertura ?? ""}
                        ocupado={ocupadoConciliacao}
                        salvando={lancarExtrato.isPending || apropriarExtrato.isPending || transferirExtrato.isPending}
                        pessoaInicial={retornoParceiro?.linhaId === linha.id ? String(retornoParceiro.pessoaId) : undefined}
                        rascunho={rascunhoLancamento?.contaId === contaId && rascunhoLancamento.linhaId === linha.id ? rascunhoLancamento : null}
                        onConciliar={movimentoAlvo => conciliarLinha(linha.id, movimentoAlvo)}
                        onNaoLancar={() => { void pedirNaoLancar(linha.id); }}
                        onSalvar={pedido => salvarLancamentoPendente(linha, pedido)}
                        onSalvarTransferencia={pedido => salvarTransferenciaPendente(linha, pedido)}
                        onPesquisar={() => setLocation(caminhoListaDaLupaPendente(linha, contaId, fazendaIdConta))}
                        onCadastrarParceiro={campos => {
                          guardarRascunhoLancamentoConciliacao({ contaId, linhaId: linha.id, ...campos });
                          setLocation(caminhoCadastroParceiroDaConciliacao(contaId, linha));
                        }}
                      />
                    );
                  })}
                </>
              )}
              {naoLancadas.length > 0 ? (
                <div className="space-y-3 pt-2">
                  <p className="text-gray-700" style={{ ...estiloInfo, fontWeight: 600 }}>Linhas que não serão lançadas</p>
                  {naoLancadas.map(linha => (
                    <article key={linha.id} className="flex items-start justify-between gap-3 rounded border border-gray-200 bg-white p-3">
                      <div className="min-w-0">
                        <p className="text-gray-800" style={estiloInfo}>
                          {formatDateBR(linha.dataMovimento)}
                          <span className="ml-2 text-gray-500">{diaSemanaExtrato(linha.dataMovimento)}</span>
                        </p>
                        <p className="mt-2 line-clamp-2 text-gray-800" style={estiloInfo} title={textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento)}>
                          {textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento)}
                        </p>
                        <button
                          type="button"
                          disabled={ocupadoConciliacao}
                          onClick={() => { void pedirVoltarPendente(linha.id); }}
                          className="mt-2 text-[13px] text-gray-500 underline disabled:opacity-40"
                          style={{ fontFamily: FONTE }}
                        >
                          Voltar para pendentes
                        </button>
                      </div>
                      <p className="shrink-0 tabular-nums" style={{ ...estiloInfo, color: linha.direcao === "entrada" ? "#16A34A" : "#DC2626" }}>
                        {linha.direcao === "entrada" ? formatarValorOficial(linha.valor) : textoValorComSinal(Number(linha.valor), true)}
                      </p>
                    </article>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
        )}
      </div>
      <Dialog open={loteAberto} onOpenChange={aberto => { if (!loteRodando) setLoteAberto(aberto); }}>
        <DialogContent className="sm:max-w-lg bg-white">
          <DialogTitle className="text-[18px] font-semibold text-gray-900" style={{ fontFamily: FONTE }}>
            Conciliar as encontradas
          </DialogTitle>
          <DialogDescription className="sr-only">
            Lançamentos encontrados para conciliar.
          </DialogDescription>
          <ul className="mt-3 max-h-64 overflow-y-auto rounded border border-gray-100">
            {encontradas.map(linha => (
              <li key={linha.id} className="flex items-start justify-between gap-3 border-b border-gray-50 px-3 py-2 last:border-b-0">
                <div className="min-w-0">
                  <p className="text-gray-800" style={estiloInfo}>{formatDateBR(linha.dataMovimento)}</p>
                  <p className="truncate text-gray-500" style={estiloCabecalho}>{textoVisivelExtratoBanco(linha.descricao, linha.dataMovimento)}</p>
                </div>
                <p className="shrink-0 tabular-nums" style={{ ...estiloInfo, color: linha.direcao === "entrada" ? "#16A34A" : "#DC2626" }}>
                  {linha.direcao === "entrada" ? formatarValorOficial(linha.valor) : textoValorComSinal(Number(linha.valor), true)}
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-gray-800" style={{ ...estiloInfo, fontWeight: 600 }}>Total</p>
            <p className="tabular-nums text-gray-800" style={{ ...estiloInfo, fontWeight: 600 }}>{formatarValorOficial(somaEncontradas)}</p>
          </div>
          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={loteRodando}
              onClick={() => setLoteAberto(false)}
              className="min-h-[36px] rounded border border-gray-200 bg-white px-3 text-[13px] text-gray-700 disabled:opacity-40"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={loteRodando || encontradas.length < 2}
              onClick={() => { void conciliarEncontradas(); }}
              className="min-h-[36px] rounded px-3 text-[13px] font-semibold text-white disabled:opacity-40"
              style={{ backgroundColor: "#4ECDC4" }}
            >
              {loteRodando ? "Conciliando..." : "Conciliar"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={importarAberto} onOpenChange={aberto => { if (!aberto && !importar.isPending) { setImportarAberto(false); limparImportacao(); } }}>
        <DialogContent className="sm:max-w-3xl bg-white p-0 gap-0">
          <div className="border-b border-gray-100 px-5 py-4 pr-12">
            <DialogTitle className="text-[18px] font-semibold text-gray-900" style={{ fontFamily: FONTE }}>
              Importe seu extrato
            </DialogTitle>
            <DialogDescription className="sr-only">
              Na primeira importação, o saldo do fim do extrato pode virar o saldo inicial. Nas próximas, o saldo inicial permanece o mesmo. As linhas não criam pagamento nem recebimento.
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
                  Se você informar o saldo, ele vira o saldo inicial da conta e ela passa a valer no dia seguinte. Nas próximas importações, o saldo inicial permanece o mesmo. As linhas do arquivo não criam pagamento nem recebimento.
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
            {resumoImportacao && resumoImportacao.contaSituacao !== "diverge" && primeiraImportacao ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-gray-700" style={{ fontFamily: FONTE }}>Saldo do banco no fim deste extrato</span>
                  <CampoValor
                    autoComplete="off"
                    value={saldoInformado}
                    onChange={valor => { setSaldoInformado(valor); setErroSaldoImportacao(""); }}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-gray-700" style={{ fontFamily: FONTE }}>Data desse saldo</span>
                  <FormDatePicker variant="light" value={dataSaldoInformada} onChange={data => { setDataSaldoInformada(data); setErroSaldoImportacao(""); }} />
                </label>
                {diaSeguinteExtrato(dataSaldoInformada) ? (
                  <p className="text-gray-600 sm:col-span-2" style={estiloInfo}>
                    A conta passa a valer em {formatDateBR(diaSeguinteExtrato(dataSaldoInformada) ?? "")}.
                  </p>
                ) : null}
              </div>
            ) : null}
            {resumoImportacao && resumoImportacao.contaSituacao !== "diverge" && extratoJaImportado ? (
              <p className="mt-3 text-gray-600" style={estiloInfo}>
                Esta conta já tem extrato. O saldo inicial permanece o mesmo.
              </p>
            ) : null}
            {erroSaldoImportacao ? <p className="mt-3 text-gray-600" style={estiloInfo}>{erroSaldoImportacao}</p> : null}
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
              disabled={!resumoImportacao || resumoImportacao.contaSituacao === "diverge" || (resumoImportacao.novas === 0 && saldoInformado.trim() === "") || importar.isPending}
              className="min-h-[40px] rounded px-4 text-[14px] font-semibold text-white disabled:opacity-40"
              style={{ backgroundColor: "#16A34A", fontFamily: FONTE }}
            >
              {importar.isPending ? "Importando..." : "Importar extrato"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <CorrigirSaldoInicialDialog
        conta={conta && extratoData?.saldoAtual != null ? { ...conta, saldoAtual: extratoData.saldoAtual } : null}
        aberto={corrigirSaldoAberto}
        onFechar={() => setCorrigirSaldoAberto(false)}
      />
    </AppLayout>
  );
}
