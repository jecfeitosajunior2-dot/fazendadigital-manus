import { describe, expect, it } from "vitest";
import { createFinanceiroNucleoService } from "./financeiroNucleo";
import { criarStore } from "./financeiroNucleoMemoria";
import { MSG_FIN_FAZENDA_INVALIDA, MSG_FIN_PARCELA_COM_RECEBIMENTO, MSG_FIN_TITULO_COM_LIQUIDACAO, MSG_FIN_VALOR_POSITIVO } from "../shared/financeiroNucleo";
import { toCentavos } from "../shared/financeiroMoeda";

const escopo = { titularUserId: 10, papel: "principal" as const, fazendaIds: [] as number[] };

async function receitaDeTres() {
  const store = criarStore();
  const svc = createFinanceiroNucleoService(store);
  const titulo = await svc.criarTitulo(10, {
    tipo: "receber",
    pessoaId: 1,
    descricao: "Pedido 8.901",
    dataCompetencia: "2026-12-01",
    valorOriginal: 300,
    fazendaOrigemId: 1,
    parcelas: [
      { numero: 1, vencimento: "2027-01-04", valorOriginal: 100 },
      { numero: 2, vencimento: "2027-02-04", valorOriginal: 100 },
      { numero: 3, vencimento: "2027-03-04", valorOriginal: 100 },
    ],
  });
  store.categorias.push({
    id: 9,
    userId: 10,
    nome: "Venda",
    tipo: "entrada",
    categoriaPaiId: null,
    chaveSistema: null,
    ativa: true,
  });
  const detalhe = await svc.detalheTitulo(10, titulo.id, escopo);
  return { store, svc, tituloId: titulo.id, parcelas: detalhe.parcelas };
}

