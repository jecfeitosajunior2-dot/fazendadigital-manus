import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { animais, compraGrupos, compraRecebimentos, compras, fazendas, pessoas } from "../drizzle/schema";
import { normalizarDataOperacional } from "../shared/animalBaixa";
import {
  avaliarConfirmacaoCompraNaoIdentificados,
  MODO_IDENTIFICACAO_COMPRA_LEGADO,
  MSG_COMPRA_DATA_INVALIDA,
  MSG_COMPRA_FORNECEDOR_INVALIDO,
  MSG_COMPRA_SEM_DATA,
  MSG_COMPRA_SEM_FAZENDA,
} from "../shared/compraComercial";
import {
  MSG_COMPRA_EDITAR_CANCELADA,
  MSG_COMPRA_EDITAR_COM_ANIMAIS,
  MSG_COMPRA_EDITAR_COM_HISTORICO,
  MSG_COMPRA_EDITAR_NAO_CONCLUIDA,
  MSG_COMPRA_EDITAR_NAO_ENCONTRADA,
} from "../shared/compraCancelamento";
import { assertFazendaDoUsuario } from "./manejoContexto";
import { db } from "./db";
import { exigirFazendaAtiva } from "./fazendaSituacao";
import { isDatabaseUnavailable } from "./localFallbackStore";
import {
  MSG_SEM_PERMISSAO_CONFIRMAR_COMPRAS,
  PERMISSAO_CONFIRMAR_COMPRAS,
  erroCompra,
  recusarCompraSemMysql,
  type SessaoExecutorCompra,
} from "./consultaCompraAutorizada";
import { autorizarCompraNaTransacao } from "./consultaCompraDb";
import {
  criarTituloCompraAnimaisNoTx,
  sincronizarTituloCompraAnimaisNoTx,
} from "./compraFinanceiro";
import type { FinanceiroDrizzleTx } from "./financeiroNucleo";

export type ConfirmarCompraGrupoInput = {
  categoria: string;
  sexo: string;
  quantidade: number;
  pesoTotal?: number | null;
  precoUnitario?: number | null;
};

export type ConfirmarCompraNaoIdentificadosInput = {
  fazendaId: number;
  data: string;
  fornecedorId: number;
  referencia?: string | null;
  formaPrecificacao: "kg" | "cabeca";
  precoUnitario: number;
  frete?: number | null;
  outrosCustos?: number | null;
  loteDestinoId?: number | null;
  pastoDestinoId?: number | null;
  observacoes?: string | null;
  modoIdentificacao?: "nao_identificados";
  grupos: ConfirmarCompraGrupoInput[];
  condicao?: string | null;
  parcelas?: Array<{ numero: number; vencimento: string; valorOriginal: number }> | null;
};

