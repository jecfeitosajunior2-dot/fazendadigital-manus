import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import {
  animais,
  estoque,
  lotes,
  nutricaoDietaIngredientes,
  nutricaoDietas,
  nutricaoFornecimentos,
  nutricaoPlanejamentos,
  pesagens,
} from "../drizzle/schema";
import {
  acoesPlanejamento,
  calcularProjecaoPlanejamento,
  dataFimAoSubstituir,
  dataFimEncerramentoManual,
  diagnosticoLegadoCancelado,
  formatarMetaPlan,
  hojeISODateLocal,
  mesmaOrigemNutricional,
  MSG_PLAN_CANCELAR_STATUS,
  MSG_PLAN_CONFLITO,
  MSG_PLAN_DIETA,
  MSG_PLAN_ENCERRAR_STATUS,
  MSG_PLAN_MATERIAL_INICIADO,
  MSG_PLAN_NAO_ENCONTRADO,
  MSG_PLAN_OWNERSHIP,
  MSG_PLAN_SUBSTITUIR_STATUS,
  planejamentoJaIniciou,
  mudouCampoMaterial,
  normalizarDataCivil,
  origemNormalizada,
  parseDiasSemana,
  periodosSobrepostos,
  podeCancelarPlanejamento,
  podeEditarMaterialmente,
  podeEncerrarPlanejamento,
  serializarDiasSemana,
  situacaoTemporal,
  validarPlanejamentoInput,
  type NutricaoPlanDietaRef,
  type NutricaoPlanInput,
  type NutricaoPlanLoteRef,
  type NutricaoPlanPesagemRef,
  type NutricaoPlanProdutoRef,
  type NutricaoPlanSituacao,
  type NutricaoPlanStatusAdmin,
} from "../shared/nutricaoPlanejamento";
import { custoMedioFonteTecnica } from "../shared/estoqueCapital";
import { db as dbPadrao } from "./db";
import { recusarSeDeadlockEstoque } from "./estoqueConcorrencia";
import { exigirFazendaAtiva } from "./fazendaSituacao";
import { assertFazendaDoUsuario } from "./manejoContexto";
import {
  autorizarNutricaoNaTransacao,
  avisarTravaPlano,
  MSG_NUTRICAO_SEM_SESSAO,
  resolverDonoNutricao,
  type SessaoNutricao,
} from "./nutricaoOperacaoAutorizada";

let bancoPlan: typeof dbPadrao = dbPadrao;

export function definirBancoNutricaoPlanejamento(banco: typeof dbPadrao | null) {
  bancoPlan = banco ?? dbPadrao;
}

export type NutricaoPlanPersistido = {
  id: number;
  userId: number;
  fazendaId: number;
  loteId: number;
  tipoOrigem: string;
  produtoId: number | null;
  dietaId: number | null;
  modalidadeMeta: string;
  valorMeta: string | null;
  frequencia: string;
  tratosPorDia: number | null;
  frequenciaIntervaloDias: number | null;
  frequenciaDiasSemana: string | null;
  nome: string | null;
  observacoes: string | null;
  dataInicio: string;
  dataFim: string | null;
  status: NutricaoPlanStatusAdmin;
};

