import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  estoque,
  estoqueMovimentacoes,
  lotes,
  nutricaoBatidaIngredientes,
  nutricaoBatidas,
  nutricaoDietaIngredientes,
  nutricaoDietas,
  nutricaoFornecimentos,
} from "../drizzle/schema";
import { produtoControlaSaldo } from "../shared/estoqueControle";
import { recusarSeDeadlockEstoque } from "./estoqueConcorrencia";
import { exigirFazendaAtiva } from "./fazendaSituacao";
import {
  alocarCustoBatidaNoFornecimento,
  batidaDisponivelParaDistribuicao,
  calcularPreviewBatida,
  calcularQuantidadeDistribuidaKg,
  calcularSaldoBatida,
  labelSituacaoBatida,
  MSG_BATIDA_COM_FORN,
  MSG_BATIDA_JA_ESTORNADA,
  MSG_BATIDA_MOTIVO,
  MSG_BATIDA_NAO_ENCONTRADA,
  MSG_BATIDA_SALDO,
  NUTRICAO_BATIDA_MANEJO,
  NUTRICAO_BATIDA_TIPO_SAIDA,
  normalizarHoraFornecimento,
  podeEstornarBatida,
  situacaoDistribuicaoBatida,
  validarBatidaInput,
  type NutricaoBatidaInput,
  type NutricaoBatidaStatus,
  type NutricaoBatidaSituacao,
} from "../shared/nutricaoBatidas";
import type { NutricaoFornEstoqueRef } from "../shared/nutricaoFornecimentos";
import { dietaElegivelParaNovaBatida } from "../shared/nutricaoDietas";
import {
  hojeISODateLocal,
  normalizarDataCivil,
  type NutricaoPlanDietaRef,
} from "../shared/nutricaoPlanejamento";
import { custoMedioFonteTecnica } from "../shared/estoqueCapital";
import { db as dbPadrao } from "./db";
import { aplicarPatchSaldoNoTx, executorPatchDrizzle } from "./estoqueSaldoTx";
import { assertFazendaDoUsuario } from "./manejoContexto";
import {
  autorizarNutricaoNaTransacao,
  exigirProdutoDaFazenda,
  MSG_NUTRICAO_FAZENDA,
  MSG_NUTRICAO_SEM_SESSAO,
  resolverDonoNutricao,
  type SessaoNutricao,
} from "./nutricaoOperacaoAutorizada";
import { conteudoCanonicoBatida, MSG_NUTRICAO_SEM_IDEMPOTENCIA } from "../shared/nutricaoIdempotencia";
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

let bancoBatidas: typeof dbPadrao = dbPadrao;

/** Teste isolado aponta o serviço para um MySQL descartável. Null devolve o banco do processo. */
export function definirBancoNutricaoBatidas(banco: typeof dbPadrao | null) {
  bancoBatidas = banco ?? dbPadrao;
}

/** O teste segura a edição exatamente depois da trava da dieta e antes dos ingredientes. */
let ganchoDuranteReceitaBatida: (() => Promise<void>) | null = null;

export function definirGanchoReceitaBatida(gancho: (() => Promise<void>) | null) {
  ganchoDuranteReceitaBatida = gancho;
}

export type BatidaPersistida = {
  id: number;
  userId: number;
  fazendaId: number;
  dietaId: number;
  data: string;
  hora: string | null;
  quantidadePreparadaKg: string;
  dietaNomeSnapshot: string | null;
  custoTotalSnapshot: string | null;
  custoKgSnapshot: string | null;
  custoCompleto: boolean;
  observacoes: string | null;
  status: NutricaoBatidaStatus;
  motivoEstorno: string | null;
  observacaoEstorno: string | null;
  estornadoEm?: Date | string | null;
};

export type BatidaIngPersistido = {
  batidaId: number;
  produtoId: number;
  produtoNomeSnapshot: string | null;
  proporcaoSnapshot: string | null;
  quantidadeKg: string;
  quantidadeUnidade: string;
  unidadeSnapshot: string | null;
  custoUnitarioSnapshot: string | null;
  custoTotalSnapshot: string | null;
  custoConhecido: boolean;
  ordem: number;
};

