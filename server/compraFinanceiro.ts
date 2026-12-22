import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { financeiroParcelas, financeiroTitulos } from "../drizzle/schema";
import {
  MSG_COMPRA_CANCELAR_COM_PAGAMENTO,
  MSG_COMPRA_EDITAR_COM_PAGAMENTO,
} from "../shared/compraCancelamento";
import {
  lerCondicaoTituloCompra,
  observacaoCondicaoTituloCompra,
  origemFinanceiraCompraAnimais,
  validarCondicaoPagamentoCompra,
  type CondicaoPagamentoCompra,
  type ParcelaPagamentoCompra,
} from "../shared/compraFinanceiro";
import {
  FINANCEIRO_ORIGEM_COMPRA_ANIMAIS,
  MSG_FIN_CANCELAR_COM_LIQUIDACAO,
  persistirValor,
} from "../shared/financeiroNucleo";
import { db } from "./db";
import {
  cancelarTituloNoTx,
  createFinanceiroNucleoTxFromDrizzle,
  criarTituloNoTx,
  tituloTemLiquidacaoEfetiva,
  type FinanceiroDrizzleTx,
} from "./financeiroNucleo";

function toTrpc(message: string, code: "BAD_REQUEST" | "NOT_FOUND" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

export type TituloCompraAnimaisInput = {
  compraId: number;
  fazendaId: number;
  fornecedorId: number;
  fornecedorNome: string;
  data: string;
  valorTotal: number;
  referencia?: string | null;
  condicao?: string | null;
  parcelas?: ReadonlyArray<ParcelaPagamentoCompra> | null;
};

function condicaoValidada(input: TituloCompraAnimaisInput) {
  const validado = validarCondicaoPagamentoCompra({
    data: input.data,
    valorTotal: input.valorTotal,
    condicao: input.condicao,
    parcelas: input.parcelas,
  });
  if (!validado.ok) toTrpc(validado.message);
  return validado;
}

export async function criarTituloCompraAnimaisNoTx(
  drizzleTx: FinanceiroDrizzleTx,
  userId: number,
  input: TituloCompraAnimaisInput,
) {
  const validado = condicaoValidada(input);
  const origem = origemFinanceiraCompraAnimais(input.compraId);
  if (!origem.ok) toTrpc(origem.message);
  const fin = createFinanceiroNucleoTxFromDrizzle(drizzleTx);
  const titulo = await criarTituloNoTx(fin, userId, {
    tipo: "pagar",
    pessoaId: input.fornecedorId,
    descricao: `Compra de animais #${input.compraId}`,
    dataCompetencia: input.data,
    valorOriginal: input.valorTotal,
    documentoReferencia: input.referencia?.trim() || `COMPRA-${input.compraId}`,
    observacoes: observacaoCondicaoTituloCompra(validado.condicao),
    fazendaOrigemId: input.fazendaId,
    origemTipo: origem.origemTipo,
    origemId: origem.origemId ?? input.compraId,
    origemItemChave: origem.origemItemChave ?? "principal",
    parcelas: validado.parcelas.length ? validado.parcelas : undefined,
  });
  return { tituloId: titulo.id };
}

export async function sincronizarTituloCompraAnimaisNoTx(
  drizzleTx: FinanceiroDrizzleTx,
  userId: number,
  input: TituloCompraAnimaisInput,
) {
  const validado = condicaoValidada(input);
  const fin = createFinanceiroNucleoTxFromDrizzle(drizzleTx);
  const origem = origemFinanceiraCompraAnimais(input.compraId);
  if (!origem.ok || origem.origemId == null || !origem.origemItemChave) {
    toTrpc("Não foi possível localizar o título da compra.");
  }
  const existente = await fin.findTituloPorOrigem(
    userId,
    origem.origemTipo,
    origem.origemId,
    origem.origemItemChave,
  );
  if (!existente) {
    return criarTituloCompraAnimaisNoTx(drizzleTx, userId, input);
  }
  if (existente.estado === "cancelado") {
    toTrpc("O título desta compra está cancelado e não pode ser atualizado.");
  }
  const locked = (await fin.lockTitulos(userId, [existente.id]))[0] ?? existente;
  if (await tituloTemLiquidacaoEfetiva(fin, userId, locked.id, true)) {
    toTrpc(MSG_COMPRA_EDITAR_COM_PAGAMENTO);
  }
  if (!fin.updateTituloReceita) {
    toTrpc("Não foi possível atualizar o título da compra.");
  }
  await fin.updateTituloReceita(userId, locked.id, {
    descricao: `Compra de animais #${input.compraId}`,
    observacoes: observacaoCondicaoTituloCompra(validado.condicao),
    valorOriginal: persistirValor(input.valorTotal),
    pessoaId: input.fornecedorId,
    contraparteNomeSnapshot: input.fornecedorNome.trim(),
    dataCompetencia: input.data,
    fazendaOrigemId: input.fazendaId,
  });
  await fin.deleteParcelasTitulo(userId, locked.id);
  for (const parcela of validado.parcelas) {
    await fin.insertParcela({
      userId,
      tituloId: locked.id,
      numero: parcela.numero,
      vencimento: parcela.vencimento,
      valorOriginal: persistirValor(parcela.valorOriginal),
    });
  }
  await fin.updateTituloCondicao(userId, locked.id, validado.condicaoStatusTitulo);
  return { tituloId: locked.id };
}

export async function cancelarTituloCompraAnimaisNoTx(
  drizzleTx: FinanceiroDrizzleTx,
  userId: number,
  compraId: number,
  motivo: string,
) {
  const fin = createFinanceiroNucleoTxFromDrizzle(drizzleTx);
  const origem = origemFinanceiraCompraAnimais(compraId);
  if (!origem.ok || origem.origemId == null || !origem.origemItemChave) return;
  const titulo = await fin.findTituloPorOrigem(
    userId,
    origem.origemTipo,
    origem.origemId,
    origem.origemItemChave,
  );
  if (!titulo || titulo.estado === "cancelado") return;
  try {
    await cancelarTituloNoTx(fin, userId, titulo.id, motivo);
  } catch (error) {
    if (error instanceof TRPCError && error.message === MSG_FIN_CANCELAR_COM_LIQUIDACAO) {
      toTrpc(MSG_COMPRA_CANCELAR_COM_PAGAMENTO);
    }
    throw error;
  }
}

export async function lerTituloCompraAnimais(userId: number, compraId: number) {
  const [titulo] = await db
    .select()
    .from(financeiroTitulos)
    .where(and(
      eq(financeiroTitulos.userId, userId),
      eq(financeiroTitulos.origemTipo, FINANCEIRO_ORIGEM_COMPRA_ANIMAIS),
      eq(financeiroTitulos.origemId, compraId),
    ))
    .limit(1);
  if (!titulo) return null;
  const parcelas = await db
    .select({
      numero: financeiroParcelas.numero,
      vencimento: financeiroParcelas.vencimento,
      valorOriginal: financeiroParcelas.valorOriginal,
    })
    .from(financeiroParcelas)
    .where(and(
      eq(financeiroParcelas.userId, userId),
      eq(financeiroParcelas.tituloId, titulo.id),
    ));
  const condicao: CondicaoPagamentoCompra | null = lerCondicaoTituloCompra(titulo.observacoes)
    ?? (titulo.condicaoStatus === "a_definir"
      ? "definir_depois"
      : parcelas.length > 1
        ? "parcelado"
        : parcelas.length === 1 && String(parcelas[0]?.vencimento).slice(0, 10) === String(titulo.dataCompetencia).slice(0, 10)
          ? "a_vista"
          : parcelas.length === 1
            ? "a_prazo"
            : null);
  return {
    tituloId: titulo.id,
    estado: titulo.estado,
    condicao,
    parcelas: parcelas
      .map(parcela => ({
        numero: parcela.numero,
        vencimento: String(parcela.vencimento).slice(0, 10),
        valorOriginal: Number(parcela.valorOriginal),
      }))
      .sort((a, b) => a.numero - b.numero),
  };
}

export async function lerTituloVendaAnimais(userId: number, vendaId: number) {
  const [titulo] = await db
    .select({ id: financeiroTitulos.id, estado: financeiroTitulos.estado })
    .from(financeiroTitulos)
    .where(and(
      eq(financeiroTitulos.userId, userId),
      eq(financeiroTitulos.origemTipo, "venda_animais"),
      eq(financeiroTitulos.origemId, vendaId),
    ))
    .limit(1);
  return titulo ? { tituloId: titulo.id, estado: titulo.estado } : null;
}