function toTrpc(message: string, code: "BAD_REQUEST" | "NOT_FOUND" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

function insertIdOf(result: unknown): number {
  const asArray = result as { insertId?: number }[];
  const asObj = result as { insertId?: number };
  return Number(asArray?.[0]?.insertId ?? asObj?.insertId ?? 0);
}

export async function confirmarCompraNaoIdentificados(
  userId: number,
  input: ConfirmarCompraNaoIdentificadosInput,
  contexto?: SessaoExecutorCompra,
) {
  const avaliado = avaliarConfirmacaoCompraNaoIdentificados(input);
  if (!avaliado.ok) toTrpc(avaliado.message);
  const calc = avaliado.calculado;

  if (!(input.data ?? "").trim()) toTrpc(MSG_COMPRA_SEM_DATA);
  const dataISO = normalizarDataOperacional(input.data);
  if (!dataISO) toTrpc(MSG_COMPRA_DATA_INVALIDA);

  if (!contexto) {
    await assertFazendaDoUsuario(userId, input.fazendaId);
  }

  try {
    const result = await db.transaction(async tx => {
      let dono = userId;
      if (contexto) {
        const acesso = await autorizarCompraNaTransacao(tx as never, {
          executorId: contexto.executorId,
          sessionVersionDaSessao: contexto.sessionVersionDaSessao,
          fazendaId: input.fazendaId,
          permissaoId: PERMISSAO_CONFIRMAR_COMPRAS,
        }, MSG_SEM_PERMISSAO_CONFIRMAR_COMPRAS);
        if (!acesso.ok) throw erroCompra(acesso, MSG_SEM_PERMISSAO_CONFIRMAR_COMPRAS);
        dono = acesso.titularUserId;
      }

      const [fazenda] = await tx
        .select({ id: fazendas.id })
        .from(fazendas)
        .where(and(eq(fazendas.userId, dono), eq(fazendas.id, input.fazendaId)))
        .limit(1);
      if (!fazenda) toTrpc(MSG_COMPRA_SEM_FAZENDA, "NOT_FOUND");
      await exigirFazendaAtiva(tx, input.fazendaId);

      const [fornecedor] = await tx
        .select({
          id: pessoas.id,
          nome: pessoas.nome,
          tipo: pessoas.tipo,
          ativo: pessoas.ativo,
        })
        .from(pessoas)
        .where(and(eq(pessoas.userId, dono), eq(pessoas.id, input.fornecedorId)))
        .limit(1);
      if (!fornecedor || fornecedor.tipo !== "fornecedor" || fornecedor.ativo === false) {
        toTrpc(MSG_COMPRA_FORNECEDOR_INVALIDO);
      }

      const agora = new Date();
      const insertCompra = await tx.insert(compras).values({
        userId: dono,
        fazendaId: input.fazendaId,
        fornecedorId: input.fornecedorId,
        fornecedor: fornecedor.nome.trim(),
        data: dataISO,
        referencia: input.referencia?.trim() || null,
        formaPrecificacao: calc.forma,
        precoUnitario: String(calc.precoUnitario),
        valorAnimais: String(calc.valorAnimais),
        frete: String(calc.frete),
        outrosCustos: String(calc.outrosCustos),
        custoTotal: String(calc.custoTotal),
        valorTotal: String(calc.custoTotal),
        quantidadeAnimais: calc.quantidadeTotal,
        pesoTotal: calc.pesoTotal != null ? String(calc.pesoTotal) : null,
        loteDestinoId: null,
        pastoDestinoId: null,
        modoIdentificacao: MODO_IDENTIFICACAO_COMPRA_LEGADO,
        observacoes: input.observacoes?.trim() || null,
        status: "concluido",
        updatedAt: agora,
      });
      const compraId = insertIdOf(insertCompra);
      if (!compraId) toTrpc("Não foi possível gravar a compra.");

      await tx.insert(compraGrupos).values(
        calc.grupos.map(grupo => ({
          userId: dono,
          compraId,
          categoria: grupo.categoria,
          sexo: grupo.sexo,
        quantidade: grupo.quantidade,
        pesoTotal: grupo.pesoTotal != null ? String(grupo.pesoTotal) : null,
        precoUnitario: String(grupo.precoUnitario),
      })),
      );

      const titulo = await criarTituloCompraAnimaisNoTx(tx as FinanceiroDrizzleTx, dono, {
        compraId,
        fazendaId: input.fazendaId,
        fornecedorId: input.fornecedorId,
        fornecedorNome: fornecedor.nome,
        data: dataISO,
        valorTotal: calc.custoTotal,
        referencia: input.referencia,
        condicao: input.condicao,
        parcelas: input.parcelas,
      });

      return {
        compraId,
        quantidade: calc.quantidadeTotal,
        pesoTotal: calc.pesoTotal,
        custoTotal: calc.custoTotal,
        tituloId: titulo.tituloId,
      };
    });

    return { success: true as const, ...result };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (isDatabaseUnavailable(error)) recusarCompraSemMysql();
    console.error("[compra.confirmarNaoIdentificados]", error);
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Não foi possível confirmar a compra.",
    });
  }
}

