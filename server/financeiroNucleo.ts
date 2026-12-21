import { TRPCError } from "@trpc/server";
import { diaSeguinteExtrato } from "../shared/extratoBanco";
import { centavosEmPartesIguais, centavosNaProporcao, fromCentavos } from "../shared/financeiroMoeda";
import { and, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  financeiroApropriacoes,
  financeiroCategorias,
  financeiroCentrosCusto,
  financeiroContas,
  financeiroExtratoBanco,
  financeiroLiquidacaoAlocacoes,
  financeiroLiquidacoes,
  financeiroMovimentos,
  financeiroParcelas,
  financeiroTitulos,
  financeiroTransferencias,
  fazendas,
  movimentacoes,
  pessoas,
  users,
  usuarioFazendas,
  usuarioPermissoes,
} from "../drizzle/schema";
import type { PapelConta, SituacaoUsuario } from "./_core/identidadeSessao";
import type { LinhaUsuarioCadastro } from "./cadastroAnimalAutorizado";
import {
  acessoDaSessaoFinanceiro,
  conferirFazendasDaSessao,
  documentoFinanceiroVisivel,
  type AcessoFinanceiro,
  type SessaoFinanceiro,
} from "./consultaFinanceiroAutorizada";
import {
  calcularSaldoConta,
  caixaDaAlocacao,
  derivarSaldoParcela,
  derivarSituacaoTitulo,
  somarDinheiro,
  direcaoDaLiquidacao,
  dinheiroPositivo,
  FINANCEIRO_ORIGEM_MANUAL,
  isFinanceiroContaTipo,
  isFinanceiroNatureza,
  MSG_FIN_APROPRIACAO_SOMA,
  MSG_FIN_CANCELAR_COM_LIQUIDACAO,
  MSG_FIN_CATEGORIA_DUPLICADA,
  MSG_FIN_CATEGORIA_TIPO,
  MSG_FIN_CENTRO_FAZENDA,
  MSG_FIN_CONTA_ABERTURA_TRAVADA,
  MSG_FIN_CONTA_INATIVA,
  MSG_FIN_CONTA_NAO_ENCONTRADA,
  MSG_FIN_CONTA_OUTRA_FAZENDA,
  MSG_FIN_SALDO_INSUFICIENTE,
  fazendaIdNormalizado,
  MSG_FIN_DATA_ANTES_ABERTURA,
  MSG_FIN_ESCOPO,
  MSG_FIN_FAZENDA_INVALIDA,
  MSG_FIN_FAZENDA_OBRIGATORIA,
  MSG_FIN_FORMULA_CAIXA,
  MSG_FIN_IDEMPOTENCY,
  MSG_FIN_IDEMPOTENCIA_CONFLITO,
  MSG_FIN_LIQUIDACAO_JA_ESTORNADA,
  MSG_FIN_LIQUIDACAO_NAO_ENCONTRADA,
  MSG_FIN_MOVIMENTO_LIQUIDACAO,
  MSG_FIN_ORIGEM_DUPLICADA,
  MSG_FIN_OVERPAYMENT,
  MSG_FIN_LANCAMENTO_COM_BAIXA,
  MSG_FIN_LANCAMENTO_COMPARTILHADO,
  MSG_FIN_LANCAMENTO_ORIGEM,
  MSG_FIN_PARCELA_COM_RECEBIMENTO,
  MSG_FIN_PARCELA_NAO_ENCONTRADA,
  MSG_FIN_PARCELAS_SOMA,
  MSG_FIN_PESSOA_INVALIDA,
  MSG_FIN_PESSOAS_MISTURADAS,
  MSG_FIN_TIPO_LIQUIDACAO,
  MSG_FIN_TIPOS_MISTURADOS,
  MSG_FIN_TITULO_CANCELADO,
  MSG_FIN_TITULO_COM_LIQUIDACAO,
  MSG_FIN_TITULO_NAO_ENCONTRADO,
  MSG_FIN_TRANSFERENCIA_JA_ESTORNADA,
  MSG_FIN_TRANSFERENCIA_MESMA_CONTA,
  MSG_FIN_TRANSFERENCIA_PERNAS,
  MSG_FIN_VALOR_POSITIVO,
  naturezaDaLiquidacao,
  persistirValor,
  toCentavos,
  validarComponentesAlocacao,
  validarOrigemTitulo,
  validarPernasTransferencia,
  validarSomaParcelas,
  categoriaCompativelComTitulo,
  centroCompativelComFazenda,
  derivarApropriacao,
  movimentoAnteriorAAbertura,
  montarAlcanceTitulosLiquidacao,
  retryEstornoBateComPedido,
  retryPagamentoBateComPedido,
  type FinanceiroCondicaoStatus,
  type FinanceiroContaTipo,
  type FinanceiroDirecao,
  type FinanceiroLiquidacaoTipo,
  type FinanceiroNatureza,
  type FinanceiroTituloTipo,
  type FinanceiroTransferenciaEstado,
} from "../shared/financeiroNucleo";
import { montarRelatorioFinanceiroV2 } from "../shared/financeiroRelatoriosV2";
import { isMysqlDuplicateKey } from "../shared/compraInsumos";
import { db } from "./db";
import { exigirFazendaAtiva } from "./fazendaSituacao";

const MSG_SUBCATEGORIA_VINCULO_OPACO = "Não foi possível conferir os vínculos desta subcategoria. Nada foi apagado.";

function falharSubcategoria(
  message: string,
  code: "BAD_REQUEST" | "NOT_FOUND" | "PRECONDITION_FAILED" = "BAD_REQUEST",
): never {
  throw new TRPCError({ code, message });
}

function textoErroCategoria(error: unknown): string {
  const partes: string[] = [];
  const vistos = new Set<unknown>();
  let atual: unknown = error;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const item = atual as { message?: string; code?: string; cause?: unknown };
    if (item.message) partes.push(item.message);
    if (item.code) partes.push(String(item.code));
    atual = item.cause;
  }
  return partes.join(" ");
}

function tabelaAusente(error: unknown) {
  const texto = textoErroCategoria(error);
  return texto.includes("doesn't exist") || texto.includes("ER_NO_SUCH_TABLE") || texto.includes("1146");
}

function toTrpc(message: string, code: "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

/** Consulta de uma conta. Sem escopo a leitura não acontece. */
function exigirEscopoConsultaFinanceira(userId: number, escopo: AcessoFinanceiro | undefined): AcessoFinanceiro {
  if (!escopo) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "A consulta financeira precisa do escopo autorizado.",
    });
  }
  if (escopo.titularUserId !== userId) {
    toTrpc("Registro não encontrado.", "NOT_FOUND");
  }
  return escopo;
}

function insertIdOf(result: unknown): number {
  const asArray = result as { insertId?: number }[];
  const asObj = result as { insertId?: number };
  return Number(asArray?.[0]?.insertId ?? asObj?.insertId ?? 0);
}

function mysqlExecuteRows(result: unknown): Array<Record<string, unknown>> {
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows: unknown }).rows;
    if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>;
  }
  const raw = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result;
  return (Array.isArray(raw) ? raw : []) as Array<Record<string, unknown>>;
}

function mysqlDateStr(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value ?? "");
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function mysqlBool(value: unknown): boolean {
  return value === true || value === 1 || value === "1";
}

function mysqlNullableDate(value: unknown): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function mapContaFromLock(row: Record<string, unknown>): FinContaRow {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    nome: String(row.nome ?? ""),
    tipo: String(row.tipo ?? ""),
    banco: row.banco == null ? null : String(row.banco),
    agencia: row.agencia == null ? null : String(row.agencia),
    numeroConta: row.numeroConta == null ? null : String(row.numeroConta),
    fazendaId: row.fazendaId == null || row.fazendaId === "" ? null : Number(row.fazendaId),
    saldoAbertura: String(row.saldoAbertura ?? "0"),
    dataSaldoAbertura: mysqlDateStr(row.dataSaldoAbertura),
    ativa: mysqlBool(row.ativa),
    inativadaEm: mysqlNullableDate(row.inativadaEm),
    motivoInativacao: row.motivoInativacao == null ? null : String(row.motivoInativacao),
  };
}

function mapParcelaFromLock(row: Record<string, unknown>): FinParcelaRow {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    tituloId: Number(row.tituloId),
    numero: Number(row.numero),
    vencimento: mysqlDateStr(row.vencimento),
    valorOriginal: String(row.valorOriginal),
  };
}

function mapLiqFromLock(row: Record<string, unknown>): FinLiquidacaoRow {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    tipo: String(row.tipo) as FinanceiroLiquidacaoTipo,
    contaId: Number(row.contaId),
    dataLiquidacao: mysqlDateStr(row.dataLiquidacao),
    valorMovimentado: String(row.valorMovimentado),
    formaPagamento: row.formaPagamento == null ? null : String(row.formaPagamento),
    referencia: row.referencia == null ? null : String(row.referencia),
    observacoes: row.observacoes == null ? null : String(row.observacoes),
    liquidacaoOriginalId: row.liquidacaoOriginalId == null ? null : Number(row.liquidacaoOriginalId),
    idempotencyKey: String(row.idempotencyKey ?? ""),
  };
}

function mapMovFromLock(row: Record<string, unknown>): FinMovimentoRow {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    contaId: Number(row.contaId),
    dataMovimento: mysqlDateStr(row.dataMovimento),
    direcao: String(row.direcao) as FinanceiroDirecao,
    natureza: String(row.natureza) as FinanceiroNatureza,
    valor: String(row.valor),
    liquidacaoId: row.liquidacaoId == null ? null : Number(row.liquidacaoId),
    transferenciaId: row.transferenciaId == null ? null : Number(row.transferenciaId),
    contrapartePessoaId: row.contrapartePessoaId == null ? null : Number(row.contrapartePessoaId),
    descricao: String(row.descricao ?? ""),
    referencia: row.referencia == null ? null : String(row.referencia),
    movimentoOriginalId: row.movimentoOriginalId == null ? null : Number(row.movimentoOriginalId),
  };
}

function mapTransfFromLock(row: Record<string, unknown>): FinTransferenciaRow {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    contaOrigemId: Number(row.contaOrigemId),
    contaDestinoId: Number(row.contaDestinoId),
    dataTransferencia: mysqlDateStr(row.dataTransferencia),
    valor: String(row.valor),
    descricao: row.descricao == null ? null : String(row.descricao),
    referencia: row.referencia == null ? null : String(row.referencia),
    observacoes: row.observacoes == null ? null : String(row.observacoes),
    estado: String(row.estado) as FinanceiroTransferenciaEstado,
    transferenciaOriginalId: row.transferenciaOriginalId == null ? null : Number(row.transferenciaOriginalId),
    idempotencyKey: String(row.idempotencyKey ?? ""),
  };
}

function hojeISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type FinContaRow = {
  id: number;
  userId: number;
  nome: string;
  tipo: string;
  banco: string | null;
  agencia: string | null;
  numeroConta: string | null;
  fazendaId: number | null;
  saldoAbertura: string;
  dataSaldoAbertura: string;
  ativa: boolean;
  inativadaEm: Date | null;
  motivoInativacao: string | null;
};

export type FinTituloRow = {
  id: number;
  userId: number;
  tipo: FinanceiroTituloTipo;
  estado: "ativo" | "cancelado";
  condicaoStatus: FinanceiroCondicaoStatus;
  pessoaId: number;
  contraparteNomeSnapshot: string;
  fazendaOrigemId: number | null;
  origemTipo: string;
  origemId: number | null;
  origemItemChave: string | null;
  descricao: string;
  dataCompetencia: string;
  valorOriginal: string;
  documentoReferencia: string | null;
  observacoes: string | null;
};

export type FinParcelaRow = {
  id: number;
  userId: number;
  tituloId: number;
  numero: number;
  vencimento: string;
  valorOriginal: string;
};

export type FinAlocacaoRow = {
  id: number;
  userId: number;
  liquidacaoId: number;
  parcelaId: number;
  principalLiquidado: string;
  desconto: string;
  juros: string;
  multa: string;
};

export type FinLiquidacaoRow = {
  id: number;
  userId: number;
  tipo: FinanceiroLiquidacaoTipo;
  contaId: number;
  dataLiquidacao: string;
  valorMovimentado: string;
  formaPagamento: string | null;
  referencia: string | null;
  observacoes: string | null;
  liquidacaoOriginalId: number | null;
  idempotencyKey: string;
};

export type FinMovimentoRow = {
  id: number;
  userId: number;
  contaId: number;
  dataMovimento: string;
  direcao: FinanceiroDirecao;
  natureza: FinanceiroNatureza;
  valor: string;
  liquidacaoId: number | null;
  transferenciaId: number | null;
  contrapartePessoaId: number | null;
  descricao: string;
  referencia: string | null;
  movimentoOriginalId: number | null;
};

export type FinTransferenciaRow = {
  id: number;
  userId: number;
  contaOrigemId: number;
  contaDestinoId: number;
  dataTransferencia: string;
  valor: string;
  descricao: string | null;
  referencia: string | null;
  observacoes: string | null;
  estado: FinanceiroTransferenciaEstado;
  transferenciaOriginalId: number | null;
  idempotencyKey: string;
};

export type FinApropriacaoRow = {
  id: number;
  userId: number;
  tituloId: number;
  fazendaId: number | null;
  categoriaId: number | null;
  centroCustoId: number | null;
  valor: string;
  origemDetalheTipo: string | null;
  origemDetalheId: number | null;
  observacoes: string | null;
};

export type FinCategoriaRow = {
  id: number;
  userId: number;
  nome: string;
  tipo: string;
  categoriaPaiId: number | null;
  chaveSistema: string | null;
  ativa: boolean;
};

export type FinCentroRow = {
  id: number;
  userId: number;
  nome: string;
  fazendaId: number | null;
  ativo: boolean;
};

export type AlocacaoInput = {
  parcelaId: number;
  principalLiquidado: number;
  desconto?: number;
  juros?: number;
  multa?: number;
};

export type LiquidacaoCmd = {
  tipo: "pagamento" | "recebimento";
  contaId: number;
  dataLiquidacao: string;
  valorMovimentado: number;
  idempotencyKey: string;
  formaPagamento?: string | null;
  referencia?: string | null;
  observacoes?: string | null;
  alocacoes: AlocacaoInput[];
};

export type FinanceiroNucleoTx = {
  findConta(userId: number, id: number): Promise<FinContaRow | null>;
  lockContas(userId: number, ids: number[]): Promise<FinContaRow[]>;
  lockTitulos(userId: number, ids: number[]): Promise<FinTituloRow[]>;
  lockParcelas(userId: number, ids: number[]): Promise<FinParcelaRow[]>;
  lockLiquidacao(userId: number, id: number): Promise<FinLiquidacaoRow | null>;
  lockTransferencia(userId: number, id: number): Promise<FinTransferenciaRow | null>;
  insertConta(row: Omit<FinContaRow, "id" | "inativadaEm" | "motivoInativacao">): Promise<number>;
  updateContaInativa(userId: number, id: number, motivo: string | null, em: Date): Promise<void>;
  updateContaCadastro(userId: number, id: number, patch: {
    nome: string;
    tipo: string;
    banco: string | null;
    agencia: string | null;
    numeroConta: string | null;
    fazendaId: number | null;
    saldoAbertura?: string;
    dataSaldoAbertura?: string;
  }): Promise<void>;
  updateContaReativar(userId: number, id: number): Promise<void>;
  listContas(userId: number): Promise<FinContaRow[]>;
  listContasPorIds(userId: number, ids: number[]): Promise<FinContaRow[]>;
  countMovimentosConta(userId: number, contaId: number): Promise<number>;
  listMovimentosConta(userId: number, contaId: number, forUpdate?: boolean): Promise<FinMovimentoRow[]>;

  findPessoa(userId: number, id: number): Promise<{ id: number; nome: string; ativo: boolean; tipo: string } | null>;
  listTitulosPorOrigem(userId: number, origemTipo: string, origemId: number): Promise<FinTituloRow[]>;
  findFazenda(userId: number, id: number): Promise<{ id: number } | null>;

  findTitulo(userId: number, id: number): Promise<FinTituloRow | null>;
  findTituloPorOrigem(
    userId: number,
    origemTipo: string,
    origemId: number,
    origemItemChave: string,
  ): Promise<FinTituloRow | null>;
  insertTitulo(row: Omit<FinTituloRow, "id">): Promise<number>;
  updateTituloCondicao(userId: number, id: number, condicao: FinanceiroCondicaoStatus): Promise<void>;
  updateTituloReceita?(userId: number, id: number, patch: {
    descricao: string;
    observacoes: string | null;
    valorOriginal: string;
    pessoaId?: number;
    contraparteNomeSnapshot?: string;
    dataCompetencia?: string;
    fazendaOrigemId?: number | null;
  }): Promise<void>;
  updateParcelaReceita?(userId: number, id: number, patch: {
    vencimento: string;
    valorOriginal: string;
  }): Promise<void>;
  cancelarTitulo(userId: number, id: number, motivo: string, em: Date): Promise<void>;
  listTitulos(userId: number): Promise<FinTituloRow[]>;

  listParcelasTitulo(userId: number, tituloId: number): Promise<FinParcelaRow[]>;
  listParcelasPorIds(userId: number, ids: number[]): Promise<FinParcelaRow[]>;
  insertParcela(row: Omit<FinParcelaRow, "id">): Promise<number>;
  deleteParcelasTitulo(userId: number, tituloId: number): Promise<void>;
  deleteParcela?(userId: number, id: number): Promise<void>;
  deleteTitulo?(userId: number, id: number): Promise<void>;
  deleteAlocacoesDasParcelas?(userId: number, parcelaIds: number[]): Promise<void>;
  deleteMovimentosDasLiquidacoes?(userId: number, liquidacaoIds: number[]): Promise<void>;
  deleteLiquidacoes?(userId: number, ids: number[]): Promise<void>;

  findLiquidacao(userId: number, id: number): Promise<FinLiquidacaoRow | null>;
  listLiquidacoesPorIds(userId: number, ids: number[]): Promise<FinLiquidacaoRow[]>;
  findLiquidacaoPorIdem(userId: number, key: string): Promise<FinLiquidacaoRow | null>;
  findEstornoDe(userId: number, originalId: number, forUpdate?: boolean): Promise<FinLiquidacaoRow | null>;
  insertLiquidacao(row: Omit<FinLiquidacaoRow, "id">): Promise<number>;
  insertAlocacao(row: Omit<FinAlocacaoRow, "id">): Promise<number>;
  listAlocacoesPorParcelas(userId: number, parcelaIds: number[], forUpdate?: boolean): Promise<Array<FinAlocacaoRow & { tipoLiquidacao: FinanceiroLiquidacaoTipo }>>;
  listAlocacoesLiquidacao(userId: number, liquidacaoId: number): Promise<FinAlocacaoRow[]>;

  insertMovimento(row: Omit<FinMovimentoRow, "id">): Promise<number>;
  findMovimentoPorLiquidacao(userId: number, liquidacaoId: number): Promise<FinMovimentoRow | null>;
  lockMovimentoPorLiquidacao(userId: number, liquidacaoId: number): Promise<FinMovimentoRow | null>;
  listMovimentosPorTransferencia(userId: number, transferenciaId: number): Promise<FinMovimentoRow[]>;
  listMovimentosFiltro(userId: number, contaId: number, de?: string, ate?: string): Promise<FinMovimentoRow[]>;

  findTransferencia(userId: number, id: number): Promise<FinTransferenciaRow | null>;
  findTransferenciaPorIdem(userId: number, key: string): Promise<FinTransferenciaRow | null>;
  findEstornoTransferencia(userId: number, originalId: number): Promise<FinTransferenciaRow | null>;
  insertTransferencia(row: Omit<FinTransferenciaRow, "id">): Promise<number>;
  marcarTransferenciaEstornada(userId: number, id: number): Promise<void>;

  listApropriacoes(userId: number, tituloId: number): Promise<FinApropriacaoRow[]>;
  deleteApropriacoes(userId: number, tituloId: number): Promise<void>;
  insertApropriacao(row: Omit<FinApropriacaoRow, "id">): Promise<number>;
  findCategoria(userId: number, id: number): Promise<FinCategoriaRow | null>;
  findCategoriaPorChave(userId: number, chave: string): Promise<FinCategoriaRow | null>;
  insertCategoria(row: Omit<FinCategoriaRow, "id">): Promise<number>;
  updateCategoria(userId: number, id: number, patch: Partial<Pick<FinCategoriaRow, "nome" | "tipo" | "categoriaPaiId" | "ativa">>): Promise<void>;
  contarUsoCategoria(userId: number, categoriaId: number): Promise<number | null>;
  deleteCategoria(userId: number, id: number): Promise<void>;
  listCategorias(userId: number): Promise<FinCategoriaRow[]>;
  findCentro(userId: number, id: number): Promise<FinCentroRow | null>;
  insertCentro(row: Omit<FinCentroRow, "id">): Promise<number>;
  updateCentro(userId: number, id: number, patch: Partial<Pick<FinCentroRow, "nome" | "fazendaId" | "ativo">>): Promise<void>;
  contarUsoCentro(userId: number, centroId: number): Promise<number | null>;
  deleteCentro(userId: number, id: number): Promise<void>;
  listCentros(userId: number): Promise<FinCentroRow[]>;
  revalidarSessao?(sessao: SessaoFinanceiro): Promise<AcessoFinanceiro>;
};