export type NutricaoPlanTx = {
  insert(row: Omit<NutricaoPlanPersistido, "id">): Promise<number>;
  update(id: number, userId: number, patch: Partial<Omit<NutricaoPlanPersistido, "id" | "userId">>): Promise<void>;
  revalidar?(sessao: SessaoNutricao, fazendaId: number, donoEsperado: number): Promise<void>;
  travarPlano?(id: number): Promise<{
    userId: number;
    fazendaId: number;
    status: string;
    dataInicio: string;
    dataFim: string | null;
    loteId: number;
  } | null>;
  travarDieta?(id: number): Promise<{ userId: number; fazendaId: number; status: string } | null>;
  list?(userId: number, fazendaId: number): Promise<NutricaoPlanPersistido[]>;
  getLote?(userId: number, loteId: number): Promise<NutricaoPlanLoteRef | null>;
  getDieta?(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null>;
  listProdutos?(fazendaId: number): Promise<NutricaoPlanProdutoRef[]>;
  contarFornecimentos?(userId: number, planejamentoId: number): Promise<number>;
};

export type NutricaoPlanStore = {
  assertFazenda(userId: number, fazendaId: number): Promise<void>;
  listProdutosFazenda(fazendaId: number): Promise<NutricaoPlanProdutoRef[]>;
  listDietasFazenda(userId: number, fazendaId: number): Promise<NutricaoPlanDietaRef[]>;
  getDieta(userId: number, dietaId: number): Promise<NutricaoPlanDietaRef | null>;
  getLote(userId: number, loteId: number): Promise<NutricaoPlanLoteRef | null>;
  listLotesFazenda(userId: number, fazendaId: number): Promise<NutricaoPlanLoteRef[]>;
  listAnimaisAtivosLote(userId: number, loteId: number): Promise<number[]>;
  listPesagensAnimais(userId: number, animalIds: number[]): Promise<NutricaoPlanPesagemRef[]>;
  find(userId: number, id: number): Promise<NutricaoPlanPersistido | null>;
  findPorId?(id: number): Promise<NutricaoPlanPersistido | null>;
  list(userId: number, fazendaId: number): Promise<NutricaoPlanPersistido[]>;
  contarFornecimentosConfirmados(userId: number, planejamentoId: number): Promise<number>;
  transaction<T>(fn: (tx: NutricaoPlanTx) => Promise<T>): Promise<T>;
};

function produtoNome(produtos: NutricaoPlanProdutoRef[], produtoId: number): string | undefined {
  return produtos.find(p => p.produtoId === produtoId)?.nome;
}

function toTrpc(message: string, code: "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN" = "BAD_REQUEST"): never {
  throw new TRPCError({ code, message });
}

function toStatus(value: string | null | undefined): NutricaoPlanStatusAdmin {
  if (value === "encerrado" || value === "cancelado") return value;
  return "ativo";
}

function toRowInput(userId: number, input: NutricaoPlanInput, status: NutricaoPlanStatusAdmin): Omit<NutricaoPlanPersistido, "id"> {
  const origem = origemNormalizada(input);
  return {
    userId,
    fazendaId: input.fazendaId,
    loteId: input.loteId,
    tipoOrigem: origem.tipoOrigem ?? input.tipoOrigem,
    produtoId: origem.produtoId,
    dietaId: origem.dietaId,
    modalidadeMeta: input.modalidadeMeta,
    valorMeta: input.modalidadeMeta === "ad_libitum" || input.valorMeta == null ? null : String(input.valorMeta),
    frequencia: input.frequencia,
    tratosPorDia: input.tratosPorDia != null ? Number(input.tratosPorDia) : null,
    frequenciaIntervaloDias: input.frequenciaIntervaloDias != null ? Number(input.frequenciaIntervaloDias) : null,
    frequenciaDiasSemana: serializarDiasSemana(input.frequenciaDiasSemana),
    nome: input.nome?.trim() || null,
    observacoes: input.observacoes?.trim() || null,
    dataInicio: normalizarDataCivil(input.dataInicio)!,
    dataFim: normalizarDataCivil(input.dataFim ?? null),
    status,
  };
}

export function createNutricaoPlanejamentoService(store: NutricaoPlanStore) {
  async function donoDaFazenda(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
    if (!sessao) {
      await store.assertFazenda(userId, fazendaId);
      return userId;
    }
    const acesso = await resolverDonoNutricao(userId, fazendaId, sessao, bancoPlan);
    return acesso.dono;
  }

  async function planoDoDono(userId: number, id: number, sessao?: SessaoNutricao) {
    if (!sessao) {
      const plano = await store.find(userId, id);
      if (!plano) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
      if (plano.userId !== userId) toTrpc(MSG_PLAN_OWNERSHIP, "FORBIDDEN");
      await store.assertFazenda(userId, plano.fazendaId);
      return { plano, dono: userId };
    }
    if (!store.findPorId) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
    }
    const plano = await store.findPorId(id);
    if (!plano) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
    const dono = await donoDaFazenda(userId, plano.fazendaId, sessao);
    if (plano.userId !== dono) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
    return { plano, dono };
  }

  function exigirLeitura(tx: NutricaoPlanTx): asserts tx is NutricaoPlanTx & {
    revalidar: NonNullable<NutricaoPlanTx["revalidar"]>;
    list: NonNullable<NutricaoPlanTx["list"]>;
    getLote: NonNullable<NutricaoPlanTx["getLote"]>;
    getDieta: NonNullable<NutricaoPlanTx["getDieta"]>;
    listProdutos: NonNullable<NutricaoPlanTx["listProdutos"]>;
    travarDieta: NonNullable<NutricaoPlanTx["travarDieta"]>;
    travarPlano: NonNullable<NutricaoPlanTx["travarPlano"]>;
    contarFornecimentos: NonNullable<NutricaoPlanTx["contarFornecimentos"]>;
  } {
    if (!tx.revalidar || !tx.list || !tx.getLote || !tx.getDieta || !tx.listProdutos || !tx.travarDieta || !tx.travarPlano || !tx.contarFornecimentos) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_NUTRICAO_SEM_SESSAO });
    }
  }

  async function contextoValidacao(userId: number, input: NutricaoPlanInput) {
    const lote = await store.getLote(userId, input.loteId);
    const origem = origemNormalizada(input);
    let produto: NutricaoPlanProdutoRef | null = null;
    let dieta: NutricaoPlanDietaRef | null = null;
    if (origem.tipoOrigem === "produto" && origem.produtoId) {
      const produtos = await store.listProdutosFazenda(input.fazendaId);
      produto = produtos.find(p => p.produtoId === origem.produtoId) ?? null;
    }
    if (origem.tipoOrigem === "dieta" && origem.dietaId) {
      dieta = await store.getDieta(userId, origem.dietaId);
    }
    return { lote, produto, dieta };
  }

  async function assertSemConflito(
    userId: number,
    input: NutricaoPlanInput,
    ignoreId?: number,
  ) {
    const existentes = await store.list(userId, input.fazendaId);
    const origem = origemNormalizada(input);
    for (const atual of existentes) {
      if (ignoreId && atual.id === ignoreId) continue;
      if (atual.loteId !== input.loteId) continue;
      if (atual.status === "cancelado") continue;
      if (!origem.tipoOrigem || !mesmaOrigemNutricional(atual, { ...origem, tipoOrigem: origem.tipoOrigem })) continue;
      if (periodosSobrepostos(atual.dataInicio, atual.dataFim, input.dataInicio, input.dataFim ?? null)) {
        toTrpc(MSG_PLAN_CONFLITO);
      }
    }
  }

  async function contextoNoTx(tx: NutricaoPlanTx, dono: number, input: NutricaoPlanInput) {
    exigirLeitura(tx);
    const lote = await tx.getLote(dono, input.loteId);
    const origem = origemNormalizada(input);
    let produto: NutricaoPlanProdutoRef | null = null;
    let dieta: NutricaoPlanDietaRef | null = null;
    if (origem.tipoOrigem === "produto" && origem.produtoId) {
      const produtos = await tx.listProdutos(input.fazendaId);
      produto = produtos.find(p => p.produtoId === origem.produtoId) ?? null;
    }
    if (origem.tipoOrigem === "dieta" && origem.dietaId) {
      const locked = await tx.travarDieta(origem.dietaId);
      if (!locked || locked.userId !== dono || locked.fazendaId !== input.fazendaId) {
        toTrpc(MSG_PLAN_DIETA);
      }
      dieta = await tx.getDieta(dono, origem.dietaId);
    }
    return { lote, produto, dieta };
  }

  async function conflitoNoTx(tx: NutricaoPlanTx, dono: number, input: NutricaoPlanInput, ignoreId?: number) {
    exigirLeitura(tx);
    const existentes = await tx.list(dono, input.fazendaId);
    const origem = origemNormalizada(input);
    for (const atual of existentes) {
      if (ignoreId && atual.id === ignoreId) continue;
      if (atual.loteId !== input.loteId) continue;
      if (atual.status === "cancelado") continue;
      if (!origem.tipoOrigem || !mesmaOrigemNutricional(atual, { ...origem, tipoOrigem: origem.tipoOrigem })) continue;
      if (periodosSobrepostos(atual.dataInicio, atual.dataFim, input.dataInicio, input.dataFim ?? null)) {
        toTrpc(MSG_PLAN_CONFLITO);
      }
    }
  }

  async function montarProjecao(
    userId: number,
    plan: {
      fazendaId: number;
      loteId: number;
      tipoOrigem: string;
      produtoId?: number | null;
      dietaId?: number | null;
      modalidadeMeta: string;
      valorMeta?: number | string | null;
      tratosPorDia?: number | null;
    },
    hojeISO: string,
  ) {
    const produtos = await store.listProdutosFazenda(plan.fazendaId);
    const produtosPorId = new Map(produtos.map(p => [p.produtoId, p]));
    const animalIds = await store.listAnimaisAtivosLote(userId, plan.loteId);
    const pesagensAnimais = await store.listPesagensAnimais(userId, animalIds);
    const produto = plan.produtoId ? produtosPorId.get(plan.produtoId) ?? null : null;
    const dieta = plan.dietaId ? await store.getDieta(userId, plan.dietaId) : null;
    return calcularProjecaoPlanejamento({
      modalidadeMeta: plan.modalidadeMeta,
      valorMeta: plan.valorMeta == null || plan.valorMeta === "" ? null : Number(plan.valorMeta),
      tratosPorDia: plan.tratosPorDia,
      tipoOrigem: plan.tipoOrigem,
      animalIds,
      pesagens: pesagensAnimais,
      hojeISO,
      produto,
      dieta,
      produtosPorId,
    });
  }

  async function hidratar(
    userId: number,
    plan: NutricaoPlanPersistido,
    hojeISO: string,
    temFornecimentoConfirmado = false,
  ) {
    const lote = await store.getLote(userId, plan.loteId);
    const produtos = await store.listProdutosFazenda(plan.fazendaId);
    const produto = plan.produtoId ? produtos.find(p => p.produtoId === plan.produtoId) ?? null : null;
    const dieta = plan.dietaId ? await store.getDieta(userId, plan.dietaId) : null;
    const projecao = await montarProjecao(userId, plan, hojeISO);
    const situacao = situacaoTemporal({
      status: plan.status,
      dataInicio: plan.dataInicio,
      dataFim: plan.dataFim,
      hojeISO,
    });
    const origemNome = plan.tipoOrigem === "dieta" ? (dieta?.nome ?? "Dieta") : (produto?.nome ?? "Produto");
    return {
      ...plan,
      valorMeta: plan.valorMeta == null ? null : Number(plan.valorMeta),
      frequenciaDiasSemana: parseDiasSemana(plan.frequenciaDiasSemana),
      loteNome: lote?.nome ?? `Lote ${plan.loteId}`,
      origemNome,
      metaLabel: formatarMetaPlan(plan.modalidadeMeta, plan.valorMeta == null ? null : Number(plan.valorMeta)),
      situacao,
      acoes: acoesPlanejamento({ status: plan.status, dataInicio: plan.dataInicio, hojeISO }),
      diagnosticoLegado: diagnosticoLegadoCancelado({
        status: plan.status,
        dataInicio: plan.dataInicio,
        hojeISO,
        temFornecimentoConfirmado,
      }),
      projecao: {
        ...projecao,
        autonomiaDieta: projecao.autonomiaDieta
          ? {
              ...projecao.autonomiaDieta,
              limitanteNome: projecao.autonomiaDieta.limitanteProdutoId
                ? (produtoNome(produtos, projecao.autonomiaDieta.limitanteProdutoId) ?? null)
                : null,
            }
          : null,
      },
    };
  }

  return {
    async listar(
      userId: number,
      input: { fazendaId: number; loteId?: number; situacao?: NutricaoPlanSituacao; search?: string },
      hojeISO = hojeISODateLocal(),
      sessao?: SessaoNutricao,
    ) {
      const dono = await donoDaFazenda(userId, input.fazendaId, sessao);
      const rows = await store.list(dono, input.fazendaId);
      const hidratados = [];
      for (const row of rows) {
        if (input.loteId && row.loteId !== input.loteId) continue;
        const item = await hidratar(dono, row, hojeISO);
        if (input.situacao && item.situacao !== input.situacao) continue;
        if (input.search) {
          const q = input.search.trim().toLowerCase();
          const blob = `${item.loteNome} ${item.origemNome} ${item.nome ?? ""}`.toLowerCase();
          if (!blob.includes(q)) continue;
        }
        hidratados.push(item);
      }
      return hidratados;
    },

    async obter(userId: number, id: number, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      const { plano, dono } = await planoDoDono(userId, id, sessao);
      const execucoes = await store.contarFornecimentosConfirmados(dono, plano.id);
      return hidratar(dono, plano, hojeISO, execucoes > 0);
    },

    async listarLotes(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
      const dono = await donoDaFazenda(userId, fazendaId, sessao);
      return store.listLotesFazenda(dono, fazendaId);
    },

    async listarProdutos(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
      await donoDaFazenda(userId, fazendaId, sessao);
      return store.listProdutosFazenda(fazendaId);
    },

    async listarDietas(userId: number, fazendaId: number, sessao?: SessaoNutricao) {
      const dono = await donoDaFazenda(userId, fazendaId, sessao);
      return store.listDietasFazenda(dono, fazendaId);
    },

    async preview(userId: number, input: NutricaoPlanInput, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      const dono = await donoDaFazenda(userId, input.fazendaId, sessao);
      return montarProjecao(dono, {
        ...input,
        valorMeta: input.valorMeta,
      }, hojeISO);
    },

    async criar(userId: number, input: NutricaoPlanInput, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (sessao) {
        const dono = await donoDaFazenda(userId, input.fazendaId, sessao);
        const id = await store.transaction(async tx => {
          exigirLeitura(tx);
          await tx.revalidar(sessao, input.fazendaId, dono);
          const ctx = await contextoNoTx(tx, dono, input);
          const check = validarPlanejamentoInput(input, ctx);
          if (!check.ok) toTrpc(check.message);
          await conflitoNoTx(tx, dono, input);
          return tx.insert(toRowInput(dono, input, "ativo"));
        });
        return { success: true as const, id, situacao: situacaoTemporal({
          status: "ativo",
          dataInicio: input.dataInicio,
          dataFim: input.dataFim ?? null,
          hojeISO,
        }) };
      }
      await store.assertFazenda(userId, input.fazendaId);
      const ctx = await contextoValidacao(userId, input);
      const check = validarPlanejamentoInput(input, ctx);
      if (!check.ok) toTrpc(check.message);
      await assertSemConflito(userId, input);
      const id = await store.transaction(async tx => tx.insert(toRowInput(userId, input, "ativo")));
      return { success: true as const, id, situacao: situacaoTemporal({
        status: "ativo",
        dataInicio: input.dataInicio,
        dataFim: input.dataFim ?? null,
        hojeISO,
      }) };
    },

    async editar(userId: number, id: number, input: NutricaoPlanInput, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (sessao) {
        const { plano: atual, dono } = await planoDoDono(userId, id, sessao);
        if (input.fazendaId !== atual.fazendaId) toTrpc("A fazenda do planejamento não pode ser alterada.");
        await store.transaction(async tx => {
          exigirLeitura(tx);
          await tx.revalidar(sessao, atual.fazendaId, dono);
          const locked = await tx.travarPlano(id);
          if (!locked || locked.userId !== dono) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
          await avisarTravaPlano();
          if (locked.fazendaId !== atual.fazendaId) toTrpc("A fazenda do planejamento não pode ser alterada.");
          if (locked.status === "cancelado" || locked.status === "encerrado") {
            toTrpc("Planejamento encerrado ou cancelado não pode ser editado.");
          }
          const base = { ...atual, status: toStatus(locked.status), dataInicio: locked.dataInicio, dataFim: locked.dataFim };
          if (mudouCampoMaterial(base, input) && !podeEditarMaterialmente(locked.dataInicio, hojeISO)) {
            toTrpc(MSG_PLAN_MATERIAL_INICIADO);
          }
          const ctx = await contextoNoTx(tx, dono, { ...input, fazendaId: atual.fazendaId });
          const check = validarPlanejamentoInput({ ...input, fazendaId: atual.fazendaId }, ctx);
          if (!check.ok) toTrpc(check.message);
          await conflitoNoTx(tx, dono, { ...input, fazendaId: atual.fazendaId }, id);
          const row = toRowInput(dono, { ...input, fazendaId: atual.fazendaId }, toStatus(locked.status));
          const { userId: _u, ...patch } = row;
          await tx.update(id, dono, patch);
        });
        return { success: true as const, id };
      }
      const atual = await store.find(userId, id);
      if (!atual) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
      if (atual.userId !== userId) toTrpc(MSG_PLAN_OWNERSHIP, "FORBIDDEN");
      await store.assertFazenda(userId, atual.fazendaId);
      if (input.fazendaId !== atual.fazendaId) toTrpc("A fazenda do planejamento não pode ser alterada.");
      if (atual.status === "cancelado" || atual.status === "encerrado") {
        toTrpc("Planejamento encerrado ou cancelado não pode ser editado.");
      }
      const material = mudouCampoMaterial(atual, input);
      if (material && !podeEditarMaterialmente(atual.dataInicio, hojeISO)) {
        toTrpc(MSG_PLAN_MATERIAL_INICIADO);
      }
      const ctx = await contextoValidacao(userId, input);
      const check = validarPlanejamentoInput(input, ctx);
      if (!check.ok) toTrpc(check.message);
      await assertSemConflito(userId, input, id);
      await store.transaction(async tx => {
        const row = toRowInput(userId, input, atual.status);
        const { userId: _u, ...patch } = row;
        await tx.update(id, userId, patch);
      });
      return { success: true as const, id };
    },

    async substituir(userId: number, id: number, input: NutricaoPlanInput, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (sessao) {
        const { plano: atual, dono } = await planoDoDono(userId, id, sessao);
        const resultado = await store.transaction(async tx => {
          exigirLeitura(tx);
          await tx.revalidar(sessao, atual.fazendaId, dono);
          const locked = await tx.travarPlano(id);
          if (!locked || locked.userId !== dono) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
          await avisarTravaPlano();
          if (locked.status !== "ativo") toTrpc(MSG_PLAN_SUBSTITUIR_STATUS);
          if (!planejamentoJaIniciou(locked.dataInicio, hojeISO)) {
            if (input.fazendaId !== locked.fazendaId) toTrpc("A fazenda do planejamento não pode ser alterada.");
            const base = { ...atual, status: toStatus(locked.status), dataInicio: locked.dataInicio, dataFim: locked.dataFim };
            if (mudouCampoMaterial(base, input) && !podeEditarMaterialmente(locked.dataInicio, hojeISO)) {
              toTrpc(MSG_PLAN_MATERIAL_INICIADO);
            }
            const ctx = await contextoNoTx(tx, dono, { ...input, fazendaId: locked.fazendaId });
            const check = validarPlanejamentoInput({ ...input, fazendaId: locked.fazendaId }, ctx);
            if (!check.ok) toTrpc(check.message);
            await conflitoNoTx(tx, dono, { ...input, fazendaId: locked.fazendaId }, id);
            const row = toRowInput(dono, { ...input, fazendaId: locked.fazendaId }, "ativo");
            const { userId: _u, ...patch } = row;
            await tx.update(id, dono, patch);
            return { id, encerradoId: null as number | null, dataFimAnterior: null as string | null };
          }
          const novoInicio = normalizarDataCivil(input.dataInicio) ?? hojeISO;
          const corte = dataFimAoSubstituir(locked.dataInicio, novoInicio);
          if (!corte.ok) toTrpc(corte.message);
          const novoInput: NutricaoPlanInput = { ...input, fazendaId: locked.fazendaId, dataInicio: novoInicio };
          const ctx = await contextoNoTx(tx, dono, novoInput);
          const check = validarPlanejamentoInput(novoInput, ctx);
          if (!check.ok) toTrpc(check.message);
          await conflitoNoTx(tx, dono, novoInput, id);
          await tx.update(id, dono, { status: "encerrado", dataFim: corte.dataFim });
          const novoId = await tx.insert(toRowInput(dono, novoInput, "ativo"));
          return { id: novoId, encerradoId: id, dataFimAnterior: corte.dataFim };
        });
        return { success: true as const, ...resultado };
      }
      const atual = await store.find(userId, id);
      if (!atual) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
      await store.assertFazenda(userId, atual.fazendaId);
      if (atual.status !== "ativo") toTrpc(MSG_PLAN_SUBSTITUIR_STATUS);
      if (!planejamentoJaIniciou(atual.dataInicio, hojeISO)) {
        const edited = await this.editar(userId, id, input, hojeISO);
        return { success: true as const, id: edited.id, encerradoId: null, dataFimAnterior: null };
      }
      const novoInicio = normalizarDataCivil(input.dataInicio) ?? hojeISO;
      const corte = dataFimAoSubstituir(atual.dataInicio, novoInicio);
      if (!corte.ok) toTrpc(corte.message);
      const novoInput: NutricaoPlanInput = { ...input, fazendaId: atual.fazendaId, dataInicio: novoInicio };
      const ctx = await contextoValidacao(userId, novoInput);
      const check = validarPlanejamentoInput(novoInput, ctx);
      if (!check.ok) toTrpc(check.message);
      await assertSemConflito(userId, novoInput, id);
      const novoId = await store.transaction(async tx => {
        await tx.update(id, userId, { status: "encerrado", dataFim: corte.dataFim });
        return tx.insert(toRowInput(userId, novoInput, "ativo"));
      });
      return { success: true as const, id: novoId, encerradoId: id, dataFimAnterior: corte.dataFim };
    },

    async encerrar(userId: number, id: number, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (sessao) {
        const { plano: atual, dono } = await planoDoDono(userId, id, sessao);
        const dataFim = await store.transaction(async tx => {
          exigirLeitura(tx);
          await tx.revalidar(sessao, atual.fazendaId, dono);
          const locked = await tx.travarPlano(id);
          if (!locked || locked.userId !== dono) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
          await avisarTravaPlano();
          const check = podeEncerrarPlanejamento({
            status: locked.status,
            dataInicio: locked.dataInicio,
            hojeISO,
          });
          if (!check.ok) toTrpc(check.message ?? MSG_PLAN_ENCERRAR_STATUS);
          const fim = dataFimEncerramentoManual(hojeISO);
          await tx.update(id, dono, { status: "encerrado", dataFim: fim });
          return fim;
        });
        return { success: true as const, status: "encerrado" as const, dataFim };
      }
      const atual = await store.find(userId, id);
      if (!atual) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
      await store.assertFazenda(userId, atual.fazendaId);
      const check = podeEncerrarPlanejamento({
        status: atual.status,
        dataInicio: atual.dataInicio,
        hojeISO,
      });
      if (!check.ok) toTrpc(check.message ?? MSG_PLAN_ENCERRAR_STATUS);
      const dataFim = dataFimEncerramentoManual(hojeISO);
      await store.transaction(async tx => {
        await tx.update(id, userId, { status: "encerrado", dataFim });
      });
      return { success: true as const, status: "encerrado" as const, dataFim };
    },

    async cancelar(userId: number, id: number, hojeISO = hojeISODateLocal(), sessao?: SessaoNutricao) {
      if (sessao) {
        const { plano: atual, dono } = await planoDoDono(userId, id, sessao);
        await store.transaction(async tx => {
          exigirLeitura(tx);
          await tx.revalidar(sessao, atual.fazendaId, dono);
          const locked = await tx.travarPlano(id);
          if (!locked || locked.userId !== dono) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
          await avisarTravaPlano();
          const execucoes = await tx.contarFornecimentos(dono, id);
          const check = podeCancelarPlanejamento({
            status: locked.status,
            dataInicio: locked.dataInicio,
            hojeISO,
            temFornecimentoConfirmado: execucoes > 0,
          });
          if (!check.ok) toTrpc(check.message ?? MSG_PLAN_CANCELAR_STATUS);
          await tx.update(id, dono, { status: "cancelado" });
        });
        return { success: true as const, status: "cancelado" as const };
      }
      const atual = await store.find(userId, id);
      if (!atual) toTrpc(MSG_PLAN_NAO_ENCONTRADO, "NOT_FOUND");
      await store.assertFazenda(userId, atual.fazendaId);
      const execucoes = await store.contarFornecimentosConfirmados(userId, atual.id);
      const check = podeCancelarPlanejamento({
        status: atual.status,
        dataInicio: atual.dataInicio,
        hojeISO,
        temFornecimentoConfirmado: execucoes > 0,
      });
      if (!check.ok) toTrpc(check.message ?? MSG_PLAN_CANCELAR_STATUS);
      await store.transaction(async tx => {
        await tx.update(id, userId, { status: "cancelado" });
      });
      return { success: true as const, status: "cancelado" as const };
    },
  };
}

