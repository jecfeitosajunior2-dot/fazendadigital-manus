import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FINANCEIRO_ORIGEM_MANUAL, FINANCEIRO_ORIGEM_VENDA_ANIMAIS } from "@shared/financeiroNucleo";
import { somarDinheiro } from "@shared/financeiroMoeda";
import {
  FILTRO_ATIVOS,
  FILTRO_CANCELADO,
  FILTRO_SEM_FAZENDA,
  FILTRO_VENCIDAS,
  PERIODO_SEM_VENCIMENTO,
  PERIODO_TODAS,
  TEXTO_A_DEFINIR,
  clienteDaLinha,
  idsCategoriaDaApropriacao,
  linhaPodeInformarRecebimento,
  textoResumoSecundarioReceber,
  contasAReceberDetalhePath,
  contasAReceberFichaPath,
  contasAReceberListagemPath,
  contasAReceberLancamentoPath,
  contasAReceberParcelaPath,
  contasAReceberVoltarPath,
  detalhesDoUsuarioAutenticado,
  filtrarLinhasContasAReceber,
  filtrosContasAReceberDaQuery,
  filtrosContasAReceberTodasDatas,
  filtrosContasAReceberVazios,
  idsTitulosAReceber,
  linhaCabeNoFiltroVencimento,
  linhaVencida,
  linhasDaListagemAReceber,
  listagemAReceberNaoUsaRotaAPagar,
  anexosVisiveisNaLinha,
  montarListagemAReceber,
  opcoesClienteContasAReceber,
  paginaDaListaReceber,
  opcoesSituacaoContasAReceber,
  rotuloParcela,
  rotuloSituacaoLinhaReceber,
  textoListagemOrigemVendaAnimais,
  vencimentoOuSaldoADefinir,
  FINANCEIRO_CONTAS_A_RECEBER_PATH,
} from "./contasAReceberListagem";
import type { TituloV2DetalheOficial, TituloV2ListaBruta } from "./contasAPagarListagem";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(resolve(here, "../pages/ContasAReceberPage.tsx"), "utf8");
const pagarPage = readFileSync(resolve(here, "../pages/ContasAPagarPage.tsx"), "utf8");
const app = readFileSync(resolve(here, "../App.tsx"), "utf8");
const menu = readFileSync(resolve(here, "./data.ts"), "utf8");
const legado = readFileSync(resolve(here, "../pages/FinancialManagementPage.tsx"), "utf8");
const dashboard = readFileSync(resolve(here, "../pages/DashboardPage.tsx"), "utf8");
const v2Router = readFileSync(resolve(here, "../../../server/financeiroV2Router.ts"), "utf8");
const nucleo = readFileSync(resolve(here, "../../../server/financeiroNucleo.ts"), "utf8");

function titulo(parcial: Partial<TituloV2DetalheOficial> = {}): TituloV2DetalheOficial {
  return {
    id: 1,
    userId: 10,
    tipo: "receber",
    estado: "ativo",
    condicaoStatus: "definida",
    pessoaId: 5,
    contraparteNomeSnapshot: "Frigorífico Norte",
    fazendaOrigemId: 1,
    origemTipo: FINANCEIRO_ORIGEM_MANUAL,
    origemId: null,
    origemItemChave: null,
    descricao: "Venda de bezerros",
    dataCompetencia: "2026-10-01",
    valorOriginal: "300.00",
    situacao: "em_aberto",
    parcelas: [],
    ...parcial,
  };
}

function parcela(
  id: number,
  numero: number,
  vencimento: string,
  valor: string,
  saldo: number,
  quitada = false,
) {
  return {
    id,
    tituloId: 1,
    numero,
    vencimento,
    valorOriginal: valor,
    saldoPrincipal: saldo,
    principalLiquidado: Number(valor) - saldo,
    quitada,
  };
}

const HOJE = "2026-10-16";

function todas(parcial: Partial<ReturnType<typeof filtrosContasAReceberVazios>> = {}) {
  return { ...filtrosContasAReceberTodasDatas(HOJE), ...parcial };
}