export type FinanceiroNucleoStore = {
  transaction<T>(fn: (tx: FinanceiroNucleoTx) => Promise<T>): Promise<T>;
};

function assertUser(rowUserId: number, userId: number): void {
  if (rowUserId !== userId) toTrpc(MSG_FIN_ESCOPO, "FORBIDDEN");
}

async function abrirSessaoFinanceiro(
  tx: FinanceiroNucleoTx,
  userId: number,
  sessao?: SessaoFinanceiro,
): Promise<AcessoFinanceiro | null> {
  if (!sessao) return null;
  if (!tx.revalidarSessao) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "O banco de dados está indisponível. Nenhum valor foi consultado ou alterado.",
    });
  }
  const acesso = await tx.revalidarSessao(sessao);
  if (acesso.titularUserId !== userId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
  }
  if (sessao.exigirPrincipal) conferirFazendasDaSessao(acesso, [], true);
  return acesso;
}

function fecharFazendasFinanceiro(
  acesso: AcessoFinanceiro | null,
  fazendasDoDocumento: readonly (number | null | undefined)[],
): void {
  if (!acesso) return;
  conferirFazendasDaSessao(acesso, fazendasDoDocumento);
}

async function fazendasDaLiquidacao(
  tx: FinanceiroNucleoTx,
  userId: number,
  liquidacaoId: number,
): Promise<Array<number | null>> {
  const alocs = await tx.listAlocacoesLiquidacao(userId, liquidacaoId);
  if (!alocs.length) return [];
  const parcelas = await tx.listParcelasPorIds(userId, alocs.map((item) => item.parcelaId));
  const titulos = await tx.lockTitulos(userId, idsUnicosOrdenados(parcelas.map((item) => item.tituloId)));
  return titulos.map((item) => item.fazendaOrigemId);
}

function assertValorPositivo(valor: number | string): void {
  if (!dinheiroPositivo(valor)) toTrpc(MSG_FIN_VALOR_POSITIVO);
}

function assertDataAposAbertura(dataMovimento: string, conta: FinContaRow): void {
  if (movimentoAnteriorAAbertura(dataMovimento, conta.dataSaldoAbertura)) {
    toTrpc(MSG_FIN_DATA_ANTES_ABERTURA);
  }
}

function idsUnicosOrdenados(ids: number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

async function idsDaLiquidacaoIdempotente(
  tx: FinanceiroNucleoTx,
  userId: number,
  existente: FinLiquidacaoRow,
): Promise<{ id: number; movimentoId: number; idempotente: true }> {
  const movimento = await tx.lockMovimentoPorLiquidacao(userId, existente.id);
  if (!movimento) toTrpc(MSG_FIN_MOVIMENTO_LIQUIDACAO);
  return { id: existente.id, movimentoId: movimento.id, idempotente: true };
}

const TENTATIVAS_DEADLOCK_FINANCEIRO = 6;

function cadeiasErro(error: unknown): unknown[] {
  const lista: unknown[] = [];
  let atual: unknown = error;
  for (let i = 0; i < 8 && atual; i++) {
    lista.push(atual);
    if (typeof atual !== "object" || atual == null) break;
    atual = (atual as { cause?: unknown; original?: unknown }).cause
      ?? (atual as { original?: unknown }).original;
  }
  return lista;
}

function mysqlErrno(error: unknown): number | null {
  for (const item of cadeiasErro(error)) {
    if (typeof item !== "object" || item == null) continue;
    const n = Number((item as { errno?: number }).errno);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return null;
}

function textoErro(error: unknown): string {
  return cadeiasErro(error)
    .map(item => String((item as { message?: string })?.message ?? item ?? ""))
    .join(" ");
}

export function isDeadlockMysql(error: unknown): boolean {
  if (mysqlErrno(error) === 1213) return true;
  return cadeiasErro(error).some(item => {
    const obj = item as { code?: string; message?: string };
    return obj?.code === "ER_LOCK_DEADLOCK" || /deadlock found when trying to get lock/i.test(String(obj?.message ?? ""));
  });
}

export function isLockWaitTimeoutMysql(error: unknown): boolean {
  if (mysqlErrno(error) === 1205) return true;
  return cadeiasErro(error).some(item => {
    const obj = item as { code?: string; message?: string };
    return obj?.code === "ER_LOCK_WAIT_TIMEOUT" || /lock wait timeout/i.test(String(obj?.message ?? ""));
  });
}

function isDuplicateKeyMysql(error: unknown): boolean {
  if (mysqlErrno(error) === 1062) return true;
  return cadeiasErro(error).some(item => isMysqlDuplicateKey(item)
    || /ER_DUP_ENTRY|Duplicate entry/i.test(String((item as { message?: string })?.message ?? "")));
}

export function isDuplicateChaveIdempotenciaLiquidacao(error: unknown): boolean {
  if (!isDuplicateKeyMysql(error)) return false;
  return /financeiro_liquidacoes_idem_uq/i.test(textoErro(error));
}

export function isDuplicateOrigemLiquidacao(error: unknown): boolean {
  if (!isDuplicateKeyMysql(error)) return false;
  return /financeiro_liquidacoes_original_uq/i.test(textoErro(error));
}

export function isDuplicateOrigemTitulo(error: unknown): boolean {
  if (!isDuplicateKeyMysql(error)) return false;
  return /financeiro_titulos_origem_uq/i.test(textoErro(error));
}

async function transacaoFinanceiroComRetry<T>(
  store: FinanceiroNucleoStore,
  fn: (tx: FinanceiroNucleoTx) => Promise<T>,
  extraRetry?: (error: unknown) => boolean,
): Promise<T> {
  let ultimo: unknown;
  for (let tentativa = 0; tentativa < TENTATIVAS_DEADLOCK_FINANCEIRO; tentativa++) {
    try {
      return await store.transaction(fn);
    } catch (error) {
      ultimo = error;
      if (error instanceof TRPCError) throw error;
      const recuperavel = isDeadlockMysql(error)
        || isLockWaitTimeoutMysql(error)
        || Boolean(extraRetry?.(error));
      if (!recuperavel || tentativa === TENTATIVAS_DEADLOCK_FINANCEIRO - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 30 * (tentativa + 1)));
    }
  }
  throw ultimo;
}

async function alcanceOficialDaLiquidacao(
  tx: FinanceiroNucleoTx,
  userId: number,
  liquidacaoId: number,
) {
  const alocsTodas = await tx.listAlocacoesLiquidacao(userId, liquidacaoId);
  const parcelaIds = idsUnicosOrdenados(alocsTodas.map(aloc => aloc.parcelaId));
  const parcelasTodas = parcelaIds.length ? await tx.listParcelasPorIds(userId, parcelaIds) : [];
  const tituloIds = idsUnicosOrdenados(parcelasTodas.map(parcela => parcela.tituloId));
  const titulos: FinTituloRow[] = [];
  for (const tituloId of tituloIds) {
    const titulo = await tx.findTitulo(userId, tituloId);
    if (titulo) titulos.push(titulo);
  }
  return montarAlcanceTitulosLiquidacao({
    alocacoes: alocsTodas,
    parcelas: parcelasTodas,
    titulos,
  });
}

export type HistoricoPagamentoAlocacaoTitulo = {
  parcelaId: number;
  parcelaNumero: number;
  vencimento: string;
  principalLiquidado: string;
  desconto: string;
  juros: string;
  multa: string;
  valorCaixaAlocado: number;
};

export type HistoricoPagamentoEvento = {
  liquidacaoId: number;
  tipo: FinanceiroLiquidacaoTipo;
  dataLiquidacao: string;
  contaId: number;
  contaNome: string;
  valorMovimentado: string;
  valorAlocadoNesteTitulo: number;
  liquidacaoOriginalId: number | null;
  estornadaPorLiquidacaoId: number | null;
  referencia: string | null;
  observacoes: string | null;
  formaPagamento: string | null;
  alocacoesDesteTitulo: HistoricoPagamentoAlocacaoTitulo[];
  alcanceCompleto: boolean;
  quantidadeTitulosNaLiquidacao: number;
  titulosNaLiquidacao: Array<{
    tituloId: number;
    descricao: string;
    valorAlocado: number;
  }>;
};

export type HistoricoPagamentosTitulo = {
  tituloId: number;
  eventos: HistoricoPagamentoEvento[];
  parcelas: Array<FinParcelaRow & ReturnType<typeof derivarSaldoParcela>>;
};

export type CriarTituloInput = {
  tipo: FinanceiroTituloTipo;
  pessoaId: number;
  descricao: string;
  dataCompetencia: string;
  valorOriginal: number;
  documentoReferencia?: string | null;
  observacoes?: string | null;
  fazendaOrigemId?: number | null;
  origemTipo?: string;
  origemId?: number | null;
  origemItemChave?: string | null;
  parcelas?: Array<{ numero: number; vencimento: string; valorOriginal: number }>;
};

export type ApropriarItemInput = {
  valor: number;
  fazendaId?: number | null;
  categoriaId?: number | null;
  centroCustoId?: number | null;
  origemDetalheTipo?: string | null;
  origemDetalheId?: number | null;
  observacoes?: string | null;
};

export async function tituloTemLiquidacaoEfetiva(
  tx: FinanceiroNucleoTx,
  userId: number,
  tituloId: number,
  forUpdate = false,
) {
  const parcelas = await tx.listParcelasTitulo(userId, tituloId);
  if (parcelas.length === 0) return false;
  const parcelaIds = idsUnicosOrdenados(parcelas.map(p => p.id));
  if (forUpdate) await tx.lockParcelas(userId, parcelaIds);
  const alocs = await tx.listAlocacoesPorParcelas(userId, parcelaIds, forUpdate);
  return parcelas.some(p => {
    const saldo = derivarSaldoParcela(
      p.valorOriginal,
      alocs.filter(a => a.parcelaId === p.id),
    );
    return toCentavos(saldo.principalLiquidado) > 0;
  });
}

const MAX_PARCELAS_LANCAMENTO = 60;

function dataLancamentoValida(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const data = new Date(ano, mes - 1, dia);
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia;
}

function somarMesesLancamento(iso: string, meses: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match || meses === 0) return iso;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const destino = new Date(ano, mes - 1 + meses, 1);
  const ultimo = new Date(destino.getFullYear(), destino.getMonth() + 1, 0).getDate();
  const diaFinal = Math.min(dia, ultimo);
  const mesFinal = String(destino.getMonth() + 1).padStart(2, "0");
  const diaTexto = String(diaFinal).padStart(2, "0");
  return `${destino.getFullYear()}-${mesFinal}-${diaTexto}`;
}

async function retryTituloManualBateComPedido(
  tx: FinanceiroNucleoTx,
  userId: number,
  existente: FinTituloRow,
  input: CriarTituloInput,
) {
  if (existente.tipo !== input.tipo) return false;
  if (existente.pessoaId !== input.pessoaId) return false;
  if (existente.descricao.trim() !== input.descricao.trim()) return false;
  if (String(existente.dataCompetencia).slice(0, 10) !== String(input.dataCompetencia).slice(0, 10)) return false;
  if (toCentavos(existente.valorOriginal) !== toCentavos(input.valorOriginal)) return false;
  if ((existente.fazendaOrigemId ?? null) !== (input.fazendaOrigemId ?? null)) return false;
  if ((existente.documentoReferencia ?? null) !== (input.documentoReferencia?.trim() || null)) return false;
  if ((existente.observacoes ?? null) !== (input.observacoes?.trim() || null)) return false;
  const pedidas = input.parcelas ?? [];
  const atuais = await tx.listParcelasTitulo(userId, existente.id);
  if (atuais.length !== pedidas.length) return false;
  const ordA = [...atuais].sort((a, b) => a.numero - b.numero);
  const ordB = [...pedidas].sort((a, b) => a.numero - b.numero);
  return ordA.every((p, i) => {
    const pedida = ordB[i]!;
    return p.numero === pedida.numero
      && String(p.vencimento).slice(0, 10) === String(pedida.vencimento).slice(0, 10)
      && toCentavos(p.valorOriginal) === toCentavos(pedida.valorOriginal);
  });
}

export async function criarTituloNoTx(tx: FinanceiroNucleoTx, userId: number, input: CriarTituloInput) {
  assertValorPositivo(input.valorOriginal);
  const origem = validarOrigemTitulo({
    origemTipo: input.origemTipo ?? FINANCEIRO_ORIGEM_MANUAL,
    origemId: input.origemId,
    origemItemChave: input.origemItemChave,
  });
  if (!origem.ok) toTrpc(origem.message);
  const pessoa = await tx.findPessoa(userId, input.pessoaId);
  if (!pessoa || !pessoa.ativo) toTrpc(MSG_FIN_PESSOA_INVALIDA, "NOT_FOUND");
  if (input.fazendaOrigemId) {
    const fazenda = await tx.findFazenda(userId, input.fazendaOrigemId);
    if (!fazenda) toTrpc(MSG_FIN_FAZENDA_INVALIDA, "FORBIDDEN");
  }
  if (origem.origemId != null && origem.origemItemChave) {
    const dup = await tx.findTituloPorOrigem(userId, origem.origemTipo, origem.origemId, origem.origemItemChave);
    if (dup) {
      if (origem.origemTipo === FINANCEIRO_ORIGEM_MANUAL) {
        if (await retryTituloManualBateComPedido(tx, userId, dup, input)) {
          return { id: dup.id, idempotente: true };
        }
        toTrpc(MSG_FIN_IDEMPOTENCIA_CONFLITO);
      }
      toTrpc(MSG_FIN_ORIGEM_DUPLICADA);
    }
  }
  const parcelas = input.parcelas ?? [];
  const condicao: FinanceiroCondicaoStatus = parcelas.length > 0 ? "definida" : "a_definir";
  if (condicao === "definida" && !validarSomaParcelas(input.valorOriginal, parcelas)) {
    toTrpc(MSG_FIN_PARCELAS_SOMA);
  }
  const id = await tx.insertTitulo({
    userId,
    tipo: input.tipo,
    estado: "ativo",
    condicaoStatus: condicao,
    pessoaId: pessoa.id,
    contraparteNomeSnapshot: pessoa.nome,
    fazendaOrigemId: input.fazendaOrigemId ?? null,
    origemTipo: origem.origemTipo,
    origemId: origem.origemId,
    origemItemChave: origem.origemItemChave,
    descricao: input.descricao.trim(),
    dataCompetencia: input.dataCompetencia,
    valorOriginal: persistirValor(input.valorOriginal),
    documentoReferencia: input.documentoReferencia?.trim() || null,
    observacoes: input.observacoes?.trim() || null,
  });
  for (const p of parcelas) {
    assertValorPositivo(p.valorOriginal);
    await tx.insertParcela({
      userId,
      tituloId: id,
      numero: p.numero,
      vencimento: p.vencimento,
      valorOriginal: persistirValor(p.valorOriginal),
    });
  }
  return { id, idempotente: false };
}

export async function apropriarNoTx(
  tx: FinanceiroNucleoTx,
  userId: number,
  tituloId: number,
  itens: ApropriarItemInput[],
) {
  const titulo = await tx.findTitulo(userId, tituloId);
  if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
  assertUser(titulo.userId, userId);
  let soma = 0;
  for (const item of itens) {
    assertValorPositivo(item.valor);
    soma += toCentavos(item.valor);
    if (item.fazendaId) {
      const fazenda = await tx.findFazenda(userId, item.fazendaId);
      if (!fazenda) toTrpc(MSG_FIN_FAZENDA_INVALIDA, "FORBIDDEN");
    }
    if (item.categoriaId) {
      const cat = await tx.findCategoria(userId, item.categoriaId);
      if (!cat) toTrpc("Categoria financeira não encontrada.", "NOT_FOUND");
      if (!categoriaCompativelComTitulo(titulo.tipo, cat.tipo)) toTrpc(MSG_FIN_CATEGORIA_TIPO);
    }
    if (item.centroCustoId) {
      const centro = await tx.findCentro(userId, item.centroCustoId);
      if (!centro) toTrpc("Centro de custo não encontrado.", "NOT_FOUND");
      if (!centroCompativelComFazenda(centro.fazendaId, item.fazendaId ?? null)) {
        toTrpc(MSG_FIN_CENTRO_FAZENDA);
      }
    }
  }
  if (soma > toCentavos(titulo.valorOriginal)) toTrpc(MSG_FIN_APROPRIACAO_SOMA);
  await tx.deleteApropriacoes(userId, tituloId);
  const ids: number[] = [];
  for (const item of itens) {
    ids.push(await tx.insertApropriacao({
      userId,
      tituloId,
      fazendaId: item.fazendaId ?? null,
      categoriaId: item.categoriaId ?? null,
      centroCustoId: item.centroCustoId ?? null,
      valor: persistirValor(item.valor),
      origemDetalheTipo: item.origemDetalheTipo ?? null,
      origemDetalheId: item.origemDetalheId ?? null,
      observacoes: item.observacoes ?? null,
    }));
  }
  const derivada = derivarApropriacao(titulo.valorOriginal, itens);
  return { ids, ...derivada, completa: derivada.apropriacaoCompleta };
}

