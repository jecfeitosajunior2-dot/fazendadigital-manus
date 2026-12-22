import {
  dinheiroIgual,
  dinheiroNaoNegativo,
  dinheiroPositivo,
  formatarDinheiroPersistido,
  fromCentavos,
  somarDinheiro,
  subtrairDinheiro,
  toCentavos,
} from "./financeiroMoeda";

/**
 * Decisões da Fase 1 (compatíveis com o projeto):
 * - userId é int, como em pessoas/fazendas.
 * - Colunas novas em snake_case, no estilo de pessoas/compras.
 * - natureza e origem_tipo são varchar validados no domínio (evoluem sem migration de enum).
 * - UNIQUE(user_id, origem_tipo, origem_id, origem_item_chave): no MySQL, NULL ≠ NULL,
 *   então vários títulos manuais (origem_id NULL) convivem; automáticos com os 3 campos
 *   preenchidos não duplicam.
 * - Router: financeiroV2, para não colidir com o financeiro legado.
 * - Sem saldo_atual persistido. Sem DELETE físico de fatos confirmados.
 */

export const FINANCEIRO_CONTA_TIPOS = ["conta_corrente", "poupanca", "caixa", "investimento"] as const;
export type FinanceiroContaTipo = (typeof FINANCEIRO_CONTA_TIPOS)[number];

export const FINANCEIRO_TITULO_TIPOS = ["pagar", "receber"] as const;
export type FinanceiroTituloTipo = (typeof FINANCEIRO_TITULO_TIPOS)[number];

export const FINANCEIRO_TITULO_ESTADOS = ["ativo", "cancelado"] as const;
export type FinanceiroTituloEstado = (typeof FINANCEIRO_TITULO_ESTADOS)[number];

export const FINANCEIRO_CONDICOES = ["a_definir", "definida"] as const;
export type FinanceiroCondicaoStatus = (typeof FINANCEIRO_CONDICOES)[number];

export const FINANCEIRO_ORIGEM_MANUAL = "manual";
/** Sentinela persistida em origem_id para manuais com chave (UNIQUE não cobre NULL). */
export const FINANCEIRO_ORIGEM_ID_MANUAL_IDEMP = 1;
export const TAMANHO_MAX_CHAVE_TITULO_MANUAL = 72;
export const FINANCEIRO_ORIGEM_COMPRA_INSUMOS = "compra_insumos";
/** Compra comercial de animais. Um título a pagar por compra. */
export const FINANCEIRO_ORIGEM_COMPRA_ANIMAIS = "compra_animais";
/** OS terceirizada. Ainda não emitida automaticamente (Fase 3B.1). */
export const FINANCEIRO_ORIGEM_MANUTENCAO = "manutencao";
/** Venda comercial de animais. Emissão automática ainda não ligada (Fase 3E.3). */
export const FINANCEIRO_ORIGEM_VENDA_ANIMAIS = "venda_animais";
/** Chave do título principal gerado por uma origem operacional (uma venda = um título). */
export const FINANCEIRO_ORIGEM_ITEM_PRINCIPAL = "principal";

export const FINANCEIRO_LIQUIDACAO_TIPOS = [
  "pagamento",
  "recebimento",
  "estorno_pagamento",
  "estorno_recebimento",
] as const;
export type FinanceiroLiquidacaoTipo = (typeof FINANCEIRO_LIQUIDACAO_TIPOS)[number];

export const FINANCEIRO_DIRECOES = ["entrada", "saida"] as const;
export type FinanceiroDirecao = (typeof FINANCEIRO_DIRECOES)[number];

export const FINANCEIRO_NATUREZAS = [
  "pagamento",
  "recebimento",
  "transferencia_saida",
  "transferencia_entrada",
  "aporte",
  "retirada",
  "emprestimo_recebido",
  "amortizacao_emprestimo",
  "adiantamento_pago",
  "adiantamento_recebido",
  "juros",
  "tarifa",
  "estorno_pagamento",
  "estorno_recebimento",
  "ajuste",
] as const;
export type FinanceiroNatureza = (typeof FINANCEIRO_NATUREZAS)[number];

export const FINANCEIRO_TRANSFERENCIA_ESTADOS = ["confirmada", "estornada"] as const;
export type FinanceiroTransferenciaEstado = (typeof FINANCEIRO_TRANSFERENCIA_ESTADOS)[number];

export const FINANCEIRO_CATEGORIA_TIPOS = ["entrada", "saida"] as const;
export type FinanceiroCategoriaTipo = (typeof FINANCEIRO_CATEGORIA_TIPOS)[number];