describe("atualizar parcela da receita", () => {
  it("muda o valor desta parcela e o total acompanha", async () => {
    const { svc, tituloId, parcelas } = await receitaDeTres();
    const marco = parcelas[2]!;
    await svc.atualizarParcelaReceita(10, {
      tituloId,
      parcelaId: marco.id,
      descricao: "Pedido ajustado",
      observacoes: "Nota",
      valorParcela: 120,
      vencimento: "2027-03-15",
      categoriaId: 9,
      centroCustoId: null,
    });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.descricao).toBe("Pedido ajustado");
    expect(depois.observacoes).toBe("Nota");
    expect(toCentavos(depois.valorOriginal)).toBe(32000);
    expect(depois.parcelas.map(item => item.id)).toEqual(parcelas.map(item => item.id));
    expect(depois.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([10000, 10000, 12000]);
    expect(String(depois.parcelas[2]!.vencimento).slice(0, 10)).toBe("2027-03-15");
    expect(depois.apropriacoes.map(item => ({ categoriaId: item.categoriaId, valor: toCentavos(item.valor) }))).toEqual([
      { categoriaId: 9, valor: 32000 },
    ]);
  });

  it("não mexe no valor quando a parcela já tem recebimento e reparte o rateio quando outra parcela muda", async () => {
    const { svc, store, tituloId, parcelas } = await receitaDeTres();
    const conta = await svc.criarContaFinanceira(10, {
      nome: "Caixa",
      tipo: "caixa",
      saldoAbertura: 500,
      dataSaldoAbertura: "2026-01-01",
    });
    await svc.criarRecebimento(10, {
      contaId: conta.id,
      dataLiquidacao: "2027-03-05",
      valorMovimentado: 100,
      idempotencyKey: "rec-marco",
      alocacoes: [{ parcelaId: parcelas[2]!.id, principalLiquidado: 100 }],
    });
    await expect(svc.atualizarParcelaReceita(10, {
      tituloId,
      parcelaId: parcelas[2]!.id,
      descricao: "Pedido 8.901",
      valorParcela: 120,
      vencimento: "2027-03-04",
    })).rejects.toMatchObject({ message: MSG_FIN_PARCELA_COM_RECEBIMENTO });
    await svc.atualizarParcelaReceita(10, {
      tituloId,
      parcelaId: parcelas[2]!.id,
      descricao: "Pedido com nota",
      observacoes: null,
      valorParcela: 100,
      vencimento: "2027-03-04",
    });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.descricao).toBe("Pedido com nota");
    expect(depois.valorOriginal).toBe("300.00");

    store.apropriacoes.push(
      { id: 1, userId: 10, tituloId, fazendaId: 1, categoriaId: 9, centroCustoId: null, valor: "180.00", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
      { id: 2, userId: 10, tituloId, fazendaId: 1, categoriaId: 9, centroCustoId: null, valor: "120.00", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
    );
    await svc.atualizarParcelaReceita(10, {
      tituloId,
      parcelaId: parcelas[0]!.id,
      descricao: "Pedido com nota",
      valorParcela: 50,
      vencimento: "2027-01-04",
    });
    const rateado = await svc.detalheTitulo(10, tituloId, escopo);
    expect(toCentavos(rateado.valorOriginal)).toBe(25000);
    expect(rateado.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([5000, 10000, 10000]);
    expect(rateado.apropriacoes.map(item => ({ categoriaId: item.categoriaId, valor: toCentavos(item.valor) }))).toEqual([
      { categoriaId: 9, valor: 15000 },
      { categoriaId: 9, valor: 10000 },
    ]);
  });

  it("acompanha as categorias na mesma proporção quando a parcela aumenta", async () => {
    const store = criarStore();
    const svc = createFinanceiroNucleoService(store);
    store.categorias.push({
      id: 9,
      userId: 10,
      nome: "Aluguel",
      tipo: "entrada",
      categoriaPaiId: null,
      chaveSistema: null,
      ativa: true,
    }, {
      id: 10,
      userId: 10,
      nome: "Máquinas",
      tipo: "entrada",
      categoriaPaiId: null,
      chaveSistema: null,
      ativa: true,
    });
    store.centros.push({ id: 5, userId: 10, nome: "Pecuária", fazendaId: null, ativo: true });
    const titulo = await svc.criarTitulo(10, {
      tipo: "receber",
      pessoaId: 1,
      descricao: "Pedido 002",
      dataCompetencia: "2026-12-04",
      valorOriginal: 2500,
      fazendaOrigemId: 1,
      parcelas: [
        { numero: 1, vencimento: "2027-01-04", valorOriginal: 1250 },
        { numero: 2, vencimento: "2027-02-04", valorOriginal: 1250 },
      ],
    });
    store.apropriacoes.push(
      { id: 1, userId: 10, tituloId: titulo.id, fazendaId: 1, categoriaId: 9, centroCustoId: 5, valor: "1250.00", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
      { id: 2, userId: 10, tituloId: titulo.id, fazendaId: 1, categoriaId: 10, centroCustoId: 5, valor: "1250.00", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
    );
    const antes = await svc.detalheTitulo(10, titulo.id, escopo);
    await svc.atualizarParcelaReceita(10, {
      tituloId: titulo.id,
      parcelaId: antes.parcelas[0]!.id,
      descricao: "Pedido 002",
      valorParcela: 1500,
      vencimento: "2027-01-04",
    });
    const depois = await svc.detalheTitulo(10, titulo.id, escopo);
    expect(toCentavos(depois.valorOriginal)).toBe(275000);
    expect(depois.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([150000, 125000]);
    expect(depois.apropriacoes.map(item => ({
      categoriaId: item.categoriaId,
      centroCustoId: item.centroCustoId,
      valor: toCentavos(item.valor),
    }))).toEqual([
      { categoriaId: 9, centroCustoId: 5, valor: 137500 },
      { categoriaId: 10, centroCustoId: 5, valor: 137500 },
    ]);
  });
});

describe("excluir parcela da receita", () => {
  it("tira a parcela em aberto e reparte as categorias no total que sobra", async () => {
    const store = criarStore();
    const svc = createFinanceiroNucleoService(store);
    store.categorias.push(
      { id: 9, userId: 10, nome: "Aluguel", tipo: "entrada", categoriaPaiId: null, chaveSistema: null, ativa: true },
      { id: 10, userId: 10, nome: "Máquinas", tipo: "entrada", categoriaPaiId: null, chaveSistema: null, ativa: true },
    );
    store.centros.push({ id: 5, userId: 10, nome: "Pecuária", fazendaId: null, ativo: true });
    const titulo = await svc.criarTitulo(10, {
      tipo: "receber",
      pessoaId: 1,
      descricao: "Pedido 8.901",
      dataCompetencia: "2026-12-04",
      valorOriginal: 1000,
      fazendaOrigemId: 1,
      parcelas: [
        { numero: 1, vencimento: "2027-01-04", valorOriginal: 400 },
        { numero: 2, vencimento: "2027-02-04", valorOriginal: 300 },
        { numero: 3, vencimento: "2027-03-04", valorOriginal: 300 },
      ],
    });
    store.apropriacoes.push(
      { id: 1, userId: 10, tituloId: titulo.id, fazendaId: 1, categoriaId: 9, centroCustoId: 5, valor: "600.00", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
      { id: 2, userId: 10, tituloId: titulo.id, fazendaId: 1, categoriaId: 10, centroCustoId: 5, valor: "400.00", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
    );
    const antes = await svc.detalheTitulo(10, titulo.id, escopo);
    await svc.excluirParcelaReceita(10, { tituloId: titulo.id, parcelaId: antes.parcelas[1]!.id });
    const depois = await svc.detalheTitulo(10, titulo.id, escopo);
    expect(toCentavos(depois.valorOriginal)).toBe(70000);
    expect(depois.parcelas.map(item => ({
      id: item.id,
      numero: item.numero,
      vencimento: String(item.vencimento).slice(0, 10),
      valor: toCentavos(item.valorOriginal),
    }))).toEqual([
      { id: antes.parcelas[0]!.id, numero: 1, vencimento: "2027-01-04", valor: 40000 },
      { id: antes.parcelas[2]!.id, numero: 3, vencimento: "2027-03-04", valor: 30000 },
    ]);
    expect(depois.apropriacoes.map(item => ({
      categoriaId: item.categoriaId,
      centroCustoId: item.centroCustoId,
      valor: toCentavos(item.valor),
    }))).toEqual([
      { categoriaId: 9, centroCustoId: 5, valor: 42000 },
      { categoriaId: 10, centroCustoId: 5, valor: 28000 },
    ]);
  });

  it("não tira a parcela recebida e deixa excluir outra que está em aberto", async () => {
    const { svc, tituloId, parcelas } = await receitaDeTres();
    const conta = await svc.criarContaFinanceira(10, {
      nome: "Caixa",
      tipo: "caixa",
      saldoAbertura: 500,
      dataSaldoAbertura: "2026-01-01",
    });
    await svc.criarRecebimento(10, {
      contaId: conta.id,
      dataLiquidacao: "2027-01-05",
      valorMovimentado: 100,
      idempotencyKey: "rec-janeiro",
      alocacoes: [{ parcelaId: parcelas[0]!.id, principalLiquidado: 100 }],
    });
    await expect(svc.excluirParcelaReceita(10, { tituloId, parcelaId: parcelas[0]!.id }))
      .rejects.toMatchObject({ message: MSG_FIN_PARCELA_COM_RECEBIMENTO });
    await svc.excluirParcelaReceita(10, { tituloId, parcelaId: parcelas[2]!.id });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.parcelas.map(item => item.id)).toEqual([parcelas[0]!.id, parcelas[1]!.id]);
    expect(depois.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([10000, 10000]);
    expect(toCentavos(depois.valorOriginal)).toBe(20000);
  });

  it("recusa quando a parcela é a única ou alguma categoria ficaria zerada", async () => {
    const { svc, store, tituloId, parcelas } = await receitaDeTres();
    const unica = await svc.criarTitulo(10, {
      tipo: "receber",
      pessoaId: 1,
      descricao: "À vista",
      dataCompetencia: "2026-12-04",
      valorOriginal: 80,
      fazendaOrigemId: 1,
      parcelas: [{ numero: 1, vencimento: "2027-01-04", valorOriginal: 80 }],
    });
    const soUma = await svc.detalheTitulo(10, unica.id, escopo);
    await expect(svc.excluirParcelaReceita(10, { tituloId: unica.id, parcelaId: soUma.parcelas[0]!.id }))
      .rejects.toMatchObject({ message: MSG_FIN_VALOR_POSITIVO });
    store.apropriacoes.push(
      { id: 7, userId: 10, tituloId, fazendaId: 1, categoriaId: 9, centroCustoId: null, valor: "0.01", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
      { id: 8, userId: 10, tituloId, fazendaId: 1, categoriaId: 9, centroCustoId: null, valor: "299.99", origemDetalheTipo: null, origemDetalheId: null, observacoes: null },
    );
    await expect(svc.excluirParcelaReceita(10, { tituloId, parcelaId: parcelas[0]!.id }))
      .rejects.toMatchObject({ message: "O novo valor não cobre todas as categorias." });
    const ficou = await svc.detalheTitulo(10, tituloId, escopo);
    expect(ficou.parcelas).toHaveLength(3);
    expect(toCentavos(ficou.valorOriginal)).toBe(30000);
  });
});

describe("atualizar lançamento da receita", () => {
  it("muda cliente, data, descrição e reparte o valor na mesma proporção", async () => {
    const { svc, tituloId, parcelas } = await receitaDeTres();
    await svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido novo",
      pessoaId: 2,
      dataCompetencia: "2026-12-15",
      valorOriginal: 360,
      quantidadeParcelas: 3,
      fazendaOrigemId: 1,
      itens: [{ valor: 360, categoriaId: 9, centroCustoId: null }],
    });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.descricao).toBe("Pedido novo");
    expect(depois.pessoaId).toBe(2);
    expect(depois.contraparteNomeSnapshot).toBe("Fornecedor B");
    expect(String(depois.dataCompetencia).slice(0, 10)).toBe("2026-12-15");
    expect(toCentavos(depois.valorOriginal)).toBe(36000);
    expect(depois.parcelas.map(item => item.id)).toEqual(parcelas.map(item => item.id));
    expect(depois.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([12000, 12000, 12000]);
    expect(depois.parcelas.map(item => String(item.vencimento).slice(0, 10))).toEqual([
      "2027-01-04",
      "2027-02-04",
      "2027-03-04",
    ]);
  });

  it("reparte 200, 50 e 50 na mesma proporção e reescreve as datas quando muda a quantidade", async () => {
    const store = criarStore();
    const svc = createFinanceiroNucleoService(store);
    store.categorias.push({
      id: 9,
      userId: 10,
      nome: "Venda",
      tipo: "entrada",
      categoriaPaiId: null,
      chaveSistema: null,
      ativa: true,
    }, {
      id: 10,
      userId: 10,
      nome: "Leite",
      tipo: "entrada",
      categoriaPaiId: null,
      chaveSistema: null,
      ativa: true,
    });
    const titulo = await svc.criarTitulo(10, {
      tipo: "receber",
      pessoaId: 1,
      descricao: "Pedido desigual",
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      fazendaOrigemId: 1,
      parcelas: [
        { numero: 1, vencimento: "2027-01-04", valorOriginal: 200 },
        { numero: 2, vencimento: "2027-02-04", valorOriginal: 50 },
        { numero: 3, vencimento: "2027-03-04", valorOriginal: 50 },
      ],
    });
    await svc.atualizarLancamentoReceita(10, {
      tituloId: titulo.id,
      descricao: "Pedido desigual",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 600,
      quantidadeParcelas: 3,
      fazendaOrigemId: 1,
      itens: [{ valor: 600, categoriaId: 9, centroCustoId: null }],
    });
    const proporcional = await svc.detalheTitulo(10, titulo.id, escopo);
    expect(proporcional.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([40000, 10000, 10000]);

    await svc.atualizarLancamentoReceita(10, {
      tituloId: titulo.id,
      descricao: "Pedido em duas",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 600,
      quantidadeParcelas: 2,
      fazendaOrigemId: 1,
      itens: [{ valor: 400, categoriaId: 9, centroCustoId: null }, { valor: 200, categoriaId: 10, centroCustoId: null }],
    });
    const duas = await svc.detalheTitulo(10, titulo.id, escopo);
    expect(duas.parcelas.map(item => toCentavos(item.valorOriginal))).toEqual([30000, 30000]);
    expect(duas.parcelas.map(item => String(item.vencimento).slice(0, 10))).toEqual(["2027-01-04", "2027-02-04"]);
    expect(duas.apropriacoes.map(item => toCentavos(item.valor))).toEqual([40000, 20000]);
  });

  it("com recebimento, deixa mudar a descrição e trava cliente, data, valor e parcelamento", async () => {
    const { svc, tituloId, parcelas } = await receitaDeTres();
    const conta = await svc.criarContaFinanceira(10, {
      nome: "Caixa",
      tipo: "caixa",
      saldoAbertura: 500,
      dataSaldoAbertura: "2026-01-01",
    });
    await svc.criarRecebimento(10, {
      contaId: conta.id,
      dataLiquidacao: "2027-03-05",
      valorMovimentado: 100,
      idempotencyKey: "rec-lancamento",
      alocacoes: [{ parcelaId: parcelas[2]!.id, principalLiquidado: 100 }],
    });
    await expect(svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido 8.901",
      pessoaId: 2,
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      quantidadeParcelas: 3,
      fazendaOrigemId: 1,
      itens: [{ valor: 300, categoriaId: 9, centroCustoId: null }],
    })).rejects.toMatchObject({ message: MSG_FIN_TITULO_COM_LIQUIDACAO });
    await expect(svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido 8.901",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      quantidadeParcelas: 3,
      fazendaOrigemId: 2,
      itens: [{ valor: 300, categoriaId: 9, centroCustoId: null }],
    })).rejects.toMatchObject({ message: MSG_FIN_TITULO_COM_LIQUIDACAO });
    await svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido com nota",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      quantidadeParcelas: 3,
      fazendaOrigemId: 1,
      itens: [{ valor: 300, categoriaId: 9, centroCustoId: null }],
    });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.descricao).toBe("Pedido com nota");
    expect(depois.pessoaId).toBe(1);
    expect(toCentavos(depois.valorOriginal)).toBe(30000);
    expect(depois.parcelas.map(item => item.id)).toEqual(parcelas.map(item => item.id));
  });

  it("recusa a mesma categoria em duas linhas do rateio", async () => {
    const { svc, tituloId } = await receitaDeTres();
    await expect(svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido 8.901",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      quantidadeParcelas: 3,
      fazendaOrigemId: 1,
      itens: [
        { valor: 180, categoriaId: 9, centroCustoId: null },
        { valor: 120, categoriaId: 9, centroCustoId: null },
      ],
    })).rejects.toMatchObject({ message: "Cada categoria entra uma vez só no rateio." });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.apropriacoes).toEqual([]);
  });

  it("troca a fazenda e mantém categoria e centro", async () => {
    const { svc, store, tituloId } = await receitaDeTres();
    store.centros.push({ id: 5, userId: 10, nome: "Pecuária", fazendaId: null, ativo: true });
    await expect(svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido 8.901",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      quantidadeParcelas: 3,
      fazendaOrigemId: 99,
      itens: [{ valor: 300, categoriaId: 9, centroCustoId: 5 }],
    })).rejects.toMatchObject({ message: MSG_FIN_FAZENDA_INVALIDA });
    await svc.atualizarLancamentoReceita(10, {
      tituloId,
      descricao: "Pedido 8.901",
      pessoaId: 1,
      dataCompetencia: "2026-12-01",
      valorOriginal: 300,
      quantidadeParcelas: 3,
      fazendaOrigemId: 2,
      itens: [{ valor: 300, categoriaId: 9, centroCustoId: 5 }],
    });
    const depois = await svc.detalheTitulo(10, tituloId, escopo);
    expect(depois.fazendaOrigemId).toBe(2);
    expect(depois.apropriacoes.map(item => ({
      fazendaId: item.fazendaId,
      categoriaId: item.categoriaId,
      centroCustoId: item.centroCustoId,
    }))).toEqual([{ fazendaId: 2, categoriaId: 9, centroCustoId: 5 }]);
  });
});