export async function cancelarTituloNoTx(tx: FinanceiroNucleoTx, userId: number, tituloId: number, motivo: string) {
  const titulo = (await tx.lockTitulos(userId, [tituloId]))[0] ?? null;
  if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
  if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
  if (await tituloTemLiquidacaoEfetiva(tx, userId, tituloId, true)) toTrpc(MSG_FIN_CANCELAR_COM_LIQUIDACAO);
  await tx.cancelarTitulo(userId, tituloId, motivo.trim() || "Cancelado", new Date());
  return { success: true };
}

export async function listarTitulosPorOrigemNoTx(
  tx: FinanceiroNucleoTx,
  userId: number,
  origemTipo: string,
  origemId: number,
) {
  return tx.listTitulosPorOrigem(userId, origemTipo, origemId);
}

async function subcategoriaDoTitular(tx: FinanceiroNucleoTx, userId: number, id: number) {
  const cat = await tx.findCategoria(userId, id);
  if (!cat) falharSubcategoria("Subcategoria não encontrada.", "NOT_FOUND");
  if (cat.categoriaPaiId == null) falharSubcategoria("Esta ação vale para a subcategoria.", "PRECONDITION_FAILED");
  return cat;
}

function mensagemVinculoOpaco(filha: boolean) {
  return filha
    ? MSG_SUBCATEGORIA_VINCULO_OPACO
    : "Não foi possível conferir os vínculos desta categoria. Nada foi apagado.";
}

async function categoriaDoTitular(tx: FinanceiroNucleoTx, userId: number, id: number) {
  const cat = await tx.findCategoria(userId, id);
  if (!cat) falharSubcategoria("Categoria não encontrada.", "NOT_FOUND");
  return cat;
}

async function usoDaCategoria(tx: FinanceiroNucleoTx, userId: number, id: number, filha: boolean) {
  const uso = await tx.contarUsoCategoria(userId, id);
  if (uso == null) falharSubcategoria(mensagemVinculoOpaco(filha), "PRECONDITION_FAILED");
  const filhos = (await tx.listCategorias(userId)).filter((item) => item.categoriaPaiId === id).length;
  return uso + filhos;
}