describe("contasAReceberListagem — dados oficiais do V2", () => {
  it("titulosList só entra na listagem quando o tipo é receber", () => {
    const lista: TituloV2ListaBruta[] = [
      titulo({ id: 1, tipo: "receber" }),
      titulo({ id: 2, tipo: "pagar", pessoaId: 8 }),
      titulo({ id: 3, tipo: "receber", pessoaId: 9 }),
    ];
    expect(idsTitulosAReceber(lista)).toEqual([1, 3]);
  });

  it("não mistura título a pagar na listagem de receber", () => {
    const linhas = linhasDaListagemAReceber([
      titulo({ id: 1, tipo: "pagar", situacao: "em_aberto", parcelas: [parcela(1, 1, "2026-10-20", "80.00", 80)] }),
      titulo({ id: 2, tipo: "receber", situacao: "vencido", parcelas: [parcela(2, 1, "2026-10-01", "40.00", 40)] }),
    ]);
    expect(linhas.map(l => l.tituloId)).toEqual([2]);
    expect(linhas.every(l => clienteDaLinha(l) === "Frigorífico Norte")).toBe(true);
  });

  it("título parcelado vira uma linha por vencimento oficial", () => {
    const detalhe = titulo({
      parcelas: [
        parcela(11, 1, "2026-10-10", "100.00", 100),
        parcela(12, 2, "2026-11-10", "100.00", 100),
        parcela(13, 3, "2026-12-10", "100.00", 100),
      ],
    });
    const linhas = linhasDaListagemAReceber([detalhe]);
    expect(linhas).toHaveLength(3);
    expect(linhas.map(l => l.vencimento)).toEqual(["2026-10-10", "2026-11-10", "2026-12-10"]);
    expect(linhas.map(l => String(l.valor))).toEqual(["100.00", "100.00", "100.00"]);
    expect(somarDinheiro(...linhas.map(l => l.valor ?? 0))).toBe(300);
    expect(rotuloParcela(linhas[0]!)).toBe("1/3");
  });

  it("ativo sem parcelas permanece localizável, com A definir no vencimento e saldo", () => {
    const detalhe = titulo({
      condicaoStatus: "a_definir",
      situacao: "em_aberto",
      parcelas: [],
    });
    const [linha] = linhasDaListagemAReceber([detalhe]);
    expect(linha).toMatchObject({
      vencimento: null,
      valor: "300.00",
      saldoAberto: null,
      principalLiquidado: null,
      situacao: "em_aberto",
      estado: "ativo",
      descricao: "Venda de bezerros",
    });
    expect(rotuloParcela(linha!)).toBe(TEXTO_A_DEFINIR);
    expect(vencimentoOuSaldoADefinir(linha!.vencimento)).toBe(true);
    expect(rotuloSituacaoLinhaReceber(linha!)).toBe("Em aberto");
  });

  it("recebimento parcial usa saldo e principal oficiais da parcela", () => {
    const detalhe = titulo({
      situacao: "parcial",
      parcelas: [
        { ...parcela(21, 1, "2026-09-01", "150.00", 50, false), principalLiquidado: 100 },
        parcela(22, 2, "2026-11-01", "150.00", 150, false),
      ],
    });
    const linhas = linhasDaListagemAReceber([detalhe]);
    expect(linhas.map(l => l.saldoAberto)).toEqual([50, 150]);
    expect(linhas.map(l => l.principalLiquidado)).toEqual([100, 0]);
    expect(linhas.map(l => rotuloSituacaoLinhaReceber(l, HOJE))).toEqual(["Parcial", "Em aberto"]);
    const vencidas = filtrarLinhasContasAReceber(linhas, todas({ situacao: FILTRO_VENCIDAS }), HOJE);
    expect(vencidas.map(l => l.parcelaId)).toEqual([21]);
  });

  it("título liquidado mostra Recebida e saldo zero", () => {
    const detalhe = titulo({
      situacao: "liquidado",
      parcelas: [parcela(31, 1, "2026-10-01", "300.00", 0, true)],
    });
    const [linha] = linhasDaListagemAReceber([detalhe]);
    expect(linha).toMatchObject({ saldoAberto: 0, principalLiquidado: 300, situacao: "liquidado" });
    expect(rotuloSituacaoLinhaReceber(linha!)).toBe("Recebida");
    expect(linhaVencida(linha!, HOJE)).toBe(false);
  });

  it("título vencido em aberto entra no filtro de vencidas", () => {
    const detalhe = titulo({
      situacao: "vencido",
      parcelas: [parcela(41, 1, "2026-09-01", "80.00", 80)],
    });
    const linhas = linhasDaListagemAReceber([detalhe]);
    expect(linhaVencida(linhas[0]!, HOJE)).toBe(true);
    expect(rotuloSituacaoLinhaReceber(linhas[0]!, HOJE)).toBe("Vencida");
    expect(filtrarLinhasContasAReceber(linhas, todas({ situacao: FILTRO_VENCIDAS }), HOJE)).toHaveLength(1);
  });

  it("cancelado fica fora das ativas e só aparece no histórico", () => {
    const linhas = linhasDaListagemAReceber([
      titulo({ id: 10, estado: "ativo", situacao: "em_aberto", parcelas: [] }),
      titulo({ id: 11, estado: "cancelado", situacao: "em_aberto", parcelas: [] }),
    ]);
    expect(filtrarLinhasContasAReceber(linhas, todas(), HOJE).map(l => l.tituloId)).toEqual([10]);
    expect(
      filtrarLinhasContasAReceber(linhas, todas({ situacao: FILTRO_CANCELADO }), HOJE).map(l => l.tituloId),
    ).toEqual([11]);
    expect(rotuloSituacaoLinhaReceber(linhas.find(l => l.tituloId === 11)!)).toBe("Cancelado");
  });
});

