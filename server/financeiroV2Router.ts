import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { financeiroNucleoService } from "./financeiroNucleo";
import {
  FINANCEIRO_CONTA_TIPOS,
  FINANCEIRO_TITULO_TIPOS,
  MSG_FIN_FAZENDA_OBRIGATORIA,
  origemTituloManualIdempotente,
} from "../shared/financeiroNucleo";
import { isDatabaseUnavailable } from "./localFallbackStore";
import { acessoFinanceiroNoBanco, fazendasDaConsultaFinanceiroNoBanco } from "./consultaFinanceiroDb";
import { formaReceitaValida } from "../shared/receitaComplemento";
import {
  apagarAnexosDoTitulo,
  guardarAnexoReceita,
  lembrarComplementoReceita,
  lerComplementoReceita,
  substituirComplementoReceita,
} from "./receitaComplementoDb";
import { diaSeguinteExtrato, lerSaldoInicialExtrato } from "../shared/extratoBanco";
import { ExtratoBancoErro, conciliarExtratoBanco, contaTemLinhasExtratoBanco, desfazerConciliacaoExtratoBanco, importarExtratoBanco, listarExtratoBanco, naoLancarLinhaExtratoBanco, previaExtratoBanco, soltarConciliacaoDaLiquidacao, soltarConciliacaoDaTransferencia, vinculosExtratoBanco, voltarLinhaExtratoBanco } from "./extratoBancoDb";
import { conciliarTitulosDaLinhaBanco } from "./conciliacaoLupaTitulos";
import {
  erroFinanceiro,
  MSG_EXTRATO_SO_PRINCIPAL,
  PERMISSAO_CONFIRMAR_FINANCEIRO,
  PERMISSAO_CRIAR_FINANCEIRO,
  PERMISSAO_EDITAR_FINANCEIRO,
  PERMISSAO_ESTORNAR_FINANCEIRO,
  PERMISSAO_INATIVAR_FINANCEIRO,
  PERMISSAO_VER_FINANCEIRO,
  recusarFinanceiroSemMysql,
  type AcessoFinanceiro,
  type SessaoFinanceiro,
} from "./consultaFinanceiroAutorizada";

const alocacaoInput = z.object({
  parcelaId: z.number().int().positive(),
  principalLiquidado: z.number().nonnegative(),
  desconto: z.number().nonnegative().optional(),
  juros: z.number().nonnegative().optional(),
  multa: z.number().nonnegative().optional(),
});

const parcelaInput = z.object({
  numero: z.number().int().positive(),
  vencimento: z.string().min(8),
  valorOriginal: z.number().positive(),
});

type CtxFinanceiro = { user: { id: number; sessionVersion?: number | null } };

async function titularDaConsulta(ctx: CtxFinanceiro): Promise<AcessoFinanceiro & { ok?: true }> {
  try {
    const acesso = await fazendasDaConsultaFinanceiroNoBanco({
      executorId: ctx.user.id,
      sessionVersionDaSessao: ctx.user.sessionVersion ?? null,
    });
    if (!acesso.ok) throw erroFinanceiro(acesso);
    return acesso;
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (isDatabaseUnavailable(error)) recusarFinanceiroSemMysql();
    throw error;
  }
}

function sessaoFinanceiro(ctx: CtxFinanceiro, permissaoId: string, exigirPrincipal = false): SessaoFinanceiro {
  return {
    executorId: ctx.user.id,
    sessionVersionDaSessao: ctx.user.sessionVersion ?? null,
    permissaoId,
    exigirPrincipal,
  };
}

async function donoDaOperacao(ctx: CtxFinanceiro, permissaoId: string, exigirPrincipal = false): Promise<AcessoFinanceiro> {
  try {
    return await acessoFinanceiroNoBanco(sessaoFinanceiro(ctx, permissaoId, exigirPrincipal));
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (isDatabaseUnavailable(error)) recusarFinanceiroSemMysql();
    throw error;
  }
}

async function gravarFinanceiro<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    if (isDatabaseUnavailable(error)) recusarFinanceiroSemMysql();
    throw error;
  }
}

function mascararSaldo<T extends { saldoAtual?: unknown; saldoAbertura?: unknown }>(conta: T, papel: string): T {
  if (papel === "principal") return conta;
  return { ...conta, saldoAtual: null, saldoAbertura: null };
}