export function createFinanceiroNucleoService(store: FinanceiroNucleoStore) {
  async function saldoContaTx(tx: FinanceiroNucleoTx, userId: number, conta: FinContaRow) {
    // MySQL REPEATABLE READ: SELECT comum do extrato reusa o snapshot da
    // primeira leitura (ex.: busca de idempotência), ignorando movimentos
    // já confirmados pela transação que acabou de soltar o FOR UPDATE da conta.
    // A leitura com bloqueio vê a versão commitada mais recente.
    const movimentos = await tx.listMovimentosConta(userId, conta.id, true);
    const vigentes = conta.dataSaldoAbertura
      ? movimentos.filter(movimento => movimento.dataMovimento >= conta.dataSaldoAbertura)
      : movimentos;
    return calcularSaldoConta({ saldoAbertura: conta.saldoAbertura, movimentos: vigentes });
  }

  async function assertSaldoSuficienteParaSaida(
    tx: FinanceiroNucleoTx,
    userId: number,
    conta: FinContaRow,
    valorSaida: number | string,
  ) {
    const saldo = await saldoContaTx(tx, userId, conta);
    if (toCentavos(saldo) < toCentavos(valorSaida)) toTrpc(MSG_FIN_SALDO_INSUFICIENTE);
  }

  async function saldoParcelaTx(tx: FinanceiroNucleoTx, userId: number, parcela: FinParcelaRow, forUpdate = false) {
    const alocs = await tx.listAlocacoesPorParcelas(userId, [parcela.id], forUpdate);
    return derivarSaldoParcela(parcela.valorOriginal, alocs);
  }

  async function tituloTemLiquidacao(tx: FinanceiroNucleoTx, userId: number, tituloId: number) {
    return tituloTemLiquidacaoEfetiva(tx, userId, tituloId);
  }

  async function fazendaDaConta(tx: FinanceiroNucleoTx, userId: number, fazendaId?: number | null) {
    if (fazendaId == null) return null;
    const fazenda = await tx.findFazenda(userId, fazendaId);
    if (!fazenda) toTrpc("A fazenda escolhida não está disponível.");
    return fazendaId;
  }

  return {
    async criarContaFinanceira(userId: number, input: {
      nome: string;
      tipo: FinanceiroContaTipo;
      banco?: string | null;
      agencia?: string | null;
      numeroConta?: string | null;
      fazendaId?: number | null;
      saldoAbertura: number;
      dataSaldoAbertura: string;
    }, sessao?: SessaoFinanceiro) {
      if (!isFinanceiroContaTipo(input.tipo)) toTrpc("Tipo de conta inválido.");
      if (toCentavos(input.saldoAbertura) < 0) toTrpc(MSG_FIN_VALOR_POSITIVO);
      const nome = input.nome.trim();
      if (!nome) toTrpc("Informe o nome da conta.");
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const fazendaId = await fazendaDaConta(tx, userId, input.fazendaId);
        const id = await tx.insertConta({
          userId,
          nome,
          tipo: input.tipo,
          banco: input.banco?.trim() || null,
          agencia: input.agencia?.trim() || null,
          numeroConta: input.numeroConta?.trim() || null,
          fazendaId,
          saldoAbertura: persistirValor(input.saldoAbertura),
          dataSaldoAbertura: input.dataSaldoAbertura,
          ativa: true,
        });
        return { id };
      });
    },

    async listarContas(userId: number) {
      return store.transaction(async tx => {
        const contas = await tx.listContas(userId);
        const out = [];
        for (const c of contas) {
          out.push({ ...c, saldoAtual: await saldoContaTx(tx, userId, c) });
        }
        return out;
      });
    },

    async obterConta(userId: number, id: number) {
      return store.transaction(async tx => {
        const conta = await tx.findConta(userId, id);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        return { ...conta, saldoAtual: await saldoContaTx(tx, userId, conta) };
      });
    },

    async calcularSaldoConta(userId: number, id: number) {
      const conta = await this.obterConta(userId, id);
      return conta.saldoAtual;
    },

    async inativarConta(userId: number, id: number, motivo?: string | null, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const conta = await tx.findConta(userId, id);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        await tx.updateContaInativa(userId, id, motivo?.trim() || null, new Date());
        return { success: true };
      });
    },

    async atualizarConta(userId: number, id: number, input: {
      nome: string;
      tipo: FinanceiroContaTipo;
      banco?: string | null;
      agencia?: string | null;
      numeroConta?: string | null;
      fazendaId?: number | null;
      saldoAbertura?: number;
      dataSaldoAbertura?: string;
    }, sessao?: SessaoFinanceiro) {
      if (!isFinanceiroContaTipo(input.tipo)) toTrpc("Tipo de conta inválido.");
      const nome = input.nome.trim();
      if (!nome) toTrpc("Informe o nome da conta.");
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const conta = await tx.findConta(userId, id);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        const patch: {
          nome: string;
          tipo: string;
          banco: string | null;
          agencia: string | null;
          numeroConta: string | null;
          fazendaId: number | null;
          saldoAbertura?: string;
          dataSaldoAbertura?: string;
        } = {
          nome,
          tipo: input.tipo,
          banco: input.banco?.trim() || null,
          agencia: input.agencia?.trim() || null,
          numeroConta: input.numeroConta?.trim() || null,
          fazendaId: await fazendaDaConta(tx, userId, input.fazendaId),
        };
        const mudaAbertura = input.saldoAbertura != null
          || (input.dataSaldoAbertura != null && input.dataSaldoAbertura !== conta.dataSaldoAbertura);
        if (mudaAbertura) {
          const nMov = await tx.countMovimentosConta(userId, id);
          if (nMov > 0) toTrpc(MSG_FIN_CONTA_ABERTURA_TRAVADA);
          if (input.saldoAbertura != null) {
            if (toCentavos(input.saldoAbertura) < 0) toTrpc(MSG_FIN_VALOR_POSITIVO);
            patch.saldoAbertura = persistirValor(input.saldoAbertura);
          }
          if (input.dataSaldoAbertura) patch.dataSaldoAbertura = input.dataSaldoAbertura;
        }
        await tx.updateContaCadastro(userId, id, patch);
        return { success: true, id };
      });
    },

    async corrigirSaldoInicial(userId: number, id: number, saldoAbertura: number, sessao?: SessaoFinanceiro) {
      if (!Number.isFinite(saldoAbertura)) toTrpc("Informe o saldo inicial.");
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const conta = await tx.findConta(userId, id);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        if (toCentavos(conta.saldoAbertura) === toCentavos(saldoAbertura)) {
          toTrpc("Informe um saldo inicial diferente do atual.");
        }
        await tx.updateContaCadastro(userId, id, {
          nome: conta.nome,
          tipo: conta.tipo,
          banco: conta.banco,
          agencia: conta.agencia,
          numeroConta: conta.numeroConta,
          fazendaId: conta.fazendaId,
          saldoAbertura: persistirValor(saldoAbertura),
        });
        const atualizada = await tx.findConta(userId, id);
        if (!atualizada) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        return {
          success: true as const,
          saldoAbertura: persistirValor(saldoAbertura),
          dataSaldoAbertura: atualizada.dataSaldoAbertura,
          saldoAtual: await saldoContaTx(tx, userId, atualizada),
        };
      });
    },

    async definirSaldoInicialPeloExtrato(userId: number, id: number, saldoFinal: number, dataSaldoFinal: string, sessao?: SessaoFinanceiro) {
      const seguinte = diaSeguinteExtrato(dataSaldoFinal);
      if (!seguinte || !Number.isFinite(saldoFinal)) toTrpc("Informe o saldo do banco no fim do extrato.");
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const conta = await tx.findConta(userId, id);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        await tx.updateContaCadastro(userId, id, {
          nome: conta.nome,
          tipo: conta.tipo,
          banco: conta.banco,
          agencia: conta.agencia,
          numeroConta: conta.numeroConta,
          fazendaId: conta.fazendaId,
          saldoAbertura: persistirValor(saldoFinal),
          dataSaldoAbertura: seguinte,
        });
        return { success: true, dataSaldoAbertura: seguinte };
      });
    },

    async reativarConta(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const conta = await tx.findConta(userId, id);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        if (conta.ativa) return { success: true, alterada: false };
        await tx.updateContaReativar(userId, id);
        return { success: true, alterada: true };
      });
    },

    async criarTitulo(userId: number, input: {
      tipo: FinanceiroTituloTipo;
      pessoaId: number;
      descricao: string;
      dataCompetencia: string;
      valorOriginal: number;
      documentoReferencia?: string | null;
      observacoes?: string | null;
      fazendaOrigemId?: number | null;
      origemTipo?: string;
      origemId?: number | null;
      origemItemChave?: string | null;
      parcelas?: Array<{ numero: number; vencimento: string; valorOriginal: number }>;
    }, sessao?: SessaoFinanceiro) {
      return transacaoFinanceiroComRetry(
        store,
        async tx => {
          const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
          fecharFazendasFinanceiro(acesso, [input.fazendaOrigemId ?? null]);
          return criarTituloNoTx(tx, userId, input);
        },
        isDuplicateOrigemTitulo,
      );
    },

    async definirParcelas(userId: number, tituloId: number, parcelas: Array<{ numero: number; vencimento: string; valorOriginal: number }>, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const lockedTitulos = await tx.lockTitulos(userId, [tituloId]);
        const titulo = lockedTitulos[0] ?? null;
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId]);
        if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
        const atuais = await tx.listParcelasTitulo(userId, tituloId);
        if (atuais.length) await tx.lockParcelas(userId, idsUnicosOrdenados(atuais.map(p => p.id)));
        if (await tituloTemLiquidacaoEfetiva(tx, userId, tituloId, true)) toTrpc(MSG_FIN_TITULO_COM_LIQUIDACAO);
        if (!validarSomaParcelas(titulo.valorOriginal, parcelas)) toTrpc(MSG_FIN_PARCELAS_SOMA);
        await tx.deleteParcelasTitulo(userId, tituloId);
        for (const p of parcelas) {
          assertValorPositivo(p.valorOriginal);
          await tx.insertParcela({
            userId,
            tituloId,
            numero: p.numero,
            vencimento: p.vencimento,
            valorOriginal: persistirValor(p.valorOriginal),
          });
        }
        await tx.updateTituloCondicao(userId, tituloId, "definida");
        return { success: true };
      });
    },

    async validarIntegridadeTitulo(userId: number, tituloId: number) {
      return store.transaction(async tx => {
        const titulo = await tx.findTitulo(userId, tituloId);
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        const parcelas = await tx.listParcelasTitulo(userId, tituloId);
        if (titulo.condicaoStatus === "definida" && !validarSomaParcelas(titulo.valorOriginal, parcelas)) {
          return { ok: false as const, message: MSG_FIN_PARCELAS_SOMA };
        }
        return { ok: true as const };
      });
    },

    async detalheTitulo(userId: number, tituloId: number, escopo: AcessoFinanceiro) {
      const acesso = exigirEscopoConsultaFinanceira(userId, escopo);
      return store.transaction(async tx => {
        const titulo = await tx.findTitulo(userId, tituloId);
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        const parcelas = await tx.listParcelasTitulo(userId, tituloId);
        const alocs = parcelas.length
          ? await tx.listAlocacoesPorParcelas(userId, parcelas.map(p => p.id))
          : [];
        const parcelasDetalhe = parcelas.map(p => {
          const saldo = derivarSaldoParcela(
            p.valorOriginal,
            alocs.filter(a => a.parcelaId === p.id),
          );
          return { ...p, ...saldo };
        });
        const apropriacoes = await tx.listApropriacoes(userId, tituloId);
        if (!documentoFinanceiroVisivel(titulo.fazendaOrigemId, apropriacoes, acesso)) {
          toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        }
        const situacao = derivarSituacaoTitulo({
          estado: titulo.estado,
          tipo: titulo.tipo,
          condicaoStatus: titulo.condicaoStatus,
          parcelas: parcelasDetalhe,
          hojeISO: hojeISO(),
        });
        return {
          ...titulo,
          situacao,
          parcelas: parcelasDetalhe,
          apropriacoes,
          ...derivarApropriacao(titulo.valorOriginal, apropriacoes),
        };
      });
    },

    async historicoPagamentosTitulo(userId: number, tituloId: number, escopo: AcessoFinanceiro): Promise<HistoricoPagamentosTitulo> {
      const acesso = exigirEscopoConsultaFinanceira(userId, escopo);
      return store.transaction(async tx => {
        const titulo = await tx.findTitulo(userId, tituloId);
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        const apropriacoes = await tx.listApropriacoes(userId, tituloId);
        if (!documentoFinanceiroVisivel(titulo.fazendaOrigemId, apropriacoes, acesso)) {
          toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        }

        const parcelas = await tx.listParcelasTitulo(userId, tituloId);
        const alocs = parcelas.length
          ? await tx.listAlocacoesPorParcelas(userId, parcelas.map(p => p.id))
          : [];

        const parcelaPorId = new Map(parcelas.map(p => [p.id, p]));
        const liquidacaoIds = idsUnicosOrdenados(alocs.map(a => a.liquidacaoId));
        const liquidacoes = liquidacaoIds.length
          ? await tx.listLiquidacoesPorIds(userId, liquidacaoIds)
          : [];
        const liquidacaoPorId = new Map(liquidacoes.map(l => [l.id, l]));

        const contaIds = idsUnicosOrdenados(liquidacoes.map(l => l.contaId));
        const contas = contaIds.length
          ? await tx.listContasPorIds(userId, contaIds)
          : [];
        const contaPorId = new Map(contas.map(c => [c.id, c]));

        const estornoPorOriginal = new Map<number, number>();
        for (const liquidacao of liquidacoes) {
          if (liquidacao.liquidacaoOriginalId != null) {
            estornoPorOriginal.set(liquidacao.liquidacaoOriginalId, liquidacao.id);
          }
        }

        const alocsPorLiquidacao = new Map<number, typeof alocs>();
        for (const aloc of alocs) {
          const lista = alocsPorLiquidacao.get(aloc.liquidacaoId) ?? [];
          lista.push(aloc);
          alocsPorLiquidacao.set(aloc.liquidacaoId, lista);
        }

        const eventos: HistoricoPagamentoEvento[] = [];
        for (const liquidacaoId of liquidacaoIds) {
          const liquidacao = liquidacaoPorId.get(liquidacaoId);
          if (!liquidacao) continue;

          const alocacoesDesteTitulo = (alocsPorLiquidacao.get(liquidacaoId) ?? [])
            .flatMap(aloc => {
              const parcela = parcelaPorId.get(aloc.parcelaId);
              if (!parcela) return [];
              return [{
                parcelaId: aloc.parcelaId,
                parcelaNumero: parcela.numero,
                vencimento: parcela.vencimento,
                principalLiquidado: aloc.principalLiquidado,
                desconto: aloc.desconto,
                juros: aloc.juros,
                multa: aloc.multa,
                valorCaixaAlocado: caixaDaAlocacao(aloc),
              }];
            })
            .sort((a, b) => a.parcelaNumero - b.parcelaNumero || a.parcelaId - b.parcelaId);

          const alcance = await alcanceOficialDaLiquidacao(tx, userId, liquidacaoId);

          eventos.push({
            liquidacaoId: liquidacao.id,
            tipo: liquidacao.tipo,
            dataLiquidacao: liquidacao.dataLiquidacao,
            contaId: liquidacao.contaId,
            contaNome: contaPorId.get(liquidacao.contaId)?.nome ?? "",
            valorMovimentado: liquidacao.valorMovimentado,
            valorAlocadoNesteTitulo: somarDinheiro(
              ...alocacoesDesteTitulo.map(aloc => aloc.valorCaixaAlocado),
            ),
            liquidacaoOriginalId: liquidacao.liquidacaoOriginalId,
            estornadaPorLiquidacaoId: estornoPorOriginal.get(liquidacao.id) ?? null,
            referencia: liquidacao.referencia,
            observacoes: liquidacao.observacoes,
            formaPagamento: liquidacao.formaPagamento,
            alocacoesDesteTitulo,
            alcanceCompleto: alcance.alcanceCompleto,
            quantidadeTitulosNaLiquidacao: alcance.quantidadeTitulosNaLiquidacao,
            titulosNaLiquidacao: alcance.titulosNaLiquidacao,
          });
        }

        eventos.sort((a, b) => {
          if (a.dataLiquidacao !== b.dataLiquidacao) {
            return a.dataLiquidacao.localeCompare(b.dataLiquidacao);
          }
          return a.liquidacaoId - b.liquidacaoId;
        });

        const parcelasComSaldo = parcelas.map(parcela => ({
          ...parcela,
          ...derivarSaldoParcela(
            parcela.valorOriginal,
            alocs.filter(aloc => aloc.parcelaId === parcela.id),
          ),
        }));

        return {
          tituloId: titulo.id,
          eventos,
          parcelas: parcelasComSaldo,
        };
      });
    },

    async listarTitulos(userId: number, escopo: AcessoFinanceiro) {
      const acesso = exigirEscopoConsultaFinanceira(userId, escopo);
      return store.transaction(async tx => {
        const titulos = await tx.listTitulos(userId);
        if (acesso.papel === "principal") return titulos;
        const visiveis = [];
        for (const titulo of titulos) {
          const apropriacoes = await tx.listApropriacoes(userId, titulo.id);
          if (documentoFinanceiroVisivel(titulo.fazendaOrigemId, apropriacoes, acesso)) visiveis.push(titulo);
        }
        return visiveis;
      });
    },

    async relatorioFinanceiro(userId: number, input: {
      de: string;
      ate: string;
      fazendaId?: number | null;
      contaId?: number | null;
    }, escopo: AcessoFinanceiro) {
      const acesso = exigirEscopoConsultaFinanceira(userId, escopo);
      return store.transaction(async tx => {
        if (input.fazendaId) {
          const fazenda = await tx.findFazenda(userId, input.fazendaId);
          if (!fazenda) toTrpc(MSG_FIN_FAZENDA_INVALIDA, "FORBIDDEN");
        }
        const contas = await tx.listContas(userId);
        if (input.contaId) {
          const conta = contas.find(c => c.id === input.contaId);
          if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        }
        const contasComSaldo = [];
        const movimentos = [];
        for (const conta of contas) {
          const saldoAtual = await saldoContaTx(tx, userId, conta);
          contasComSaldo.push({ id: conta.id, nome: conta.nome, ativa: conta.ativa, saldoAtual });
          const movs = await tx.listMovimentosConta(userId, conta.id);
          for (const mov of movs) {
            if (!isFinanceiroNatureza(mov.natureza)) continue;
            movimentos.push({
              id: mov.id,
              contaId: mov.contaId,
              contaNome: conta.nome,
              dataMovimento: mov.dataMovimento,
              direcao: mov.direcao,
              natureza: mov.natureza,
              valor: mov.valor,
              descricao: mov.descricao,
              liquidacaoId: mov.liquidacaoId,
              transferenciaId: mov.transferenciaId,
              fazendaOrigemId: null as number | null,
            });
          }
        }
        const titulos = await tx.listTitulos(userId);
        const titulosEntrada = [];
        const tituloPorId = new Map(titulos.map(t => [t.id, t]));
        const parcelaPorId = new Map<number, { tituloId: number }>();
        for (const titulo of titulos) {
          const parcelas = await tx.listParcelasTitulo(userId, titulo.id);
          const alocs = parcelas.length
            ? await tx.listAlocacoesPorParcelas(userId, parcelas.map(p => p.id))
            : [];
          for (const p of parcelas) parcelaPorId.set(p.id, { tituloId: titulo.id });
          titulosEntrada.push({
            id: titulo.id,
            userId: titulo.userId,
            tipo: titulo.tipo,
            estado: titulo.estado,
            condicaoStatus: titulo.condicaoStatus,
            pessoaId: titulo.pessoaId,
            contraparteNomeSnapshot: titulo.contraparteNomeSnapshot,
            fazendaOrigemId: titulo.fazendaOrigemId,
            origemTipo: titulo.origemTipo,
            origemId: titulo.origemId,
            descricao: titulo.descricao,
            valorOriginal: titulo.valorOriginal,
            parcelas: parcelas.map(p => ({
              id: p.id,
              numero: p.numero,
              vencimento: p.vencimento,
              valorOriginal: p.valorOriginal,
              alocacoes: alocs.filter(a => a.parcelaId === p.id).map(a => ({
                tipoLiquidacao: a.tipoLiquidacao,
                principalLiquidado: a.principalLiquidado,
              })),
            })),
          });
        }
        const titulosTocados = new Map<number, number[]>();
        for (const mov of movimentos) {
          if (mov.liquidacaoId == null) {
            titulosTocados.set(mov.id, []);
            continue;
          }
          const alocs = await tx.listAlocacoesLiquidacao(userId, mov.liquidacaoId);
          const fazendas = new Set<number>();
          const ids = new Set<number>();
          for (const a of alocs) {
            const parcela = parcelaPorId.get(a.parcelaId);
            const titulo = parcela ? tituloPorId.get(parcela.tituloId) : null;
            if (!titulo) continue;
            ids.add(titulo.id);
            if (titulo.fazendaOrigemId != null) fazendas.add(titulo.fazendaOrigemId);
          }
          mov.fazendaOrigemId = fazendas.size === 1 ? [...fazendas][0]! : null;
          titulosTocados.set(mov.id, [...ids]);
        }
        const apropriacoesPorTitulo = new Map<number, Array<{ fazendaId: number | null }>>();
        for (const titulo of titulos) {
          apropriacoesPorTitulo.set(titulo.id, await tx.listApropriacoes(userId, titulo.id));
        }
        const tituloLiberado = (titulo: { id: number; fazendaOrigemId: number | null }) => {
          if (acesso.papel === "principal") return true;
          return documentoFinanceiroVisivel(
            titulo.fazendaOrigemId,
            apropriacoesPorTitulo.get(titulo.id) ?? [],
            acesso,
          );
        };
        const titulosVisiveis = titulosEntrada.filter((titulo) => tituloLiberado(titulo));
        const idsVisiveis = new Set(titulosVisiveis.map((titulo) => titulo.id));
        const movimentosVisiveis = acesso.papel === "principal"
          ? movimentos
          : movimentos.filter((mov) => {
            const ids = titulosTocados.get(mov.id) ?? [];
            return ids.length > 0 && ids.every((id) => idsVisiveis.has(id));
          });
        const contasVisiveis = acesso.papel === "principal"
          ? contasComSaldo
          : [];
        return montarRelatorioFinanceiroV2({
          contas: contasVisiveis,
          titulos: titulosVisiveis,
          movimentos: movimentosVisiveis,
          filtro: {
            de: input.de,
            ate: input.ate,
            fazendaId: input.fazendaId ?? null,
            contaId: input.contaId ?? null,
            hojeISO: hojeISO(),
          },
        });
      });
    },

    async apropriar(userId: number, tituloId: number, itens: Array<{
      valor: number;
      fazendaId?: number | null;
      categoriaId?: number | null;
      centroCustoId?: number | null;
      origemDetalheTipo?: string | null;
      origemDetalheId?: number | null;
      observacoes?: string | null;
    }>, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const titulo = await tx.findTitulo(userId, tituloId);
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId, ...itens.map((item) => item.fazendaId ?? null)]);
        return apropriarNoTx(tx, userId, tituloId, itens);
      });
    },

    async registrarLiquidacao(userId: number, input: {
      tipo: "pagamento" | "recebimento";
      contaId: number;
      dataLiquidacao: string;
      valorMovimentado: number;
      idempotencyKey: string;
      formaPagamento?: string | null;
      referencia?: string | null;
      observacoes?: string | null;
      alocacoes: AlocacaoInput[];
    }, sessao?: SessaoFinanceiro) {
      if (!input.idempotencyKey.trim()) toTrpc(MSG_FIN_IDEMPOTENCY);
      assertValorPositivo(input.valorMovimentado);
      if (!input.alocacoes.length) toTrpc("Informe ao menos uma parcela.");
      return transacaoFinanceiroComRetry(store, async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const existente = await tx.findLiquidacaoPorIdem(userId, input.idempotencyKey);
        if (existente) {
          assertUser(existente.userId, userId);
          fecharFazendasFinanceiro(acesso, await fazendasDaLiquidacao(tx, userId, existente.id));
          const alocsExistentes = await tx.listAlocacoesLiquidacao(userId, existente.id);
          if (!retryPagamentoBateComPedido(existente, alocsExistentes, { userId, ...input })) {
            toTrpc(MSG_FIN_IDEMPOTENCIA_CONFLITO);
          }
          return idsDaLiquidacaoIdempotente(tx, userId, existente);
        }
        const contas = await tx.lockContas(userId, [input.contaId]);
        const conta = contas[0] ?? null;
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        if (!conta.ativa) toTrpc(MSG_FIN_CONTA_INATIVA);
        assertDataAposAbertura(input.dataLiquidacao, conta);
        const parcelaIds = idsUnicosOrdenados(input.alocacoes.map(a => a.parcelaId));
        if (parcelaIds.length !== input.alocacoes.length) toTrpc("A mesma parcela não pode aparecer duas vezes na liquidação.");
        const parcelasPreview = await tx.listParcelasPorIds(userId, parcelaIds);
        if (parcelasPreview.length !== parcelaIds.length) toTrpc(MSG_FIN_PARCELA_NAO_ENCONTRADA, "NOT_FOUND");
        const tituloIds = idsUnicosOrdenados(parcelasPreview.map(p => p.tituloId));
        const titulos = await tx.lockTitulos(userId, tituloIds);
        if (titulos.length !== tituloIds.length) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        const parcelas = await tx.lockParcelas(userId, parcelaIds);
        if (parcelas.length !== parcelaIds.length) toTrpc(MSG_FIN_PARCELA_NAO_ENCONTRADA, "NOT_FOUND");
        for (const p of parcelas) assertUser(p.userId, userId);
        for (const titulo of titulos) {
          assertUser(titulo.userId, userId);
          if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
        }
        fecharFazendasFinanceiro(acesso, titulos.map((titulo) => titulo.fazendaOrigemId));
        const tipoEsperado = input.tipo === "pagamento" ? "pagar" : "receber";
        if (titulos.some(t => t.tipo !== tipoEsperado)) toTrpc(MSG_FIN_TIPO_LIQUIDACAO);
        if (new Set(titulos.map(t => t.tipo)).size > 1) toTrpc(MSG_FIN_TIPOS_MISTURADOS);
        if (new Set(titulos.map(t => t.pessoaId)).size > 1) toTrpc(MSG_FIN_PESSOAS_MISTURADAS);
        const fazendaConta = fazendaIdNormalizado(conta.fazendaId);
        if (
          fazendaConta != null
          && titulos.some((titulo) => fazendaIdNormalizado(titulo.fazendaOrigemId) !== fazendaConta)
        ) {
          toTrpc(MSG_FIN_CONTA_OUTRA_FAZENDA);
        }
        const pessoaId = titulos[0]!.pessoaId;

        const caixas: number[] = [];
        for (const alloc of input.alocacoes) {
          const parcela = parcelas.find(p => p.id === alloc.parcelaId)!;
          const comps = validarComponentesAlocacao(alloc);
          if (!comps.ok) toTrpc(comps.message);
          const saldo = await saldoParcelaTx(tx, userId, parcela, true);
          if (toCentavos(alloc.principalLiquidado) > toCentavos(saldo.saldoPrincipal)) {
            toTrpc(MSG_FIN_OVERPAYMENT);
          }
          caixas.push(comps.caixa);
        }
        const somaCaixa = caixas.reduce((a, b) => a + toCentavos(b), 0);
        if (somaCaixa !== toCentavos(input.valorMovimentado)) toTrpc(MSG_FIN_FORMULA_CAIXA);
        if (input.tipo === "pagamento") {
          await assertSaldoSuficienteParaSaida(tx, userId, conta, input.valorMovimentado);
        }

        const liquidacaoId = await tx.insertLiquidacao({
          userId,
          tipo: input.tipo,
          contaId: conta.id,
          dataLiquidacao: input.dataLiquidacao,
          valorMovimentado: persistirValor(input.valorMovimentado),
          formaPagamento: input.formaPagamento ?? null,
          referencia: input.referencia ?? null,
          observacoes: input.observacoes ?? null,
          liquidacaoOriginalId: null,
          idempotencyKey: input.idempotencyKey,
        });
        for (const alloc of input.alocacoes) {
          await tx.insertAlocacao({
            userId,
            liquidacaoId,
            parcelaId: alloc.parcelaId,
            principalLiquidado: persistirValor(alloc.principalLiquidado),
            desconto: persistirValor(alloc.desconto ?? 0),
            juros: persistirValor(alloc.juros ?? 0),
            multa: persistirValor(alloc.multa ?? 0),
          });
        }
        const direcao = direcaoDaLiquidacao(input.tipo);
        const valor = persistirValor(input.valorMovimentado);
        const movimentoId = await tx.insertMovimento({
          userId,
          contaId: conta.id,
          dataMovimento: input.dataLiquidacao,
          direcao,
          natureza: naturezaDaLiquidacao(input.tipo),
          valor,
          liquidacaoId,
          transferenciaId: null,
          contrapartePessoaId: pessoaId,
          descricao: input.tipo === "pagamento" ? "Pagamento" : "Recebimento",
          referencia: input.referencia ?? null,
          movimentoOriginalId: null,
        });
        const movimento = await tx.findMovimentoPorLiquidacao(userId, liquidacaoId);
        if (
          !movimento
          || movimento.contaId !== conta.id
          || movimento.direcao !== direcao
          || toCentavos(movimento.valor) !== toCentavos(valor)
        ) {
          toTrpc(MSG_FIN_MOVIMENTO_LIQUIDACAO);
        }
        return { id: liquidacaoId, movimentoId, idempotente: false };
      }, isDuplicateChaveIdempotenciaLiquidacao);
    },

    async atualizarParcelaReceita(userId: number, input: {
      tituloId: number;
      parcelaId: number;
      descricao: string;
      observacoes?: string | null;
      valorParcela: number;
      vencimento: string;
      categoriaId?: number | null;
      centroCustoId?: number | null;
    }, sessao?: SessaoFinanceiro) {
      const descricao = input.descricao.trim();
      if (!descricao) toTrpc("Informe a descrição.");
      if (descricao.length > 255) toTrpc("A descrição passa de 255 caracteres.");
      const vencimento = input.vencimento.trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento)) toTrpc("Informe uma data de vencimento válida.");
      const observacoes = input.observacoes?.trim() || null;
      return store.transaction(async tx => {
        if (!tx.updateTituloReceita || !tx.updateParcelaReceita) {
          toTrpc("O banco de dados está indisponível. Nenhum valor foi consultado ou alterado.", "PRECONDITION_FAILED");
        }
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const locked = await tx.lockTitulos(userId, [input.tituloId]);
        const titulo = locked[0] ?? null;
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId]);
        if (titulo.tipo !== "receber" && titulo.tipo !== "pagar") toTrpc("Este registro não é uma conta a receber.");
        if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
        const parcelas = await tx.listParcelasTitulo(userId, titulo.id);
        const parcela = parcelas.find(item => item.id === input.parcelaId) ?? null;
        if (!parcela) toTrpc(MSG_FIN_PARCELA_NAO_ENCONTRADA, "NOT_FOUND");
        await tx.lockParcelas(userId, [parcela.id]);
        const alocs = await tx.listAlocacoesPorParcelas(userId, [parcela.id], true);
        const saldo = derivarSaldoParcela(parcela.valorOriginal, alocs.filter(item => item.parcelaId === parcela.id));
        const recebida = toCentavos(saldo.principalLiquidado) > 0;
        const valorNovo = toCentavos(input.valorParcela);
        if (valorNovo <= 0) toTrpc(MSG_FIN_VALOR_POSITIVO);
        const mudouParcela = valorNovo !== toCentavos(parcela.valorOriginal)
          || vencimento !== String(parcela.vencimento).slice(0, 10);
        if (mudouParcela && recebida) toTrpc(MSG_FIN_PARCELA_COM_RECEBIMENTO);
        const total = toCentavos(titulo.valorOriginal) - toCentavos(parcela.valorOriginal) + valorNovo;
        if (total <= 0) toTrpc(MSG_FIN_VALOR_POSITIVO);
        const apropriacoes = await tx.listApropriacoes(userId, titulo.id);
        const linhasRateio = [...apropriacoes].sort((a, b) => a.id - b.id);
        const somaApropriacao = linhasRateio.reduce((soma, item) => soma + toCentavos(item.valor), 0);
        await tx.updateTituloReceita!(userId, titulo.id, {
          descricao,
          observacoes,
          valorOriginal: persistirValor(fromCentavos(total)),
        });
        if (mudouParcela) {
          await tx.updateParcelaReceita!(userId, parcela.id, {
            vencimento,
            valorOriginal: persistirValor(fromCentavos(valorNovo)),
          });
        }
        if (linhasRateio.length > 1 && somaApropriacao !== total) {
          const partes = centavosNaProporcao(linhasRateio.map(item => toCentavos(item.valor)), total);
          if (partes.length !== linhasRateio.length || partes.some(centavos => centavos <= 0)) {
            toTrpc("O novo valor não cobre todas as categorias.");
          }
          await apropriarNoTx(tx, userId, titulo.id, linhasRateio.map((item, indice) => ({
            valor: fromCentavos(partes[indice]!),
            fazendaId: item.fazendaId ?? titulo.fazendaOrigemId,
            categoriaId: item.categoriaId ?? null,
            centroCustoId: item.centroCustoId ?? null,
          })));
        }
        const linha = apropriacoes.length === 1 ? apropriacoes[0] : null;
        if (apropriacoes.length <= 1) {
          const cobre = Boolean(linha) && toCentavos(linha!.valor) === toCentavos(titulo.valorOriginal);
          const categoriaId = input.categoriaId !== undefined ? input.categoriaId : (linha?.categoriaId ?? null);
          const centroCustoId = input.centroCustoId !== undefined ? input.centroCustoId : (linha?.centroCustoId ?? null);
          const categoriaMudou = (input.categoriaId !== undefined && (input.categoriaId ?? null) !== (linha?.categoriaId ?? null))
            || (input.centroCustoId !== undefined && (input.centroCustoId ?? null) !== (linha?.centroCustoId ?? null));
          const deveRegravar = Boolean(categoriaId) && (!linha || (cobre && total !== toCentavos(titulo.valorOriginal)) || categoriaMudou);
          if (deveRegravar && categoriaId) {
            const valorLinha = !linha || cobre ? fromCentavos(total) : fromCentavos(toCentavos(linha.valor));
            if (toCentavos(valorLinha) > total) toTrpc(MSG_FIN_APROPRIACAO_SOMA);
            await apropriarNoTx(tx, userId, titulo.id, [{
              valor: valorLinha,
              fazendaId: titulo.fazendaOrigemId,
              categoriaId,
              centroCustoId,
            }]);
          }
        }
        return {
          success: true as const,
          valorOriginal: persistirValor(fromCentavos(total)),
          parcelaComRecebimento: recebida,
          anexoNoLancamento: parcelas.length <= 1,
        };
      });
    },

    async excluirParcelaReceita(userId: number, input: {
      tituloId: number;
      parcelaId: number;
    }, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        if (!tx.updateTituloReceita || !tx.deleteParcela) {
          toTrpc("O banco de dados está indisponível. Nenhum valor foi consultado ou alterado.", "PRECONDITION_FAILED");
        }
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const locked = await tx.lockTitulos(userId, [input.tituloId]);
        const titulo = locked[0] ?? null;
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId]);
        if (titulo.tipo !== "receber" && titulo.tipo !== "pagar") toTrpc("Este registro não é uma conta a receber.");
        if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
        const parcelas = await tx.listParcelasTitulo(userId, titulo.id);
        const parcela = parcelas.find(item => item.id === input.parcelaId) ?? null;
        if (!parcela) toTrpc(MSG_FIN_PARCELA_NAO_ENCONTRADA, "NOT_FOUND");
        await tx.lockParcelas(userId, parcelas.map(item => item.id));
        const alocs = await tx.listAlocacoesPorParcelas(userId, [parcela.id], true);
        const saldo = derivarSaldoParcela(parcela.valorOriginal, alocs.filter(item => item.parcelaId === parcela.id));
        if (toCentavos(saldo.principalLiquidado) > 0) toTrpc(MSG_FIN_PARCELA_COM_RECEBIMENTO);
        const total = parcelas
          .filter(item => item.id !== parcela.id)
          .reduce((soma, item) => soma + toCentavos(item.valorOriginal), 0);
        if (total <= 0) toTrpc(MSG_FIN_VALOR_POSITIVO);
        const apropriacoes = await tx.listApropriacoes(userId, titulo.id);
        const linhasRateio = [...apropriacoes].sort((a, b) => a.id - b.id);
        const somaApropriacao = linhasRateio.reduce((soma, item) => soma + toCentavos(item.valor), 0);
        let partes: number[] = [];
        if (linhasRateio.length > 0 && somaApropriacao !== total) {
          partes = centavosNaProporcao(linhasRateio.map(item => toCentavos(item.valor)), total);
          if (partes.length !== linhasRateio.length || partes.some(centavos => centavos <= 0)) {
            toTrpc("O novo valor não cobre todas as categorias.");
          }
        }
        await tx.updateTituloReceita!(userId, titulo.id, {
          descricao: titulo.descricao,
          observacoes: titulo.observacoes ?? null,
          valorOriginal: persistirValor(fromCentavos(total)),
        });
        if (partes.length > 0) {
          await apropriarNoTx(tx, userId, titulo.id, linhasRateio.map((item, indice) => ({
            valor: fromCentavos(partes[indice]!),
            fazendaId: item.fazendaId ?? titulo.fazendaOrigemId,
            categoriaId: item.categoriaId ?? null,
            centroCustoId: item.centroCustoId ?? null,
          })));
        }
        await tx.deleteParcela!(userId, parcela.id);
        return { success: true as const, valorOriginal: persistirValor(fromCentavos(total)) };
      });
    },

    async excluirLancamentoReceita(userId: number, input: { tituloId: number }, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        if (!tx.deleteTitulo || !tx.deleteAlocacoesDasParcelas || !tx.deleteMovimentosDasLiquidacoes || !tx.deleteLiquidacoes) {
          toTrpc("O banco de dados está indisponível. Nenhum valor foi consultado ou alterado.", "PRECONDITION_FAILED");
        }
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const locked = await tx.lockTitulos(userId, [input.tituloId]);
        const titulo = locked[0] ?? null;
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId]);
        if (titulo.tipo !== "receber" && titulo.tipo !== "pagar") toTrpc("Este registro não é uma conta a receber.");
        if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
        if (titulo.origemTipo !== FINANCEIRO_ORIGEM_MANUAL) toTrpc(MSG_FIN_LANCAMENTO_ORIGEM);
        const parcelas = await tx.listParcelasTitulo(userId, titulo.id);
        const parcelaIds = idsUnicosOrdenados(parcelas.map(item => item.id));
        if (parcelaIds.length) await tx.lockParcelas(userId, parcelaIds);
        if (await tituloTemLiquidacaoEfetiva(tx, userId, titulo.id, true)) toTrpc(MSG_FIN_LANCAMENTO_COM_BAIXA);
        const alocs = parcelaIds.length
          ? await tx.listAlocacoesPorParcelas(userId, parcelaIds, true)
          : [];
        const liquidacaoIds = idsUnicosOrdenados(alocs.map(item => item.liquidacaoId));
        for (const liquidacaoId of liquidacaoIds) {
          const todas = await tx.listAlocacoesLiquidacao(userId, liquidacaoId);
          if (todas.some(item => !parcelaIds.includes(item.parcelaId))) toTrpc(MSG_FIN_LANCAMENTO_COMPARTILHADO);
        }
        if (liquidacaoIds.length) {
          await tx.deleteMovimentosDasLiquidacoes!(userId, liquidacaoIds);
          await tx.deleteAlocacoesDasParcelas!(userId, parcelaIds);
          await tx.deleteLiquidacoes!(userId, liquidacaoIds);
        }
        await tx.deleteApropriacoes(userId, titulo.id);
        if (parcelaIds.length) await tx.deleteParcelasTitulo(userId, titulo.id);
        await tx.deleteTitulo!(userId, titulo.id);
        return { success: true as const };
      });
    },

    async atualizarLancamentoReceita(userId: number, input: {
      tituloId: number;
      descricao: string;
      pessoaId: number;
      dataCompetencia: string;
      valorOriginal: number;
      quantidadeParcelas: number;
      fazendaOrigemId: number;
      itens: ApropriarItemInput[];
    }, sessao?: SessaoFinanceiro) {
      const descricao = input.descricao.trim();
      if (!descricao) toTrpc("Informe a descrição.");
      if (descricao.length > 255) toTrpc("A descrição passa de 255 caracteres.");
      const dataCompetencia = input.dataCompetencia.trim().slice(0, 10);
      if (!dataLancamentoValida(dataCompetencia)) toTrpc("Informe a data de emissão.");
      const totalCentavos = toCentavos(input.valorOriginal);
      if (totalCentavos <= 0) toTrpc(MSG_FIN_VALOR_POSITIVO);
      const quantidade = Math.trunc(input.quantidadeParcelas);
      if (quantidade < 1 || quantidade > MAX_PARCELAS_LANCAMENTO) toTrpc("Informe o parcelamento.");
      if (input.itens.length < 1) toTrpc("Informe a categoria.");
      const categoriasVistas = new Set<number>();
      for (const item of input.itens) {
        if (item.categoriaId == null) continue;
        if (categoriasVistas.has(item.categoriaId)) toTrpc("Cada categoria entra uma vez só no rateio.");
        categoriasVistas.add(item.categoriaId);
      }
      return store.transaction(async tx => {
        if (!tx.updateTituloReceita || !tx.updateParcelaReceita) {
          toTrpc("O banco de dados está indisponível. Nenhum valor foi consultado ou alterado.", "PRECONDITION_FAILED");
        }
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const locked = await tx.lockTitulos(userId, [input.tituloId]);
        const titulo = locked[0] ?? null;
        if (!titulo) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
        assertUser(titulo.userId, userId);
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId]);
        if (titulo.tipo !== "receber" && titulo.tipo !== "pagar") toTrpc("Este registro não é uma conta a receber.");
        if (titulo.estado === "cancelado") toTrpc(MSG_FIN_TITULO_CANCELADO);
        const fazendaNova = input.fazendaOrigemId;
        if (!Number.isInteger(fazendaNova) || fazendaNova <= 0) toTrpc(MSG_FIN_FAZENDA_OBRIGATORIA);
        const fazenda = await tx.findFazenda(userId, fazendaNova);
        if (!fazenda) toTrpc(MSG_FIN_FAZENDA_INVALIDA, "FORBIDDEN");
        fecharFazendasFinanceiro(acesso, [titulo.fazendaOrigemId, fazendaNova]);
        const parcelas = await tx.listParcelasTitulo(userId, titulo.id);
        const ordenadas = [...parcelas].sort((a, b) => a.numero - b.numero || a.id - b.id);
        if (ordenadas.length) await tx.lockParcelas(userId, ordenadas.map(item => item.id));
        let pessoaId = titulo.pessoaId;
        let nomeCliente = titulo.contraparteNomeSnapshot;
        if (input.pessoaId !== titulo.pessoaId) {
          const pessoa = await tx.findPessoa(userId, input.pessoaId);
          if (!pessoa || !pessoa.ativo) toTrpc(MSG_FIN_PESSOA_INVALIDA, "NOT_FOUND");
          pessoaId = pessoa.id;
          nomeCliente = pessoa.nome;
        }
        const pessoaMudou = pessoaId !== titulo.pessoaId;
        const dataMudou = dataCompetencia !== String(titulo.dataCompetencia).slice(0, 10);
        const valorMudou = totalCentavos !== toCentavos(titulo.valorOriginal);
        const quantidadeMudou = quantidade !== ordenadas.length;
        const fazendaMudou = fazendaNova !== titulo.fazendaOrigemId;
        if ((pessoaMudou || dataMudou || valorMudou || quantidadeMudou || fazendaMudou) && await tituloTemLiquidacaoEfetiva(tx, userId, titulo.id, true)) {
          toTrpc(MSG_FIN_TITULO_COM_LIQUIDACAO);
        }
        await tx.updateTituloReceita!(userId, titulo.id, {
          descricao,
          observacoes: titulo.observacoes ?? null,
          valorOriginal: persistirValor(fromCentavos(totalCentavos)),
          pessoaId,
          contraparteNomeSnapshot: nomeCliente,
          dataCompetencia,
          fazendaOrigemId: fazendaNova,
        });
        if (quantidadeMudou) {
          const ancora = String(ordenadas[0]?.vencimento ?? dataCompetencia).slice(0, 10);
          const partes = centavosEmPartesIguais(totalCentavos, quantidade);
          if (partes.some(centavos => centavos <= 0) || !dataLancamentoValida(ancora)) {
            toTrpc("O novo valor não cobre todas as parcelas.");
          }
          if (ordenadas.length) await tx.deleteParcelasTitulo(userId, titulo.id);
          for (let indice = 0; indice < partes.length; indice += 1) {
            await tx.insertParcela({
              userId,
              tituloId: titulo.id,
              numero: indice + 1,
              vencimento: indice === 0 ? ancora : somarMesesLancamento(ancora, indice),
              valorOriginal: persistirValor(fromCentavos(partes[indice]!)),
            });
          }
          await tx.updateTituloCondicao(userId, titulo.id, "definida");
        } else if (valorMudou && ordenadas.length > 0) {
          const partes = centavosNaProporcao(ordenadas.map(item => toCentavos(item.valorOriginal)), totalCentavos);
          if (partes.some(centavos => centavos <= 0)) toTrpc("O novo valor não cobre todas as parcelas.");
          for (let indice = 0; indice < ordenadas.length; indice += 1) {
            await tx.updateParcelaReceita!(userId, ordenadas[indice]!.id, {
              vencimento: String(ordenadas[indice]!.vencimento).slice(0, 10),
              valorOriginal: persistirValor(fromCentavos(partes[indice]!)),
            });
          }
        }
        await apropriarNoTx(tx, userId, titulo.id, input.itens.map(item => ({
          valor: item.valor,
          fazendaId: fazendaNova,
          categoriaId: item.categoriaId ?? null,
          centroCustoId: item.centroCustoId ?? null,
        })));
        const gravadas = await tx.listParcelasTitulo(userId, titulo.id);
        return {
          success: true as const,
          parcelas: gravadas
            .map(item => ({ id: item.id, numero: item.numero }))
            .sort((a, b) => a.numero - b.numero || a.id - b.id),
        };
      });
    },

    criarPagamento(userId: number, input: Omit<LiquidacaoCmd, "tipo">, sessao?: SessaoFinanceiro) {
      return this.registrarLiquidacao(userId, { ...input, tipo: "pagamento" }, sessao);
    },

    criarRecebimento(userId: number, input: Omit<LiquidacaoCmd, "tipo">, sessao?: SessaoFinanceiro) {
      return this.registrarLiquidacao(userId, { ...input, tipo: "recebimento" }, sessao);
    },

    async estornarLiquidacao(userId: number, input: { liquidacaoId: number; idempotencyKey: string; dataLiquidacao: string }, sessao?: SessaoFinanceiro) {
      if (!input.idempotencyKey.trim()) toTrpc(MSG_FIN_IDEMPOTENCY);
      return transacaoFinanceiroComRetry(store, async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const existente = await tx.findLiquidacaoPorIdem(userId, input.idempotencyKey);
        if (existente) {
          assertUser(existente.userId, userId);
          fecharFazendasFinanceiro(acesso, await fazendasDaLiquidacao(tx, userId, input.liquidacaoId));
          if (!retryEstornoBateComPedido(existente, { userId, liquidacaoId: input.liquidacaoId })) {
            toTrpc(MSG_FIN_IDEMPOTENCIA_CONFLITO);
          }
          return idsDaLiquidacaoIdempotente(tx, userId, existente);
        }
        // Ordem de locks do estorno (3E.8B):
        // liquidação → conta → título → parcela.
        // Título antes da parcela para não inverter cancelarTituloNoTx
        // (título → parcela). Conta antes do título para não inverter
        // registrarLiquidacao (conta → título → parcela).
        // Título cancelado não bloqueia estorno histórico: o estorno não
        // cria recebimento/pagamento novo e só preserva o histórico.
        const original = await tx.lockLiquidacao(userId, input.liquidacaoId);
        if (!original) toTrpc(MSG_FIN_LIQUIDACAO_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(original.userId, userId);
        if (original.tipo.startsWith("estorno_")) toTrpc("Não é possível estornar um estorno.");
        const ja = await tx.findEstornoDe(userId, original.id, true);
        if (ja) {
          if (ja.idempotencyKey === input.idempotencyKey
            && retryEstornoBateComPedido(ja, { userId, liquidacaoId: input.liquidacaoId })) {
            return idsDaLiquidacaoIdempotente(tx, userId, ja);
          }
          toTrpc(MSG_FIN_LIQUIDACAO_JA_ESTORNADA);
        }
        const contas = await tx.lockContas(userId, [original.contaId]);
        const conta = contas[0] ?? null;
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        if (!conta.ativa) toTrpc(MSG_FIN_CONTA_INATIVA);
        assertDataAposAbertura(input.dataLiquidacao, conta);
        const tipoEstorno: FinanceiroLiquidacaoTipo = original.tipo === "pagamento"
          ? "estorno_pagamento"
          : "estorno_recebimento";
        if (tipoEstorno === "estorno_recebimento") {
          await assertSaldoSuficienteParaSaida(tx, userId, conta, original.valorMovimentado);
        }
        const alocs = await tx.listAlocacoesLiquidacao(userId, original.id);
        if (alocs.length) {
          const parcelaIds = idsUnicosOrdenados(alocs.map(a => a.parcelaId));
          const parcelasPreview = await tx.listParcelasPorIds(userId, parcelaIds);
          if (parcelasPreview.length !== parcelaIds.length) toTrpc(MSG_FIN_PARCELA_NAO_ENCONTRADA, "NOT_FOUND");
          const tituloIds = idsUnicosOrdenados(parcelasPreview.map(p => p.tituloId));
          const titulos = await tx.lockTitulos(userId, tituloIds);
          if (titulos.length !== tituloIds.length) toTrpc(MSG_FIN_TITULO_NAO_ENCONTRADO, "NOT_FOUND");
          for (const titulo of titulos) assertUser(titulo.userId, userId);
          fecharFazendasFinanceiro(acesso, titulos.map((titulo) => titulo.fazendaOrigemId));
          const parcelas = await tx.lockParcelas(userId, parcelaIds);
          if (parcelas.length !== parcelaIds.length) toTrpc(MSG_FIN_PARCELA_NAO_ENCONTRADA, "NOT_FOUND");
        } else {
          fecharFazendasFinanceiro(acesso, [null]);
        }
        const estornoId = await tx.insertLiquidacao({
          userId,
          tipo: tipoEstorno,
          contaId: original.contaId,
          dataLiquidacao: input.dataLiquidacao,
          valorMovimentado: original.valorMovimentado,
          formaPagamento: original.formaPagamento,
          referencia: original.referencia,
          observacoes: original.observacoes,
          liquidacaoOriginalId: original.id,
          idempotencyKey: input.idempotencyKey,
        });
        for (const a of alocs) {
          await tx.insertAlocacao({
            userId,
            liquidacaoId: estornoId,
            parcelaId: a.parcelaId,
            principalLiquidado: a.principalLiquidado,
            desconto: a.desconto,
            juros: a.juros,
            multa: a.multa,
          });
        }
        const originalMov = await tx.findMovimentoPorLiquidacao(userId, original.id);
        const movimentoId = await tx.insertMovimento({
          userId,
          contaId: original.contaId,
          dataMovimento: input.dataLiquidacao,
          direcao: direcaoDaLiquidacao(tipoEstorno),
          natureza: naturezaDaLiquidacao(tipoEstorno),
          valor: original.valorMovimentado,
          liquidacaoId: estornoId,
          transferenciaId: null,
          contrapartePessoaId: originalMov?.contrapartePessoaId ?? null,
          descricao: "Estorno de liquidação",
          referencia: original.referencia,
          movimentoOriginalId: originalMov?.id ?? null,
        });
        return { id: estornoId, movimentoId, idempotente: false };
      }, error => isDuplicateChaveIdempotenciaLiquidacao(error) || isDuplicateOrigemLiquidacao(error));
    },

    async criarTransferencia(userId: number, input: {
      contaOrigemId: number;
      contaDestinoId: number;
      dataTransferencia: string;
      valor: number;
      idempotencyKey: string;
      descricao?: string | null;
      referencia?: string | null;
      observacoes?: string | null;
    }, sessao?: SessaoFinanceiro) {
      if (!input.idempotencyKey.trim()) toTrpc(MSG_FIN_IDEMPOTENCY);
      assertValorPositivo(input.valor);
      if (input.contaOrigemId === input.contaDestinoId) toTrpc(MSG_FIN_TRANSFERENCIA_MESMA_CONTA);
      return transacaoFinanceiroComRetry(store, async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const existente = await tx.findTransferenciaPorIdem(userId, input.idempotencyKey);
        if (existente) {
          const pernasExistentes = await tx.listMovimentosPorTransferencia(userId, existente.id);
          return {
            id: existente.id,
            idempotente: true,
            movimentoOrigemId: pernasExistentes.find(movimento => movimento.contaId === existente.contaOrigemId)?.id ?? null,
            movimentoDestinoId: pernasExistentes.find(movimento => movimento.contaId === existente.contaDestinoId)?.id ?? null,
          };
        }
        const contas = await tx.lockContas(userId, [input.contaOrigemId, input.contaDestinoId]);
        const origem = contas.find(c => c.id === input.contaOrigemId) ?? null;
        const destino = contas.find(c => c.id === input.contaDestinoId) ?? null;
        if (!origem || !destino) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(origem.userId, userId);
        assertUser(destino.userId, userId);
        if (!origem.ativa || !destino.ativa) toTrpc(MSG_FIN_CONTA_INATIVA);
        assertDataAposAbertura(input.dataTransferencia, origem);
        assertDataAposAbertura(input.dataTransferencia, destino);
        await assertSaldoSuficienteParaSaida(tx, userId, origem, input.valor);
        const id = await tx.insertTransferencia({
          userId,
          contaOrigemId: origem.id,
          contaDestinoId: destino.id,
          dataTransferencia: input.dataTransferencia,
          valor: persistirValor(input.valor),
          descricao: input.descricao ?? null,
          referencia: input.referencia ?? null,
          observacoes: input.observacoes ?? null,
          estado: "confirmada",
          transferenciaOriginalId: null,
          idempotencyKey: input.idempotencyKey,
        });
        const valor = persistirValor(input.valor);
        await tx.insertMovimento({
          userId,
          contaId: origem.id,
          dataMovimento: input.dataTransferencia,
          direcao: "saida",
          natureza: "transferencia_saida",
          valor,
          liquidacaoId: null,
          transferenciaId: id,
          contrapartePessoaId: null,
          descricao: input.descricao?.trim() || "Transferência",
          referencia: input.referencia ?? null,
          movimentoOriginalId: null,
        });
        await tx.insertMovimento({
          userId,
          contaId: destino.id,
          dataMovimento: input.dataTransferencia,
          direcao: "entrada",
          natureza: "transferencia_entrada",
          valor,
          liquidacaoId: null,
          transferenciaId: id,
          contrapartePessoaId: null,
          descricao: input.descricao?.trim() || "Transferência",
          referencia: input.referencia ?? null,
          movimentoOriginalId: null,
        });
        const pernas = await tx.listMovimentosPorTransferencia(userId, id);
        const okPernas = validarPernasTransferencia({
          contaOrigemId: origem.id,
          contaDestinoId: destino.id,
          valor,
          movimentos: pernas,
        });
        if (!okPernas.ok) toTrpc(MSG_FIN_TRANSFERENCIA_PERNAS);
        return {
          id,
          idempotente: false,
          movimentoOrigemId: pernas.find(movimento => movimento.contaId === origem.id)?.id ?? null,
          movimentoDestinoId: pernas.find(movimento => movimento.contaId === destino.id)?.id ?? null,
        };
      });
    },

    async criarLancamentoAvulso(userId: number, input: {
      contaId: number;
      dataMovimento: string;
      direcao: "entrada" | "saida";
      valor: number;
      descricao: string;
      contrapartePessoaId?: number | null;
    }, sessao?: SessaoFinanceiro) {
      assertValorPositivo(input.valor);
      if (input.direcao !== "entrada" && input.direcao !== "saida") toTrpc("Informe se o valor entra ou sai.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dataMovimento)) toTrpc(MSG_FIN_DATA_ANTES_ABERTURA);
      const descricao = input.descricao.trim();
      if (!descricao) toTrpc("Informe a descrição.");
      return transacaoFinanceiroComRetry(store, async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const contas = await tx.lockContas(userId, [input.contaId]);
        const conta = contas.find(item => item.id === input.contaId) ?? null;
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        if (!conta.ativa) toTrpc(MSG_FIN_CONTA_INATIVA);
        assertDataAposAbertura(input.dataMovimento, conta);
        if (input.direcao === "saida") await assertSaldoSuficienteParaSaida(tx, userId, conta, input.valor);
        const movimentoId = await tx.insertMovimento({
          userId,
          contaId: conta.id,
          dataMovimento: input.dataMovimento,
          direcao: input.direcao,
          natureza: "ajuste",
          valor: persistirValor(input.valor),
          liquidacaoId: null,
          transferenciaId: null,
          contrapartePessoaId: input.contrapartePessoaId ?? null,
          descricao: descricao.slice(0, 255),
          referencia: null,
          movimentoOriginalId: null,
        });
        return { movimentoId };
      });
    },

    async estornarTransferencia(userId: number, input: {
      transferenciaId: number;
      idempotencyKey: string;
      dataTransferencia: string;
    }, sessao?: SessaoFinanceiro) {
      if (!input.idempotencyKey.trim()) toTrpc(MSG_FIN_IDEMPOTENCY);
      return transacaoFinanceiroComRetry(store, async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const existente = await tx.findTransferenciaPorIdem(userId, input.idempotencyKey);
        if (existente) return { id: existente.id, idempotente: true };
        const original = await tx.lockTransferencia(userId, input.transferenciaId);
        if (!original) toTrpc("Transferência não encontrada.", "NOT_FOUND");
        assertUser(original.userId, userId);
        if (original.estado === "estornada") toTrpc(MSG_FIN_TRANSFERENCIA_JA_ESTORNADA);
        const ja = await tx.findEstornoTransferencia(userId, original.id);
        if (ja) toTrpc(MSG_FIN_TRANSFERENCIA_JA_ESTORNADA);
        const contas = await tx.lockContas(userId, [original.contaDestinoId, original.contaOrigemId]);
        const origem = contas.find(c => c.id === original.contaDestinoId) ?? null;
        const destino = contas.find(c => c.id === original.contaOrigemId) ?? null;
        if (!origem || !destino) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        if (!origem.ativa || !destino.ativa) toTrpc(MSG_FIN_CONTA_INATIVA);
        assertDataAposAbertura(input.dataTransferencia, origem);
        assertDataAposAbertura(input.dataTransferencia, destino);
        await assertSaldoSuficienteParaSaida(tx, userId, origem, original.valor);
        const id = await tx.insertTransferencia({
          userId,
          contaOrigemId: original.contaDestinoId,
          contaDestinoId: original.contaOrigemId,
          dataTransferencia: input.dataTransferencia,
          valor: original.valor,
          descricao: "Estorno de transferência",
          referencia: original.referencia,
          observacoes: original.observacoes,
          estado: "confirmada",
          transferenciaOriginalId: original.id,
          idempotencyKey: input.idempotencyKey,
        });
        await tx.insertMovimento({
          userId,
          contaId: original.contaDestinoId,
          dataMovimento: input.dataTransferencia,
          direcao: "saida",
          natureza: "transferencia_saida",
          valor: original.valor,
          liquidacaoId: null,
          transferenciaId: id,
          contrapartePessoaId: null,
          descricao: "Estorno de transferência",
          referencia: original.referencia,
          movimentoOriginalId: null,
        });
        await tx.insertMovimento({
          userId,
          contaId: original.contaOrigemId,
          dataMovimento: input.dataTransferencia,
          direcao: "entrada",
          natureza: "transferencia_entrada",
          valor: original.valor,
          liquidacaoId: null,
          transferenciaId: id,
          contrapartePessoaId: null,
          descricao: "Estorno de transferência",
          referencia: original.referencia,
          movimentoOriginalId: null,
        });
        await tx.marcarTransferenciaEstornada(userId, original.id);
        const pernas = await tx.listMovimentosPorTransferencia(userId, id);
        const okPernas = validarPernasTransferencia({
          contaOrigemId: original.contaDestinoId,
          contaDestinoId: original.contaOrigemId,
          valor: original.valor,
          movimentos: pernas,
        });
        if (!okPernas.ok) toTrpc(MSG_FIN_TRANSFERENCIA_PERNAS);
        return { id, idempotente: false };
      });
    },

    async extrato(userId: number, contaId: number, de?: string, ate?: string, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        await abrirSessaoFinanceiro(tx, userId, sessao);
        const conta = await tx.findConta(userId, contaId);
        if (!conta) toTrpc(MSG_FIN_CONTA_NAO_ENCONTRADA, "NOT_FOUND");
        assertUser(conta.userId, userId);
        const deEfetivo = conta.dataSaldoAbertura && (!de || de < conta.dataSaldoAbertura)
          ? conta.dataSaldoAbertura
          : de;
        const movimentos = await tx.listMovimentosFiltro(userId, contaId, deEfetivo, ate);
        const visiveis = movimentos.filter(m => isFinanceiroNatureza(m.natureza));
        const enriquecidos = [];
        for (const movimento of visiveis) {
          let contaContraparteId: number | null = null;
          let transferenciaEstado: string | null = null;
          let transferenciaOriginalId: number | null = null;
          if (movimento.transferenciaId) {
            const transferencia = await tx.findTransferencia(userId, movimento.transferenciaId);
            if (transferencia) {
              contaContraparteId = movimento.contaId === transferencia.contaOrigemId
                ? transferencia.contaDestinoId
                : transferencia.contaOrigemId;
              transferenciaEstado = transferencia.estado;
              transferenciaOriginalId = transferencia.transferenciaOriginalId;
            }
          }
          enriquecidos.push({ ...movimento, contaContraparteId, transferenciaEstado, transferenciaOriginalId });
        }
        return {
          conta,
          saldoAtual: await saldoContaTx(tx, userId, conta),
          movimentos: enriquecidos,
        };
      });
    },

    async criarCategoria(userId: number, input: {
      nome: string;
      tipo: "entrada" | "saida";
      categoriaPaiId?: number | null;
      chaveSistema?: string | null;
    }, sessao?: SessaoFinanceiro) {
      const nome = input.nome.trim();
      if (!nome) toTrpc("Informe o nome da categoria.");
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        fecharFazendasFinanceiro(acesso, []);
        const chave = input.chaveSistema?.trim() || null;
        if (chave) {
          const dup = await tx.findCategoriaPorChave(userId, chave);
          if (dup) toTrpc(MSG_FIN_CATEGORIA_DUPLICADA);
        }
        if (input.categoriaPaiId) {
          const pai = await tx.findCategoria(userId, input.categoriaPaiId);
          if (!pai) toTrpc("Categoria pai não encontrada.", "NOT_FOUND");
          if (pai.categoriaPaiId) toTrpc("A hierarquia de categoria fica em pai + filho nesta fase.");
        }
        const id = await tx.insertCategoria({
          userId,
          nome,
          tipo: input.tipo,
          categoriaPaiId: input.categoriaPaiId ?? null,
          chaveSistema: chave,
          ativa: true,
        });
        return { id };
      });
    },

    async listarCategorias(userId: number) {
      return store.transaction(async tx => tx.listCategorias(userId));
    },

    async inativarCategoria(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        fecharFazendasFinanceiro(acesso, []);
        const cat = await tx.findCategoria(userId, id);
        if (!cat) toTrpc("Categoria financeira não encontrada.", "NOT_FOUND");
        await tx.updateCategoria(userId, id, { ativa: false });
        return { success: true };
      });
    },

    async renomearSubcategoria(userId: number, id: number, nomeInformado: string, sessao?: SessaoFinanceiro) {
      const nome = nomeInformado.trim();
      if (!nome) falharSubcategoria("Informe o nome da subcategoria.");
      if (nome.length > 120) falharSubcategoria("O nome da subcategoria pode ter no máximo 120 caracteres.");
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        fecharFazendasFinanceiro(acesso, []);
        const cat = await subcategoriaDoTitular(tx, userId, id);
        await tx.updateCategoria(userId, cat.id, { nome });
        return { success: true };
      });
    },

    async conferirExclusaoSubcategoria(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        fecharFazendasFinanceiro(acesso, []);
        const cat = await categoriaDoTitular(tx, userId, id);
        const filha = cat.categoriaPaiId != null;
        const uso = await usoDaCategoria(tx, userId, cat.id, filha);
        return { nome: cat.nome, canDelete: uso === 0, filha };
      });
    },

    async excluirSubcategoria(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        fecharFazendasFinanceiro(acesso, []);
        const cat = await categoriaDoTitular(tx, userId, id);
        const filha = cat.categoriaPaiId != null;
        const uso = await usoDaCategoria(tx, userId, cat.id, filha);
        const palavra = filha ? "subcategoria" : "categoria";
        if (uso > 0) falharSubcategoria(`Não é possível excluir a ${palavra} "${cat.nome}".`, "PRECONDITION_FAILED");
        await tx.deleteCategoria(userId, cat.id);
        const ainda = await tx.findCategoria(userId, cat.id);
        if (ainda) falharSubcategoria(mensagemVinculoOpaco(filha), "PRECONDITION_FAILED");
        return { success: true };
      });
    },

    async criarCentroCusto(userId: number, input: { nome: string; fazendaId?: number | null }, sessao?: SessaoFinanceiro) {
      const nome = input.nome.trim();
      if (!nome) toTrpc("Informe o nome do centro de custo.");
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        fecharFazendasFinanceiro(acesso, [input.fazendaId ?? null]);
        if (input.fazendaId) {
          const fazenda = await tx.findFazenda(userId, input.fazendaId);
          if (!fazenda) toTrpc(MSG_FIN_FAZENDA_INVALIDA, "FORBIDDEN");
        }
        const id = await tx.insertCentro({
          userId,
          nome,
          fazendaId: input.fazendaId ?? null,
          ativo: true,
        });
        return { id };
      });
    },

    async listarCentrosCusto(userId: number, escopo: AcessoFinanceiro) {
      const acesso = exigirEscopoConsultaFinanceira(userId, escopo);
      return store.transaction(async tx => {
        const centros = await tx.listCentros(userId);
        if (acesso.papel === "principal") return centros;
        return centros.filter((centro) => centro.fazendaId != null && acesso.fazendaIds.includes(centro.fazendaId));
      });
    },

    async inativarCentroCusto(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const centro = await tx.findCentro(userId, id);
        if (!centro) toTrpc("Centro de custo não encontrado.", "NOT_FOUND");
        fecharFazendasFinanceiro(acesso, [centro.fazendaId]);
        await tx.updateCentro(userId, id, { ativo: false });
        return { success: true };
      });
    },

    async renomearCentroCusto(userId: number, id: number, nomeInformado: string, sessao?: SessaoFinanceiro) {
      const nome = nomeInformado.trim();
      if (!nome) toTrpc("Informe o nome do centro de custo.");
      if (nome.length > 120) toTrpc("O nome do centro de custo pode ter no máximo 120 caracteres.");
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const centro = await tx.findCentro(userId, id);
        if (!centro) toTrpc("Centro de custo não encontrado.", "NOT_FOUND");
        fecharFazendasFinanceiro(acesso, [centro.fazendaId]);
        await tx.updateCentro(userId, id, { nome });
        return { success: true };
      });
    },

    async reativarCentroCusto(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const centro = await tx.findCentro(userId, id);
        if (!centro) toTrpc("Centro de custo não encontrado.", "NOT_FOUND");
        fecharFazendasFinanceiro(acesso, [centro.fazendaId]);
        await tx.updateCentro(userId, id, { ativo: true });
        return { success: true };
      });
    },

    async conferirExclusaoCentroCusto(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const centro = await tx.findCentro(userId, id);
        if (!centro) toTrpc("Centro de custo não encontrado.", "NOT_FOUND");
        fecharFazendasFinanceiro(acesso, [centro.fazendaId]);
        const uso = await tx.contarUsoCentro(userId, centro.id);
        if (uso == null) falharSubcategoria("Não foi possível conferir os vínculos deste centro de custo. Nada foi apagado.", "PRECONDITION_FAILED");
        return { nome: centro.nome, canDelete: uso === 0 };
      });
    },

    async excluirCentroCusto(userId: number, id: number, sessao?: SessaoFinanceiro) {
      return store.transaction(async tx => {
        const acesso = await abrirSessaoFinanceiro(tx, userId, sessao);
        const centro = await tx.findCentro(userId, id);
        if (!centro) toTrpc("Centro de custo não encontrado.", "NOT_FOUND");
        fecharFazendasFinanceiro(acesso, [centro.fazendaId]);
        const uso = await tx.contarUsoCentro(userId, centro.id);
        if (uso == null) falharSubcategoria("Não foi possível conferir os vínculos deste centro de custo. Nada foi apagado.", "PRECONDITION_FAILED");
        if (uso > 0) falharSubcategoria(`Não é possível excluir o centro de custo "${centro.nome}".`, "PRECONDITION_FAILED");
        await tx.deleteCentro(userId, centro.id);
        const ainda = await tx.findCentro(userId, centro.id);
        if (ainda) falharSubcategoria("Não foi possível conferir os vínculos deste centro de custo. Nada foi apagado.", "PRECONDITION_FAILED");
        return { success: true };
      });
    },

    async validarIntegridadeLiquidacao(userId: number, liquidacaoId: number) {
      return store.transaction(async tx => {
        const liq = await tx.findLiquidacao(userId, liquidacaoId);
        if (!liq) toTrpc(MSG_FIN_LIQUIDACAO_NAO_ENCONTRADA, "NOT_FOUND");
        const alocs = await tx.listAlocacoesLiquidacao(userId, liquidacaoId);
        const soma = alocs.reduce<number>((acc, a) => acc + toCentavos(caixaDaAlocacao(a)), 0);
        if (soma !== toCentavos(liq.valorMovimentado)) {
          return { ok: false as const, message: MSG_FIN_FORMULA_CAIXA };
        }
        const mov = await tx.findMovimentoPorLiquidacao(userId, liquidacaoId);
        if (!mov) return { ok: false as const, message: "Liquidação sem movimento de conta." };
        if (
          mov.contaId !== liq.contaId
          || mov.direcao !== direcaoDaLiquidacao(liq.tipo)
          || toCentavos(mov.valor) !== toCentavos(liq.valorMovimentado)
        ) {
          return { ok: false as const, message: MSG_FIN_MOVIMENTO_LIQUIDACAO };
        }
        return { ok: true as const };
      });
    },

    async cancelarTitulo(userId: number, tituloId: number, motivo: string) {
      return transacaoFinanceiroComRetry(store, async tx => cancelarTituloNoTx(tx, userId, tituloId, motivo));
    },
  };
}

