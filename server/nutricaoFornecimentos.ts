import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  animais,
  estoque,
  estoqueMovimentacoes,
  lotes,
  nutricaoBatidas,
  nutricaoDietaIngredientes,
  nutricaoCochos,
  nutricaoDietas,
  nutricaoFornecimentoIngredientes,
  nutricaoFornecimentos,
  nutricaoPlanejamentos,
} from "../drizzle/schema";
import { produtoControlaSaldo } from "../shared/estoqueControle";
import { recusarSeDeadlockEstoque } from "./estoqueConcorrencia";
import { exigirFazendaAtiva } from "./fazendaSituacao";
import {
  calcularPreviewFornecimento,
  MSG_FORN_BATIDA_SALDO,
  MSG_FORN_JA_ESTORNADO,
  MSG_FORN_MOTIVO,
  MSG_FORN_NAO_EDITAR,
  MSG_FORN_NAO_ENCONTRADO,
  MSG_FORN_SALDO,
  MSG_FORN_SALDO_DIETA,
  NUTRICAO_FORN_MANEJO,
  NUTRICAO_FORN_TIPO_SAIDA,
  normalizarHoraFornecimento,
  oferecidoPorCabeca,
  planejamentoVigenteNaData,
  validarFornecimentoInput,
  formatarIdentificacaoCocho,
  type NutricaoFornBatidaRef,
  type NutricaoFornEstoqueRef,
  type NutricaoFornInput,
  type NutricaoFornPlanejamentoRef,
  type NutricaoFornStatus,
} from "../shared/nutricaoFornecimentos";
import {
  calcularQuantidadeDistribuidaKg,
  calcularSaldoBatida,
} from "../shared/nutricaoBatidas";
import type { NutricaoCochoRef } from "../shared/nutricaoCochos";
import {
  formatarMetaPlan,
  hojeISODateLocal,
  normalizarDataCivil,
  origemNormalizada,
  type NutricaoPlanDietaRef,
  type NutricaoPlanLoteRef,
} from "../shared/nutricaoPlanejamento";
import { custoMedioFonteTecnica } from "../shared/estoqueCapital";
import { db as dbPadrao } from "./db";
import { aplicarPatchSaldoNoTx, executorPatchDrizzle } from "./estoqueSaldoTx";
import { assertFazendaDoUsuario } from "./manejoContexto";
import {
  exigirProdutoDaFazenda,
  MSG_NUTRICAO_FAZENDA,
  MSG_NUTRICAO_SEM_SESSAO,
  resolverDonoNutricao,
  autorizarNutricaoNaTransacao,
  avisarTravaPlano,
  avisarTravaLeitura,
  type SessaoNutricao,
} from "./nutricaoOperacaoAutorizada";
import { conteudoCanonicoFornecimento } from "../shared/nutricaoIdempotencia";
import { MSG_NUTRICAO_SEM_IDEMPOTENCIA } from "../shared/nutricaoIdempotencia";
import {
  buscarConfirmacaoPorChave,
  confirmarEmAndamento,
  ehChaveDuplicada,
  exigirEstruturaIdempotente,
  exigirIdempotenciaOuRecusar,
  gravarChaveNutricao,
  prepararChaveNutricao,
  responderConfirmacaoRepetida,
} from "./nutricaoIdempotenciaMysql";

let bancoFornecimentos: typeof dbPadrao = dbPadrao;

/** Teste isolado aponta o serviço para um MySQL descartável. Null devolve o banco do processo. */
export function definirBancoNutricaoFornecimentos(banco: typeof dbPadrao | null) {
  bancoFornecimentos = banco ?? dbPadrao;
}

export type FornPersistido = {
  id: number;
  userId: number;
  fazendaId: number;
  loteId: number;
  planejamentoId: number | null;
  cochoId: number | null;
  cochoNomeSnapshot: string | null;
  tipoOrigem: string;
  produtoId: number | null;
  dietaId: number | null;
  origemOperacional: string;
  batidaId: number | null;
  data: string;
  hora: string | null;
  quantidadeFornecidaKg: string;
  populacaoSnapshot: number;
  origemNomeSnapshot: string | null;
  custoUnitarioSnapshot: string | null;
  custoTotalSnapshot: string | null;
  custoPorKgSnapshot: string | null;
  custoCompleto: boolean;
  planejamentoMetaSnapshot: string | null;
  planejamentoModalidadeSnapshot: string | null;
  planejamentoNecessidadeKgSnapshot: string | null;
  observacoes: string | null;
  status: NutricaoFornStatus;
  motivoEstorno: string | null;
  observacaoEstorno: string | null;
  estornadoEm?: Date | string | null;
};

export type FornIngPersistido = {
  fornecimentoId: number;
  produtoId: number;
  produtoNomeSnapshot: string | null;
  quantidadeKg: string;
  quantidadeUnidade: string;
  unidadeSnapshot: string | null;
  proporcaoSnapshot: string | null;
  custoUnitarioSnapshot: string | null;
  custoTotalSnapshot: string | null;
  custoConhecido: boolean;
  ordem: number;
};

export type FornMovPersistido = {
  id: number;
  fornecimentoId: number;
  estoqueId: number;
  quantidade: string;
  valorEstoqueMovimentado?: string | null;
  tipo: string | null;
  status: string;
  produtoNome?: string | null;
  unidadeEstoqueSnapshot?: string | null;
  conteudoPorUnidadeSnapshot?: string | null;
  unidadeConteudoSnapshot?: string | null;
  quantidadeFisicaSnapshot?: string | null;
  unidadeFisicaSnapshot?: string | null;
};