export const financeiroV2Router = router({
  contasList: protectedProcedure.query(async ({ ctx }) => {
    const acesso = await titularDaConsulta(ctx);
    const contas = await gravarFinanceiro(() => financeiroNucleoService.listarContas(acesso.titularUserId));
    return contas.map((conta) => mascararSaldo(conta, acesso.papel));
  }),

  contasGet: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      const conta = await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.id));
      return mascararSaldo(conta, acesso.papel);
    }),

  contasCreate: protectedProcedure
    .input(z.object({
      nome: z.string().min(1).max(120),
      tipo: z.enum(FINANCEIRO_CONTA_TIPOS),
      banco: z.string().max(100).optional().nullable(),
      agencia: z.string().max(20).optional().nullable(),
      numeroConta: z.string().max(30).optional().nullable(),
      fazendaId: z.number().int().positive().optional().nullable(),
      saldoAbertura: z.number().nonnegative(),
      dataSaldoAbertura: z.string().min(8),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.criarContaFinanceira(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO, true),
      ));
    }),

  contasInativar: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), motivo: z.string().max(255).optional() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.inativarConta(
        acesso.titularUserId,
        input.id,
        input.motivo,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO, true),
      ));
    }),

  contasUpdate: protectedProcedure
    .input(z.object({
      id: z.number().int().positive(),
      nome: z.string().min(1).max(120),
      tipo: z.enum(FINANCEIRO_CONTA_TIPOS),
      banco: z.string().max(100).optional().nullable(),
      agencia: z.string().max(20).optional().nullable(),
      numeroConta: z.string().max(30).optional().nullable(),
      fazendaId: z.number().int().positive().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.atualizarConta(
        acesso.titularUserId,
        input.id,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO, true),
      ));
    }),

  contasCorrigirSaldoInicial: protectedProcedure
    .input(z.object({
      id: z.number().int().positive(),
      saldoAbertura: z.number().finite(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.corrigirSaldoInicial(
        acesso.titularUserId,
        input.id,
        input.saldoAbertura,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO, true),
      ));
    }),

  contasReativar: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.reativarConta(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO, true),
      ));
    }),

  titulosList: protectedProcedure.query(async ({ ctx }) => {
    const acesso = await titularDaConsulta(ctx);
    return gravarFinanceiro(() => financeiroNucleoService.listarTitulos(acesso.titularUserId, acesso));
  }),

  titulosGet: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      return gravarFinanceiro(() => financeiroNucleoService.detalheTitulo(acesso.titularUserId, input.id, acesso));
    }),

  tituloHistoricoPagamentos: protectedProcedure
    .input(z.object({ tituloId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      return gravarFinanceiro(() => financeiroNucleoService.historicoPagamentosTitulo(
        acesso.titularUserId,
        input.tituloId,
        acesso,
      ));
    }),

  titulosCreateManual: protectedProcedure
    .input(z.object({
      tipo: z.enum(FINANCEIRO_TITULO_TIPOS),
      pessoaId: z.number().int().positive(),
      descricao: z.string().min(1).max(255),
      dataCompetencia: z.string().min(8),
      valorOriginal: z.number().positive(),
      documentoReferencia: z.string().max(80).optional().nullable(),
      observacoes: z.string().optional().nullable(),
      fazendaOrigemId: z.number().int().positive().optional().nullable(),
      parcelas: z.array(parcelaInput).optional(),
      idempotencyKey: z.string().min(1).max(72),
      formaPagamento: z.string().max(40).optional().nullable(),
      contaRecebimentoId: z.number().int().positive().optional().nullable(),
      anexos: z.array(z.object({
        nome: z.string().max(180),
        storagePath: z.string().max(255),
        tipo: z.string().max(40).optional(),
      })).max(5).optional(),
      anexosParcelas: z.array(z.object({
        numero: z.number().int().positive(),
        anexos: z.array(z.object({
          nome: z.string().max(180),
          storagePath: z.string().max(255),
          tipo: z.string().max(40).optional(),
        })).max(5),
      })).max(60).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      if (input.tipo === "receber" && !input.fazendaOrigemId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FIN_FAZENDA_OBRIGATORIA });
      }
      const origem = origemTituloManualIdempotente(input.tipo, input.idempotencyKey);
      if (!origem.ok) throw new TRPCError({ code: "BAD_REQUEST", message: origem.message });
      const { idempotencyKey: _chave, formaPagamento, contaRecebimentoId, anexos, anexosParcelas, ...dados } = input;
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO);
      const criado = await gravarFinanceiro(() => financeiroNucleoService.criarTitulo(acesso.titularUserId, {
        ...dados,
        origemTipo: origem.origemTipo,
        origemId: origem.origemId,
        origemItemChave: origem.origemItemChave,
      }, sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO)));
      const pedidoForma = formaReceitaValida(formaPagamento);
      const pedidoConta = contaRecebimentoId ?? null;
      const pedidoAnexos = anexos?.length ?? 0;
      const pedidoParcelas = anexosParcelas?.reduce((soma, item) => soma + item.anexos.length, 0) ?? 0;
      if (!pedidoForma && !pedidoConta && pedidoAnexos === 0 && pedidoParcelas === 0) {
        return { ...criado, formaSalva: true, contaSalva: true, anexosSalvos: 0 };
      }
      try {
        const complemento = await lembrarComplementoReceita(
          acesso.titularUserId,
          criado.id,
          formaPagamento,
          pedidoConta,
          anexos,
          anexosParcelas,
        );
        return { ...criado, ...complemento };
      } catch {
        return { ...criado, formaSalva: false, contaSalva: false, anexosSalvos: 0 };
      }
    }),

  tituloCreateELiquidarExtrato: protectedProcedure
    .input(z.object({
      tipo: z.enum(FINANCEIRO_TITULO_TIPOS),
      pessoaId: z.number().int().positive(),
      descricao: z.string().min(1).max(255),
      dataCompetencia: z.string().min(8),
      valorOriginal: z.number().positive(),
      documentoReferencia: z.string().max(80).optional().nullable(),
      observacoes: z.string().optional().nullable(),
      fazendaOrigemId: z.number().int().positive().optional().nullable(),
      parcelas: z.array(parcelaInput).length(1),
      idempotencyKey: z.string().min(1).max(72),
      formaPagamento: z.string().max(40).optional().nullable(),
      contaRecebimentoId: z.number().int().positive(),
      dataLiquidacao: z.string().min(8),
      anexos: z.array(z.object({
        nome: z.string().max(180),
        storagePath: z.string().max(255),
        tipo: z.string().max(40).optional(),
      })).max(5).optional(),
      anexosParcelas: z.array(z.object({
        numero: z.number().int().positive(),
        anexos: z.array(z.object({
          nome: z.string().max(180),
          storagePath: z.string().max(255),
          tipo: z.string().max(40).optional(),
        })).max(5),
      })).max(60).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      if (input.tipo === "receber" && !input.fazendaOrigemId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FIN_FAZENDA_OBRIGATORIA });
      }
      if (Math.round((input.parcelas[0]?.valorOriginal ?? 0) * 100) !== Math.round(input.valorOriginal * 100)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "O valor do banco fica em uma parcela só." });
      }
      const origem = origemTituloManualIdempotente(input.tipo, input.idempotencyKey);
      if (!origem.ok) throw new TRPCError({ code: "BAD_REQUEST", message: origem.message });
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO);
      await donoDaOperacao(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO);
      const { idempotencyKey, formaPagamento, contaRecebimentoId, dataLiquidacao, anexos, anexosParcelas, ...dados } = input;
      const criado = await gravarFinanceiro(() => financeiroNucleoService.criarTitulo(acesso.titularUserId, {
        ...dados,
        origemTipo: origem.origemTipo,
        origemId: origem.origemId,
        origemItemChave: origem.origemItemChave,
      }, sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO)));
      let movimentoLiquidadoId = 0;
      try {
        const detalhe = await gravarFinanceiro(() => financeiroNucleoService.detalheTitulo(
          acesso.titularUserId,
          criado.id,
          acesso,
        ));
        const parcela = detalhe.parcelas[0];
        if (!parcela || detalhe.parcelas.length !== 1) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "O valor do banco fica em uma parcela só." });
        }
        const liquidacao = {
          contaId: contaRecebimentoId,
          dataLiquidacao,
          valorMovimentado: input.valorOriginal,
          idempotencyKey: `ext-${idempotencyKey}`.slice(0, 80),
          formaPagamento: formaPagamento ?? null,
          alocacoes: [{ parcelaId: parcela.id, principalLiquidado: input.valorOriginal }],
        };
        const liquidado = input.tipo === "pagar"
          ? await gravarFinanceiro(() => financeiroNucleoService.criarPagamento(
            acesso.titularUserId,
            liquidacao,
            sessaoFinanceiro(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO),
          ))
          : await gravarFinanceiro(() => financeiroNucleoService.criarRecebimento(
            acesso.titularUserId,
            liquidacao,
            sessaoFinanceiro(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO),
          ));
        movimentoLiquidadoId = liquidado.movimentoId;
      } catch (erro) {
        if (!criado.idempotente) {
          try {
            await gravarFinanceiro(() => financeiroNucleoService.cancelarTitulo(
              acesso.titularUserId,
              criado.id,
              "O pagamento do extrato não entrou.",
            ));
          } catch {
            // O título fica para o estorno manual se o cancelamento também falhar.
          }
        }
        throw erro;
      }
      try {
        const complemento = await lembrarComplementoReceita(
          acesso.titularUserId,
          criado.id,
          formaPagamento,
          contaRecebimentoId,
          anexos,
          anexosParcelas,
        );
        return { ...criado, ...complemento, movimentoId: movimentoLiquidadoId };
      } catch {
        return { ...criado, formaSalva: false, contaSalva: false, anexosSalvos: 0, movimentoId: movimentoLiquidadoId };
      }
    }),

  receitaAnexoGuardar: protectedProcedure
    .input(z.object({
      nome: z.string().min(1).max(180),
      mime: z.string().max(80),
      dados: z.string().min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO);
      try {
        const storagePath = await guardarAnexoReceita(input.mime, input.dados, input.nome);
        return { nome: input.nome, storagePath };
      } catch (erro) {
        const message = erro instanceof Error ? erro.message : "Não foi possível guardar o anexo.";
        throw new TRPCError({ code: "BAD_REQUEST", message });
      }
    }),

  titulosComplementoReceita: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      parcelaId: z.number().int().positive().optional(),
    }))
    .query(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_VER_FINANCEIRO);
      try {
        return await lerComplementoReceita(acesso.titularUserId, input.tituloId, input.parcelaId);
      } catch {
        return { formaPagamento: null, contaRecebimentoId: null, anexos: [], anexosParcela: [], anexosDasParcelas: [] };
      }
    }),

  titulosCancelar: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      motivo: z.string().max(180).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.cancelarTitulo(
        acesso.titularUserId,
        input.tituloId,
        input.motivo?.trim() || "Excluído na lista",
      ));
    }),

  titulosDefinirParcelas: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      parcelas: z.array(parcelaInput).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.definirParcelas(
        acesso.titularUserId,
        input.tituloId,
        input.parcelas,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
    }),

  titulosAtualizarParcelaReceita: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      parcelaId: z.number().int().positive(),
      descricao: z.string().min(1).max(255),
      observacoes: z.string().max(2000).optional().nullable(),
      valorParcela: z.number().positive(),
      vencimento: z.string().min(8).max(10),
      categoriaId: z.number().int().positive().optional().nullable(),
      centroCustoId: z.number().int().positive().optional().nullable(),
      formaPagamento: z.string().max(40).optional().nullable(),
      contaRecebimentoId: z.number().int().positive().optional().nullable(),
      anexos: z.array(z.object({
        nome: z.string().max(180),
        storagePath: z.string().max(255),
        tipo: z.string().max(40).optional(),
      })).max(5).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      const { formaPagamento, contaRecebimentoId, anexos, ...dados } = input;
      const salvo = await gravarFinanceiro(() => financeiroNucleoService.atualizarParcelaReceita(
        acesso.titularUserId,
        dados,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
      try {
        const guardado = salvo.parcelaComRecebimento
          ? await lerComplementoReceita(acesso.titularUserId, input.tituloId)
          : null;
        const complemento = await substituirComplementoReceita(
          acesso.titularUserId,
          input.tituloId,
          guardado ? guardado.formaPagamento : formaPagamento,
          guardado ? guardado.contaRecebimentoId : contaRecebimentoId,
          anexos,
          salvo.anexoNoLancamento ? null : input.parcelaId,
        );
        return { ...salvo, ...complemento };
      } catch {
        return { ...salvo, formaSalva: false, contaSalva: false, anexosSalvos: 0 };
      }
    }),

  titulosExcluirParcelaReceita: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      parcelaId: z.number().int().positive(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.excluirParcelaReceita(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
    }),

  titulosExcluirLancamentoReceita: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      const salvo = await gravarFinanceiro(() => financeiroNucleoService.excluirLancamentoReceita(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
      try {
        await apagarAnexosDoTitulo(acesso.titularUserId, input.tituloId);
      } catch {
        return salvo;
      }
      return salvo;
    }),

  titulosAtualizarLancamentoReceita: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      descricao: z.string().min(1).max(255),
      pessoaId: z.number().int().positive(),
      dataCompetencia: z.string().min(8).max(10),
      valorOriginal: z.number().positive(),
      quantidadeParcelas: z.number().int().min(1).max(60),
      fazendaOrigemId: z.number().int().positive(),
      itens: z.array(z.object({
        valor: z.number().positive(),
        categoriaId: z.number().int().positive(),
        centroCustoId: z.number().int().positive().optional().nullable(),
      })).min(1),
      anexos: z.array(z.object({
        nome: z.string().max(180),
        storagePath: z.string().max(255),
        tipo: z.string().max(40).optional(),
      })).max(5).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      const { anexos, ...dados } = input;
      const salvo = await gravarFinanceiro(() => financeiroNucleoService.atualizarLancamentoReceita(
        acesso.titularUserId,
        dados,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
      if (anexos === undefined) return { ...salvo, anexosSalvos: 0 };
      try {
        const atual = await lerComplementoReceita(acesso.titularUserId, input.tituloId);
        const complemento = await substituirComplementoReceita(
          acesso.titularUserId,
          input.tituloId,
          atual.formaPagamento,
          atual.contaRecebimentoId,
          anexos,
        );
        return { ...salvo, anexosSalvos: complemento.anexosSalvos };
      } catch {
        return { ...salvo, anexosSalvos: -1 };
      }
    }),

  titulosApropriar: protectedProcedure
    .input(z.object({
      tituloId: z.number().int().positive(),
      itens: z.array(z.object({
        valor: z.number().positive(),
        fazendaId: z.number().int().positive().optional().nullable(),
        categoriaId: z.number().int().positive().optional().nullable(),
        centroCustoId: z.number().int().positive().optional().nullable(),
        origemDetalheTipo: z.string().max(40).optional().nullable(),
        origemDetalheId: z.number().int().positive().optional().nullable(),
        observacoes: z.string().optional().nullable(),
      })),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.apropriar(
        acesso.titularUserId,
        input.tituloId,
        input.itens,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
    }),

  liquidacaoPagar: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      dataLiquidacao: z.string().min(8),
      valorMovimentado: z.number().positive(),
      idempotencyKey: z.string().min(1).max(80),
      formaPagamento: z.string().max(40).optional().nullable(),
      referencia: z.string().max(80).optional().nullable(),
      observacoes: z.string().optional().nullable(),
      alocacoes: z.array(alocacaoInput).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.criarPagamento(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO),
      ));
    }),

  liquidacaoReceber: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      dataLiquidacao: z.string().min(8),
      valorMovimentado: z.number().positive(),
      idempotencyKey: z.string().min(1).max(80),
      formaPagamento: z.string().max(40).optional().nullable(),
      referencia: z.string().max(80).optional().nullable(),
      observacoes: z.string().optional().nullable(),
      alocacoes: z.array(alocacaoInput).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.criarRecebimento(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO),
      ));
    }),

  liquidacaoEstornar: protectedProcedure
    .input(z.object({
      liquidacaoId: z.number().int().positive(),
      idempotencyKey: z.string().min(1).max(80),
      dataLiquidacao: z.string().min(8),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_ESTORNAR_FINANCEIRO);
      const resultado = await gravarFinanceiro(() => financeiroNucleoService.estornarLiquidacao(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_ESTORNAR_FINANCEIRO),
      ));
      await gravarFinanceiro(() => soltarConciliacaoDaLiquidacao(acesso.titularUserId, input.liquidacaoId));
      return resultado;
    }),

  transferenciaCreate: protectedProcedure
    .input(z.object({
      contaOrigemId: z.number().int().positive(),
      contaDestinoId: z.number().int().positive(),
      dataTransferencia: z.string().min(8),
      valor: z.number().positive(),
      idempotencyKey: z.string().min(1).max(80),
      descricao: z.string().max(255).optional().nullable(),
      referencia: z.string().max(80).optional().nullable(),
      observacoes: z.string().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.criarTransferencia(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO, true),
      ));
    }),

  lancamentoAvulsoCreate: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      dataMovimento: z.string().min(8),
      direcao: z.enum(["entrada", "saida"]),
      valor: z.number().positive(),
      descricao: z.string().min(1).max(255),
      contrapartePessoaId: z.number().int().positive().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO, true);
      return gravarFinanceiro(() => financeiroNucleoService.criarLancamentoAvulso(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO, true),
      ));
    }),

  transferenciaEstornar: protectedProcedure
    .input(z.object({
      transferenciaId: z.number().int().positive(),
      idempotencyKey: z.string().min(1).max(80),
      dataTransferencia: z.string().min(8),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_ESTORNAR_FINANCEIRO, true);
      const resultado = await gravarFinanceiro(() => financeiroNucleoService.estornarTransferencia(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_ESTORNAR_FINANCEIRO, true),
      ));
      await gravarFinanceiro(() => soltarConciliacaoDaTransferencia(acesso.titularUserId, input.transferenciaId));
      return resultado;
    }),

  movimentosExtrato: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      de: z.string().optional(),
      ate: z.string().optional(),
    }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      if (acesso.papel !== "principal") {
        throw new TRPCError({ code: "FORBIDDEN", message: MSG_EXTRATO_SO_PRINCIPAL });
      }
      return gravarFinanceiro(() => financeiroNucleoService.extrato(
        acesso.titularUserId,
        input.contaId,
        input.de,
        input.ate,
        sessaoFinanceiro(ctx, PERMISSAO_VER_FINANCEIRO, true),
      ));
    }),

  extratoBancoListar: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      de: z.string().optional(),
      ate: z.string().optional(),
    }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      if (acesso.papel !== "principal") {
        throw new TRPCError({ code: "FORBIDDEN", message: MSG_EXTRATO_SO_PRINCIPAL });
      }
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await listarExtratoBanco(acesso.titularUserId, input.contaId, input.de, input.ate);
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoPrevia: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      nomeArquivo: z.string().min(1).max(180),
      texto: z.string().min(1).max(1_000_000),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_VER_FINANCEIRO, true);
      const conta = await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await previaExtratoBanco(
          acesso.titularUserId,
          conta.id,
          conta.numeroConta,
          input.texto,
          input.nomeArquivo,
        );
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoImportar: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      nomeArquivo: z.string().min(1).max(180),
      texto: z.string().min(1).max(1_000_000),
      saldoFinal: z.string().max(40).optional(),
      dataSaldoFinal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO, true);
      const conta = await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      const saldoInformado = input.saldoFinal?.trim() ?? "";
      const saldoNumero = saldoInformado ? lerSaldoInicialExtrato(saldoInformado) : null;
      if (saldoInformado && (saldoNumero == null || !input.dataSaldoFinal || !diaSeguinteExtrato(input.dataSaldoFinal))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o saldo do banco no fim do extrato." });
      }
      try {
        const jaTinhaExtrato = await contaTemLinhasExtratoBanco(acesso.titularUserId, conta.id);
        const resultado = await importarExtratoBanco(
          acesso.titularUserId,
          conta.id,
          conta.numeroConta,
          input.texto,
          input.nomeArquivo,
        );
        if (!jaTinhaExtrato && saldoNumero != null && input.dataSaldoFinal) {
          await gravarFinanceiro(() => financeiroNucleoService.definirSaldoInicialPeloExtrato(
            acesso.titularUserId,
            conta.id,
            saldoNumero,
            input.dataSaldoFinal!,
            sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO, true),
          ));
        }
        return resultado;
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoVinculos: protectedProcedure
    .input(z.object({ contaId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      if (acesso.papel !== "principal") {
        throw new TRPCError({ code: "FORBIDDEN", message: MSG_EXTRATO_SO_PRINCIPAL });
      }
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      return vinculosExtratoBanco(acesso.titularUserId, input.contaId);
    }),

  extratoBancoConciliar: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      linhaBancoId: z.number().int().positive(),
      movimentoId: z.number().int().positive(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO, true);
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await conciliarExtratoBanco(acesso.titularUserId, input.contaId, input.linhaBancoId, input.movimentoId);
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoConciliarTitulos: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      linhaBancoId: z.number().int().positive(),
      parcelas: z.array(z.object({
        tituloId: z.number().int().positive(),
        parcelaId: z.number().int().positive(),
      })).min(1).max(40),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO, true);
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await conciliarTitulosDaLinhaBanco({
          userId: acesso.titularUserId,
          contaId: input.contaId,
          linhaBancoId: input.linhaBancoId,
          parcelas: input.parcelas,
          acesso,
          sessao: sessaoFinanceiro(ctx, PERMISSAO_CONFIRMAR_FINANCEIRO, true),
        });
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoNaoLancar: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      linhaBancoId: z.number().int().positive(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO, true);
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await naoLancarLinhaExtratoBanco(acesso.titularUserId, input.contaId, input.linhaBancoId);
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoVoltarPendente: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      linhaBancoId: z.number().int().positive(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO, true);
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await voltarLinhaExtratoBanco(acesso.titularUserId, input.contaId, input.linhaBancoId);
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  extratoBancoDesfazer: protectedProcedure
    .input(z.object({
      contaId: z.number().int().positive(),
      movimentoId: z.number().int().positive(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO, true);
      await gravarFinanceiro(() => financeiroNucleoService.obterConta(acesso.titularUserId, input.contaId));
      try {
        return await desfazerConciliacaoExtratoBanco(acesso.titularUserId, input.contaId, input.movimentoId);
      } catch (error) {
        if (error instanceof ExtratoBancoErro) throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        throw error;
      }
    }),

  relatorioFinanceiro: protectedProcedure
    .input(z.object({
      de: z.string().min(8),
      ate: z.string().min(8),
      fazendaId: z.number().int().positive().optional().nullable(),
      contaId: z.number().int().positive().optional().nullable(),
    }))
    .query(async ({ ctx, input }) => {
      const acesso = await titularDaConsulta(ctx);
      if (input.fazendaId && acesso.papel !== "principal" && !acesso.fazendaIds.includes(input.fazendaId)) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
      }
      return gravarFinanceiro(() => financeiroNucleoService.relatorioFinanceiro(acesso.titularUserId, input, acesso));
    }),

  categoriasList: protectedProcedure.query(async ({ ctx }) => {
    const acesso = await titularDaConsulta(ctx);
    return gravarFinanceiro(() => financeiroNucleoService.listarCategorias(acesso.titularUserId));
  }),

  categoriasCreate: protectedProcedure
    .input(z.object({
      nome: z.string().min(1).max(120),
      tipo: z.enum(["entrada", "saida"]),
      categoriaPaiId: z.number().int().positive().optional().nullable(),
      chaveSistema: z.string().max(60).optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.criarCategoria(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO),
      ));
    }),

  categoriasInativar: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.inativarCategoria(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),

  categoriasRenomear: protectedProcedure
    .input(z.object({
      id: z.number().int().positive(),
      nome: z.string().min(1).max(120),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.renomearSubcategoria(
        acesso.titularUserId,
        input.id,
        input.nome,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
    }),

  categoriasDeleteCheck: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.conferirExclusaoSubcategoria(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),

  categoriasExcluir: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.excluirSubcategoria(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),

  centrosList: protectedProcedure.query(async ({ ctx }) => {
    const acesso = await titularDaConsulta(ctx);
    return gravarFinanceiro(() => financeiroNucleoService.listarCentrosCusto(acesso.titularUserId, acesso));
  }),

  centrosCreate: protectedProcedure
    .input(z.object({
      nome: z.string().min(1).max(120),
      fazendaId: z.number().int().positive().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_CRIAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.criarCentroCusto(
        acesso.titularUserId,
        input,
        sessaoFinanceiro(ctx, PERMISSAO_CRIAR_FINANCEIRO),
      ));
    }),

  centrosInativar: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.inativarCentroCusto(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),

  centrosRenomear: protectedProcedure
    .input(z.object({
      id: z.number().int().positive(),
      nome: z.string().min(1).max(120),
    }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_EDITAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.renomearCentroCusto(
        acesso.titularUserId,
        input.id,
        input.nome,
        sessaoFinanceiro(ctx, PERMISSAO_EDITAR_FINANCEIRO),
      ));
    }),

  centrosReativar: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.reativarCentroCusto(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),

  centrosDeleteCheck: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.conferirExclusaoCentroCusto(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),

  centrosExcluir: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await donoDaOperacao(ctx, PERMISSAO_INATIVAR_FINANCEIRO);
      return gravarFinanceiro(() => financeiroNucleoService.excluirCentroCusto(
        acesso.titularUserId,
        input.id,
        sessaoFinanceiro(ctx, PERMISSAO_INATIVAR_FINANCEIRO),
      ));
    }),
});