export type FinanceiroNucleoService = ReturnType<typeof createFinanceiroNucleoService>;

function mapConta(row: typeof financeiroContas.$inferSelect): FinContaRow {
  return {
    id: row.id,
    userId: row.userId,
    nome: row.nome,
    tipo: row.tipo,
    banco: row.banco,
    agencia: row.agencia,
    numeroConta: row.numeroConta,
    fazendaId: row.fazendaId ?? null,
    saldoAbertura: String(row.saldoAbertura ?? "0"),
    dataSaldoAbertura: String(row.dataSaldoAbertura),
    ativa: Boolean(row.ativa),
    inativadaEm: row.inativadaEm ?? null,
    motivoInativacao: row.motivoInativacao,
  };
}

export type FinanceiroDrizzleTx = {
  select: typeof db.select;
  insert: typeof db.insert;
  update: typeof db.update;
  delete: typeof db.delete;
  execute: typeof db.execute;
};

export function createFinanceiroNucleoTxFromDrizzle(drizzleTx: FinanceiroDrizzleTx): FinanceiroNucleoTx {
  const tx: FinanceiroNucleoTx = {
        async findConta(userId, id) {
          const [row] = await drizzleTx.select().from(financeiroContas)
            .where(and(eq(financeiroContas.id, id), eq(financeiroContas.userId, userId))).limit(1);
          return row ? mapConta(row) : null;
        },
        async lockContas(userId, ids) {
          const unique = idsUnicosOrdenados(ids);
          if (!unique.length) return [];
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              nome,
              tipo,
              banco,
              agencia,
              numero_conta AS numeroConta,
              fazenda_id AS fazendaId,
              saldo_abertura AS saldoAbertura,
              DATE_FORMAT(data_saldo_abertura, '%Y-%m-%d') AS dataSaldoAbertura,
              ativa,
              inativada_em AS inativadaEm,
              motivo_inativacao AS motivoInativacao
            FROM financeiro_contas
            WHERE user_id = ${userId}
              AND id IN (${sql.join(unique.map(id => sql`${id}`), sql`, `)})
            ORDER BY id FOR UPDATE
          `);
          return mysqlExecuteRows(result).map(mapContaFromLock);
        },
        async lockTitulos(userId, ids) {
          const unique = idsUnicosOrdenados(ids);
          if (!unique.length) return [];
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              tipo,
              estado,
              condicao_status AS condicaoStatus,
              pessoa_id AS pessoaId,
              contraparte_nome_snapshot AS contraparteNomeSnapshot,
              fazenda_origem_id AS fazendaOrigemId,
              origem_tipo AS origemTipo,
              origem_id AS origemId,
              origem_item_chave AS origemItemChave,
              descricao,
              DATE_FORMAT(data_competencia, '%Y-%m-%d') AS dataCompetencia,
              valor_original AS valorOriginal,
              documento_referencia AS documentoReferencia,
              observacoes
            FROM financeiro_titulos
            WHERE user_id = ${userId}
              AND id IN (${sql.join(unique.map(id => sql`${id}`), sql`, `)})
            ORDER BY id FOR UPDATE
          `);
          return mysqlExecuteRows(result).map(row => ({
            id: Number(row.id),
            userId: Number(row.userId),
            tipo: String(row.tipo) as FinanceiroTituloTipo,
            estado: String(row.estado) as "ativo" | "cancelado",
            condicaoStatus: String(row.condicaoStatus) as FinanceiroCondicaoStatus,
            pessoaId: Number(row.pessoaId),
            contraparteNomeSnapshot: String(row.contraparteNomeSnapshot ?? ""),
            fazendaOrigemId: row.fazendaOrigemId == null ? null : Number(row.fazendaOrigemId),
            origemTipo: String(row.origemTipo),
            origemId: row.origemId == null ? null : Number(row.origemId),
            origemItemChave: row.origemItemChave == null ? null : String(row.origemItemChave),
            descricao: String(row.descricao ?? ""),
            dataCompetencia: mysqlDateStr(row.dataCompetencia),
            valorOriginal: String(row.valorOriginal),
            documentoReferencia: row.documentoReferencia == null ? null : String(row.documentoReferencia),
            observacoes: row.observacoes == null ? null : String(row.observacoes),
          }));
        },
        async lockParcelas(userId, ids) {
          const unique = idsUnicosOrdenados(ids);
          if (!unique.length) return [];
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              titulo_id AS tituloId,
              numero,
              DATE_FORMAT(vencimento, '%Y-%m-%d') AS vencimento,
              valor_original AS valorOriginal
            FROM financeiro_parcelas
            WHERE user_id = ${userId}
              AND id IN (${sql.join(unique.map(id => sql`${id}`), sql`, `)})
            ORDER BY id FOR UPDATE
          `);
          await drizzleTx.execute(sql`
            SELECT id FROM financeiro_liquidacao_alocacoes
            WHERE user_id = ${userId}
              AND parcela_id IN (${sql.join(unique.map(id => sql`${id}`), sql`, `)})
            ORDER BY id FOR UPDATE
          `);
          return mysqlExecuteRows(result).map(mapParcelaFromLock);
        },
        async lockLiquidacao(userId, id) {
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              tipo,
              conta_id AS contaId,
              DATE_FORMAT(data_liquidacao, '%Y-%m-%d') AS dataLiquidacao,
              valor_movimentado AS valorMovimentado,
              forma_pagamento AS formaPagamento,
              referencia,
              observacoes,
              liquidacao_original_id AS liquidacaoOriginalId,
              idempotency_key AS idempotencyKey
            FROM financeiro_liquidacoes
            WHERE id = ${id} AND user_id = ${userId}
            FOR UPDATE
          `);
          const row = mysqlExecuteRows(result)[0];
          return row ? mapLiqFromLock(row) : null;
        },
        async lockMovimentoPorLiquidacao(userId, liquidacaoId) {
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              conta_id AS contaId,
              DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento,
              direcao,
              natureza,
              valor,
              liquidacao_id AS liquidacaoId,
              transferencia_id AS transferenciaId,
              contraparte_pessoa_id AS contrapartePessoaId,
              descricao,
              referencia,
              movimento_original_id AS movimentoOriginalId
            FROM financeiro_movimentos
            WHERE liquidacao_id = ${liquidacaoId} AND user_id = ${userId}
            FOR UPDATE
          `);
          const row = mysqlExecuteRows(result)[0];
          return row ? mapMovFromLock(row) : null;
        },
        async lockTransferencia(userId, id) {
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              conta_origem_id AS contaOrigemId,
              conta_destino_id AS contaDestinoId,
              DATE_FORMAT(data_transferencia, '%Y-%m-%d') AS dataTransferencia,
              valor,
              descricao,
              referencia,
              observacoes,
              estado,
              transferencia_original_id AS transferenciaOriginalId,
              idempotency_key AS idempotencyKey
            FROM financeiro_transferencias
            WHERE id = ${id} AND user_id = ${userId}
            FOR UPDATE
          `);
          const row = mysqlExecuteRows(result)[0];
          return row ? mapTransfFromLock(row) : null;
        },
        async insertConta(row) {
          const result = await drizzleTx.insert(financeiroContas).values({
            userId: row.userId,
            nome: row.nome,
            tipo: row.tipo,
            banco: row.banco,
            agencia: row.agencia,
            numeroConta: row.numeroConta,
            fazendaId: row.fazendaId,
            saldoAbertura: row.saldoAbertura,
            dataSaldoAbertura: row.dataSaldoAbertura,
            ativa: row.ativa,
          });
          return insertIdOf(result);
        },
        async updateContaInativa(userId, id, motivo, em) {
          await drizzleTx.update(financeiroContas)
            .set({ ativa: false, motivoInativacao: motivo, inativadaEm: em })
            .where(and(eq(financeiroContas.id, id), eq(financeiroContas.userId, userId)));
        },
        async updateContaCadastro(userId, id, patch) {
          await drizzleTx.update(financeiroContas)
            .set({
              nome: patch.nome,
              tipo: patch.tipo,
              banco: patch.banco,
              agencia: patch.agencia,
              numeroConta: patch.numeroConta,
              fazendaId: patch.fazendaId,
              ...(patch.saldoAbertura != null ? { saldoAbertura: patch.saldoAbertura } : {}),
              ...(patch.dataSaldoAbertura != null ? { dataSaldoAbertura: patch.dataSaldoAbertura } : {}),
            })
            .where(and(eq(financeiroContas.id, id), eq(financeiroContas.userId, userId)));
        },
        async updateContaReativar(userId, id) {
          await drizzleTx.update(financeiroContas)
            .set({ ativa: true, motivoInativacao: null, inativadaEm: null })
            .where(and(eq(financeiroContas.id, id), eq(financeiroContas.userId, userId)));
        },
        async listContas(userId) {
          const rows = await drizzleTx.select().from(financeiroContas)
            .where(eq(financeiroContas.userId, userId))
            .orderBy(desc(financeiroContas.createdAt));
          return rows.map(mapConta);
        },
        async listContasPorIds(userId, ids) {
          if (!ids.length) return [];
          const unique = idsUnicosOrdenados(ids);
          const rows = await drizzleTx.select().from(financeiroContas)
            .where(and(eq(financeiroContas.userId, userId), inArray(financeiroContas.id, unique)));
          return rows.map(mapConta);
        },
        async countMovimentosConta(userId, contaId) {
          const [row] = await drizzleTx.select({ n: sql<number>`COUNT(*)` }).from(financeiroMovimentos)
            .where(and(eq(financeiroMovimentos.userId, userId), eq(financeiroMovimentos.contaId, contaId)));
          return Number(row?.n ?? 0);
        },
        async listMovimentosConta(userId, contaId, forUpdate = false) {
          if (!forUpdate) {
            const rows = await drizzleTx.select().from(financeiroMovimentos)
              .where(and(eq(financeiroMovimentos.userId, userId), eq(financeiroMovimentos.contaId, contaId)));
            return rows.map(mapMov);
          }
          const result = await drizzleTx.execute(sql`
            SELECT
              id,
              user_id AS userId,
              conta_id AS contaId,
              DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento,
              direcao,
              natureza,
              valor,
              liquidacao_id AS liquidacaoId,
              transferencia_id AS transferenciaId,
              contraparte_pessoa_id AS contrapartePessoaId,
              descricao,
              referencia,
              movimento_original_id AS movimentoOriginalId
            FROM financeiro_movimentos
            WHERE user_id = ${userId}
              AND conta_id = ${contaId}
            ORDER BY id
            FOR UPDATE
          `);
          return mysqlExecuteRows(result).map(mapMovFromLock);
        },
        async findPessoa(userId, id) {
          const [row] = await drizzleTx.select({
            id: pessoas.id,
            nome: pessoas.nome,
            ativo: pessoas.ativo,
            tipo: pessoas.tipo,
          })
            .from(pessoas).where(and(eq(pessoas.id, id), eq(pessoas.userId, userId))).limit(1);
          return row ? { id: row.id, nome: row.nome, ativo: Boolean(row.ativo), tipo: row.tipo } : null;
        },
        async listTitulosPorOrigem(userId, origemTipo, origemId) {
          const rows = await drizzleTx.select().from(financeiroTitulos).where(and(
            eq(financeiroTitulos.userId, userId),
            eq(financeiroTitulos.origemTipo, origemTipo),
            eq(financeiroTitulos.origemId, origemId),
          ));
          return rows.map(mapTitulo);
        },
        async findFazenda(userId, id) {
          const [row] = await drizzleTx.select({ id: fazendas.id }).from(fazendas)
            .where(and(eq(fazendas.id, id), eq(fazendas.userId, userId))).limit(1);
          return row ?? null;
        },
        async findTitulo(userId, id) {
          const [row] = await drizzleTx.select().from(financeiroTitulos)
            .where(and(eq(financeiroTitulos.id, id), eq(financeiroTitulos.userId, userId))).limit(1);
          return row ? mapTitulo(row) : null;
        },
        async findTituloPorOrigem(userId, origemTipo, origemId, origemItemChave) {
          const [row] = await drizzleTx.select().from(financeiroTitulos).where(and(
            eq(financeiroTitulos.userId, userId),
            eq(financeiroTitulos.origemTipo, origemTipo),
            eq(financeiroTitulos.origemId, origemId),
            eq(financeiroTitulos.origemItemChave, origemItemChave),
          )).limit(1);
          return row ? mapTitulo(row) : null;
        },
        async insertTitulo(row) {
          const origemNova = row.origemTipo === "manual"
            || row.origemTipo === "compra_insumos"
            || row.origemTipo === "compra_animais"
            || row.origemTipo === "manutencao";
          if (origemNova) await exigirFazendaAtiva(drizzleTx, row.fazendaOrigemId);
          const result = await drizzleTx.insert(financeiroTitulos).values({
            userId: row.userId,
            tipo: row.tipo,
            estado: row.estado,
            condicaoStatus: row.condicaoStatus,
            pessoaId: row.pessoaId,
            contraparteNomeSnapshot: row.contraparteNomeSnapshot,
            fazendaOrigemId: row.fazendaOrigemId,
            origemTipo: row.origemTipo,
            origemId: row.origemId,
            origemItemChave: row.origemItemChave,
            descricao: row.descricao,
            dataCompetencia: row.dataCompetencia,
            valorOriginal: row.valorOriginal,
            documentoReferencia: row.documentoReferencia,
            observacoes: row.observacoes,
          });
          return insertIdOf(result);
        },
        async updateTituloCondicao(userId, id, condicao) {
          await drizzleTx.update(financeiroTitulos).set({ condicaoStatus: condicao })
            .where(and(eq(financeiroTitulos.id, id), eq(financeiroTitulos.userId, userId)));
        },
        async updateTituloReceita(userId, id, patch) {
          await drizzleTx.update(financeiroTitulos).set({
            descricao: patch.descricao,
            observacoes: patch.observacoes,
            valorOriginal: patch.valorOriginal,
            ...(patch.pessoaId != null && patch.contraparteNomeSnapshot != null
              ? { pessoaId: patch.pessoaId, contraparteNomeSnapshot: patch.contraparteNomeSnapshot }
              : {}),
            ...(patch.dataCompetencia ? { dataCompetencia: patch.dataCompetencia } : {}),
            ...(patch.fazendaOrigemId != null ? { fazendaOrigemId: patch.fazendaOrigemId } : {}),
          }).where(and(eq(financeiroTitulos.id, id), eq(financeiroTitulos.userId, userId)));
        },
        async cancelarTitulo(userId, id, motivo, em) {
          await drizzleTx.update(financeiroTitulos)
            .set({ estado: "cancelado", motivoCancelamento: motivo, canceladoEm: em })
            .where(and(eq(financeiroTitulos.id, id), eq(financeiroTitulos.userId, userId)));
        },
        async listTitulos(userId) {
          const rows = await drizzleTx.select().from(financeiroTitulos)
            .where(eq(financeiroTitulos.userId, userId))
            .orderBy(desc(financeiroTitulos.createdAt));
          return rows.map(mapTitulo);
        },
        async listParcelasTitulo(userId, tituloId) {
          const rows = await drizzleTx.select().from(financeiroParcelas)
            .where(and(eq(financeiroParcelas.userId, userId), eq(financeiroParcelas.tituloId, tituloId)));
          return rows.map(mapParcela);
        },
        async listParcelasPorIds(userId, ids) {
          if (!ids.length) return [];
          const rows = await drizzleTx.select().from(financeiroParcelas)
            .where(and(eq(financeiroParcelas.userId, userId), inArray(financeiroParcelas.id, ids)));
          return rows.map(mapParcela);
        },
        async updateParcelaReceita(userId, id, patch) {
          await drizzleTx.update(financeiroParcelas).set({
            vencimento: patch.vencimento,
            valorOriginal: patch.valorOriginal,
          }).where(and(eq(financeiroParcelas.id, id), eq(financeiroParcelas.userId, userId)));
        },
        async insertParcela(row) {
          const result = await drizzleTx.insert(financeiroParcelas).values({
            userId: row.userId,
            tituloId: row.tituloId,
            numero: row.numero,
            vencimento: row.vencimento,
            valorOriginal: row.valorOriginal,
          });
          return insertIdOf(result);
        },
        async deleteParcelasTitulo(userId, tituloId) {
          await drizzleTx.delete(financeiroParcelas)
            .where(and(eq(financeiroParcelas.userId, userId), eq(financeiroParcelas.tituloId, tituloId)));
        },
        async deleteParcela(userId, id) {
          await drizzleTx.delete(financeiroParcelas)
            .where(and(eq(financeiroParcelas.id, id), eq(financeiroParcelas.userId, userId)));
        },
        async deleteTitulo(userId, id) {
          await drizzleTx.delete(financeiroTitulos)
            .where(and(eq(financeiroTitulos.id, id), eq(financeiroTitulos.userId, userId)));
        },
        async deleteAlocacoesDasParcelas(userId, parcelaIds) {
          if (!parcelaIds.length) return;
          await drizzleTx.delete(financeiroLiquidacaoAlocacoes)
            .where(and(
              eq(financeiroLiquidacaoAlocacoes.userId, userId),
              inArray(financeiroLiquidacaoAlocacoes.parcelaId, parcelaIds),
            ));
        },
        async deleteMovimentosDasLiquidacoes(userId, liquidacaoIds) {
          if (!liquidacaoIds.length) return;
          const daLiquidacao = await drizzleTx.select({ id: financeiroMovimentos.id }).from(financeiroMovimentos)
            .where(and(eq(financeiroMovimentos.userId, userId), inArray(financeiroMovimentos.liquidacaoId, liquidacaoIds)));
          const ids = daLiquidacao.map(item => item.id);
          if (!ids.length) return;
          const filhos = await drizzleTx.select({ id: financeiroMovimentos.id }).from(financeiroMovimentos)
            .where(and(eq(financeiroMovimentos.userId, userId), inArray(financeiroMovimentos.movimentoOriginalId, ids)));
          const filhoIds = filhos.map(item => item.id);
          const todos = [...new Set([...filhoIds, ...ids])];
          await drizzleTx.update(financeiroExtratoBanco)
            .set({ movimentoId: null })
            .where(and(eq(financeiroExtratoBanco.userId, userId), inArray(financeiroExtratoBanco.movimentoId, todos)));
          if (filhoIds.length) {
            await drizzleTx.delete(financeiroMovimentos)
              .where(and(eq(financeiroMovimentos.userId, userId), inArray(financeiroMovimentos.id, filhoIds)));
          }
          await drizzleTx.delete(financeiroMovimentos)
            .where(and(eq(financeiroMovimentos.userId, userId), inArray(financeiroMovimentos.liquidacaoId, liquidacaoIds)));
        },
        async deleteLiquidacoes(userId, ids) {
          if (!ids.length) return;
          const rows = await drizzleTx.select({
            id: financeiroLiquidacoes.id,
            liquidacaoOriginalId: financeiroLiquidacoes.liquidacaoOriginalId,
          }).from(financeiroLiquidacoes)
            .where(and(eq(financeiroLiquidacoes.userId, userId), inArray(financeiroLiquidacoes.id, ids)));
          const estornos = rows.filter(item => item.liquidacaoOriginalId != null).map(item => item.id);
          const originais = rows.filter(item => item.liquidacaoOriginalId == null).map(item => item.id);
          if (estornos.length) {
            await drizzleTx.delete(financeiroLiquidacoes)
              .where(and(eq(financeiroLiquidacoes.userId, userId), inArray(financeiroLiquidacoes.id, estornos)));
          }
          if (originais.length) {
            await drizzleTx.delete(financeiroLiquidacoes)
              .where(and(eq(financeiroLiquidacoes.userId, userId), inArray(financeiroLiquidacoes.id, originais)));
          }
        },
        async findLiquidacao(userId, id) {
          const [row] = await drizzleTx.select().from(financeiroLiquidacoes)
            .where(and(eq(financeiroLiquidacoes.id, id), eq(financeiroLiquidacoes.userId, userId))).limit(1);
          return row ? mapLiq(row) : null;
        },
        async listLiquidacoesPorIds(userId, ids) {
          if (!ids.length) return [];
          const unique = idsUnicosOrdenados(ids);
          const rows = await drizzleTx.select().from(financeiroLiquidacoes)
            .where(and(eq(financeiroLiquidacoes.userId, userId), inArray(financeiroLiquidacoes.id, unique)));
          return rows.map(mapLiq);
        },
        async findLiquidacaoPorIdem(userId, key) {
          const [row] = await drizzleTx.select().from(financeiroLiquidacoes)
            .where(and(eq(financeiroLiquidacoes.userId, userId), eq(financeiroLiquidacoes.idempotencyKey, key))).limit(1);
          return row ? mapLiq(row) : null;
        },
        async findEstornoDe(userId, originalId, forUpdate) {
          if (forUpdate) {
            const result = await drizzleTx.execute(sql`
              SELECT
                id,
                user_id AS userId,
                tipo,
                conta_id AS contaId,
                DATE_FORMAT(data_liquidacao, '%Y-%m-%d') AS dataLiquidacao,
                valor_movimentado AS valorMovimentado,
                forma_pagamento AS formaPagamento,
                referencia,
                observacoes,
                liquidacao_original_id AS liquidacaoOriginalId,
                idempotency_key AS idempotencyKey
              FROM financeiro_liquidacoes
              WHERE user_id = ${userId} AND liquidacao_original_id = ${originalId}
              ORDER BY id FOR UPDATE
            `);
            const row = mysqlExecuteRows(result)[0];
            return row ? mapLiqFromLock(row) : null;
          }
          const [row] = await drizzleTx.select().from(financeiroLiquidacoes)
            .where(and(eq(financeiroLiquidacoes.userId, userId), eq(financeiroLiquidacoes.liquidacaoOriginalId, originalId))).limit(1);
          return row ? mapLiq(row) : null;
        },
        async insertLiquidacao(row) {
          const result = await drizzleTx.insert(financeiroLiquidacoes).values({
            userId: row.userId,
            tipo: row.tipo,
            contaId: row.contaId,
            dataLiquidacao: row.dataLiquidacao,
            valorMovimentado: row.valorMovimentado,
            formaPagamento: row.formaPagamento,
            referencia: row.referencia,
            observacoes: row.observacoes,
            liquidacaoOriginalId: row.liquidacaoOriginalId,
            idempotencyKey: row.idempotencyKey,
          });
          return insertIdOf(result);
        },
        async insertAlocacao(row) {
          const result = await drizzleTx.insert(financeiroLiquidacaoAlocacoes).values({
            userId: row.userId,
            liquidacaoId: row.liquidacaoId,
            parcelaId: row.parcelaId,
            principalLiquidado: row.principalLiquidado,
            desconto: row.desconto,
            juros: row.juros,
            multa: row.multa,
          });
          return insertIdOf(result);
        },
        async listAlocacoesPorParcelas(userId, parcelaIds, forUpdate) {
          if (!parcelaIds.length) return [];
          const unique = idsUnicosOrdenados(parcelaIds);
          if (forUpdate) {
            const result = await drizzleTx.execute(sql`
              SELECT a.id, a.user_id, a.liquidacao_id, a.parcela_id, a.principal_liquidado, a.desconto, a.juros, a.multa, l.tipo
              FROM financeiro_liquidacao_alocacoes a
              INNER JOIN financeiro_liquidacoes l ON l.id = a.liquidacao_id
              WHERE a.user_id = ${userId}
                AND a.parcela_id IN (${sql.join(unique.map(id => sql`${id}`), sql`, `)})
              ORDER BY a.id FOR UPDATE
            `);
            const linhas = mysqlExecuteRows(result);
            return linhas.map(r => ({
              id: Number(r.id),
              userId: Number(r.user_id),
              liquidacaoId: Number(r.liquidacao_id),
              parcelaId: Number(r.parcela_id),
              principalLiquidado: String(r.principal_liquidado),
              desconto: String(r.desconto ?? "0"),
              juros: String(r.juros ?? "0"),
              multa: String(r.multa ?? "0"),
              tipoLiquidacao: String(r.tipo) as FinanceiroLiquidacaoTipo,
            }));
          }
          const rows = await drizzleTx
            .select({
              aloc: financeiroLiquidacaoAlocacoes,
              tipo: financeiroLiquidacoes.tipo,
            })
            .from(financeiroLiquidacaoAlocacoes)
            .innerJoin(financeiroLiquidacoes, eq(financeiroLiquidacoes.id, financeiroLiquidacaoAlocacoes.liquidacaoId))
            .where(and(
              eq(financeiroLiquidacaoAlocacoes.userId, userId),
              inArray(financeiroLiquidacaoAlocacoes.parcelaId, unique),
            ));
          return rows.map(r => ({ ...mapAloc(r.aloc), tipoLiquidacao: r.tipo as FinanceiroLiquidacaoTipo }));
        },
        async listAlocacoesLiquidacao(userId, liquidacaoId) {
          const rows = await drizzleTx.select().from(financeiroLiquidacaoAlocacoes)
            .where(and(eq(financeiroLiquidacaoAlocacoes.userId, userId), eq(financeiroLiquidacaoAlocacoes.liquidacaoId, liquidacaoId)));
          return rows.map(mapAloc);
        },
        async insertMovimento(row) {
          const result = await drizzleTx.insert(financeiroMovimentos).values({
            userId: row.userId,
            contaId: row.contaId,
            dataMovimento: row.dataMovimento,
            direcao: row.direcao,
            natureza: row.natureza,
            valor: row.valor,
            liquidacaoId: row.liquidacaoId,
            transferenciaId: row.transferenciaId,
            contrapartePessoaId: row.contrapartePessoaId,
            descricao: row.descricao,
            referencia: row.referencia,
            movimentoOriginalId: row.movimentoOriginalId,
          });
          return insertIdOf(result);
        },
        async findMovimentoPorLiquidacao(userId, liquidacaoId) {
          const [row] = await drizzleTx.select().from(financeiroMovimentos)
            .where(and(eq(financeiroMovimentos.userId, userId), eq(financeiroMovimentos.liquidacaoId, liquidacaoId))).limit(1);
          return row ? mapMov(row) : null;
        },
        async listMovimentosPorTransferencia(userId, transferenciaId) {
          const rows = await drizzleTx.select().from(financeiroMovimentos)
            .where(and(eq(financeiroMovimentos.userId, userId), eq(financeiroMovimentos.transferenciaId, transferenciaId)));
          return rows.map(mapMov);
        },
        async listMovimentosFiltro(userId, contaId, de, ate) {
          const conds = [
            eq(financeiroMovimentos.userId, userId),
            eq(financeiroMovimentos.contaId, contaId),
          ];
          if (de) conds.push(gte(financeiroMovimentos.dataMovimento, de));
          if (ate) conds.push(lte(financeiroMovimentos.dataMovimento, ate));
          const rows = await drizzleTx.select().from(financeiroMovimentos)
            .where(and(...conds))
            .orderBy(financeiroMovimentos.dataMovimento, financeiroMovimentos.id);
          return rows.map(mapMov);
        },
        async findTransferencia(userId, id) {
          const [row] = await drizzleTx.select().from(financeiroTransferencias)
            .where(and(eq(financeiroTransferencias.id, id), eq(financeiroTransferencias.userId, userId))).limit(1);
          return row ? mapTransf(row) : null;
        },
        async findTransferenciaPorIdem(userId, key) {
          const [row] = await drizzleTx.select().from(financeiroTransferencias)
            .where(and(eq(financeiroTransferencias.userId, userId), eq(financeiroTransferencias.idempotencyKey, key))).limit(1);
          return row ? mapTransf(row) : null;
        },
        async findEstornoTransferencia(userId, originalId) {
          const [row] = await drizzleTx.select().from(financeiroTransferencias)
            .where(and(eq(financeiroTransferencias.userId, userId), eq(financeiroTransferencias.transferenciaOriginalId, originalId))).limit(1);
          return row ? mapTransf(row) : null;
        },
        async insertTransferencia(row) {
          const result = await drizzleTx.insert(financeiroTransferencias).values({
            userId: row.userId,
            contaOrigemId: row.contaOrigemId,
            contaDestinoId: row.contaDestinoId,
            dataTransferencia: row.dataTransferencia,
            valor: row.valor,
            descricao: row.descricao,
            referencia: row.referencia,
            observacoes: row.observacoes,
            estado: row.estado,
            transferenciaOriginalId: row.transferenciaOriginalId,
            idempotencyKey: row.idempotencyKey,
          });
          return insertIdOf(result);
        },
        async marcarTransferenciaEstornada(userId, id) {
          await drizzleTx.update(financeiroTransferencias).set({ estado: "estornada" })
            .where(and(eq(financeiroTransferencias.id, id), eq(financeiroTransferencias.userId, userId)));
        },
        async listApropriacoes(userId, tituloId) {
          const rows = await drizzleTx.select().from(financeiroApropriacoes)
            .where(and(eq(financeiroApropriacoes.userId, userId), eq(financeiroApropriacoes.tituloId, tituloId)));
          return rows.map(mapApr);
        },
        async deleteApropriacoes(userId, tituloId) {
          await drizzleTx.delete(financeiroApropriacoes)
            .where(and(eq(financeiroApropriacoes.userId, userId), eq(financeiroApropriacoes.tituloId, tituloId)));
        },
        async insertApropriacao(row) {
          const result = await drizzleTx.insert(financeiroApropriacoes).values({
            userId: row.userId,
            tituloId: row.tituloId,
            fazendaId: row.fazendaId,
            categoriaId: row.categoriaId,
            centroCustoId: row.centroCustoId,
            valor: row.valor,
            origemDetalheTipo: row.origemDetalheTipo,
            origemDetalheId: row.origemDetalheId,
            observacoes: row.observacoes,
          });
          return insertIdOf(result);
        },
        async findCategoria(userId, id) {
          const [row] = await drizzleTx.select().from(financeiroCategorias)
            .where(and(eq(financeiroCategorias.id, id), eq(financeiroCategorias.userId, userId))).limit(1);
          return row ? mapCat(row) : null;
        },
        async findCategoriaPorChave(userId, chave) {
          const [row] = await drizzleTx.select().from(financeiroCategorias)
            .where(and(eq(financeiroCategorias.userId, userId), eq(financeiroCategorias.chaveSistema, chave))).limit(1);
          return row ? mapCat(row) : null;
        },
        async insertCategoria(row) {
          const result = await drizzleTx.insert(financeiroCategorias).values({
            userId: row.userId,
            nome: row.nome,
            tipo: row.tipo,
            categoriaPaiId: row.categoriaPaiId,
            chaveSistema: row.chaveSistema,
            ativa: row.ativa,
          });
          return insertIdOf(result);
        },
        async updateCategoria(userId, id, patch) {
          await drizzleTx.update(financeiroCategorias).set(patch)
            .where(and(eq(financeiroCategorias.id, id), eq(financeiroCategorias.userId, userId)));
        },
        async contarUsoCategoria(userId, categoriaId) {
          try {
            const [apropriacao] = await drizzleTx.select({ total: count() }).from(financeiroApropriacoes)
              .where(and(eq(financeiroApropriacoes.userId, userId), eq(financeiroApropriacoes.categoriaId, categoriaId)));
            const [movimento] = await drizzleTx.select({ total: count() }).from(movimentacoes)
              .where(eq(movimentacoes.categoriaId, categoriaId));
            return Number(apropriacao?.total ?? 0) + Number(movimento?.total ?? 0);
          } catch (error) {
            if (tabelaAusente(error)) return null;
            throw error;
          }
        },
        async deleteCategoria(userId, id) {
          await drizzleTx.delete(financeiroCategorias)
            .where(and(eq(financeiroCategorias.id, id), eq(financeiroCategorias.userId, userId)));
        },
        async listCategorias(userId) {
          const rows = await drizzleTx.select().from(financeiroCategorias)
            .where(eq(financeiroCategorias.userId, userId));
          return rows.map(mapCat);
        },
        async findCentro(userId, id) {
          const [row] = await drizzleTx.select().from(financeiroCentrosCusto)
            .where(and(eq(financeiroCentrosCusto.id, id), eq(financeiroCentrosCusto.userId, userId))).limit(1);
          return row ? mapCentro(row) : null;
        },
        async insertCentro(row) {
          const result = await drizzleTx.insert(financeiroCentrosCusto).values({
            userId: row.userId,
            nome: row.nome,
            fazendaId: row.fazendaId,
            ativo: row.ativo,
          });
          return insertIdOf(result);
        },
        async updateCentro(userId, id, patch) {
          await drizzleTx.update(financeiroCentrosCusto).set(patch)
            .where(and(eq(financeiroCentrosCusto.id, id), eq(financeiroCentrosCusto.userId, userId)));
        },
        async contarUsoCentro(userId, centroId) {
          try {
            const [apropriacao] = await drizzleTx.select({ total: count() }).from(financeiroApropriacoes)
              .where(and(eq(financeiroApropriacoes.userId, userId), eq(financeiroApropriacoes.centroCustoId, centroId)));
            return Number(apropriacao?.total ?? 0);
          } catch (error) {
            if (tabelaAusente(error)) return null;
            throw error;
          }
        },
        async deleteCentro(userId, id) {
          await drizzleTx.delete(financeiroCentrosCusto)
            .where(and(eq(financeiroCentrosCusto.id, id), eq(financeiroCentrosCusto.userId, userId)));
        },
        async listCentros(userId) {
          const rows = await drizzleTx.select().from(financeiroCentrosCusto)
            .where(eq(financeiroCentrosCusto.userId, userId));
          return rows.map(mapCentro);
        },
        async revalidarSessao(sessao) {
          const consulta = {
            async usuario(id: number): Promise<LinhaUsuarioCadastro | null> {
              const [linha] = await drizzleTx
                .select({
                  id: users.id,
                  openId: users.openId,
                  name: users.name,
                  email: users.email,
                  role: users.role,
                  papel: users.papel,
                  titularUserId: users.titularUserId,
                  situacao: users.situacao,
                  sessionVersion: users.sessionVersion,
                })
                .from(users)
                .where(eq(users.id, id))
                .for("update")
                .limit(1);
              if (!linha) return null;
              return {
                id: linha.id,
                openId: linha.openId,
                name: linha.name,
                email: linha.email,
                role: linha.role === "admin" ? "admin" : "user",
                papel: linha.papel as PapelConta,
                titularUserId: linha.titularUserId,
                situacao: linha.situacao as SituacaoUsuario,
                sessionVersion: linha.sessionVersion,
              };
            },
            async permissoes(userId: number, titularUserId: number) {
              const linhas = await drizzleTx
                .select({ permissao: usuarioPermissoes.permissao })
                .from(usuarioPermissoes)
                .where(and(eq(usuarioPermissoes.userId, userId), eq(usuarioPermissoes.titularUserId, titularUserId)))
                .for("update");
              return linhas.map((linha) => linha.permissao);
            },
            async vinculos(userId: number, titularUserId: number) {
              const linhas = await drizzleTx
                .select({ userId: usuarioFazendas.userId, fazendaId: usuarioFazendas.fazendaId })
                .from(usuarioFazendas)
                .innerJoin(users, eq(users.id, usuarioFazendas.userId))
                .where(and(eq(usuarioFazendas.userId, userId), eq(users.titularUserId, titularUserId)))
                .for("update");
              return linhas.map((linha) => ({ userId: linha.userId, fazendaId: linha.fazendaId }));
            },
            async fazendasDoTitular(titularUserId: number) {
              const linhas = await drizzleTx
                .select({ id: fazendas.id, userId: fazendas.userId })
                .from(fazendas)
                .where(eq(fazendas.userId, titularUserId));
              return [...linhas].sort((a, b) => a.id - b.id);
            },
            async fazenda(id: number) {
              const [linha] = await drizzleTx
                .select({ id: fazendas.id, userId: fazendas.userId })
                .from(fazendas)
                .where(eq(fazendas.id, id))
                .for("update")
                .limit(1);
              return linha ?? null;
            },
          };
          return acessoDaSessaoFinanceiro(consulta, sessao);
        },
  };
  return tx;
}