export const MSG_FIN_VALOR_POSITIVO = "Informe um valor maior que zero.";
export const MSG_FIN_CONTA_NAO_ENCONTRADA = "Conta financeira não encontrada.";
export const MSG_FIN_CONTA_INATIVA = "Esta conta está inativa e não aceita novos movimentos.";
export const MSG_FIN_CONTA_COM_MOVIMENTOS = "Conta com movimentos não pode ser excluída.";
export const MSG_FIN_CONTA_ABERTURA_TRAVADA = "Saldo ou data de abertura só podem ser alterados enquanto não houver movimentos.";
export const MSG_FIN_SALDO_INSUFICIENTE = "Saldo insuficiente na conta de origem.";
export const MSG_FIN_CONTA_OUTRA_FAZENDA = "Esta conta não é da fazenda deste lançamento.";
export const MSG_FIN_PESSOA_INVALIDA = "Pessoa não encontrada neste cadastro.";
export const MSG_FIN_FAZENDA_INVALIDA = "Fazenda não encontrada neste cadastro.";
export const MSG_FIN_FAZENDA_OBRIGATORIA = "Selecione a fazenda.";
export const MSG_FIN_TITULO_NAO_ENCONTRADO = "Título financeiro não encontrado.";
export const MSG_FIN_TITULO_CANCELADO = "Título cancelado não aceita esta operação.";
export const MSG_FIN_TITULO_COM_LIQUIDACAO = "Este título já possui liquidação e não pode ser reestruturado.";
export const MSG_FIN_PARCELAS_SOMA = "A soma das parcelas deve ser exatamente o valor original do título.";
export const MSG_FIN_PARCELA_NAO_ENCONTRADA = "Parcela não encontrada.";
export const MSG_FIN_PARCELA_COM_RECEBIMENTO = "Esta parcela já tem recebimento. O valor, o vencimento, a forma de pagamento e a conta ficam como estão.";
export const MSG_FIN_LANCAMENTO_ORIGEM = "Este lançamento veio de outra tela. A exclusão é feita lá.";
export const MSG_FIN_LANCAMENTO_COM_BAIXA = "Alguma parcela já teve pagamento ou recebimento. Estorne antes de excluir.";
export const MSG_FIN_LANCAMENTO_COMPARTILHADO = "Este pagamento também vale para outro lançamento. Não dá para excluir por aqui.";
export const MSG_FIN_TIPO_LIQUIDACAO = "Pagamento só quita títulos a pagar; recebimento só quita títulos a receber.";
export const MSG_FIN_PESSOAS_MISTURADAS = "Uma liquidação não pode misturar pessoas diferentes.";
export const MSG_FIN_TIPOS_MISTURADOS = "Uma liquidação não pode misturar títulos a pagar e a receber.";
export const MSG_FIN_OVERPAYMENT = "O principal liquidado não pode ultrapassar o saldo da parcela.";
export const MSG_FIN_FORMULA_CAIXA = "A soma das alocações deve ser exatamente o valor movimentado.";
export const MSG_FIN_IDEMPOTENCY = "Informe a chave de idempotência.";
export const MSG_FIN_TRANSFERENCIA_MESMA_CONTA = "A conta de origem e a de destino devem ser diferentes.";
export const MSG_FIN_TRANSFERENCIA_JA_ESTORNADA = "Esta transferência já foi estornada.";
export const MSG_FIN_LIQUIDACAO_JA_ESTORNADA = "Esta liquidação já foi estornada.";
export const MSG_FIN_LIQUIDACAO_NAO_ENCONTRADA = "Liquidação não encontrada.";
export const MSG_FIN_ORIGEM_DUPLICADA = "Já existe título financeiro para esta origem operacional.";
export const MSG_FIN_ESCOPO = "Você não tem acesso a este registro financeiro.";
export const MSG_FIN_CATEGORIA_DUPLICADA = "Já existe categoria de sistema com esta chave.";
export const MSG_FIN_APROPRIACAO_SOMA = "A soma das apropriações não pode ultrapassar o valor do título.";
export const MSG_FIN_CANCELAR_COM_LIQUIDACAO = "Título com liquidação não pode ser cancelado simplesmente.";
export const MSG_FIN_DATA_ANTES_ABERTURA =
  "A data do movimento não pode ser anterior à data de saldo de abertura da conta.";
export const MSG_FIN_ORIGEM_AUTOMATICA =
  "Origem automática exige identificador e chave do item.";