export type BatidaMovPersistido = {
  id: number;
  batidaId: number;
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

export type BatidaFornVinculado = {
  id: number;
  batidaId?: number;
  data: string;
  hora: string | null;
  loteId: number;
  loteNome?: string | null;
  cochoNomeSnapshot: string | null;
  quantidadeFornecidaKg: string;
  status: string;
};

export type BatidaTx = {
  insertBatida(row: Omit<BatidaPersistida, "id">): Promise<number>;
  insertIngredientes(rows: BatidaIngPersistido[]): Promise<void>;
  debitarEstoque(estoqueId: number, quantidadeUnidade: number, fazendaId?: number): Promise<{ valorEstoqueMovimentado: string | null; usaCapital: boolean }>;
  insertSaida(row: {
    batidaId: number;
    grupoId: string;
    estoqueId: number;
    fazendaId: number;
    userId: number;
    registradoPor: string;
    data: string;
    quantidadeUnidade: number;
    valorTotal?: number | null;
    valorEstoqueMovimentado?: string | null;
    unidadeEstoqueSnapshot?: string | null;
    conteudoPorUnidadeSnapshot?: string | number | null;
    unidadeConteudoSnapshot?: string | null;
    quantidadeFisicaSnapshot?: string | number | null;
    unidadeFisicaSnapshot?: string | null;
  }): Promise<number>;
  listMovimentacoesAtivas(batidaId: number): Promise<BatidaMovPersistido[]>;
  marcarEstornadas(ids: number[]): Promise<void>;
  insertEstorno(row: {
    batidaId: number;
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
  contarFornecimentosConfirmados(batidaId: number): Promise<number>;
  revalidar?(sessao: SessaoNutricao, fazendaId: number, donoEsperado: number): Promise<void>;
  travarBatida?(id: number): Promise<{ status: string; userId: number; fazendaId: number } | null>;
  lerReceitaTravada?(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null>;
  listarProdutosTravados?(fazendaId: number, produtoIds: number[]): Promise<NutricaoFornEstoqueRef[]>;
  exigirIdempotencia?(): Promise<void>;
  gravarChave?(id: number, userId: number, chave: string, hash: string): Promise<void>;
};

export type BatidaStore = {
  assertFazenda(userId: number, fazendaId: number): Promise<void>;
  listProdutosFazenda(fazendaId: number): Promise<NutricaoFornEstoqueRef[]>;
  listDietasFazenda(userId: number, fazendaId: number): Promise<NutricaoPlanDietaRef[]>;
  getDieta(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null>;
  find(userId: number, id: number): Promise<BatidaPersistida | null>;
  findPorId?(id: number): Promise<BatidaPersistida | null>;
  list(userId: number, fazendaId: number): Promise<BatidaPersistida[]>;
  listIngredientes(batidaId: number): Promise<BatidaIngPersistido[]>;
  listMovimentacoes(batidaId: number): Promise<BatidaMovPersistido[]>;
  listFornecimentos(batidaId: number): Promise<BatidaFornVinculado[]>;
  getLoteNome(userId: number, loteId: number): Promise<string | null>;
  lerPreviaConsistente?(userId: number, fazendaId: number, dietaId: number): Promise<{
    dieta: NutricaoPlanDietaRef | null;
    produtos: NutricaoFornEstoqueRef[];
  }>;
  transaction<T>(fn: (tx: BatidaTx) => Promise<T>): Promise<T>;
};

function toTrpc(message: string, code: "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

function enriquecer(row: BatidaPersistida, fornecimentos: BatidaFornVinculado[]) {
  const preparada = Number(row.quantidadePreparadaKg);
  const distribuida = calcularQuantidadeDistribuidaKg(
    fornecimentos.map(f => ({ quantidadeFornecidaKg: Number(f.quantidadeFornecidaKg), status: f.status })),
  );
  const saldo = calcularSaldoBatida(preparada, distribuida);
  const situacao = situacaoDistribuicaoBatida(preparada, distribuida);
  return {
    ...row,
    quantidadePreparadaKgNum: preparada,
    quantidadeDistribuidaKg: distribuida,
    saldoDisponivelKg: saldo,
    situacao,
    situacaoLabel: labelSituacaoBatida(situacao),
    podeEstornar: podeEstornarBatida(row.status, fornecimentos.filter(f => f.status === "confirmado").length).ok,
    disponivelDistribuicao: batidaDisponivelParaDistribuicao({
      status: row.status,
      saldoDisponivelKg: saldo,
    }),
  };
}

export function createNutricaoBatidasService(store: BatidaStore) {
  async function donoConsulta(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
    if (!sessao) {
      await store.assertFazenda(userId, fazendaId);
      return userId;
    }
    return (await resolverDonoNutricao(userId, fazendaId, sessao, bancoBatidas)).dono;
  }

  async function previewDe(userId: number, input: NutricaoBatidaInput, hojeISO: string, pularAssert = false) {
    if (!pularAssert) await store.assertFazenda(userId, input.fazendaId);
    const produtos = await store.listProdutosFazenda(input.fazendaId);
    const produtosPorId = new Map(produtos.map(p => [p.produtoId, p]));
    const dieta = input.dietaId ? await store.getDieta(userId, input.dietaId) : null;
    const check = validarBatidaInput(input, { dieta, produtosPorId, hojeISO });
    const preview = calcularPreviewBatida({
      quantidadePreparadaKg: input.quantidadePreparadaKg,
      dieta,
      produtosPorId,
    });
    return { check, preview, dieta, produtos };
  }

  return {
    async listar(
      userId: number,
      input: {
        fazendaId: number;
        dietaId?: number;
        status?: NutricaoBatidaStatus;
        situacao?: NutricaoBatidaSituacao;
        dataInicio?: string;
        dataFim?: string;
      },
      sessao?: SessaoNutricao,
    ) {
      const dono = await donoConsulta(userId, input.fazendaId, sessao);
      let rows = await store.list(dono, input.fazendaId);
      if (input.dietaId) rows = rows.filter(r => r.dietaId === input.dietaId);
      if (input.status) rows = rows.filter(r => r.status === input.status);
      if (input.dataInicio) rows = rows.filter(r => r.data >= input.dataInicio!);
      if (input.dataFim) rows = rows.filter(r => r.data <= input.dataFim!);
      const out = [];
      for (const row of rows) {
        const forns = await store.listFornecimentos(row.id);
        const item = enriquecer(row, forns);
        if (input.situacao && item.situacao !== input.situacao) continue;
        out.push(item);
      }
      return out;
    },

    async listarDisponiveis(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
      const rows = await this.listar(userId, { fazendaId, status: "confirmado" }, sessao);
      return rows.filter(r => r.disponivelDistribuicao);
    },

    async listarDietasParaBatida(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
      const dono = await donoConsulta(userId, fazendaId, sessao);
      const dietas = await store.listDietasFazenda(dono, fazendaId);
      return dietas.filter(dietaElegivelParaNovaBatida);
    },

    async obter(userId: number, id: number, sessao?: SessaoNutricao) {
      let row: BatidaPersistida | null;
      let dono = userId;
      if (sessao) {
        if (!store.findPorId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
        row = await store.findPorId(id);
        if (!row) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
        dono = await donoConsulta(userId, row.fazendaId, sessao);
        if (row.userId !== dono) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
      } else {
        row = await store.find(userId, id);
        if (!row) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
        await store.assertFazenda(userId, row.fazendaId);
      }
      const ingredientes = await store.listIngredientes(row.id);
      const movimentacoes = await store.listMovimentacoes(row.id);
      const fornecimentos = await store.listFornecimentos(row.id);
      const produtos = await store.listProdutosFazenda(row.fazendaId);
      const nomePorEstoque = new Map(produtos.map(p => [p.estoqueId, p.nome]));
      const fornsComLote = [];
      for (const f of fornecimentos) {
        const loteNome = f.loteNome ?? (await store.getLoteNome(dono, f.loteId)) ?? `Lote ${f.loteId}`;
        fornsComLote.push({ ...f, loteNome });
      }
      return {
        ...enriquecer(row, fornecimentos),
        ingredientes,
        movimentacoes: movimentacoes.map(m => ({
          ...m,
          produtoNome: m.produtoNome ?? nomePorEstoque.get(m.estoqueId) ?? `Estoque ${m.estoqueId}`,
        })),
        fornecimentos: fornsComLote,
        custoAlocadoAosLotes: fornsComLote
          .filter(f => f.status === "confirmado")
          .map(f => ({
            fornecimentoId: f.id,
            ...alocarCustoBatidaNoFornecimento(
              { custoCompleto: row.custoCompleto, custoPorKgSnapshot: row.custoKgSnapshot == null ? null : Number(row.custoKgSnapshot) },
              Number(f.quantidadeFornecidaKg),
            ),
          })),
      };
    },

    async preview(userId: number, input: NutricaoBatidaInput, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (!sessao) {
        const { check, preview } = await previewDe(userId, input, hojeISO);
        return { ok: check.ok, message: check.ok ? null : check.message, preview };
      }
      const dono = await donoConsulta(userId, input.fazendaId, sessao);
      if (!store.lerPreviaConsistente) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
      }
      const foto = await store.lerPreviaConsistente(dono, input.fazendaId, input.dietaId);
      const produtosPorId = new Map(foto.produtos.map(p => [p.produtoId, p]));
      const check = validarBatidaInput(input, { dieta: foto.dieta, produtosPorId, hojeISO });
      const preview = calcularPreviewBatida({
        quantidadePreparadaKg: input.quantidadePreparadaKg,
        dieta: foto.dieta,
        produtosPorId,
      });
      return { ok: check.ok, message: check.ok ? null : check.message, preview };
    },

    async confirmar(
      userId: number,
      registradoPor: string,
      input: NutricaoBatidaInput,
      hojeISO = hojeISODateLocal(),
      sessao?: SessaoNutricao,
    ) {
      const { dono } = await resolverDonoNutricao(userId, input.fazendaId, sessao, bancoBatidas);
      const preparada = sessao
        ? prepararChaveNutricao("bat", input.chaveOperacao, conteudoCanonicoBatida(input))
        : null;
      if (preparada) {
        await exigirIdempotenciaOuRecusar(bancoBatidas, "nutricao_batidas");
        const ja = await buscarConfirmacaoPorChave(bancoBatidas, "nutricao_batidas", dono, preparada.chave);
        if (ja) return responderConfirmacaoRepetida(ja, preparada.hash);
      }
      const { check, preview, dieta } = await previewDe(dono, input, hojeISO, Boolean(sessao));
      if (!check.ok) toTrpc(check.message);
      if (!preview.podeConfirmar) toTrpc(preview.motivoBloqueio ?? MSG_BATIDA_SALDO);

      let foto = preview;
      let receita = dieta;
      let id: number;
      try {
      id = await store.transaction(async tx => {
        if (sessao) {
          if (!tx.revalidar || !tx.exigirIdempotencia || !tx.gravarChave || !tx.lerReceitaTravada || !tx.listarProdutosTravados) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
          }
          await tx.revalidar(sessao, input.fazendaId, dono);
          await tx.exigirIdempotencia();
          const dietaTravada = await tx.lerReceitaTravada(dono, input.dietaId);
          const produtoIds = (dietaTravada?.ingredientes ?? []).map(i => i.produtoId);
          const produtosTravados = await tx.listarProdutosTravados(input.fazendaId, produtoIds);
          const produtosPorId = new Map(produtosTravados.map(p => [p.produtoId, p]));
          const checkTx = validarBatidaInput(input, { dieta: dietaTravada, produtosPorId, hojeISO });
          if (!checkTx.ok) toTrpc(checkTx.message);
          const previewTx = calcularPreviewBatida({
            quantidadePreparadaKg: input.quantidadePreparadaKg,
            dieta: dietaTravada,
            produtosPorId,
          });
          if (!previewTx.podeConfirmar) toTrpc(previewTx.motivoBloqueio ?? MSG_BATIDA_SALDO);
          foto = previewTx;
          receita = dietaTravada;
        }
        const batidaId = await tx.insertBatida({
          userId: dono,
          fazendaId: input.fazendaId,
          dietaId: input.dietaId,
          data: normalizarDataCivil(input.data)!,
          hora: normalizarHoraFornecimento(input.hora ?? null),
          quantidadePreparadaKg: String(input.quantidadePreparadaKg),
          dietaNomeSnapshot: receita?.nome ?? foto.dietaNome,
          custoTotalSnapshot: foto.custo.custoTotal != null ? String(foto.custo.custoTotal) : null,
          custoKgSnapshot: foto.custo.custoPorKg != null ? String(foto.custo.custoPorKg) : null,
          custoCompleto: foto.custo.completo,
          observacoes: input.observacoes?.trim() || null,
          status: "confirmado",
          motivoEstorno: null,
          observacaoEstorno: null,
        });

        if (preparada) await tx.gravarChave!(batidaId, dono, preparada.chave, preparada.hash);

        await tx.insertIngredientes(foto.baixas.map((b, ordem) => ({
          batidaId,
          produtoId: b.produtoId,
          produtoNomeSnapshot: b.nome,
          proporcaoSnapshot: b.proporcao != null ? String(b.proporcao) : null,
          quantidadeKg: String(b.quantidadeKg),
          quantidadeUnidade: String(b.quantidadeUnidade),
          unidadeSnapshot: b.unidade,
          custoUnitarioSnapshot: b.custoUnitarioPorKg != null ? String(b.custoUnitarioPorKg) : null,
          custoTotalSnapshot: b.custoTotal != null ? String(b.custoTotal) : null,
          custoConhecido: b.custoConhecido,
          ordem,
        })));

        const grupoId = `bat-${batidaId}`;
        const baixas = [...foto.baixas].sort((a, b) => (a.estoqueId ?? 0) - (b.estoqueId ?? 0));
        for (const baixa of baixas) {
          if (!(baixa.quantidadeUnidade > 0) || !baixa.estoqueId) {
            throw new TRPCError({ code: "BAD_REQUEST", message: foto.motivoBloqueio ?? MSG_BATIDA_SALDO });
          }
          const saldo = await tx.debitarEstoque(baixa.estoqueId, baixa.quantidadeUnidade, input.fazendaId);
          await tx.insertSaida({
            batidaId,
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
            unidadeEstoqueSnapshot: baixa.snapshotConversao?.unidadeEstoqueSnapshot ?? null,
            conteudoPorUnidadeSnapshot: baixa.snapshotConversao?.conteudoPorUnidadeSnapshot ?? null,
            unidadeConteudoSnapshot: baixa.snapshotConversao?.unidadeConteudoSnapshot ?? null,
            quantidadeFisicaSnapshot: baixa.snapshotConversao?.quantidadeFisicaSnapshot ?? null,
            unidadeFisicaSnapshot: baixa.snapshotConversao?.unidadeFisicaSnapshot ?? null,
          });
        }
        return batidaId;
      });
      } catch (erro) {
        if (preparada && ehChaveDuplicada(erro)) {
          const ja = await buscarConfirmacaoPorChave(bancoBatidas, "nutricao_batidas", dono, preparada.chave);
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
      let atual: BatidaPersistida | null;
      let dono = userId;
      let executor = userId;
      if (sessao) {
        if (!store.findPorId) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
        }
        const bruto = await store.findPorId(input.id);
        if (!bruto) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
        const acesso = await resolverDonoNutricao(userId, bruto.fazendaId, sessao, bancoBatidas);
        if (bruto.userId !== acesso.dono) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
        dono = acesso.dono;
        executor = acesso.executor;
        atual = bruto;
      } else {
        atual = await store.find(userId, input.id);
        if (!atual) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
        await store.assertFazenda(userId, atual.fazendaId);
      }
      if (atual.status === "estornado") toTrpc(MSG_BATIDA_JA_ESTORNADA);
      const motivo = input.motivo.trim();
      if (!motivo) toTrpc(MSG_BATIDA_MOTIVO);
      const lancamento = atual;

      await store.transaction(async tx => {
        if (sessao) {
          if (!tx.revalidar || !tx.travarBatida) {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
          }
          await tx.revalidar(sessao, lancamento.fazendaId, dono);
          const locked = await tx.travarBatida(lancamento.id);
          if (!locked || locked.userId !== dono) toTrpc(MSG_BATIDA_NAO_ENCONTRADA, "NOT_FOUND");
          if (locked.fazendaId !== lancamento.fazendaId) {
            throw new TRPCError({ code: "FORBIDDEN", message: MSG_NUTRICAO_FAZENDA });
          }
          if (locked.status === "estornado") toTrpc(MSG_BATIDA_JA_ESTORNADA);
        }
        const confirmados = await tx.contarFornecimentosConfirmados(lancamento.id);
        const lock = podeEstornarBatida(lancamento.status, confirmados);
        if (!lock.ok) toTrpc(lock.message);
        const movs = await tx.listMovimentacoesAtivas(lancamento.id);
        if (movs.length === 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Não há movimentações ativas para estornar." });
        }
        const grupoId = `e-bat-${lancamento.id}`;
        const originalGrupoId = `bat-${lancamento.id}`;
        const movsOrdenados = [...movs].sort((a, b) => a.estoqueId - b.estoqueId);
        for (const mov of movsOrdenados) {
          const qtd = Math.abs(Number(mov.quantidade));
          await tx.creditarEstoque(mov.estoqueId, qtd, mov.valorEstoqueMovimentado, lancamento.fazendaId);
          const fisicaOrig = mov.quantidadeFisicaSnapshot == null ? null : Number(mov.quantidadeFisicaSnapshot);
          await tx.insertEstorno({
            batidaId: lancamento.id,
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
  };
}

async function dietaComIngredientes(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null> {
  return bancoBatidas.transaction(async (tx) => {
  const [dieta] = await tx
    .select()
    .from(nutricaoDietas)
    .where(and(eq(nutricaoDietas.id, dietaId), eq(nutricaoDietas.userId, userId)))
    .limit(1);
  if (!dieta) return null;
  const ings = await tx.select().from(nutricaoDietaIngredientes).where(eq(nutricaoDietaIngredientes.dietaId, dieta.id));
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
  }, { isolationLevel: "repeatable read" });
}

function toBatidaRow(row: typeof nutricaoBatidas.$inferSelect): BatidaPersistida {
  return {
    id: row.id,
    userId: row.userId,
    fazendaId: row.fazendaId,
    dietaId: row.dietaId,
    data: row.data,
    hora: row.hora ?? null,
    quantidadePreparadaKg: String(row.quantidadePreparadaKg),
    dietaNomeSnapshot: row.dietaNomeSnapshot ?? null,
    custoTotalSnapshot: row.custoTotalSnapshot == null ? null : String(row.custoTotalSnapshot),
    custoKgSnapshot: row.custoKgSnapshot == null ? null : String(row.custoKgSnapshot),
    custoCompleto: Boolean(row.custoCompleto),
    observacoes: row.observacoes ?? null,
    status: row.status === "estornado" ? "estornado" : "confirmado",
    motivoEstorno: row.motivoEstorno ?? null,
    observacaoEstorno: row.observacaoEstorno ?? null,
    estornadoEm: row.estornadoEm ?? null,
  };
}

export const nutricaoBatidasStore: BatidaStore = {
  async assertFazenda(userId, fazendaId) {
    await assertFazendaDoUsuario(userId, fazendaId);
  },
  async listProdutosFazenda(fazendaId) {
    const rows = await bancoBatidas.select().from(estoque).where(eq(estoque.fazendaId, fazendaId));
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
  async listDietasFazenda(userId, fazendaId) {
    const rows = await bancoBatidas
      .select()
      .from(nutricaoDietas)
      .where(and(
        eq(nutricaoDietas.userId, userId),
        eq(nutricaoDietas.fazendaId, fazendaId),
        eq(nutricaoDietas.status, "ativa"),
      ))
      .orderBy(desc(nutricaoDietas.updatedAt));
    const out: NutricaoPlanDietaRef[] = [];
    for (const dieta of rows) {
      const full = await dietaComIngredientes(userId, dieta.id);
      if (full) out.push(full);
    }
    return out;
  },
  async getDieta(userId, dietaId) {
    return dietaComIngredientes(userId, dietaId);
  },
  async lerPreviaConsistente(userId, fazendaId, dietaId) {
    return bancoBatidas.transaction(async (tx) => {
      const [dieta] = await tx.select().from(nutricaoDietas).where(and(
        eq(nutricaoDietas.id, dietaId),
        eq(nutricaoDietas.userId, userId),
      )).limit(1);
      let receita: NutricaoPlanDietaRef | null = null;
      if (dieta) {
        const ings = await tx.select().from(nutricaoDietaIngredientes).where(eq(nutricaoDietaIngredientes.dietaId, dieta.id));
        receita = {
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
      const rows = await tx.select().from(estoque).where(eq(estoque.fazendaId, fazendaId));
      const produtos = rows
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
      return { dieta: receita, produtos };
    }, { isolationLevel: "repeatable read" });
  },
  async find(userId, id) {
    const [row] = await bancoBatidas.select().from(nutricaoBatidas).where(and(
      eq(nutricaoBatidas.id, id), eq(nutricaoBatidas.userId, userId),
    )).limit(1);
    return row ? toBatidaRow(row) : null;
  },
  async findPorId(id) {
    const [row] = await bancoBatidas.select().from(nutricaoBatidas).where(eq(nutricaoBatidas.id, id)).limit(1);
    return row ? toBatidaRow(row) : null;
  },
  async list(userId, fazendaId) {
    const rows = await bancoBatidas.select().from(nutricaoBatidas).where(and(
      eq(nutricaoBatidas.userId, userId), eq(nutricaoBatidas.fazendaId, fazendaId),
    )).orderBy(desc(nutricaoBatidas.data), desc(nutricaoBatidas.id));
    return rows.map(toBatidaRow);
  },
  async listIngredientes(batidaId) {
    const rows = await bancoBatidas.select().from(nutricaoBatidaIngredientes).where(
      eq(nutricaoBatidaIngredientes.batidaId, batidaId),
    );
    return rows.map(r => ({
      batidaId: r.batidaId,
      produtoId: r.produtoId,
      produtoNomeSnapshot: r.produtoNomeSnapshot,
      proporcaoSnapshot: r.proporcaoSnapshot == null ? null : String(r.proporcaoSnapshot),
      quantidadeKg: String(r.quantidadeKg),
      quantidadeUnidade: String(r.quantidadeUnidade),
      unidadeSnapshot: r.unidadeSnapshot,
      custoUnitarioSnapshot: r.custoUnitarioSnapshot == null ? null : String(r.custoUnitarioSnapshot),
      custoTotalSnapshot: r.custoTotalSnapshot == null ? null : String(r.custoTotalSnapshot),
      custoConhecido: Boolean(r.custoConhecido),
      ordem: r.ordem,
    }));
  },
  async listMovimentacoes(batidaId) {
    const rows = await bancoBatidas.select().from(estoqueMovimentacoes).where(
      eq(estoqueMovimentacoes.nutricaoBatidaId, batidaId),
    );
    return rows.map(r => ({
      id: r.id,
      batidaId,
      estoqueId: r.estoqueId,
      quantidade: String(r.quantidade),
      tipo: r.tipo ?? null,
      status: r.status ?? "ativa",
    }));
  },
  async listFornecimentos(batidaId) {
    const rows = await bancoBatidas.select().from(nutricaoFornecimentos).where(
      eq(nutricaoFornecimentos.batidaId, batidaId),
    );
    return rows.map(r => ({
      id: r.id,
      data: r.data,
      hora: r.hora ?? null,
      loteId: r.loteId,
      cochoNomeSnapshot: r.cochoNomeSnapshot ?? null,
      quantidadeFornecidaKg: String(r.quantidadeFornecidaKg),
      status: r.status,
    }));
  },
  async getLoteNome(userId, loteId) {
    const [row] = await bancoBatidas.select({ nome: lotes.nome }).from(lotes).where(and(
      eq(lotes.id, loteId), eq(lotes.userId, userId),
    )).limit(1);
    return row?.nome ?? null;
  },
  transaction(fn) {
    return bancoBatidas.transaction(async tx => fn({
      async insertBatida(row) {
        await exigirFazendaAtiva(tx, row.fazendaId);
        const result = await tx.insert(nutricaoBatidas).values({
          userId: row.userId,
          fazendaId: row.fazendaId,
          dietaId: row.dietaId,
          data: row.data,
          hora: row.hora,
          quantidadePreparadaKg: row.quantidadePreparadaKg,
          dietaNomeSnapshot: row.dietaNomeSnapshot,
          custoTotalSnapshot: row.custoTotalSnapshot,
          custoKgSnapshot: row.custoKgSnapshot,
          custoCompleto: row.custoCompleto,
          observacoes: row.observacoes,
          status: row.status,
          motivoEstorno: row.motivoEstorno,
          observacaoEstorno: row.observacaoEstorno,
        });
        const id = Number((result as any)[0]?.insertId ?? (result as any).insertId);
        if (!Number.isFinite(id) || id <= 0) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Falha ao salvar a batida." });
        }
        return id;
      },
      async insertIngredientes(rows) {
        if (!rows.length) return;
        await tx.insert(nutricaoBatidaIngredientes).values(rows);
      },
      async debitarEstoque(estoqueId, quantidadeUnidade, fazendaId) {
        const [item] = await tx.select().from(estoque).where(eq(estoque.id, estoqueId)).for("update");
        if (!item) throw new TRPCError({ code: "BAD_REQUEST", message: MSG_BATIDA_SALDO });
        exigirProdutoDaFazenda(item.fazendaId, fazendaId);
        if ((item.situacao ?? "ativo") === "inativo") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Produto inativo não recebe movimentação." });
        }
        if (!produtoControlaSaldo(item.controlarSaldo)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: MSG_BATIDA_SALDO });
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
          tipo: NUTRICAO_BATIDA_TIPO_SAIDA,
          dataMovimentacao: row.data,
          quantidade: String(-Math.abs(row.quantidadeUnidade)),
          manejo: NUTRICAO_BATIDA_MANEJO,
          valor: row.valorTotal != null ? String(row.valorTotal) : undefined,
          valorEstoqueMovimentado: row.valorEstoqueMovimentado ?? undefined,
          status: "ativa",
          nutricaoBatidaId: row.batidaId,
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
      async listMovimentacoesAtivas(batidaId) {
        const rows = await tx.select().from(estoqueMovimentacoes).where(and(
          eq(estoqueMovimentacoes.nutricaoBatidaId, batidaId),
          eq(estoqueMovimentacoes.status, "ativa"),
        ));
        return rows.map(r => ({
          id: r.id,
          batidaId,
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
          tipo: NUTRICAO_BATIDA_TIPO_SAIDA,
          dataMovimentacao: row.data,
          quantidade: String(Math.abs(row.quantidadeUnidade)),
          manejo: NUTRICAO_BATIDA_MANEJO,
          status: "estorno",
          originalGrupoId: row.originalGrupoId,
          motivoEstorno: row.motivo,
          nutricaoBatidaId: row.batidaId,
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
        if (!item) throw new TRPCError({ code: "BAD_REQUEST", message: MSG_BATIDA_SALDO });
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
        await exigirEstruturaIdempotente(tx, "nutricao_batidas");
      },
      async gravarChave(id, userId, chave, hash) {
        await gravarChaveNutricao(tx, "nutricao_batidas", id, userId, chave, hash);
      },
      async lerReceitaTravada(userId, dietaId) {
        const [dieta] = await tx.select().from(nutricaoDietas).where(and(
          eq(nutricaoDietas.id, dietaId),
          eq(nutricaoDietas.userId, userId),
        )).for("update").limit(1);
        if (!dieta) return null;
        if (ganchoDuranteReceitaBatida) await ganchoDuranteReceitaBatida();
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
        if (produtoIds.length === 0) return [];
        const alvos = await tx.select({ id: estoque.id }).from(estoque).where(and(
          eq(estoque.fazendaId, fazendaId),
          inArray(estoque.produtoId, produtoIds),
        ));
        const ids = alvos.map(r => r.id).sort((a, b) => a - b);
        const saida: NutricaoFornEstoqueRef[] = [];
        for (const id of ids) {
          const [r] = await tx.select().from(estoque).where(eq(estoque.id, id)).for("update").limit(1);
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
      async travarBatida(id) {
        const [row] = await tx.select({
          status: nutricaoBatidas.status,
          userId: nutricaoBatidas.userId,
          fazendaId: nutricaoBatidas.fazendaId,
        }).from(nutricaoBatidas).where(eq(nutricaoBatidas.id, id)).for("update").limit(1);
        return row ?? null;
      },
      async setEstornado(id, patch) {
        await tx.update(nutricaoBatidas).set({
          status: "estornado",
          motivoEstorno: patch.motivoEstorno,
          observacaoEstorno: patch.observacaoEstorno,
          estornadoPorUserId: patch.estornadoPorUserId,
          estornadoEm: new Date(),
        }).where(eq(nutricaoBatidas.id, id));
      },
      async contarFornecimentosConfirmados(batidaId) {
        await tx.execute(sql`SELECT id FROM nutricao_batidas WHERE id = ${batidaId} FOR UPDATE`);
        const rows = await tx.select({ id: nutricaoFornecimentos.id }).from(nutricaoFornecimentos).where(and(
          eq(nutricaoFornecimentos.batidaId, batidaId),
          eq(nutricaoFornecimentos.status, "confirmado"),
        ));
        return rows.length;
      },
    }), { isolationLevel: "read committed" }).catch((erro) => {
      recusarSeDeadlockEstoque(erro);
      throw erro;
    });
  },
};

export const nutricaoBatidasService = createNutricaoBatidasService(nutricaoBatidasStore);