export function createFinanceiroNucleoMysqlStore(drizzleDb: { transaction: typeof db.transaction }): FinanceiroNucleoStore {
  return {
    transaction(fn) {
      // READ COMMITTED: após o lock da conta, o saldo lê movimentos recém-commitados.
      // Sem isso, o REPEATABLE READ do InnoDB reutiliza o snapshot anterior ao lock.
      return drizzleDb.transaction(
        async drizzleTx => fn(createFinanceiroNucleoTxFromDrizzle(drizzleTx)),
        { isolationLevel: "read committed" },
      );
    },
  };
}

export const financeiroNucleoMysqlStore = createFinanceiroNucleoMysqlStore(db);

function mapTitulo(row: typeof financeiroTitulos.$inferSelect): FinTituloRow {
  return {
    id: row.id,
    userId: row.userId,
    tipo: row.tipo as FinanceiroTituloTipo,
    estado: row.estado as "ativo" | "cancelado",
    condicaoStatus: row.condicaoStatus as FinanceiroCondicaoStatus,
    pessoaId: row.pessoaId,
    contraparteNomeSnapshot: row.contraparteNomeSnapshot,
    fazendaOrigemId: row.fazendaOrigemId,
    origemTipo: row.origemTipo,
    origemId: row.origemId,
    origemItemChave: row.origemItemChave,
    descricao: row.descricao,
    dataCompetencia: String(row.dataCompetencia),
    valorOriginal: String(row.valorOriginal),
    documentoReferencia: row.documentoReferencia,
    observacoes: row.observacoes,
  };
}