export const MSG_FIN_CATEGORIA_TIPO =
  "Título a pagar só aceita categoria de saída; título a receber só aceita categoria de entrada.";
export const MSG_FIN_CENTRO_FAZENDA =
  "O centro de custo pertence a outra Fazenda e não pode ser usado neste rateio.";
export const MSG_FIN_TRANSFERENCIA_PERNAS =
  "Transferência deve ter exatamente uma saída e uma entrada, no mesmo valor e nas contas declaradas.";
export const MSG_FIN_MOVIMENTO_LIQUIDACAO =
  "O movimento da liquidação deve ter o mesmo valor, a mesma conta e a direção correta.";
export const MSG_FIN_IDEMPOTENCIA_CONFLITO =
  "Esta chave de idempotência já foi usada em outra operação.";

export function fazendaIdNormalizado(valor: number | null | undefined): number | null {
  if (valor == null) return null;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** A conta entra no lançamento quando as duas apontam para a mesma fazenda. */
export function contaDaMesmaFazenda(
  contaFazendaId: number | null | undefined,
  tituloFazendaId: number | null | undefined,
): boolean {
  return fazendaIdNormalizado(contaFazendaId) === fazendaIdNormalizado(tituloFazendaId);
}

export function isFinanceiroContaTipo(v: string): v is FinanceiroContaTipo {
  return (FINANCEIRO_CONTA_TIPOS as readonly string[]).includes(v);
}

export function isFinanceiroNatureza(v: string): v is FinanceiroNatureza {
  return (FINANCEIRO_NATUREZAS as readonly string[]).includes(v);
}

export function direcaoDaLiquidacao(tipo: FinanceiroLiquidacaoTipo): FinanceiroDirecao {
  if (tipo === "pagamento" || tipo === "estorno_recebimento") return "saida";
  return "entrada";
}

export function naturezaDaLiquidacao(tipo: FinanceiroLiquidacaoTipo): FinanceiroNatureza {
  return tipo;
}

export function caixaDaAlocacao(input: {
  principalLiquidado: number | string;
  desconto?: number | string;
  juros?: number | string;
  multa?: number | string;
}): number {
  return fromCentavos(
    toCentavos(input.principalLiquidado)
      - toCentavos(input.desconto ?? 0)
      + toCentavos(input.juros ?? 0)
      + toCentavos(input.multa ?? 0),
  );
}

export function validarComponentesAlocacao(input: {
  principalLiquidado: number | string;
  desconto?: number | string;
  juros?: number | string;
  multa?: number | string;
}): { ok: true; caixa: number } | { ok: false; message: string } {
  if (!dinheiroPositivo(input.principalLiquidado) && toCentavos(input.principalLiquidado) !== 0) {
    return { ok: false, message: MSG_FIN_VALOR_POSITIVO };
  }
  if (toCentavos(input.principalLiquidado) < 0) return { ok: false, message: MSG_FIN_VALOR_POSITIVO };
  for (const campo of [input.desconto ?? 0, input.juros ?? 0, input.multa ?? 0]) {
    if (!dinheiroNaoNegativo(campo)) return { ok: false, message: MSG_FIN_VALOR_POSITIVO };
  }
  const caixa = fromCentavos(
    toCentavos(input.principalLiquidado) - toCentavos(input.desconto ?? 0)
      + toCentavos(input.juros ?? 0) + toCentavos(input.multa ?? 0),
  );
  if (caixa < 0) return { ok: false, message: MSG_FIN_FORMULA_CAIXA };
  return { ok: true, caixa };
}

export function validarSomaParcelas(
  valorOriginal: number | string,
  parcelas: Array<{ valorOriginal: number | string }>,
): boolean {
  const soma = parcelas.reduce((acc, p) => acc + toCentavos(p.valorOriginal), 0);
  return soma === toCentavos(valorOriginal);
}

export type ParcelaSaldoDerivado = {
  valorOriginal: number;
  principalLiquidado: number;
  saldoPrincipal: number;
  desconto: number;
  juros: number;
  multa: number;
  quitada: boolean;
};

export function derivarSaldoParcela(
  valorOriginal: number | string,
  alocacoes: Array<{
    tipoLiquidacao: FinanceiroLiquidacaoTipo;
    principalLiquidado: number | string;
    desconto?: number | string;
    juros?: number | string;
    multa?: number | string;
  }>,
): ParcelaSaldoDerivado {
  let principal = 0;
  let desconto = 0;
  let juros = 0;
  let multa = 0;
  for (const a of alocacoes) {
    const sinal = a.tipoLiquidacao.startsWith("estorno_") ? -1 : 1;
    principal += sinal * toCentavos(a.principalLiquidado);
    desconto += sinal * toCentavos(a.desconto ?? 0);
    juros += sinal * toCentavos(a.juros ?? 0);
    multa += sinal * toCentavos(a.multa ?? 0);
  }
  const original = toCentavos(valorOriginal);
  const saldo = original - principal;
  return {
    valorOriginal: fromCentavos(original),
    principalLiquidado: fromCentavos(principal),
    saldoPrincipal: fromCentavos(saldo),
    desconto: fromCentavos(desconto),
    juros: fromCentavos(juros),
    multa: fromCentavos(multa),
    quitada: saldo === 0 && original > 0,
  };
}

export type TituloSituacaoDerivada = "em_aberto" | "parcial" | "liquidado" | "vencido";

export function derivarSituacaoTitulo(input: {
  estado: FinanceiroTituloEstado;
  tipo: FinanceiroTituloTipo;
  condicaoStatus: FinanceiroCondicaoStatus;
  parcelas: Array<ParcelaSaldoDerivado & { vencimento: string }>;
  hojeISO: string;
}): TituloSituacaoDerivada {
  if (input.condicaoStatus === "a_definir" || input.parcelas.length === 0) return "em_aberto";
  const algumaPaga = input.parcelas.some(p => toCentavos(p.principalLiquidado) > 0);
  const todasQuitadas = input.parcelas.every(p => p.quitada);
  if (todasQuitadas) return "liquidado";
  const vencidaEmAberto = input.parcelas.some(
    p => !p.quitada && p.vencimento < input.hojeISO,
  );
  if (!algumaPaga && vencidaEmAberto) return "vencido";
  if (algumaPaga) return "parcial";
  if (vencidaEmAberto) return "vencido";
  return "em_aberto";
}

export function calcularSaldoConta(input: {
  saldoAbertura: number | string;
  movimentos: Array<{ direcao: FinanceiroDirecao; valor: number | string }>;
}): number {
  let saldo = toCentavos(input.saldoAbertura);
  for (const m of input.movimentos) {
    const v = toCentavos(m.valor);
    saldo += m.direcao === "entrada" ? v : -v;
  }
  return fromCentavos(saldo);
}

export function validarChaveTituloManual(key: string): { ok: true; key: string } | { ok: false; message: string } {
  const normalizada = key.trim();
  if (!normalizada || normalizada.length > TAMANHO_MAX_CHAVE_TITULO_MANUAL) {
    return { ok: false, message: MSG_FIN_IDEMPOTENCY };
  }
  return { ok: true, key: normalizada };
}

export function origemTituloManualIdempotente(
  tipo: FinanceiroTituloTipo,
  idempotencyKey: string,
): { ok: true; origemTipo: string; origemId: number; origemItemChave: string }
  | { ok: false; message: string } {
  const chave = validarChaveTituloManual(idempotencyKey);
  if (!chave.ok) return chave;
  return {
    ok: true,
    origemTipo: FINANCEIRO_ORIGEM_MANUAL,
    origemId: FINANCEIRO_ORIGEM_ID_MANUAL_IDEMP,
    origemItemChave: `${tipo}:${chave.key}`,
  };
}

export function validarOrigemTitulo(input: {
  origemTipo: string;
  origemId?: number | null;
  origemItemChave?: string | null;
}): { ok: true; origemTipo: string; origemId: number | null; origemItemChave: string | null }
  | { ok: false; message: string } {
  const tipo = input.origemTipo.trim();
  if (!tipo) return { ok: false, message: "Informe a origem do título." };
  if (tipo === FINANCEIRO_ORIGEM_MANUAL) {
    const origemId = input.origemId ?? null;
    const chave = (input.origemItemChave ?? "").trim() || null;
    if (origemId == null && chave == null) {
      return { ok: true, origemTipo: FINANCEIRO_ORIGEM_MANUAL, origemId: null, origemItemChave: null };
    }
    if (origemId == null || origemId <= 0 || !chave) {
      return { ok: false, message: MSG_FIN_ORIGEM_AUTOMATICA };
    }
    return { ok: true, origemTipo: FINANCEIRO_ORIGEM_MANUAL, origemId, origemItemChave: chave };
  }
  const origemId = input.origemId ?? null;
  const chave = (input.origemItemChave ?? "").trim() || null;
  if (origemId == null || origemId <= 0 || !chave) {
    return { ok: false, message: MSG_FIN_ORIGEM_AUTOMATICA };
  }
  return { ok: true, origemTipo: tipo, origemId, origemItemChave: chave };
}

export function movimentoAnteriorAAbertura(dataMovimento: string, dataSaldoAbertura: string): boolean {
  return dataMovimento < dataSaldoAbertura;
}

export function categoriaCompativelComTitulo(
  tipoTitulo: FinanceiroTituloTipo,
  tipoCategoria: string,
): boolean {
  if (tipoTitulo === "pagar") return tipoCategoria === "saida";
  return tipoCategoria === "entrada";
}

export function centroCompativelComFazenda(
  centroFazendaId: number | null | undefined,
  apropriacaoFazendaId: number | null | undefined,
): boolean {
  if (centroFazendaId == null || apropriacaoFazendaId == null) return true;
  return centroFazendaId === apropriacaoFazendaId;
}

export type ApropriacaoDerivada = {
  valorApropriado: number;
  valorPendenteApropriacao: number;
  apropriacaoCompleta: boolean;
};

export function derivarApropriacao(
  valorOriginal: number | string,
  apropriacoes: Array<{ valor: number | string }>,
): ApropriacaoDerivada {
  const valorApropriado = fromCentavos(
    apropriacoes.reduce((acc, item) => acc + toCentavos(item.valor), 0),
  );
  const valorPendenteApropriacao = fromCentavos(toCentavos(valorOriginal) - toCentavos(valorApropriado));
  return {
    valorApropriado,
    valorPendenteApropriacao,
    apropriacaoCompleta: toCentavos(valorPendenteApropriacao) === 0,
  };
}

export function validarPernasTransferencia(input: {
  contaOrigemId: number;
  contaDestinoId: number;
  valor: number | string;
  movimentos: Array<{
    contaId: number;
    direcao: FinanceiroDirecao;
    natureza: string;
    valor: number | string;
    transferenciaId: number | null;
  }>;
}): { ok: true } | { ok: false; message: string } {
  if (input.movimentos.length !== 2) return { ok: false, message: MSG_FIN_TRANSFERENCIA_PERNAS };
  const saida = input.movimentos.find(m => m.direcao === "saida" && m.natureza === "transferencia_saida");
  const entrada = input.movimentos.find(m => m.direcao === "entrada" && m.natureza === "transferencia_entrada");
  if (!saida || !entrada) return { ok: false, message: MSG_FIN_TRANSFERENCIA_PERNAS };
  if (saida.contaId !== input.contaOrigemId || entrada.contaId !== input.contaDestinoId) {
    return { ok: false, message: MSG_FIN_TRANSFERENCIA_PERNAS };
  }
  if (!dinheiroIgual(saida.valor, input.valor) || !dinheiroIgual(entrada.valor, input.valor)) {
    return { ok: false, message: MSG_FIN_TRANSFERENCIA_PERNAS };
  }
  return { ok: true };
}

export function persistirValor(valor: number | string): string {
  return formatarDinheiroPersistido(valor);
}

export type TituloAlcanceLiquidacao = {
  tituloId: number;
  descricao: string;
  valorAlocado: number;
};

export type AlcanceTitulosLiquidacao = {
  alcanceCompleto: boolean;
  quantidadeTitulosNaLiquidacao: number;
  titulosNaLiquidacao: TituloAlcanceLiquidacao[];
};

function textoOpcionalNormalizado(valor: string | null | undefined): string {
  return (valor ?? "").trim();
}

function dataCivil(valor: string): string {
  return String(valor).slice(0, 10);
}

function assinaturaAlocacaoRetry(aloc: {
  parcelaId: number;
  principalLiquidado: number | string;
  desconto?: number | string;
  juros?: number | string;
  multa?: number | string;
}): string {
  return [
    aloc.parcelaId,
    toCentavos(aloc.principalLiquidado),
    toCentavos(aloc.desconto ?? 0),
    toCentavos(aloc.juros ?? 0),
    toCentavos(aloc.multa ?? 0),
  ].join(":");
}

export function retryEstornoBateComPedido(
  existente: {
    userId: number;
    tipo: string;
    liquidacaoOriginalId: number | null;
  },
  pedido: { userId: number; liquidacaoId: number },
): boolean {
  if (existente.userId !== pedido.userId) return false;
  if (existente.tipo !== "estorno_pagamento" && existente.tipo !== "estorno_recebimento") return false;
  return existente.liquidacaoOriginalId === pedido.liquidacaoId;
}

export function retryPagamentoBateComPedido(
  existente: {
    userId: number;
    tipo: string;
    contaId: number;
    dataLiquidacao: string;
    valorMovimentado: number | string;
    formaPagamento?: string | null;
    referencia?: string | null;
    observacoes?: string | null;
  },
  alocacoesPersistidas: Array<{
    parcelaId: number;
    principalLiquidado: number | string;
    desconto?: number | string;
    juros?: number | string;
    multa?: number | string;
  }>,
  pedido: {
    userId: number;
    tipo: string;
    contaId: number;
    dataLiquidacao: string;
    valorMovimentado: number | string;
    formaPagamento?: string | null;
    referencia?: string | null;
    observacoes?: string | null;
    alocacoes: Array<{
      parcelaId: number;
      principalLiquidado: number | string;
      desconto?: number | string;
      juros?: number | string;
      multa?: number | string;
    }>;
  },
): boolean {
  if (existente.userId !== pedido.userId) return false;
  if (existente.tipo !== pedido.tipo) return false;
  if (existente.contaId !== pedido.contaId) return false;
  if (dataCivil(existente.dataLiquidacao) !== dataCivil(pedido.dataLiquidacao)) return false;
  if (toCentavos(existente.valorMovimentado) !== toCentavos(pedido.valorMovimentado)) return false;
  if (textoOpcionalNormalizado(existente.formaPagamento) !== textoOpcionalNormalizado(pedido.formaPagamento)) {
    return false;
  }
  if (textoOpcionalNormalizado(existente.referencia) !== textoOpcionalNormalizado(pedido.referencia)) {
    return false;
  }
  if (textoOpcionalNormalizado(existente.observacoes) !== textoOpcionalNormalizado(pedido.observacoes)) {
    return false;
  }
  if (alocacoesPersistidas.length !== pedido.alocacoes.length) return false;
  const persistidas = [...alocacoesPersistidas]
    .sort((a, b) => a.parcelaId - b.parcelaId)
    .map(assinaturaAlocacaoRetry);
  const pedidas = [...pedido.alocacoes]
    .sort((a, b) => a.parcelaId - b.parcelaId)
    .map(assinaturaAlocacaoRetry);
  return persistidas.every((item, indice) => item === pedidas[indice]);
}

export function montarAlcanceTitulosLiquidacao(input: {
  alocacoes: Array<{
    parcelaId: number;
    principalLiquidado: number | string;
    desconto?: number | string;
    juros?: number | string;
    multa?: number | string;
  }>;
  parcelas: Array<{ id: number; tituloId: number }>;
  titulos: Array<{ id: number; descricao: string }>;
}): AlcanceTitulosLiquidacao {
  const parcelaPorId = new Map(input.parcelas.map(parcela => [parcela.id, parcela]));
  const tituloPorId = new Map(input.titulos.map(titulo => [titulo.id, titulo]));
  const valorPorTitulo = new Map<number, number>();
  let resolvidas = 0;
  for (const aloc of input.alocacoes) {
    const parcela = parcelaPorId.get(aloc.parcelaId);
    if (!parcela) continue;
    const titulo = tituloPorId.get(parcela.tituloId);
    if (!titulo) continue;
    resolvidas += 1;
    valorPorTitulo.set(
      parcela.tituloId,
      somarDinheiro(valorPorTitulo.get(parcela.tituloId) ?? 0, caixaDaAlocacao(aloc)),
    );
  }
  const titulosNaLiquidacao = [...valorPorTitulo.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([tituloId, valorAlocado]) => ({
      tituloId,
      descricao: (tituloPorId.get(tituloId)?.descricao ?? "").trim() || `Título ${tituloId}`,
      valorAlocado,
    }));
  const alcanceCompleto = input.alocacoes.length > 0
    && resolvidas === input.alocacoes.length
    && titulosNaLiquidacao.length > 0;
  return {
    alcanceCompleto,
    quantidadeTitulosNaLiquidacao: titulosNaLiquidacao.length,
    titulosNaLiquidacao,
  };
}

export function somaAlocacoesFecha(
  valorMovimentado: number | string,
  alocacoes: Array<{ caixa: number }>,
): boolean {
  return dinheiroIgual(valorMovimentado, somarDinheiro(...alocacoes.map(a => a.caixa)));
}

export { dinheiroIgual, dinheiroPositivo, dinheiroNaoNegativo, somarDinheiro, subtrairDinheiro, toCentavos };