function toPlanRow(row: typeof nutricaoPlanejamentos.$inferSelect): NutricaoPlanPersistido {
  return {
    id: row.id,
    userId: row.userId,
    fazendaId: row.fazendaId,
    loteId: row.loteId,
    tipoOrigem: row.tipoOrigem,
    produtoId: row.produtoId ?? null,
    dietaId: row.dietaId ?? null,
    modalidadeMeta: row.modalidadeMeta,
    valorMeta: row.valorMeta == null ? null : String(row.valorMeta),
    frequencia: row.frequencia,
    tratosPorDia: row.tratosPorDia ?? null,
    frequenciaIntervaloDias: row.frequenciaIntervaloDias ?? null,
    frequenciaDiasSemana: row.frequenciaDiasSemana ?? null,
    nome: row.nome ?? null,
    observacoes: row.observacoes ?? null,
    dataInicio: row.dataInicio,
    dataFim: row.dataFim ?? null,
    status: toStatus(row.status),
  };
}

async function dietaComIngredientes(
  userId: number,
  dietaId: number,
): Promise<NutricaoPlanDietaRef | null> {
  const [dieta] = await bancoPlan
    .select()
    .from(nutricaoDietas)
    .where(and(eq(nutricaoDietas.id, dietaId), eq(nutricaoDietas.userId, userId)))
    .limit(1);
  if (!dieta) return null;
  const ings = await bancoPlan
    .select()
    .from(nutricaoDietaIngredientes)
    .where(eq(nutricaoDietaIngredientes.dietaId, dieta.id));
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

export const nutricaoPlanejamentoStore: NutricaoPlanStore = {
  async assertFazenda(userId, fazendaId) {
    await assertFazendaDoUsuario(userId, fazendaId);
  },

  async listProdutosFazenda(fazendaId) {
    const rows = await bancoPlan
      .select({
        produtoId: estoque.produtoId,
        nome: estoque.nome,
        unidade: estoque.unidade,
        valorUnitario: estoque.valorUnitario,
        valorTotalEstoque: estoque.valorTotalEstoque,
        capitalInicializadoEm: estoque.capitalInicializadoEm,
        quantidade: estoque.quantidade,
        controlarSaldo: estoque.controlarSaldo,
        embalagens: estoque.embalagens,
        situacao: estoque.situacao,
      })
      .from(estoque)
      .where(eq(estoque.fazendaId, fazendaId));
    return rows
      .filter(r => r.produtoId != null && r.produtoId > 0 && (r.situacao ?? "ativo") !== "inativo")
      .map(r => ({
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
        controlarSaldo: r.controlarSaldo !== false,
        embalagens: r.embalagens ?? null,
        vinculadoFazenda: true,
      }));
  },

  async listDietasFazenda(userId, fazendaId) {
    const rows = await bancoPlan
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

  async getLote(userId, loteId) {
    const [row] = await bancoPlan
      .select({
        id: lotes.id, userId: lotes.userId, fazendaId: lotes.fazendaId, ativo: lotes.ativo, nome: lotes.nome,
      })
      .from(lotes)
      .where(and(eq(lotes.id, loteId), eq(lotes.userId, userId)))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      fazendaId: row.fazendaId ?? null,
      ativo: row.ativo !== false,
      nome: row.nome,
    };
  },

  async listLotesFazenda(userId, fazendaId) {
    const rows = await bancoPlan
      .select({
        id: lotes.id, userId: lotes.userId, fazendaId: lotes.fazendaId, ativo: lotes.ativo, nome: lotes.nome,
      })
      .from(lotes)
      .where(and(eq(lotes.userId, userId), eq(lotes.fazendaId, fazendaId), eq(lotes.ativo, true)))
      .orderBy(desc(lotes.id));
    return rows.map(row => ({
      id: row.id,
      userId: row.userId,
      fazendaId: row.fazendaId ?? null,
      ativo: row.ativo !== false,
      nome: row.nome,
    }));
  },

  async listAnimaisAtivosLote(userId, loteId) {
    const rows = await bancoPlan
      .select({ id: animais.id })
      .from(animais)
      .where(and(eq(animais.userId, userId), eq(animais.loteId, loteId), eq(animais.status, "ativo")));
    return rows.map(r => r.id);
  },

  async listPesagensAnimais(userId, animalIds) {
    if (animalIds.length === 0) return [];
    const rows = await bancoPlan
      .select({
        animalId: pesagens.animalId,
        peso: pesagens.peso,
        data: pesagens.data,
      })
      .from(pesagens)
      .where(and(eq(pesagens.userId, userId), inArray(pesagens.animalId, animalIds)));
    return rows
      .map(r => ({
        animalId: r.animalId,
        peso: Number(r.peso),
        data: r.data,
      }))
      .filter(r => Number.isFinite(r.peso) && r.peso > 0);
  },

  async find(userId, id) {
    const [row] = await bancoPlan
      .select()
      .from(nutricaoPlanejamentos)
      .where(and(eq(nutricaoPlanejamentos.id, id), eq(nutricaoPlanejamentos.userId, userId)))
      .limit(1);
    return row ? toPlanRow(row) : null;
  },

  async findPorId(id) {
    const [row] = await bancoPlan
      .select()
      .from(nutricaoPlanejamentos)
      .where(eq(nutricaoPlanejamentos.id, id))
      .limit(1);
    return row ? toPlanRow(row) : null;
  },

  async list(userId, fazendaId) {
    const rows = await bancoPlan
      .select()
      .from(nutricaoPlanejamentos)
      .where(and(eq(nutricaoPlanejamentos.userId, userId), eq(nutricaoPlanejamentos.fazendaId, fazendaId)))
      .orderBy(desc(nutricaoPlanejamentos.dataInicio), desc(nutricaoPlanejamentos.id));
    return rows.map(toPlanRow);
  },

  async contarFornecimentosConfirmados(userId, planejamentoId) {
    const [row] = await bancoPlan
      .select({ n: count() })
      .from(nutricaoFornecimentos)
      .where(and(
        eq(nutricaoFornecimentos.userId, userId),
        eq(nutricaoFornecimentos.planejamentoId, planejamentoId),
        eq(nutricaoFornecimentos.status, "confirmado"),
      ));
    return Number(row?.n ?? 0);
  },

  transaction(fn) {
    return bancoPlan.transaction(async tx => fn({
      async insert(row) {
        await exigirFazendaAtiva(tx, row.fazendaId);
        const result = await tx.insert(nutricaoPlanejamentos).values(row);
        const id = Number((result as any)[0]?.insertId ?? (result as any).insertId);
        if (!Number.isFinite(id) || id <= 0) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Falha ao salvar o planejamento." });
        }
        return id;
      },
      async update(id, userId, patch) {
        await tx
          .update(nutricaoPlanejamentos)
          .set(patch)
          .where(and(eq(nutricaoPlanejamentos.id, id), eq(nutricaoPlanejamentos.userId, userId)));
      },
      async revalidar(sessao, fazendaId, donoEsperado) {
        const acesso = await autorizarNutricaoNaTransacao(tx, sessao, fazendaId);
        if (acesso.titularUserId !== donoEsperado) {
          throw new TRPCError({ code: "NOT_FOUND", message: MSG_PLAN_NAO_ENCONTRADO });
        }
      },
      async travarPlano(id) {
        const [row] = await tx.select({
          userId: nutricaoPlanejamentos.userId,
          fazendaId: nutricaoPlanejamentos.fazendaId,
          status: nutricaoPlanejamentos.status,
          dataInicio: nutricaoPlanejamentos.dataInicio,
          dataFim: nutricaoPlanejamentos.dataFim,
          loteId: nutricaoPlanejamentos.loteId,
        }).from(nutricaoPlanejamentos).where(eq(nutricaoPlanejamentos.id, id)).for("update").limit(1);
        return row ?? null;
      },
      async travarDieta(id) {
        const [row] = await tx.select({
          userId: nutricaoDietas.userId,
          fazendaId: nutricaoDietas.fazendaId,
          status: nutricaoDietas.status,
        }).from(nutricaoDietas).where(eq(nutricaoDietas.id, id)).for("update").limit(1);
        return row ?? null;
      },
      async list(userId, fazendaId) {
        const rows = await tx.select().from(nutricaoPlanejamentos).where(and(
          eq(nutricaoPlanejamentos.userId, userId),
          eq(nutricaoPlanejamentos.fazendaId, fazendaId),
        )).for("update");
        return rows.map(toPlanRow);
      },
      async getLote(userId, loteId) {
        const [row] = await tx.select({
          id: lotes.id,
          userId: lotes.userId,
          fazendaId: lotes.fazendaId,
          ativo: lotes.ativo,
          nome: lotes.nome,
        }).from(lotes).where(and(eq(lotes.id, loteId), eq(lotes.userId, userId))).limit(1);
        if (!row) return null;
        return {
          id: row.id,
          userId: row.userId,
          fazendaId: row.fazendaId ?? null,
          ativo: row.ativo !== false,
          nome: row.nome,
        };
      },
      async getDieta(userId, dietaId) {
        const [dieta] = await tx.select().from(nutricaoDietas).where(and(
          eq(nutricaoDietas.id, dietaId),
          eq(nutricaoDietas.userId, userId),
        )).limit(1);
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
      },
      async listProdutos(fazendaId) {
        return nutricaoPlanejamentoStore.listProdutosFazenda(fazendaId);
      },
      async contarFornecimentos(userId, planejamentoId) {
        const [row] = await tx.select({ n: count() }).from(nutricaoFornecimentos).where(and(
          eq(nutricaoFornecimentos.userId, userId),
          eq(nutricaoFornecimentos.planejamentoId, planejamentoId),
          eq(nutricaoFornecimentos.status, "confirmado"),
        ));
        return Number(row?.n ?? 0);
      },
    }), { isolationLevel: "read committed" }).catch((erro) => {
      recusarSeDeadlockEstoque(erro);
      throw erro;
    });
  },
};

export const nutricaoPlanejamentoService = createNutricaoPlanejamentoService(nutricaoPlanejamentoStore);