function mapParcela(row: typeof financeiroParcelas.$inferSelect): FinParcelaRow {
  return {
    id: row.id,
    userId: row.userId,
    tituloId: row.tituloId,
    numero: row.numero,
    vencimento: String(row.vencimento),
    valorOriginal: String(row.valorOriginal),
  };
}

function mapLiq(row: typeof financeiroLiquidacoes.$inferSelect): FinLiquidacaoRow {
  return {
    id: row.id,
    userId: row.userId,
    tipo: row.tipo as FinanceiroLiquidacaoTipo,
    contaId: row.contaId,
    dataLiquidacao: String(row.dataLiquidacao),
    valorMovimentado: String(row.valorMovimentado),
    formaPagamento: row.formaPagamento,
    referencia: row.referencia,
    observacoes: row.observacoes,
    liquidacaoOriginalId: row.liquidacaoOriginalId,
    idempotencyKey: row.idempotencyKey,
  };
}

function mapAloc(row: typeof financeiroLiquidacaoAlocacoes.$inferSelect): FinAlocacaoRow {
  return {
    id: row.id,
    userId: row.userId,
    liquidacaoId: row.liquidacaoId,
    parcelaId: row.parcelaId,
    principalLiquidado: String(row.principalLiquidado),
    desconto: String(row.desconto),
    juros: String(row.juros),
    multa: String(row.multa),
  };
}