export async function atualizarCompraNaoIdentificados(
  userId: number,
  compraId: number,
  input: ConfirmarCompraNaoIdentificadosInput,
  contexto?: SessaoExecutorCompra,
) {
  const avaliado = avaliarConfirmacaoCompraNaoIdentificados(input);
  if (!avaliado.ok) toTrpc(avaliado.message);
  const calc = avaliado.calculado;

  if (!(input.data ?? "").trim()) toTrpc(MSG_COMPRA_SEM_DATA);
  const dataISO = normalizarDataOperacional(input.data);
  if (!dataISO) toTrpc(MSG_COMPRA_DATA_INVALIDA);
  if (!Number.isInteger(compraId) || compraId <= 0) toTrpc(MSG_COMPRA_EDITAR_NAO_ENCONTRADA, "NOT_FOUND");

  if (!contexto) {
    await assertFazendaDoUsuario(userId, input.fazendaId);
  }

  try {
    const result = await db.transaction(async tx => {
      let dono = userId;
      if (contexto) {
        const acesso = await autorizarCompraNaTransacao(tx as never, {
          executorId: contexto.executorId,
          sessionVersionDaSessao: contexto.sessionVersionDaSessao,
          fazendaId: input.fazendaId,
          permissaoId: PERMISSAO_CONFIRMAR_COMPRAS,
        }, MSG_SEM_PERMISSAO_CONFIRMAR_COMPRAS);
        if (!acesso.ok) throw erroCompra(acesso, MSG_SEM_PERMISSAO_CONFIRMAR_COMPRAS);
        dono = acesso.titularUserId;
      }

      const [fazenda] = await tx
        .select({ id: fazendas.id })
        .from(fazendas)
        .where(and(eq(fazendas.userId, dono), eq(fazendas.id, input.fazendaId)))
        .limit(1);
      if (!fazenda) toTrpc(MSG_COMPRA_SEM_FAZENDA, "NOT_FOUND");
      await exigirFazendaAtiva(tx, input.fazendaId);

      const [fornecedor] = await tx
        .select({
          id: pessoas.id,
          nome: pessoas.nome,
          tipo: pessoas.tipo,
          ativo: pessoas.ativo,
        })
        .from(pessoas)
        .where(and(eq(pessoas.userId, dono), eq(pessoas.id, input.fornecedorId)))
        .limit(1);
      if (!fornecedor || fornecedor.tipo !== "fornecedor" || fornecedor.ativo === false) {
        toTrpc(MSG_COMPRA_FORNECEDOR_INVALIDO);
      }

      const consulta = tx
        .select({ id: compras.id, status: compras.status })
        .from(compras)
        .where(and(eq(compras.id, compraId), eq(compras.userId, dono)));
      const travada = typeof (consulta as { for?: unknown }).for === "function"
        ? (consulta as { for: (modo: "update") => typeof consulta }).for("update")
        : consulta;
      const [compra] = await travada.limit(1);
      if (!compra) toTrpc(MSG_COMPRA_EDITAR_NAO_ENCONTRADA, "NOT_FOUND");
      if (compra.status === "cancelado") toTrpc(MSG_COMPRA_EDITAR_CANCELADA);
      if (compra.status !== "concluido") toTrpc(MSG_COMPRA_EDITAR_NAO_CONCLUIDA);

      const vinculados = await tx
        .select({ id: animais.id })
        .from(animais)
        .where(and(eq(animais.userId, dono), eq(animais.compraId, compraId)));
      if (vinculados.length > 0) toTrpc(MSG_COMPRA_EDITAR_COM_ANIMAIS);

      const historico = await tx
        .select({ id: compraRecebimentos.id })
        .from(compraRecebimentos)
        .where(and(eq(compraRecebimentos.userId, dono), eq(compraRecebimentos.compraId, compraId)));
      if (historico.length > 0) toTrpc(MSG_COMPRA_EDITAR_COM_HISTORICO);

      await tx
        .update(compras)
        .set({
          fazendaId: input.fazendaId,
          fornecedorId: input.fornecedorId,
          fornecedor: fornecedor.nome.trim(),
          data: dataISO,
          referencia: input.referencia?.trim() || null,
          formaPrecificacao: calc.forma,
          precoUnitario: String(calc.precoUnitario),
          valorAnimais: String(calc.valorAnimais),
          frete: String(calc.frete),
          outrosCustos: String(calc.outrosCustos),
          custoTotal: String(calc.custoTotal),
          valorTotal: String(calc.custoTotal),
          quantidadeAnimais: calc.quantidadeTotal,
          pesoTotal: calc.pesoTotal != null ? String(calc.pesoTotal) : null,
          observacoes: input.observacoes?.trim() || null,
          updatedAt: new Date(),
        })
        .where(and(eq(compras.id, compraId), eq(compras.userId, dono)));

      await tx
        .delete(compraGrupos)
        .where(and(eq(compraGrupos.compraId, compraId), eq(compraGrupos.userId, dono)));
      await tx.insert(compraGrupos).values(
        calc.grupos.map(grupo => ({
          userId: dono,
          compraId,
          categoria: grupo.categoria,
          sexo: grupo.sexo,
          quantidade: grupo.quantidade,
          pesoTotal: grupo.pesoTotal != null ? String(grupo.pesoTotal) : null,
          precoUnitario: String(grupo.precoUnitario),
        })),
      );

      const titulo = await sincronizarTituloCompraAnimaisNoTx(tx as FinanceiroDrizzleTx, dono, {
        compraId,
        fazendaId: input.fazendaId,
        fornecedorId: input.fornecedorId,
        fornecedorNome: fornecedor.nome,
        data: dataISO,
        valorTotal: calc.custoTotal,
        referencia: input.referencia,
        condicao: input.condicao,
        parcelas: input.parcelas,
      });

      return {
        compraId,
        quantidade: calc.quantidadeTotal,
        pesoTotal: calc.pesoTotal,
        custoTotal: calc.custoTotal,
        tituloId: titulo.tituloId,
      };
    });

    return { success: true as const, ...result };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (isDatabaseUnavailable(error)) recusarCompraSemMysql();
    console.error("[compra.atualizarNaoIdentificados]", error);
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Não foi possível atualizar a compra.",
    });
  }
}