describe("contasAReceberListagem — filtros, isolamento e navegação", () => {
  const linhas = linhasDaListagemAReceber([
    titulo({
      id: 1,
      pessoaId: 5,
      fazendaOrigemId: 1,
      descricao: "Venda de bezerros",
      situacao: "vencido",
      parcelas: [parcela(11, 1, "2026-09-01", "100.00", 100)],
    }),
    titulo({
      id: 2,
      pessoaId: 7,
      contraparteNomeSnapshot: "Laticínio Sul",
      fazendaOrigemId: 2,
      descricao: "Leite do mês",
      situacao: "em_aberto",
      parcelas: [parcela(12, 1, "2026-11-01", "80.00", 80)],
    }),
    titulo({
      id: 3,
      pessoaId: 5,
      fazendaOrigemId: null,
      descricao: "Adiantamento",
      situacao: "liquidado",
      parcelas: [parcela(13, 1, "2026-08-01", "50.00", 0, true)],
    }),
  ]);

  it("filtra por fazenda, situação, cliente e descrição", () => {
    expect(filtrarLinhasContasAReceber(linhas, todas({ fazendaId: "1" }), HOJE).map(l => l.tituloId)).toEqual([1]);
    expect(
      filtrarLinhasContasAReceber(linhas, todas({ fazendaId: FILTRO_SEM_FAZENDA }), HOJE).map(l => l.tituloId),
    ).toEqual([3]);
    expect(filtrarLinhasContasAReceber(linhas, todas({ situacao: "em_aberto" }), HOJE).map(l => l.tituloId)).toEqual([2]);
    expect(filtrarLinhasContasAReceber(linhas, todas({ fornecedorId: "7" }), HOJE).map(l => l.tituloId)).toEqual([2]);
    expect(filtrarLinhasContasAReceber(linhas, todas({ pesquisa: "leite" }), HOJE).map(l => l.tituloId)).toEqual([2]);
    const venda = linhasDaListagemAReceber([
      titulo({
        id: 40,
        origemTipo: FINANCEIRO_ORIGEM_VENDA_ANIMAIS,
        origemId: 123,
        descricao: "Lote confirmado",
        parcelas: [parcela(40, 1, "2026-11-01", "500.00", 500)],
      }),
    ]);
    expect(textoListagemOrigemVendaAnimais(FINANCEIRO_ORIGEM_VENDA_ANIMAIS, 123)).toBe(
      "Venda de Animais · Venda 123",
    );
    expect(filtrarLinhasContasAReceber(venda, todas({ pesquisa: "Venda 123" }), HOJE).map(l => l.tituloId)).toEqual([40]);
    expect(filtrarLinhasContasAReceber(venda, todas({ pesquisa: "venda de animais" }), HOJE).map(l => l.tituloId)).toEqual([40]);
    expect(filtrarLinhasContasAReceber(linhas, todas({ pesquisa: "Venda 123" }), HOJE)).toEqual([]);
    expect(page).not.toContain("textoListagemOrigemVendaAnimais");
    expect(page).toContain("Resumo do Lançamento");
    expect(page).toContain("anexosVisiveisNaLinha");
    expect(page).toContain('className="w-[220px]"');
    const boleto = { id: 1, nomeOriginal: "boleto.pdf", storagePath: "/manus-storage/receita_anexo_0123456789abcdef.pdf", tipo: "documento_cobranca", parcelaId: 20 };
    const nota = { id: 2, nomeOriginal: "nota.pdf", storagePath: "/manus-storage/receita_anexo_fedcba9876543210.pdf", tipo: "documento_fiscal", parcelaId: null };
    const comprovante = { id: 3, nomeOriginal: "pago.pdf", storagePath: "/manus-storage/receita_anexo_abcdef0123456789.pdf", tipo: "comprovante", parcelaId: 20 };
    expect(anexosVisiveisNaLinha({
      totalParcelas: 1,
      parcelaId: 20,
      anexosLancamento: [nota],
      anexosDasParcelas: [boleto],
    }).map(item => item.id)).toEqual([2]);
    expect(anexosVisiveisNaLinha({
      totalParcelas: 2,
      parcelaId: 20,
      anexosLancamento: [nota],
      anexosDasParcelas: [boleto, comprovante],
    }).map(item => item.id)).toEqual([1, 3]);
    expect(anexosVisiveisNaLinha({
      totalParcelas: 2,
      parcelaId: 21,
      anexosLancamento: [nota],
      anexosDasParcelas: [boleto],
    })).toEqual([]);
    expect(opcoesClienteContasAReceber(linhas).map(o => o.label)).toEqual(["Frigorífico Norte", "Laticínio Sul"]);
    expect(opcoesSituacaoContasAReceber()).toEqual([
      { value: FILTRO_ATIVOS, label: "Ativas" },
      { value: "em_aberto", label: "Em aberto" },
      { value: "parcial", label: "Parcial" },
      { value: FILTRO_VENCIDAS, label: "Vencidas" },
      { value: "liquidado", label: "Recebidas" },
      { value: FILTRO_CANCELADO, label: "Canceladas" },
    ]);
  });

  it("descarta título de outro usuário e mantém o do autenticado", () => {
    const misturado = [
      titulo({ id: 1, userId: 10 }),
      titulo({ id: 9, userId: 99, contraparteNomeSnapshot: "Outro dono" }),
    ];
    expect(detalhesDoUsuarioAutenticado(misturado, 10).map(t => t.id)).toEqual([1]);
    expect(
      montarListagemAReceber(misturado, 10, todas(), HOJE).map(l => l.tituloId),
    ).toEqual([1]);
    expect(montarListagemAReceber(misturado, 99, todas(), HOJE).map(l => l.tituloId)).toEqual([9]);
  });

  it("Todas as datas e Sem vencimento definido não escondem título sem parcela", () => {
    const mistas = linhasDaListagemAReceber([
      titulo({
        id: 20,
        parcelas: [
          parcela(31, 1, "2026-10-10", "100.00", 100),
          parcela(32, 2, "2026-11-10", "100.00", 100),
        ],
      }),
      titulo({ id: 21, condicaoStatus: "a_definir", parcelas: [] }),
    ]);
    const todasDatas = filtrarLinhasContasAReceber(mistas, todas(), HOJE);
    expect(todasDatas.map(l => l.tituloId)).toEqual([20, 20, 21]);
    const semVencimento = filtrarLinhasContasAReceber(
      mistas,
      { ...filtrosContasAReceberVazios(HOJE), periodo: { tipo: "sem_vencimento" } },
      HOJE,
    );
    expect(semVencimento).toHaveLength(1);
    expect(semVencimento[0]).toMatchObject({ tituloId: 21, vencimento: null });
  });

  it("preserva filtros na URL e abre o detalhe do título", () => {
    const filtros = todas({
      situacao: FILTRO_VENCIDAS,
      fornecedorId: "18",
      pesquisa: "bezerros",
    });
    expect(contasAReceberListagemPath(filtros)).toBe(
      "/financeiro/contas-a-receber?situacao=vencido&cliente=18&mes=todas&q=bezerros",
    );
    expect(contasAReceberDetalhePath(84, filtros)).toBe(
      "/financeiro/contas-a-receber/84?situacao=vencido&cliente=18&mes=todas&q=bezerros",
    );
    expect(filtrosContasAReceberDaQuery("cliente=18&mes=todas", HOJE).fornecedorId).toBe("18");
    expect(filtrosContasAReceberDaQuery(`mes=${PERIODO_SEM_VENCIMENTO}`, HOJE).periodo).toEqual({
      tipo: "sem_vencimento",
    });
    expect(filtrosContasAReceberDaQuery(`mes=${PERIODO_TODAS}`, HOJE).periodo).toEqual({ tipo: "todas" });
    expect(linhaCabeNoFiltroVencimento(HOJE, { modo: "hoje" }, HOJE)).toBe(true);
    expect(linhaCabeNoFiltroVencimento("2026-10-21", { modo: "hoje" }, HOJE)).toBe(false);
    expect(linhaCabeNoFiltroVencimento("2026-10-21", { modo: "mes", anoMes: "2026-10" }, HOJE)).toBe(true);
    expect(linhaCabeNoFiltroVencimento("2026-11-01", { modo: "ano", ano: "2026" }, HOJE)).toBe(true);
    expect(linhaCabeNoFiltroVencimento("2026-10-15", { modo: "personalizado", de: "2026-10-10", ate: "2026-10-20" }, HOJE)).toBe(true);
    expect(linhaCabeNoFiltroVencimento("2026-10-21", { modo: "personalizado", de: "2026-10-10", ate: "2026-10-20" }, HOJE)).toBe(false);
    expect(linhaCabeNoFiltroVencimento(null, { modo: "todas" }, HOJE)).toBe(true);
    expect(linhaCabeNoFiltroVencimento(null, { modo: "mes", anoMes: "2026-10" }, HOJE)).toBe(false);
    expect(linhaCabeNoFiltroVencimento(null, { modo: "hoje" }, HOJE)).toBe(false);
    expect(contasAReceberVoltarPath("venc=hoje&q=bezerros", HOJE)).toContain("venc=hoje");
    expect(contasAReceberVoltarPath("venc=hoje&q=bezerros", HOJE)).not.toContain("mes=");
    expect(contasAReceberParcelaPath(1, 3, "venc=2027-03&editar=1&receber=9&fazenda=8")).toBe(
      "/financeiro/contas-a-receber/1/parcela/3?venc=2027-03&fazenda=8",
    );
    expect(contasAReceberParcelaPath(1, 3)).toBe("/financeiro/contas-a-receber/1/parcela/3");
    expect(contasAReceberFichaPath(6, "origem=ficha&aba=parcelas&parcela=22&fazenda=8")).toBe(
      "/financeiro/contas-a-receber/6?aba=parcelas&fazenda=8",
    );
    expect(contasAReceberLancamentoPath(3, 7, "venc=2027-03&editar=1")).toBe(
      "/financeiro/contas-a-receber/3/lancamento?venc=2027-03&parcela=7",
    );
    expect(contasAReceberVoltarPath("venc=2026-10&q=bezerros", HOJE)).toContain("venc=2026-10");
    expect(contasAReceberVoltarPath("venc=2026-10&q=bezerros", HOJE)).not.toContain("mes=");
    expect(contasAReceberVoltarPath("fazenda=8&q=bezerros", HOJE)).toContain("mes=todas");
    expect(contasAReceberVoltarPath("fazenda=8&q=bezerros", HOJE)).not.toContain("mes=2026-10");
    expect(contasAReceberVoltarPath("", HOJE)).toContain("mes=todas");
    expect(page).toContain("contasAReceberDetalhePath");
    expect(page).toContain("abrirDetalhe");
    expect(page).toContain("linha.parcelaId != null");
    expect(page).toContain('text-[#0E7490] hover:underline');
    expect(page).not.toContain("hover:bg-gray-50/50 cursor-pointer");
    expect(app).toContain("ContasAReceberDetalhePage");
    expect(app).toContain("FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id");
  });
});