function mapMov(row: typeof financeiroMovimentos.$inferSelect): FinMovimentoRow {
  return {
    id: row.id,
    userId: row.userId,
    contaId: row.contaId,
    dataMovimento: String(row.dataMovimento),
    direcao: row.direcao as FinanceiroDirecao,
    natureza: row.natureza as FinanceiroNatureza,
    valor: String(row.valor),
    liquidacaoId: row.liquidacaoId,
    transferenciaId: row.transferenciaId,
    contrapartePessoaId: row.contrapartePessoaId,
    descricao: row.descricao,
    referencia: row.referencia,
    movimentoOriginalId: row.movimentoOriginalId,
  };
}

function mapTransf(row: typeof financeiroTransferencias.$inferSelect): FinTransferenciaRow {
  return {
    id: row.id,
    userId: row.userId,
    contaOrigemId: row.contaOrigemId,
    contaDestinoId: row.contaDestinoId,
    dataTransferencia: String(row.dataTransferencia),
    valor: String(row.valor),
    descricao: row.descricao,
    referencia: row.referencia,
    observacoes: row.observacoes,
    estado: row.estado as FinanceiroTransferenciaEstado,
    transferenciaOriginalId: row.transferenciaOriginalId,
    idempotencyKey: row.idempotencyKey,
  };
}

function mapApr(row: typeof financeiroApropriacoes.$inferSelect): FinApropriacaoRow {
  return {
    id: row.id,
    userId: row.userId,
    tituloId: row.tituloId,
    fazendaId: row.fazendaId,
    categoriaId: row.categoriaId,
    centroCustoId: row.centroCustoId,
    valor: String(row.valor),
    origemDetalheTipo: row.origemDetalheTipo,
    origemDetalheId: row.origemDetalheId,
    observacoes: row.observacoes,
  };
}

function mapCat(row: typeof financeiroCategorias.$inferSelect): FinCategoriaRow {
  return {
    id: row.id,
    userId: row.userId,
    nome: row.nome,
    tipo: row.tipo,
    categoriaPaiId: row.categoriaPaiId,
    chaveSistema: row.chaveSistema,
    ativa: Boolean(row.ativa),
  };
}

function mapCentro(row: typeof financeiroCentrosCusto.$inferSelect): FinCentroRow {
  return {
    id: row.id,
    userId: row.userId,
    nome: row.nome,
    fazendaId: row.fazendaId,
    ativo: Boolean(row.ativo),
  };
}

export const financeiroNucleoService = createFinanceiroNucleoService(financeiroNucleoMysqlStore);