export type FornTx = {
  insertFornecimento(row: Omit<FornPersistido, "id">): Promise<number>;
  insertIngredientes(rows: FornIngPersistido[]): Promise<void>;
  debitarEstoque(estoqueId: number, quantidadeUnidade: number, fazendaId?: number): Promise<{ valorEstoqueMovimentado: string | null; usaCapital: boolean }>;
  insertSaida(row: {
    fornecimentoId: number;
    grupoId: string;
    estoqueId: number;
    fazendaId: number;
    userId: number;
    registradoPor: string;
    data: string;
    quantidadeUnidade: number;
    valorTotal?: number | null;
    valorEstoqueMovimentado?: string | null;
    destino?: string | null;
    unidadeEstoqueSnapshot?: string | null;
    conteudoPorUnidadeSnapshot?: string | number | null;
    unidadeConteudoSnapshot?: string | null;
    quantidadeFisicaSnapshot?: string | number | null;
    unidadeFisicaSnapshot?: string | null;
  }): Promise<number>;
  listMovimentacoesAtivas(fornecimentoId: number): Promise<FornMovPersistido[]>;
  marcarEstornadas(ids: number[]): Promise<void>;
  insertEstorno(row: {
    fornecimentoId: number;
    grupoId: string;
    originalGrupoId: string;
    estoqueId: number;
    fazendaId: number;
    userId: number;
    registradoPor: string;
    data: string;
    quantidadeUnidade: number;
    motivo: string;
    unidadeEstoqueSnapshot?: string | null;
    conteudoPorUnidadeSnapshot?: string | number | null;
    unidadeConteudoSnapshot?: string | null;
    quantidadeFisicaSnapshot?: string | number | null;
    unidadeFisicaSnapshot?: string | null;
  }): Promise<void>;
  creditarEstoque(estoqueId: number, quantidadeUnidade: number, valorSnapshot?: string | null, fazendaId?: number): Promise<void>;
  setEstornado(id: number, patch: { motivoEstorno: string; observacaoEstorno: string | null; estornadoPorUserId: number }): Promise<void>;
  lockBatida(id: number): Promise<NutricaoFornBatidaRef | null>;
  revalidar?(sessao: SessaoNutricao, fazendaId: number, donoEsperado: number): Promise<void>;
  travarFornecimento?(id: number): Promise<{ status: string; userId: number; fazendaId: number } | null>;
  exigirIdempotencia?(): Promise<void>;
  gravarChave?(id: number, userId: number, chave: string, hash: string): Promise<void>;
  travarPlanejamento?(userId: number, id: number): Promise<NutricaoFornPlanejamentoRef | null>;
  lerDietaTravada?(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null>;
  listarProdutosTravados?(fazendaId: number, produtoIds: number[]): Promise<NutricaoFornEstoqueRef[]>;
};

export type FornStore = {
  assertFazenda(userId: number, fazendaId: number): Promise<void>;
  getLote(userId: number, loteId: number): Promise<NutricaoPlanLoteRef | null>;
  listAnimaisAtivosLote(userId: number, loteId: number): Promise<number[]>;
  listProdutosFazenda(fazendaId: number): Promise<NutricaoFornEstoqueRef[]>;
  getDieta(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null>;
  getPlanejamento(userId: number, id: number): Promise<NutricaoFornPlanejamentoRef | null>;
  getCocho(userId: number, id: number): Promise<NutricaoCochoRef | null>;
  getBatida(userId: number, id: number): Promise<NutricaoFornBatidaRef | null>;
  listPlanejamentosLote(userId: number, fazendaId: number, loteId: number): Promise<NutricaoFornPlanejamentoRef[]>;
  lerPreviaConsistente?(userId: number, input: NutricaoFornInput): Promise<{
    lote: NutricaoPlanLoteRef | null;
    produto: NutricaoFornEstoqueRef | null;
    dieta: NutricaoPlanDietaRef | null;
    planejamento: NutricaoFornPlanejamentoRef | null;
    produtos: NutricaoFornEstoqueRef[];
    cocho: NutricaoCochoRef | null;
    batida: NutricaoFornBatidaRef | null;
    animalIds: number[];
  }>;
  find(userId: number, id: number): Promise<FornPersistido | null>;
  findPorId?(id: number): Promise<FornPersistido | null>;
  list(userId: number, fazendaId: number): Promise<FornPersistido[]>;
  listIngredientes(fornecimentoId: number): Promise<FornIngPersistido[]>;
  listMovimentacoes(fornecimentoId: number): Promise<FornMovPersistido[]>;
  transaction<T>(fn: (tx: FornTx) => Promise<T>): Promise<T>;
};

function toTrpc(message: string, code: "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

export function createNutricaoFornecimentosService(store: FornStore) {
  async function ctxDe(userId: number, input: NutricaoFornInput) {
    const lote = await store.getLote(userId, input.loteId);
    const origem = origemNormalizada(input);
    const produtos = await store.listProdutosFazenda(input.fazendaId);
    const produto = origem.produtoId ? produtos.find(p => p.produtoId === origem.produtoId) ?? null : null;
    const dieta = origem.dietaId ? await store.getDieta(userId, origem.dietaId) : null;
    const planejamento = input.planejamentoId
      ? await store.getPlanejamento(userId, input.planejamentoId)
      : null;
    const cocho = Number(input.cochoId) > 0
      ? await store.getCocho(userId, Number(input.cochoId))
      : null;
    const batida = Number(input.batidaId) > 0
      ? await store.getBatida(userId, Number(input.batidaId))
      : null;
    return { lote, produto, dieta, planejamento, produtos, cocho, batida };
  }

  async function previewDe(userId: number, input: NutricaoFornInput, hojeISO: string, pularAssert = false) {
    if (!pularAssert) await store.assertFazenda(userId, input.fazendaId);
    const ctx = await ctxDe(userId, input);
    const check = validarFornecimentoInput(input, { ...ctx, hojeISO });
    const animalIds = ctx.lote ? await store.listAnimaisAtivosLote(userId, input.loteId) : [];
    const produtosPorId = new Map(ctx.produtos.map(p => [p.produtoId, p]));
    const preview = calcularPreviewFornecimento({
      quantidadeKg: input.quantidadeFornecidaKg,
      tipoOrigem: input.tipoOrigem,
      animalIds,
      produto: ctx.produto,
      dieta: ctx.dieta,
      produtosPorId,
      planejamento: ctx.planejamento,
      origemOperacional: input.origemOperacional,
      batida: ctx.batida,
    });
    return { check, preview, ctx, animalIds };
  }

  async function donoConsulta(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
    if (!sessao) {
      await store.assertFazenda(userId, fazendaId);
      return userId;
    }
    return (await resolverDonoNutricao(userId, fazendaId, sessao, bancoFornecimentos)).dono;
  }

  return {
    async listar(
      userId: number,
      input: {
        fazendaId: number;
        loteId?: number;
        tipoOrigem?: string;
        status?: NutricaoFornStatus;
        dataInicio?: string;
        dataFim?: string;
      },
      sessao?: SessaoNutricao,
    ) {
      const dono = await donoConsulta(userId, input.fazendaId, sessao);
      let rows = await store.list(dono, input.fazendaId);
      if (input.loteId) rows = rows.filter(r => r.loteId === input.loteId);
      if (input.tipoOrigem) rows = rows.filter(r => r.tipoOrigem === input.tipoOrigem);
      if (input.status) rows = rows.filter(r => r.status === input.status);
      if (input.dataInicio) rows = rows.filter(r => r.data >= input.dataInicio!);
      if (input.dataFim) rows = rows.filter(r => r.data <= input.dataFim!);
      const out = [];
      for (const row of rows) {
        const lote = await store.getLote(dono, row.loteId);
        out.push({
          ...row,
          loteNome: lote?.nome ?? `Lote ${row.loteId}`,
          oferecidoPorCabeca: oferecidoPorCabeca(Number(row.quantidadeFornecidaKg), row.populacaoSnapshot),
        });
      }
      return out;
    },

    async obter(userId: number, id: number, sessao?: SessaoNutricao) {
      let row: FornPersistido | null;
      let dono = userId;
      if (sessao) {
        if (!store.findPorId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
        row = await store.findPorId(id);
        if (!row) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
        dono = await donoConsulta(userId, row.fazendaId, sessao);
        if (row.userId !== dono) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
      } else {
        row = await store.find(userId, id);
        if (!row) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
        await store.assertFazenda(userId, row.fazendaId);
      }
      const lote = await store.getLote(dono, row.loteId);
      const ingredientes = await store.listIngredientes(row.id);
      const movimentacoes = await store.listMovimentacoes(row.id);
      const produtos = await store.listProdutosFazenda(row.fazendaId);
      const nomePorEstoque = new Map(produtos.map(p => [p.estoqueId, p.nome]));
      return {
        ...row,
        loteNome: lote?.nome ?? `Lote ${row.loteId}`,
        oferecidoPorCabeca: oferecidoPorCabeca(Number(row.quantidadeFornecidaKg), row.populacaoSnapshot),
        ingredientes,
        movimentacoes: movimentacoes.map(m => ({
          ...m,
          produtoNome: m.produtoNome ?? nomePorEstoque.get(m.estoqueId) ?? `Estoque ${m.estoqueId}`,
        })),
      };
    },

    async listarPlanejamentos(userId: number, fazendaId: number, loteId: number, data: string, sessao?: SessaoNutricao) {
      const dono = await donoConsulta(userId, fazendaId, sessao);
      const todos = await store.listPlanejamentosLote(dono, fazendaId, loteId);
      return todos.filter(p => planejamentoVigenteNaData(p, data));
    },

    async preview(userId: number, input: NutricaoFornInput, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (!sessao) {
        const { check, preview } = await previewDe(userId, input, hojeISO);
        return { ok: check.ok, message: check.ok ? null : check.message, preview };
      }
      const dono = await donoConsulta(userId, input.fazendaId, sessao);
      if (!store.lerPreviaConsistente) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
      }
      const ctx = await store.lerPreviaConsistente(dono, input);
      const check = validarFornecimentoInput(input, { ...ctx, hojeISO });
      const preview = calcularPreviewFornecimento({
        quantidadeKg: input.quantidadeFornecidaKg,
        tipoOrigem: input.tipoOrigem,
        animalIds: ctx.animalIds,
        produto: ctx.produto,
        dieta: ctx.dieta,
        produtosPorId: new Map(ctx.produtos.map(p => [p.produtoId, p])),
        planejamento: ctx.planejamento,
        origemOperacional: input.origemOperacional,
        batida: ctx.batida,
      });
      return { ok: check.ok, message: check.ok ? null : check.message, preview };
    },

    async confirmar(
      userId: number,
      registradoPor: string,
      input: NutricaoFornInput,
      hojeISO = hojeISODateLocal(),
      sessao?: SessaoNutricao,
    ) {
      const { dono } = await resolverDonoNutricao(userId, input.fazendaId, sessao, bancoFornecimentos);
      const preparada = sessao
        ? prepararChaveNutricao("forn", input.chaveOperacao, conteudoCanonicoFornecimento(input))
        : null;
      if (preparada) {
        await exigirIdempotenciaOuRecusar(bancoFornecimentos, "nutricao_fornecimentos");
        const ja = await buscarConfirmacaoPorChave(
          bancoFornecimentos, "nutricao_fornecimentos", dono, preparada.chave,
        );
        if (ja) return responderConfirmacaoRepetida(ja, preparada.hash);
      }
      const { check, preview, ctx, animalIds } = await previewDe(dono, input, hojeISO, Boolean(sessao));
      if (!check.ok) toTrpc(check.message);
      if (!preview.podeConfirmar) toTrpc(preview.motivoBloqueio ?? MSG_FORN_SALDO);
      const origem = origemNormalizada(input);
      const op = input.origemOperacional === "batida" ? "batida" : "direta";

      let id: number;
      try {
      id = await store.transaction(async tx => {
        if (sessao) {
          if (!tx.revalidar || !tx.exigirIdempotencia || !tx.gravarChave) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_IDEMPOTENCIA });
          }
          await tx.revalidar(sessao, input.fazendaId, dono);
          await tx.exigirIdempotencia();
        }
        let foto = preview;
        let dietaUsada = ctx.dieta;
        if (sessao && Number(input.planejamentoId) > 0) {
          if (!tx.travarPlanejamento || !tx.lerDietaTravada || !tx.listarProdutosTravados) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
          }
          const planoTravado = await tx.travarPlanejamento(dono, Number(input.planejamentoId));
          if (op !== "batida" && origem.dietaId) {
            dietaUsada = await tx.lerDietaTravada(dono, origem.dietaId);
          }
          await avisarTravaPlano();
          const produtoIds = op === "batida"
            ? []
            : origem.tipoOrigem === "dieta"
              ? (dietaUsada?.ingredientes ?? []).map(i => i.produtoId)
              : origem.produtoId ? [origem.produtoId] : [];
          const produtosTravados = produtoIds.length
            ? await tx.listarProdutosTravados(input.fazendaId, produtoIds)
            : ctx.produtos;
          const produtoTravado = origem.produtoId
            ? produtosTravados.find(p => p.produtoId === origem.produtoId) ?? null
            : null;
          const checkTx = validarFornecimentoInput(input, {
            ...ctx,
            planejamento: planoTravado,
            dieta: dietaUsada,
            produto: origem.produtoId ? produtoTravado : ctx.produto,
            hojeISO,
          });
          if (!checkTx.ok) toTrpc(checkTx.message);
          foto = calcularPreviewFornecimento({
            quantidadeKg: input.quantidadeFornecidaKg,
            tipoOrigem: input.tipoOrigem,
            animalIds,
            produto: origem.produtoId ? produtoTravado : ctx.produto,
            dieta: dietaUsada,
            produtosPorId: new Map(produtosTravados.map(p => [p.produtoId, p])),
            planejamento: planoTravado,
            origemOperacional: input.origemOperacional,
            batida: ctx.batida,
          });
          if (!foto.podeConfirmar) toTrpc(foto.motivoBloqueio ?? MSG_FORN_SALDO);
        }
        let custo = foto.custo;
        if (op === "batida") {
          const locked = await tx.lockBatida(Number(input.batidaId));
          if (!locked || locked.status !== "confirmado") {
            throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FORN_BATIDA_SALDO });
          }
          if (input.quantidadeFornecidaKg > locked.saldoDisponivelKg + 1e-9) {
            throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FORN_BATIDA_SALDO });
          }
          if (locked.custoCompleto && locked.custoPorKgSnapshot != null) {
            custo = {
              completo: true,
              custoTotal: Number((input.quantidadeFornecidaKg * locked.custoPorKgSnapshot).toFixed(2)),
              custoPorKg: locked.custoPorKgSnapshot,
              mensagem: null,
            };
          } else {
            custo = { completo: false, custoTotal: null, custoPorKg: null, mensagem: "Custo incompleto" };
          }
        }

        const fornId = await tx.insertFornecimento({
          userId: dono,
          fazendaId: input.fazendaId,
          loteId: input.loteId,
          planejamentoId: input.planejamentoId ?? null,
          cochoId: Number(input.cochoId) > 0 ? Number(input.cochoId) : null,
          cochoNomeSnapshot: ctx.cocho
            ? formatarIdentificacaoCocho(ctx.cocho.nome, ctx.cocho.codigo)
            : null,
          tipoOrigem: origem.tipoOrigem ?? input.tipoOrigem,
          produtoId: origem.produtoId,
          dietaId: origem.dietaId,
          origemOperacional: op,
          batidaId: op === "batida" ? Number(input.batidaId) : null,
          data: normalizarDataCivil(input.data)!,
          hora: normalizarHoraFornecimento(input.hora ?? null),
          quantidadeFornecidaKg: String(input.quantidadeFornecidaKg),
          populacaoSnapshot: foto.animaisAtuais,
          origemNomeSnapshot: op === "batida"
            ? (ctx.batida?.dietaNomeSnapshot ?? dietaUsada?.nome ?? "Dieta")
            : origem.tipoOrigem === "dieta" ? (dietaUsada?.nome ?? "Dieta") : (ctx.produto?.nome ?? "Produto"),
          custoUnitarioSnapshot: custo.custoPorKg != null ? String(custo.custoPorKg) : null,
          custoTotalSnapshot: custo.custoTotal != null ? String(custo.custoTotal) : null,
          custoPorKgSnapshot: custo.custoPorKg != null ? String(custo.custoPorKg) : null,
          custoCompleto: custo.completo,
          planejamentoMetaSnapshot: foto.planejamento?.metaLabel ?? null,
          planejamentoModalidadeSnapshot: foto.planejamento?.modalidade ?? null,
          planejamentoNecessidadeKgSnapshot:
            foto.planejamento?.necessidadeKg != null ? String(foto.planejamento.necessidadeKg) : null,
          observacoes: input.observacoes?.trim() || null,
          status: "confirmado",
          motivoEstorno: null,
          observacaoEstorno: null,
        });

        if (preparada) await tx.gravarChave!(fornId, dono, preparada.chave, preparada.hash);

        if (op === "batida") {
          return fornId;
        }

        if (origem.tipoOrigem === "dieta") {
          await tx.insertIngredientes(foto.baixas.map((b, ordem) => ({
            fornecimentoId: fornId,
            produtoId: b.produtoId,
            produtoNomeSnapshot: b.nome,
            quantidadeKg: String(b.quantidadeKg),
            quantidadeUnidade: String(b.quantidadeUnidade),
            unidadeSnapshot: b.unidade,
            proporcaoSnapshot: b.proporcao != null ? String(b.proporcao) : null,
            custoUnitarioSnapshot: b.custoUnitarioPorKg != null ? String(b.custoUnitarioPorKg) : null,
            custoTotalSnapshot: b.custoTotal != null ? String(b.custoTotal) : null,
            custoConhecido: b.custoConhecido,
            ordem,
          })));
        }

        const grupoId = `forn-${fornId}`;
        const baixas = [...foto.baixas].sort((a, b) => (a.estoqueId ?? 0) - (b.estoqueId ?? 0));
        for (const baixa of baixas) {
          if (!(baixa.quantidadeUnidade > 0) || !baixa.estoqueId) {
            throw new TRPCError({ code: "BAD_REQUEST", message: foto.motivoBloqueio ?? MSG_FORN_SALDO_DIETA });
          }
          const saldo = await tx.debitarEstoque(baixa.estoqueId, baixa.quantidadeUnidade, input.fazendaId);
          await tx.insertSaida({
            fornecimentoId: fornId,
            grupoId,
            estoqueId: baixa.estoqueId,
            fazendaId: input.fazendaId,
            userId: dono,
            registradoPor,
            data: normalizarDataCivil(input.data)!,
            quantidadeUnidade: baixa.quantidadeUnidade,
            valorTotal: saldo.usaCapital
              ? (saldo.valorEstoqueMovimentado != null ? Number(saldo.valorEstoqueMovimentado) : baixa.custoTotal)
              : baixa.custoTotal,
            valorEstoqueMovimentado: saldo.valorEstoqueMovimentado,
            destino: ctx.lote?.nome ?? null,
            unidadeEstoqueSnapshot: baixa.snapshotConversao?.unidadeEstoqueSnapshot ?? null,
            conteudoPorUnidadeSnapshot: baixa.snapshotConversao?.conteudoPorUnidadeSnapshot ?? null,
            unidadeConteudoSnapshot: baixa.snapshotConversao?.unidadeConteudoSnapshot ?? null,
            quantidadeFisicaSnapshot: baixa.snapshotConversao?.quantidadeFisicaSnapshot ?? null,
            unidadeFisicaSnapshot: baixa.snapshotConversao?.unidadeFisicaSnapshot ?? null,
          });
        }
        return fornId;
      });
      } catch (erro) {
        if (preparada && ehChaveDuplicada(erro)) {
          const ja = await buscarConfirmacaoPorChave(
            bancoFornecimentos, "nutricao_fornecimentos", dono, preparada.chave,
          );
          if (!ja) confirmarEmAndamento();
          return responderConfirmacaoRepetida(ja, preparada.hash);
        }
        throw erro;
      }

      return { success: true as const, id, repetido: false as const, status: "confirmado" as const };
    },

    async estornar(
      userId: number,
      registradoPor: string,
      input: { id: number; motivo: string; observacao?: string | null },
      hojeISO = hojeISODateLocal(),
      sessao?: SessaoNutricao,
    ) {
      let atual: FornPersistido | null;
      let dono = userId;
      let executor = userId;
      if (sessao) {
        if (!store.findPorId) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
        }
        const bruto = await store.findPorId(input.id);
        if (!bruto) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
        const acesso = await resolverDonoNutricao(userId, bruto.fazendaId, sessao, bancoFornecimentos);
        if (bruto.userId !== acesso.dono) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
        dono = acesso.dono;
        executor = acesso.executor;
        atual = bruto;
      } else {
        atual = await store.find(userId, input.id);
        if (!atual) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
        await store.assertFazenda(userId, atual.fazendaId);
      }
      if (atual.status === "estornado") toTrpc(MSG_FORN_JA_ESTORNADO);
      const motivo = input.motivo.trim();
      if (!motivo) toTrpc(MSG_FORN_MOTIVO);
      const lancamento = atual;

      await store.transaction(async tx => {
        if (sessao) {
          if (!tx.revalidar || !tx.travarFornecimento) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
          }
          await tx.revalidar(sessao, lancamento.fazendaId, dono);
          const locked = await tx.travarFornecimento(lancamento.id);
          if (!locked || locked.userId !== dono) toTrpc(MSG_FORN_NAO_ENCONTRADO, "NOT_FOUND");
          if (locked.fazendaId !== lancamento.fazendaId) {
            throw new TRPCError({ code: "FORBIDDEN", message: MSG_NUTRICAO_FAZENDA });
          }
          if (locked.status === "estornado") toTrpc(MSG_FORN_JA_ESTORNADO);
          await avisarTravaLeitura();
        }
        if (lancamento.origemOperacional === "batida") {
          await tx.setEstornado(lancamento.id, {
            motivoEstorno: motivo.slice(0, 255),
            observacaoEstorno: input.observacao?.trim() || null,
            estornadoPorUserId: executor,
          });
          return;
        }
        const movs = await tx.listMovimentacoesAtivas(lancamento.id);
        if (movs.length === 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Não há movimentações ativas para estornar." });
        }
        const grupoId = `e-forn-${lancamento.id}`;
        const originalGrupoId = `forn-${lancamento.id}`;
        const movsOrdenados = [...movs].sort((a, b) => a.estoqueId - b.estoqueId);
        for (const mov of movsOrdenados) {
          const qtd = Math.abs(Number(mov.quantidade));
          await tx.creditarEstoque(mov.estoqueId, qtd, mov.valorEstoqueMovimentado, lancamento.fazendaId);
          const fisicaOrig = mov.quantidadeFisicaSnapshot == null ? null : Number(mov.quantidadeFisicaSnapshot);
          await tx.insertEstorno({
            fornecimentoId: lancamento.id,
            grupoId,
            originalGrupoId,
            estoqueId: mov.estoqueId,
            fazendaId: lancamento.fazendaId,
            userId: dono,
            registradoPor,
            data: hojeISO,
            quantidadeUnidade: qtd,
            motivo,
            unidadeEstoqueSnapshot: mov.unidadeEstoqueSnapshot ?? null,
            conteudoPorUnidadeSnapshot: mov.conteudoPorUnidadeSnapshot ?? null,
            unidadeConteudoSnapshot: mov.unidadeConteudoSnapshot ?? null,
            quantidadeFisicaSnapshot: fisicaOrig == null || Number.isNaN(fisicaOrig) ? null : Math.abs(fisicaOrig),
            unidadeFisicaSnapshot: mov.unidadeFisicaSnapshot ?? null,
          });
        }
        await tx.marcarEstornadas(movs.map(m => m.id));
        await tx.setEstornado(lancamento.id, {
          motivoEstorno: motivo.slice(0, 255),
          observacaoEstorno: input.observacao?.trim() || null,
          estornadoPorUserId: executor,
        });
      });
      return { success: true as const, status: "estornado" as const };
    },

    recusarEdicao() {
      toTrpc(MSG_FORN_NAO_EDITAR);
    },
  };
}