describe("contasAReceberListagem — tela, rota e ausência do legado", () => {
  it("rota e menu de contas a receber ficam ao lado de contas a pagar", () => {
    expect(FINANCEIRO_CONTAS_A_RECEBER_PATH).toBe("/financeiro/contas-a-receber");
    expect(listagemAReceberNaoUsaRotaAPagar()).toBe(true);
    expect(menu).toContain('label: "Contas a Receber"');
    expect(menu).toContain(FINANCEIRO_CONTAS_A_RECEBER_PATH);
    expect(menu).toContain('label: "Contas a Pagar"');
    expect(menu).not.toContain('path: "/financeiro/visao-geral"');
    expect(app).toContain("ContasAReceberPage");
    expect(app).toContain("ContasAPagarPage");
    expect(app).toContain("FINANCEIRO_CONTAS_A_RECEBER_PATH");
    expect(app).not.toContain("FinanceiroVisaoGeralPage");
  });

  it("informa recebimento só na parcela que ainda tem saldo", () => {
    const aberta = linhasDaListagemAReceber([
      titulo({ parcelas: [parcela(3, 1, "2026-10-10", "100.00", 40)] }),
    ])[0]!;
    const recebida = linhasDaListagemAReceber([
      titulo({ parcelas: [parcela(4, 1, "2026-10-10", "100.00", 0, true)] }),
    ])[0]!;
    expect(linhaPodeInformarRecebimento(aberta)).toBe(true);
    expect(linhaPodeInformarRecebimento(recebida)).toBe(false);
    expect(linhaPodeInformarRecebimento({ ...aberta, estado: "cancelado" })).toBe(false);
    expect(linhaPodeInformarRecebimento({ ...aberta, parcelaId: null })).toBe(false);
    expect(page).toContain("podeReceber={linhaPodeInformarRecebimento(linha)}");
    expect(page).toContain("podeExcluir={!parcelaTemRecebimento(linha)}");
    expect(page).toContain("{podeReceber ? (");
    expect(page).toContain("{podeExcluir ? (");
  });

  it("a segunda linha do resumo junta categoria e cliente", () => {
    expect(textoResumoSecundarioReceber(["Leite in natura"], "Casa da Betoneira")).toBe(
      "Leite in natura · Casa da Betoneira",
    );
    expect(textoResumoSecundarioReceber(["Leite in natura", "Outras receitas"], "Casa da Betoneira")).toBe(
      "Leite in natura, Outras receitas · Casa da Betoneira",
    );
    expect(textoResumoSecundarioReceber(["Leite in natura", "Leite in natura"], "Casa da Betoneira")).toBe(
      "Leite in natura · Casa da Betoneira",
    );
    expect(textoResumoSecundarioReceber([], "Casa da Betoneira")).toBe("Casa da Betoneira");
    expect(textoResumoSecundarioReceber(["  "], "  ")).toBe("");
    expect(idsCategoriaDaApropriacao([
      { categoriaId: 4 },
      { categoriaId: 4 },
      { categoriaId: null },
      { categoriaId: 9 },
    ])).toEqual([4, 9]);
  });

  it("a página consulta o Financeiro V2 e cadastra receita sem receber na lista", () => {
    expect(page).toContain("financeiroV2.titulosList");
    expect(page).toContain("financeiroV2.titulosGet");
    expect(page).toContain("idsTitulosAReceber");
    expect(page).not.toContain("trpc.financeiro.");
    expect(page).not.toContain("listMovimentacoes");
    expect(page).not.toContain("liquidacaoPagar");
    expect(page).not.toContain("liquidacaoReceber");
    expect(page).toContain("caminhoNovaReceita");
    expect(page).toContain("Nova receita");
    expect(page).not.toContain("titulosCreateManual");
    expect(app).toContain("ContasAReceberNovaPage");
    expect(app.indexOf("component={ContasAReceberNovaPage}")).toBeLessThan(
      app.indexOf('path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id`}'),
    );
    expect(app.indexOf('path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id/parcela/:parcelaId`}')).toBeLessThan(
      app.indexOf('path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id`}'),
    );
    expect(app.indexOf('path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id/lancamento`}')).toBeLessThan(
      app.indexOf('path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id`}'),
    );
    expect(page).toContain("contasAReceberParcelaPath");
    expect(page).not.toContain("O recebimento é registrado no detalhe do título");
    expect(page).not.toContain("Recebimento ainda não está disponível");
    expect(page).toContain("Pesquisar descrição");
    expect(page).toContain("VoltarConciliacao");
    expect(page).toContain("BarraConciliacaoLupa");
    expect(readFileSync(resolve(here, "../hooks/useConciliacaoLupa.ts"), "utf8")).toContain("extratoBancoConciliarTitulos");
    expect(page).not.toContain("Selecione um lançamento só");
    expect(page).toContain("modoSelecao ? null");
    expect(page).toContain("accent-[#16A34A]");
    expect(page).toContain('col.key !== "acoes"');
    expect(page).not.toContain("Voltar para a conciliação");
    expect(page).toContain("Total do período");
    expect(page).toContain("Valor buscado");
    expect(page).toContain("somarValoresLinhas(linhas)");
    expect(page).toContain("TablePaginationFooter");
    expect(page).toContain("border-t border-gray-200");
    expect(page).toContain("hideNavOnSinglePage");
    expect(page).toContain("paginaDaListaReceber");
    expect(page).toContain("Nenhuma conta a receber cadastrada.");
    expect(page).toContain("Nenhuma conta a receber encontrada.");
    expect(page).toContain("Todo o período");
    expect(page).toContain("Hoje");
    expect(page).toContain("Este mês");
    expect(page).toContain("Este ano");
    expect(page).toContain("Período personalizado");
    expect(page).toContain("Aplicar filtro");
    expect(page).toContain("FormDatePicker");
    expect(page).toContain("Ajustar período");
    expect(page).toContain("Data final");
    expect(page).not.toContain("Esta semana");
    expect(page).not.toContain("Últimos 30 dias");
    expect(page).not.toContain("Últimos 12 meses");
    expect(page).toContain("Mês anterior");
    expect(page).toContain("Próximo mês");
    expect(page).toContain("Nenhuma conta a receber com vencimento em");
    expect(page).not.toContain("Sem vencimento definido");
    expect(page).not.toContain("Contas do caixa");
    expect(page).toContain("Todas as fazendas");
    expect(page).toContain("opcoesSituacaoContasAReceber");
    expect(page).toContain("definirSituacao");
    expect(page).toContain("textoResumoSecundarioReceber");
    expect(page).not.toContain("Sem fazenda");
    expect(page).toContain("Resumo do Lançamento");
    expect(page).toContain("arrow_drop_up");
    expect(page).toContain("arrow_drop_down");
    expect(page).toContain("setVencimentoAsc");
    expect(pagarPage).toContain("setVencimentoAsc");
    expect(page).toContain("dataUltimoRecebimentoDaParcela");
    expect(page).not.toContain("Valor recebido");
    expect(page).not.toContain("Saldo a receber");
    expect(pagarPage).toContain("Contas a Pagar");
    expect(pagarPage).toContain("abrirLeitura");
  });

  it("procedures oficiais isolam pelo usuário autenticado", () => {
    expect(v2Router).toContain("titulosList: protectedProcedure");
    expect(v2Router).toContain("financeiroNucleoService.listarTitulos(acesso.titularUserId, acesso)");
    expect(v2Router).toContain("financeiroNucleoService.detalheTitulo(acesso.titularUserId, input.id, acesso)");
    expect(nucleo).toContain(".where(eq(financeiroTitulos.userId, userId))");
    expect(nucleo).toContain("assertUser(titulo.userId, userId)");
  });

  it("não altera o Financeiro legado nem o Dashboard", () => {
    expect(legado).toContain("trpc.financeiro.listContas");
    expect(legado).not.toContain("financeiroV2");
    expect(dashboard).not.toContain("financeiroV2");
    expect(dashboard).not.toContain("ContasAReceberPage");
  });

  it("pagina a lista e mantém o total do período na lista inteira", () => {
    const linhas = Array.from({ length: 120 }, (_, indice) => indice + 1);
    expect(paginaDaListaReceber(linhas, 1, 100)).toMatchObject({ pagina: 1, paginas: 2, itens: linhas.slice(0, 100) });
    expect(paginaDaListaReceber(linhas, 2, 100).itens).toEqual(linhas.slice(100));
    expect(paginaDaListaReceber(linhas.slice(0, 8), 3, 100)).toMatchObject({ pagina: 1, paginas: 1 });
    expect(page).toContain("somarValoresLinhas(linhas)");
    expect(page).not.toContain("somarValoresLinhas(linhasDaPagina)");
  });
});