async function dietaComIngredientes(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null> {
  const [dieta] = await bancoFornecimentos
    .select()
    .from(nutricaoDietas)
    .where(and(eq(nutricaoDietas.id, dietaId), eq(nutricaoDietas.userId, userId)))
    .limit(1);
  if (!dieta) return null;
  const ings = await bancoFornecimentos.select().from(nutricaoDietaIngredientes).where(eq(nutricaoDietaIngredientes.dietaId, dieta.id));
  return {
    id: dieta.id,
    userId: dieta.userId,
    fazendaId: dieta.fazendaId,
    nome: dieta.nome,
    status: dieta.status,
    formaUso: dieta.formaUso ?? null,
    dataInicio: dieta.dataInicio ?? null,
    dataFim: dieta.dataFim ?? null,
    baseQuantidade: Number(dieta.baseQuantidade),
    ingredientes: ings.map(i => ({ produtoId: i.produtoId, quantidadeKg: Number(i.quantidade) })),
  };
}

async function carregarBatidaRef(userId: number, id: number): Promise<NutricaoFornBatidaRef | null> {
  const [row] = await bancoFornecimentos.select().from(nutricaoBatidas).where(and(
    eq(nutricaoBatidas.id, id), eq(nutricaoBatidas.userId, userId),
  )).limit(1);
  if (!row) return null;
  const forns = await bancoFornecimentos.select({
    quantidadeFornecidaKg: nutricaoFornecimentos.quantidadeFornecidaKg,
    status: nutricaoFornecimentos.status,
  }).from(nutricaoFornecimentos).where(eq(nutricaoFornecimentos.batidaId, id));
  const distribuida = calcularQuantidadeDistribuidaKg(
    forns.map(f => ({ quantidadeFornecidaKg: Number(f.quantidadeFornecidaKg), status: f.status })),
  );
  const preparada = Number(row.quantidadePreparadaKg);
  return {
    id: row.id,
    userId: row.userId,
    fazendaId: row.fazendaId,
    dietaId: row.dietaId,
    dietaNomeSnapshot: row.dietaNomeSnapshot ?? "",
    quantidadePreparadaKg: preparada,
    quantidadeDistribuidaKg: distribuida,
    saldoDisponivelKg: calcularSaldoBatida(preparada, distribuida),
    status: row.status,
    custoCompleto: Boolean(row.custoCompleto),
    custoPorKgSnapshot: row.custoKgSnapshot == null ? null : Number(row.custoKgSnapshot),
    custoTotalSnapshot: row.custoTotalSnapshot == null ? null : Number(row.custoTotalSnapshot),
  };
}

function toFornRow(row: typeof nutricaoFornecimentos.$inferSelect): FornPersistido {
  return {
    id: row.id,
    userId: row.userId,
    fazendaId: row.fazendaId,
    loteId: row.loteId,
    planejamentoId: row.planejamentoId ?? null,
    cochoId: row.cochoId ?? null,
    cochoNomeSnapshot: row.cochoNomeSnapshot ?? null,
    tipoOrigem: row.tipoOrigem,
    produtoId: row.produtoId ?? null,
    dietaId: row.dietaId ?? null,
    origemOperacional: row.origemOperacional,
    batidaId: row.batidaId ?? null,
    data: row.data,
    hora: row.hora ?? null,
    quantidadeFornecidaKg: String(row.quantidadeFornecidaKg),
    populacaoSnapshot: row.populacaoSnapshot,
    origemNomeSnapshot: row.origemNomeSnapshot ?? null,
    custoUnitarioSnapshot: row.custoUnitarioSnapshot == null ? null : String(row.custoUnitarioSnapshot),
    custoTotalSnapshot: row.custoTotalSnapshot == null ? null : String(row.custoTotalSnapshot),
    custoPorKgSnapshot: row.custoPorKgSnapshot == null ? null : String(row.custoPorKgSnapshot),
    custoCompleto: Boolean(row.custoCompleto),
    planejamentoMetaSnapshot: row.planejamentoMetaSnapshot ?? null,
    planejamentoModalidadeSnapshot: row.planejamentoModalidadeSnapshot ?? null,
    planejamentoNecessidadeKgSnapshot:
      row.planejamentoNecessidadeKgSnapshot == null ? null : String(row.planejamentoNecessidadeKgSnapshot),
    observacoes: row.observacoes ?? null,
    status: row.status === "estornado" ? "estornado" : "confirmado",
    motivoEstorno: row.motivoEstorno ?? null,
    observacaoEstorno: row.observacaoEstorno ?? null,
    estornadoEm: row.estornadoEm ?? null,
  };
}

export const nutricaoFornecimentosStore: FornStore = {
  async assertFazenda(userId, fazendaId) {
    await assertFazendaDoUsuario(userId, fazendaId);
  },
  async getLote(userId, loteId) {
    const [row] = await bancoFornecimentos.select().from(lotes).where(and(eq(lotes.id, loteId), eq(lotes.userId, userId))).limit(1);
    if (!row) return null;
    return { id: row.id, userId: row.userId, fazendaId: row.fazendaId ?? null, ativo: row.ativo !== false, nome: row.nome };
  },
  async listAnimaisAtivosLote(userId, loteId) {
    const rows = await bancoFornecimentos.select({ id: animais.id }).from(animais).where(and(
      eq(animais.userId, userId), eq(animais.loteId, loteId), eq(animais.status, "ativo"),
    ));
    return rows.map(r => r.id);
  },
  async listProdutosFazenda(fazendaId) {
    const rows = await bancoFornecimentos.select().from(estoque).where(eq(estoque.fazendaId, fazendaId));
    return rows
      .filter(r => r.produtoId != null && r.produtoId > 0 && (r.situacao ?? "ativo") !== "inativo")
      .map(r => ({
        estoqueId: r.id,
        produtoId: Number(r.produtoId),
        nome: r.nome,
        unidade: r.unidade ?? null,
        valorUnitario: custoMedioFonteTecnica({
          quantidade: r.quantidade,
          valorUnitario: r.valorUnitario,
          valorTotalEstoque: r.valorTotalEstoque,
          capitalInicializadoEm: r.capitalInicializadoEm,
        }) ?? r.valorUnitario ?? null,
        quantidade: r.quantidade ?? null,
        controlarSaldo: produtoControlaSaldo(r.controlarSaldo),
        embalagens: r.embalagens ?? null,
        vinculadoFazenda: true,
      }));
  },
  async getDieta(userId, dietaId) {
    return dietaComIngredientes(userId, dietaId);
  },
  async getBatida(userId, id) {
    return carregarBatidaRef(userId, id);
  },
  async getCocho(userId, id) {
    const [row] = await bancoFornecimentos.select().from(nutricaoCochos).where(and(
      eq(nutricaoCochos.id, id), eq(nutricaoCochos.userId, userId),
    )).limit(1);
    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      fazendaId: row.fazendaId,
      nome: row.nome,
      codigo: row.codigo ?? null,
      status: row.status,
    };
  },
  async getPlanejamento(userId, id) {
    const [row] = await bancoFornecimentos.select().from(nutricaoPlanejamentos).where(and(
      eq(nutricaoPlanejamentos.id, id), eq(nutricaoPlanejamentos.userId, userId),
    )).limit(1);
    if (!row) return null;
    return {
      id: row.id,
      fazendaId: row.fazendaId,
      loteId: row.loteId,
      tipoOrigem: row.tipoOrigem,
      produtoId: row.produtoId,
      dietaId: row.dietaId,
      modalidadeMeta: row.modalidadeMeta,
      valorMeta: row.valorMeta == null ? null : Number(row.valorMeta),
      status: row.status,
      dataInicio: row.dataInicio,
      dataFim: row.dataFim,
    };
  },
  async listPlanejamentosLote(userId, fazendaId, loteId) {
    const rows = await bancoFornecimentos.select().from(nutricaoPlanejamentos).where(and(
      eq(nutricaoPlanejamentos.userId, userId),
      eq(nutricaoPlanejamentos.fazendaId, fazendaId),
      eq(nutricaoPlanejamentos.loteId, loteId),
    ));
    return rows.map(row => ({
      id: row.id,
      fazendaId: row.fazendaId,
      loteId: row.loteId,
      tipoOrigem: row.tipoOrigem,
      produtoId: row.produtoId,
      dietaId: row.dietaId,
      modalidadeMeta: row.modalidadeMeta,
      valorMeta: row.valorMeta == null ? null : Number(row.valorMeta),
      status: row.status,
      dataInicio: row.dataInicio,
      dataFim: row.dataFim,
    }));
  },
  async find(userId, id) {
    const [row] = await bancoFornecimentos.select().from(nutricaoFornecimentos).where(and(
      eq(nutricaoFornecimentos.id, id), eq(nutricaoFornecimentos.userId, userId),
    )).limit(1);
    return row ? toFornRow(row) : null;
  },
  async findPorId(id) {
    const [row] = await bancoFornecimentos.select().from(nutricaoFornecimentos).where(
      eq(nutricaoFornecimentos.id, id),
    ).limit(1);
    return row ? toFornRow(row) : null;
  },
  async list(userId, fazendaId) {
    const rows = await bancoFornecimentos.select().from(nutricaoFornecimentos).where(and(
      eq(nutricaoFornecimentos.userId, userId), eq(nutricaoFornecimentos.fazendaId, fazendaId),
    )).orderBy(desc(nutricaoFornecimentos.data), desc(nutricaoFornecimentos.id));
    return rows.map(toFornRow);
  },
  async listIngredientes(fornecimentoId) {
    const rows = await bancoFornecimentos.select().from(nutricaoFornecimentoIngredientes).where(
      eq(nutricaoFornecimentoIngredientes.fornecimentoId, fornecimentoId),
    );
    return rows.map(r => ({
      fornecimentoId: r.fornecimentoId,
      produtoId: r.produtoId,
      produtoNomeSnapshot: r.produtoNomeSnapshot,
      quantidadeKg: String(r.quantidadeKg),
      quantidadeUnidade: String(r.quantidadeUnidade),
      unidadeSnapshot: r.unidadeSnapshot,
      proporcaoSnapshot: r.proporcaoSnapshot == null ? null : String(r.proporcaoSnapshot),
      custoUnitarioSnapshot: r.custoUnitarioSnapshot == null ? null : String(r.custoUnitarioSnapshot),
      custoTotalSnapshot: r.custoTotalSnapshot == null ? null : String(r.custoTotalSnapshot),
      custoConhecido: Boolean(r.custoConhecido),
      ordem: r.ordem,
    }));
  },
  async lerPreviaConsistente(userId, input) {
    return bancoFornecimentos.transaction(async (tx) => {
      const origem = origemNormalizada(input);
      const [loteRow] = await tx.select({
        id: lotes.id, userId: lotes.userId, fazendaId: lotes.fazendaId, ativo: lotes.ativo, nome: lotes.nome,
      }).from(lotes).where(and(eq(lotes.id, input.loteId), eq(lotes.userId, userId))).limit(1);
      const lote = loteRow
        ? { id: loteRow.id, userId: loteRow.userId, fazendaId: loteRow.fazendaId ?? null, ativo: loteRow.ativo !== false, nome: loteRow.nome }
        : null;
      const animaisRows = await tx.select({ id: animais.id }).from(animais).where(and(
        eq(animais.userId, userId), eq(animais.loteId, input.loteId), eq(animais.status, "ativo"),
      ));
      const produtosRows = await tx.select().from(estoque).where(eq(estoque.fazendaId, input.fazendaId));
      const produtos: NutricaoFornEstoqueRef[] = produtosRows
        .filter(r => r.produtoId != null && r.produtoId > 0 && (r.situacao ?? "ativo") !== "inativo")
        .map(r => ({
          estoqueId: r.id,
          produtoId: Number(r.produtoId),
          nome: r.nome,
          unidade: r.unidade ?? null,
          valorUnitario: custoMedioFonteTecnica({
            quantidade: r.quantidade,
            valorUnitario: r.valorUnitario,
            valorTotalEstoque: r.valorTotalEstoque,
            capitalInicializadoEm: r.capitalInicializadoEm,
          }) ?? r.valorUnitario ?? null,
          quantidade: r.quantidade ?? null,
          controlarSaldo: produtoControlaSaldo(r.controlarSaldo),
          embalagens: r.embalagens ?? null,
          vinculadoFazenda: true,
        }));
      const produto = origem.produtoId ? produtos.find(p => p.produtoId === origem.produtoId) ?? null : null;
      let dieta: NutricaoPlanDietaRef | null = null;
      if (origem.dietaId) {
        const [dietaRow] = await tx.select().from(nutricaoDietas).where(and(
          eq(nutricaoDietas.id, origem.dietaId), eq(nutricaoDietas.userId, userId),
        )).limit(1);
        if (dietaRow) {
          const ings = await tx.select().from(nutricaoDietaIngredientes).where(eq(nutricaoDietaIngredientes.dietaId, dietaRow.id));
          dieta = {
            id: dietaRow.id,
            userId: dietaRow.userId,
            fazendaId: dietaRow.fazendaId,
            nome: dietaRow.nome,
            status: dietaRow.status,
            formaUso: dietaRow.formaUso ?? null,
            dataInicio: dietaRow.dataInicio ?? null,
            dataFim: dietaRow.dataFim ?? null,
            baseQuantidade: Number(dietaRow.baseQuantidade),
            ingredientes: ings.map(i => ({ produtoId: i.produtoId, quantidadeKg: Number(i.quantidade) })),
          };
        }
      }
      let planejamento: NutricaoFornPlanejamentoRef | null = null;
      if (Number(input.planejamentoId) > 0) {
        const [plan] = await tx.select().from(nutricaoPlanejamentos).where(and(
          eq(nutricaoPlanejamentos.id, Number(input.planejamentoId)),
          eq(nutricaoPlanejamentos.userId, userId),
        )).limit(1);
        if (plan) {
          planejamento = {
            id: plan.id,
            fazendaId: plan.fazendaId,
            loteId: plan.loteId,
            tipoOrigem: plan.tipoOrigem,
            produtoId: plan.produtoId,
            dietaId: plan.dietaId,
            modalidadeMeta: plan.modalidadeMeta,
            valorMeta: plan.valorMeta == null ? null : Number(plan.valorMeta),
            status: plan.status,
            dataInicio: plan.dataInicio,
            dataFim: plan.dataFim,
          };
        }
      }
      let cocho: NutricaoCochoRef | null = null;
      if (Number(input.cochoId) > 0) {
        const [row] = await tx.select().from(nutricaoCochos).where(and(
          eq(nutricaoCochos.id, Number(input.cochoId)), eq(nutricaoCochos.userId, userId),
        )).limit(1);
        if (row) {
          cocho = { id: row.id, userId: row.userId, fazendaId: row.fazendaId, nome: row.nome, codigo: row.codigo ?? null, status: row.status };
        }
      }
      let batida: NutricaoFornBatidaRef | null = null;
      if (Number(input.batidaId) > 0) {
        const [row] = await tx.select().from(nutricaoBatidas).where(and(
          eq(nutricaoBatidas.id, Number(input.batidaId)), eq(nutricaoBatidas.userId, userId),
        )).limit(1);
        if (row) {
          const forns = await tx.select({
            quantidadeFornecidaKg: nutricaoFornecimentos.quantidadeFornecidaKg,
            status: nutricaoFornecimentos.status,
          }).from(nutricaoFornecimentos).where(eq(nutricaoFornecimentos.batidaId, row.id));
          const distribuida = calcularQuantidadeDistribuidaKg(
            forns.map(f => ({ quantidadeFornecidaKg: Number(f.quantidadeFornecidaKg), status: f.status })),
          );
          const preparada = Number(row.quantidadePreparadaKg);
          batida = {
            id: row.id,
            userId: row.userId,
            fazendaId: row.fazendaId,
            dietaId: row.dietaId,
            dietaNomeSnapshot: row.dietaNomeSnapshot ?? "",
            quantidadePreparadaKg: preparada,
            quantidadeDistribuidaKg: distribuida,
            saldoDisponivelKg: calcularSaldoBatida(preparada, distribuida),
            status: row.status,
            custoCompleto: Boolean(row.custoCompleto),
            custoPorKgSnapshot: row.custoKgSnapshot == null ? null : Number(row.custoKgSnapshot),
            custoTotalSnapshot: row.custoTotalSnapshot == null ? null : Number(row.custoTotalSnapshot),
          };
        }
      }
      return { lote, produto, dieta, planejamento, produtos, cocho, batida, animalIds: animaisRows.map(r => r.id) };
    }, { isolationLevel: "repeatable read" });
  },
  async listMovimentacoes(fornecimentoId) {
    const rows = await bancoFornecimentos.select().from(estoqueMovimentacoes).where(
      eq(estoqueMovimentacoes.nutricaoFornecimentoId, fornecimentoId),
    );
    return rows.map(r => ({
      id: r.id,
      fornecimentoId,
      estoqueId: r.estoqueId,
      quantidade: String(r.quantidade),
      valorEstoqueMovimentado: r.valorEstoqueMovimentado != null ? String(r.valorEstoqueMovimentado) : null,
      tipo: r.tipo ?? null,
      status: r.status ?? "ativa",
    }));
  },
  transaction(fn) {
    return bancoFornecimentos.transaction(async tx => fn({
      async insertFornecimento(row) {
        await exigirFazendaAtiva(tx, row.fazendaId);
        const result = await tx.insert(nutricaoFornecimentos).values({
          userId: row.userId,
          fazendaId: row.fazendaId,
          loteId: row.loteId,
          planejamentoId: row.planejamentoId,
          cochoId: row.cochoId,
          cochoNomeSnapshot: row.cochoNomeSnapshot,
          tipoOrigem: row.tipoOrigem,
          produtoId: row.produtoId,
          dietaId: row.dietaId,
          origemOperacional: row.origemOperacional,
          batidaId: row.batidaId,
          data: row.data,
          hora: row.hora,
          quantidadeFornecidaKg: row.quantidadeFornecidaKg,
          populacaoSnapshot: row.populacaoSnapshot,
          origemNomeSnapshot: row.origemNomeSnapshot,
          custoUnitarioSnapshot: row.custoUnitarioSnapshot,
          custoTotalSnapshot: row.custoTotalSnapshot,
          custoPorKgSnapshot: row.custoPorKgSnapshot,
          custoCompleto: row.custoCompleto,
          planejamentoMetaSnapshot: row.planejamentoMetaSnapshot,
          planejamentoModalidadeSnapshot: row.planejamentoModalidadeSnapshot,
          planejamentoNecessidadeKgSnapshot: row.planejamentoNecessidadeKgSnapshot,
          observacoes: row.observacoes,
          status: row.status,
          motivoEstorno: row.motivoEstorno,
          observacaoEstorno: row.observacaoEstorno,
        });
        const id = Number((result as any)[0]?.insertId ?? (result as any).insertId);
        if (!Number.isFinite(id) || id <= 0) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Falha ao salvar o fornecimento." });
        }
        return id;
      },
      async insertIngredientes(rows) {
        if (!rows.length) return;
        await tx.insert(nutricaoFornecimentoIngredientes).values(rows);
      },
      async debitarEstoque(estoqueId, quantidadeUnidade, fazendaId) {
        const [item] = await tx.select().from(estoque).where(eq(estoque.id, estoqueId)).for("update");
        if (!item) throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FORN_SALDO });
        exigirProdutoDaFazenda(item.fazendaId, fazendaId);
        if ((item.situacao ?? "ativo") === "inativo") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Produto inativo não recebe movimentação." });
        }
        if (!produtoControlaSaldo(item.controlarSaldo)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FORN_SALDO });
        }
        const patch = await aplicarPatchSaldoNoTx(executorPatchDrizzle(tx), estoqueId, {
          tipoOp: "saida",
          quantidade: quantidadeUnidade,
        });
        return { valorEstoqueMovimentado: patch.valorEstoqueMovimentado, usaCapital: patch.usaCapital };
      },
      async insertSaida(row) {
        const result = await tx.insert(estoqueMovimentacoes).values({
          grupoId: row.grupoId,
          estoqueId: row.estoqueId,
          fazendaId: row.fazendaId,
          userId: row.userId,
          registradoPor: row.registradoPor,
          tipo: NUTRICAO_FORN_TIPO_SAIDA,
          dataMovimentacao: row.data,
          quantidade: String(-Math.abs(row.quantidadeUnidade)),
          destino: row.destino ?? undefined,
          manejo: NUTRICAO_FORN_MANEJO,
          valor: row.valorTotal != null ? String(row.valorTotal) : undefined,
          valorEstoqueMovimentado: row.valorEstoqueMovimentado ?? undefined,
          status: "ativa",
          nutricaoFornecimentoId: row.fornecimentoId,
          unidadeEstoqueSnapshot: row.unidadeEstoqueSnapshot ?? undefined,
          conteudoPorUnidadeSnapshot:
            row.conteudoPorUnidadeSnapshot != null ? String(row.conteudoPorUnidadeSnapshot) : undefined,
          unidadeConteudoSnapshot: row.unidadeConteudoSnapshot ?? undefined,
          quantidadeFisicaSnapshot:
            row.quantidadeFisicaSnapshot != null ? String(row.quantidadeFisicaSnapshot) : undefined,
          unidadeFisicaSnapshot: row.unidadeFisicaSnapshot ?? undefined,
        });
        return Number((result as any)[0]?.insertId ?? (result as any).insertId);
      },
      async listMovimentacoesAtivas(fornecimentoId) {
        const rows = await tx.select().from(estoqueMovimentacoes).where(and(
          eq(estoqueMovimentacoes.nutricaoFornecimentoId, fornecimentoId),
          eq(estoqueMovimentacoes.status, "ativa"),
        ));
        return rows.map(r => ({
          id: r.id,
          fornecimentoId,
          estoqueId: r.estoqueId,
          quantidade: String(r.quantidade),
          valorEstoqueMovimentado: r.valorEstoqueMovimentado != null ? String(r.valorEstoqueMovimentado) : null,
          tipo: r.tipo ?? null,
          status: r.status ?? "ativa",
          unidadeEstoqueSnapshot: r.unidadeEstoqueSnapshot ?? null,
          conteudoPorUnidadeSnapshot: r.conteudoPorUnidadeSnapshot == null ? null : String(r.conteudoPorUnidadeSnapshot),
          unidadeConteudoSnapshot: r.unidadeConteudoSnapshot ?? null,
          quantidadeFisicaSnapshot: r.quantidadeFisicaSnapshot == null ? null : String(r.quantidadeFisicaSnapshot),
          unidadeFisicaSnapshot: r.unidadeFisicaSnapshot ?? null,
        }));
      },
      async marcarEstornadas(ids) {
        if (!ids.length) return;
        await tx.update(estoqueMovimentacoes).set({ status: "estornada" }).where(inArray(estoqueMovimentacoes.id, ids));
      },
      async insertEstorno(row) {
        await tx.insert(estoqueMovimentacoes).values({
          grupoId: row.grupoId,
          estoqueId: row.estoqueId,
          fazendaId: row.fazendaId,
          userId: row.userId,
          registradoPor: row.registradoPor,
          tipo: NUTRICAO_FORN_TIPO_SAIDA,
          dataMovimentacao: row.data,
          quantidade: String(Math.abs(row.quantidadeUnidade)),
          manejo: NUTRICAO_FORN_MANEJO,
          status: "estorno",
          originalGrupoId: row.originalGrupoId,
          motivoEstorno: row.motivo,
          nutricaoFornecimentoId: row.fornecimentoId,
          unidadeEstoqueSnapshot: row.unidadeEstoqueSnapshot ?? undefined,
          conteudoPorUnidadeSnapshot:
            row.conteudoPorUnidadeSnapshot != null ? String(row.conteudoPorUnidadeSnapshot) : undefined,
          unidadeConteudoSnapshot: row.unidadeConteudoSnapshot ?? undefined,
          quantidadeFisicaSnapshot:
            row.quantidadeFisicaSnapshot != null ? String(row.quantidadeFisicaSnapshot) : undefined,
          unidadeFisicaSnapshot: row.unidadeFisicaSnapshot ?? undefined,
        });
      },
      async creditarEstoque(estoqueId, quantidadeUnidade, valorSnapshot, fazendaId) {
        const [item] = await tx.select({ id: estoque.id, fazendaId: estoque.fazendaId }).from(estoque).where(eq(estoque.id, estoqueId)).for("update");
        if (!item) throw new TRPCError({ code: "BAD_REQUEST", message: MSG_FORN_SALDO });
        exigirProdutoDaFazenda(item.fazendaId, fazendaId);
        await aplicarPatchSaldoNoTx(executorPatchDrizzle(tx), estoqueId, {
          tipoOp: "estorno",
          quantidadeOriginal: -Math.abs(quantidadeUnidade),
          valorSnapshot,
        });
      },
      async revalidar(sessao, fazendaId, donoEsperado) {
        const acesso = await autorizarNutricaoNaTransacao(tx, sessao, fazendaId);
        if (acesso.titularUserId !== donoEsperado) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
        }
      },
      async exigirIdempotencia() {
        await exigirEstruturaIdempotente(tx, "nutricao_fornecimentos");
      },
      async gravarChave(id, userId, chave, hash) {
        await gravarChaveNutricao(tx, "nutricao_fornecimentos", id, userId, chave, hash);
      },
      async travarFornecimento(id) {
        const [row] = await tx.select({
          status: nutricaoFornecimentos.status,
          userId: nutricaoFornecimentos.userId,
          fazendaId: nutricaoFornecimentos.fazendaId,
        }).from(nutricaoFornecimentos).where(eq(nutricaoFornecimentos.id, id)).for("update").limit(1);
        return row ?? null;
      },
      async setEstornado(id, patch) {
        await tx.update(nutricaoFornecimentos).set({
          status: "estornado",
          motivoEstorno: patch.motivoEstorno,
          observacaoEstorno: patch.observacaoEstorno,
          estornadoPorUserId: patch.estornadoPorUserId,
          estornadoEm: new Date(),
        }).where(eq(nutricaoFornecimentos.id, id));
      },
      async travarPlanejamento(userId, id) {
        const [row] = await tx.select().from(nutricaoPlanejamentos).where(and(
          eq(nutricaoPlanejamentos.id, id),
          eq(nutricaoPlanejamentos.userId, userId),
        )).for("update").limit(1);
        if (!row) return null;
        return {
          id: row.id,
          fazendaId: row.fazendaId,
          loteId: row.loteId,
          tipoOrigem: row.tipoOrigem,
          produtoId: row.produtoId,
          dietaId: row.dietaId,
          modalidadeMeta: row.modalidadeMeta,
          valorMeta: row.valorMeta == null ? null : Number(row.valorMeta),
          status: row.status,
          dataInicio: row.dataInicio,
          dataFim: row.dataFim,
        };
      },
      async lerDietaTravada(userId, dietaId) {
        const [dieta] = await tx.select().from(nutricaoDietas).where(and(
          eq(nutricaoDietas.id, dietaId),
          eq(nutricaoDietas.userId, userId),
        )).for("update").limit(1);
        if (!dieta) return null;
        const ings = await tx.select().from(nutricaoDietaIngredientes).where(
          eq(nutricaoDietaIngredientes.dietaId, dieta.id),
        );
        return {
          id: dieta.id,
          userId: dieta.userId,
          fazendaId: dieta.fazendaId,
          nome: dieta.nome,
          status: dieta.status,
          formaUso: dieta.formaUso ?? null,
          dataInicio: dieta.dataInicio ?? null,
          dataFim: dieta.dataFim ?? null,
          baseQuantidade: Number(dieta.baseQuantidade),
          ingredientes: ings.map(i => ({ produtoId: i.produtoId, quantidadeKg: Number(i.quantidade) })),
        };
      },
      async listarProdutosTravados(fazendaId, produtoIds) {
        if (!produtoIds.length) return [];
        const alvos = await tx.select({ id: estoque.id }).from(estoque).where(and(
          eq(estoque.fazendaId, fazendaId),
          inArray(estoque.produtoId, produtoIds),
        ));
        const ids = alvos.map(r => r.id).sort((a, b) => a - b);
        const saida: NutricaoFornEstoqueRef[] = [];
        for (const estoqueId of ids) {
          const [r] = await tx.select().from(estoque).where(eq(estoque.id, estoqueId)).for("update").limit(1);
          if (!r || r.produtoId == null || r.produtoId <= 0 || (r.situacao ?? "ativo") === "inativo") continue;
          saida.push({
            estoqueId: r.id,
            produtoId: Number(r.produtoId),
            nome: r.nome,
            unidade: r.unidade ?? null,
            valorUnitario: custoMedioFonteTecnica({
              quantidade: r.quantidade,
              valorUnitario: r.valorUnitario,
              valorTotalEstoque: r.valorTotalEstoque,
              capitalInicializadoEm: r.capitalInicializadoEm,
            }) ?? r.valorUnitario ?? null,
            quantidade: r.quantidade ?? null,
            controlarSaldo: produtoControlaSaldo(r.controlarSaldo),
            embalagens: r.embalagens ?? null,
            vinculadoFazenda: true,
          });
        }
        return saida;
      },
      async lockBatida(id) {
        await tx.execute(sql`SELECT id FROM nutricao_batidas WHERE id = ${id} FOR UPDATE`);
        const [row] = await tx.select().from(nutricaoBatidas).where(eq(nutricaoBatidas.id, id)).limit(1);
        if (!row) return null;
        const forns = await tx.select({
          quantidadeFornecidaKg: nutricaoFornecimentos.quantidadeFornecidaKg,
          status: nutricaoFornecimentos.status,
        }).from(nutricaoFornecimentos).where(eq(nutricaoFornecimentos.batidaId, id));
        const distribuida = calcularQuantidadeDistribuidaKg(
          forns.map(f => ({ quantidadeFornecidaKg: Number(f.quantidadeFornecidaKg), status: f.status })),
        );
        const preparada = Number(row.quantidadePreparadaKg);
        return {
          id: row.id,
          userId: row.userId,
          fazendaId: row.fazendaId,
          dietaId: row.dietaId,
          dietaNomeSnapshot: row.dietaNomeSnapshot ?? "",
          quantidadePreparadaKg: preparada,
          quantidadeDistribuidaKg: distribuida,
          saldoDisponivelKg: calcularSaldoBatida(preparada, distribuida),
          status: row.status,
          custoCompleto: Boolean(row.custoCompleto),
          custoPorKgSnapshot: row.custoKgSnapshot == null ? null : Number(row.custoKgSnapshot),
          custoTotalSnapshot: row.custoTotalSnapshot == null ? null : Number(row.custoTotalSnapshot),
        };
      },
    }), { isolationLevel: "read committed" }).catch((erro) => {
      recusarSeDeadlockEstoque(erro);
      throw erro;
    });
  },
};

export const nutricaoFornecimentosService = createNutricaoFornecimentosService(nutricaoFornecimentosStore);
