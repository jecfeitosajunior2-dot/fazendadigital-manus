import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MSG_FIN_FAZENDA_OBRIGATORIA,
  MSG_FIN_PARCELAS_SOMA,
  MSG_FIN_PESSOA_INVALIDA,
  MSG_FIN_VALOR_POSITIVO,
} from "@shared/financeiroNucleo";
import {
  MSG_RECEITA_DATA,
  MSG_RECEITA_DESCRICAO,
  MSG_RECEITA_CATEGORIA,
  MSG_RECEITA_CATEGORIA_UNICA,
  MSG_RECEITA_CENTRO_UNICO,
  MSG_RECEITA_CENTROS,
  MSG_RECEITA_PAGADOR,
  MSG_RECEITA_RATEIO,
  MSG_RECEITA_SEM_CAIXA,
  ajustarFazendaDaReceita,
  alternarCentrosDaParte,
  alternarRateioReceita,
  aplicarModalidadeReceita,
  aplicarParcelamentoReceita,
  definirPrimeiroVencimentoReceita,
  definirValorNaSequenciaReceita,
  aplicarQuantidadeAcimaReceita,
  opcaoParcelamentoReceita,
  porcentagemDaParcela,
  valorDaPorcentagemParcela,
  apropriacaoDaReceita,
  definirPorcentagemDaParte,
  categoriasParaReceita,
  centrosParaReceita,
  contasParaReceita,
  nomeCategoriaReceita,
  caminhoNovaFazendaReceita,
  caminhoNovaPessoaReceita,
  caminhoRateioCentros,
  parteDoRateio,
  completarReceitaComRetorno,
  retornoReceitaAplicavel,
  textoDigitandoValor,
  textoFormatadoValor,
  rascunhoReceitaGuardado,
  redistribuirParcelasReceita,
  pagadoresAtivosReceita,
  pedidosAnexoParcela,
  rascunhoCloneDaReceita,
  rascunhoReceitaVazio,
  rotuloParcelamentoReceita,
  validarReceitaManual,
  erroRateioReceita,
  juntarApropriacoesPorCategoria,
  categoriasLivresNoRateio,
  centrosLivresNoRateio,
  erroCentrosDaCategoria,
  parteRateioVazia,
} from "./contasAReceberReceita";
import { caminhoAnexoReceita, formaReceitaValida, nomeFormaReceita, nomeTipoAnexoReceita, tipoAnexoReceitaValido } from "@shared/receitaComplemento";
import { FINANCEIRO_CONTAS_A_RECEBER_PATH } from "./contasAReceberListagem";
import { FINANCEIRO_PESSOAS_CADASTRO_PATH } from "./pessoasListagem";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(resolve(here, "../pages/ContasAReceberPage.tsx"), "utf8");
const cadastro = readFileSync(resolve(here, "../pages/ContasAReceberNovaPage.tsx"), "utf8");
const rateio = readFileSync(resolve(here, "../pages/ContasAReceberRateioPage.tsx"), "utf8");
const rotas = readFileSync(resolve(here, "../App.tsx"), "utf8");
const detalhe = readFileSync(resolve(here, "../pages/ContasAReceberDetalhePage.tsx"), "utf8");
const nucleo = readFileSync(resolve(here, "../../../server/financeiroNucleo.ts"), "utf8");

const pagadores = [
  { id: 4, nome: "Sitio Vizinho", ativo: true, tipo: "fornecedor" },
  { id: 5, nome: "Cliente", ativo: true, tipo: "cliente" },
  { id: 8, nome: "Inativa", ativo: false, tipo: "cliente" },
];
const fazendas = [{ id: 3, nome: "Sede" }];

function rascunhoValido() {
  return {
    ...rascunhoReceitaVazio("2026-03-01"),
    pessoaId: "4",
    fazendaOrigemId: "3",
    descricao: "Aluguel do pasto",
    valorOriginal: "3000,00",
    dataCompetencia: "2026-03-01",
    modalidade: "unico" as const,
    quantidade: 1,
    linhas: [{ numero: 1, valor: "3000,00", vencimento: "2026-03-31" }],
  };
}

describe("contasAReceberReceita — cadastro manual", () => {
  it("clonar copia cliente, fazenda, valor e categoria para uma receita nova", () => {
    const clone = rascunhoCloneDaReceita({
      pessoaId: 4,
      fazendaOrigemId: 8,
      descricao: "Pedido 8.901",
      valorOriginal: "2740.95",
      dataCompetencia: "2026-12-04",
      observacoes: "",
      parcelas: [
        { numero: 1, vencimento: "2027-01-04", valorOriginal: "685.23" },
        { numero: 2, vencimento: "2027-02-04", valorOriginal: "685.24" },
      ],
      apropriacoes: [{ categoriaId: 9, centroCustoId: null, valor: "2740.95" }],
      formaPagamento: "boleto",
      contaRecebimentoId: 12,
    });
    expect(clone.pessoaId).toBe("4");
    expect(clone.fazendaOrigemId).toBe("8");
    expect(clone.valorOriginal).toBe("2.740,95");
    expect(clone.modalidade).toBe("parcelado");
    expect(clone.aVista).toBe(false);
    expect(clone.rateio).toBe(false);
    expect(clone.categoriaId).toBe("9");
    expect(clone.linhas).toHaveLength(2);
    expect(clone.formaPagamento).toBe("boleto");
    expect(clone.contaRecebimentoId).toBe("12");
    expect(clone.anexos).toEqual([]);
    expect(clone.anexosParcelas).toEqual({});
    const comBoleto = {
      ...rascunhoValido(),
      modalidade: "parcelado" as const,
      quantidade: 2,
      linhas: [
        { numero: 1, valor: "1500,00", vencimento: "2026-03-31" },
        { numero: 2, valor: "1500,00", vencimento: "2026-04-30" },
      ],
      anexosParcelas: {
        1: [{ nome: "boleto-1.pdf", storagePath: "/manus-storage/receita_anexo_0123456789abcdef.pdf", tipo: "documento_cobranca" }],
        2: [{ nome: "boleto-2.pdf", storagePath: "/manus-storage/receita_anexo_fedcba9876543210.pdf", tipo: "documento_cobranca" }],
      },
    };
    expect(pedidosAnexoParcela(comBoleto)).toEqual([
      { numero: 1, anexos: comBoleto.anexosParcelas[1] },
      { numero: 2, anexos: comBoleto.anexosParcelas[2] },
    ]);
    expect(aplicarParcelamentoReceita(comBoleto, "avista").anexosParcelas).toEqual({});
    expect(pedidosAnexoParcela({ ...comBoleto, modalidade: "unico", linhas: comBoleto.linhas.slice(0, 1) })).toEqual([]);
    const duas = aplicarParcelamentoReceita(rascunhoValido(), "2");
    expect(duas.modalidade).toBe("parcelado");
    expect(duas.linhas).toHaveLength(2);
    expect(rascunhoCloneDaReceita({
      pessoaId: 4,
      fazendaOrigemId: 8,
      descricao: "Pedido 8.901",
      valorOriginal: "2740.95",
      dataCompetencia: "2026-12-04",
      parcelas: [{ numero: 1, vencimento: "2027-01-04", valorOriginal: "2740.95" }],
      apropriacoes: [{ categoriaId: 9, valor: "2740.95" }],
      formaPagamento: "dinheiro vivo",
      contaRecebimentoId: "abc",
    })).toMatchObject({ formaPagamento: "", contaRecebimentoId: "", anexos: [] });
  });

  it("cadastra receita à vista sem receber", () => {
    expect(validarReceitaManual({
      rascunho: rascunhoValido(),
      pagadores,
      fazendas,
    })).toEqual({
      ok: true,
      payload: {
        tipo: "receber",
        pessoaId: 4,
        descricao: "Aluguel do pasto",
        dataCompetencia: "2026-03-01",
        valorOriginal: 3000,
        observacoes: null,
        fazendaOrigemId: 3,
        parcelas: [{ numero: 1, vencimento: "2026-03-31", valorOriginal: 3000 }],
      },
    });
    expect(MSG_RECEITA_SEM_CAIXA).toMatch(/caixa/i);
  });

  it("aceita pessoa ativa de qualquer papel e recusa inválidos", () => {
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), pessoaId: "5" },
      pagadores,
      fazendas,
    })).toMatchObject({ ok: true, payload: { pessoaId: 5, tipo: "receber" } });
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), valorOriginal: "0" },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { valorOriginal: MSG_FIN_VALOR_POSITIVO } });
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), valorOriginal: "4.000,00", linhas: [{ numero: 1, valor: "4.000,00", vencimento: "2026-03-31" }] },
      pagadores,
      fazendas,
    })).toMatchObject({ ok: true, payload: { valorOriginal: 4000 } });
    expect(textoDigitandoValor("4000.50")).toBe("4000,50");
    expect(textoDigitandoValor("1.500")).toBe("1,50");
    expect(textoDigitandoValor("1.500,00")).toBe("1500,00");
    expect(textoDigitandoValor("4000,567")).toBe("4000,56");
    expect(textoDigitandoValor("")).toBe("");
    expect(textoFormatadoValor("4000")).toBe("4.000,00");
    expect(textoFormatadoValor("4000,5")).toBe("4.000,50");
    expect(textoFormatadoValor("1500,50")).toBe("1.500,50");
    expect(textoFormatadoValor("")).toBe("");
    expect(textoFormatadoValor("4.000,00")).toBe("4.000,00");
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), pessoaId: "8" },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { pessoaId: MSG_FIN_PESSOA_INVALIDA } });
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), fazendaOrigemId: "" },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { fazendaOrigemId: MSG_FIN_FAZENDA_OBRIGATORIA } });
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), pessoaId: "" },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { pessoaId: MSG_RECEITA_PAGADOR } });
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), descricao: "" },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { descricao: MSG_RECEITA_DESCRICAO } });
    expect(validarReceitaManual({
      rascunho: { ...rascunhoValido(), dataCompetencia: "31/03/2026" },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { dataCompetencia: MSG_RECEITA_DATA } });
  });

  it("parcela a soma e permite definir depois", () => {
    const tres = aplicarParcelamentoReceita({ ...rascunhoValido(), valorOriginal: "100,00" }, "3");
    expect(tres.modalidade).toBe("parcelado");
    expect(tres.quantidade).toBe(3);
    expect(tres.linhas).toHaveLength(3);
    expect(opcaoParcelamentoReceita(tres)).toBe("3");
    expect(aplicarParcelamentoReceita({ ...rascunhoValido(), valorOriginal: "120,00" }, "12").quantidade).toBe(12);
    const acima = aplicarParcelamentoReceita({ ...rascunhoValido(), valorOriginal: "1300,00" }, "mais");
    expect(acima.quantidade).toBe(13);
    expect(opcaoParcelamentoReceita(acima)).toBe("mais");
    expect(aplicarQuantidadeAcimaReceita(acima, 80).quantidade).toBe(60);
    expect(aplicarQuantidadeAcimaReceita(acima, 18).linhas).toHaveLength(18);
    const semValor = aplicarParcelamentoReceita({
      ...rascunhoValido(),
      valorOriginal: "",
      linhas: [{ numero: 1, valor: "", vencimento: "2026-04-15" }],
    }, "10");
    expect(semValor.quantidade).toBe(10);
    expect(semValor.linhas).toEqual([{ numero: 1, valor: "", vencimento: "2026-04-15" }]);
    const comValor = redistribuirParcelasReceita({ ...semValor, valorOriginal: "100,00" });
    expect(comValor.linhas).toHaveLength(10);
    expect(comValor.linhas[0]?.vencimento).toBe("2026-04-15");
    expect(comValor.linhas[1]?.vencimento).toBe("2026-05-15");
    expect(comValor.linhas[9]?.vencimento).toBe("2027-01-15");
    const tresDatas = aplicarParcelamentoReceita({
      ...rascunhoValido(),
      valorOriginal: "90,00",
      linhas: [{ numero: 1, valor: "90,00", vencimento: "2026-01-31" }],
    }, "3");
    expect(tresDatas.linhas.map(linha => linha.vencimento)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    const ajustada = {
      ...tresDatas,
      linhas: tresDatas.linhas.map(linha => linha.numero === 2 ? { ...linha, vencimento: "2026-02-20" } : linha),
    };
    expect(definirPrimeiroVencimentoReceita(ajustada, "2026-01-15").linhas.map(linha => linha.vencimento)).toEqual([
      "2026-01-15",
      "2026-02-20",
      "2026-03-15",
    ]);
    expect(definirPrimeiroVencimentoReceita(ajustada, "").linhas.map(linha => linha.vencimento)).toEqual([
      "2026-01-31",
      "2026-02-20",
      "2026-03-31",
    ]);
    expect(aplicarParcelamentoReceita(aplicarModalidadeReceita(rascunhoValido(), "a_definir"), "a_definir").modalidade).toBe("unico");
    const avista = aplicarParcelamentoReceita(tres, "avista");
    expect(avista.modalidade).toBe("unico");
    expect(avista.aVista).toBe(true);
    expect(avista.linhas[0]?.vencimento).toBe("2026-03-01");
    expect(opcaoParcelamentoReceita(avista)).toBe("avista");
    const uma = aplicarParcelamentoReceita(tres, "1");
    expect(uma.modalidade).toBe("unico");
    expect(uma.aVista).toBe(false);
    expect(opcaoParcelamentoReceita(uma)).toBe("1");
    const parcelado = aplicarModalidadeReceita({ ...rascunhoValido(), valorOriginal: "100,00" }, "parcelado");
    expect(validarReceitaManual({
      rascunho: {
        ...parcelado,
        linhas: [
          { numero: 1, valor: "40,00", vencimento: "2026-03-10" },
          { numero: 2, valor: "40,00", vencimento: "2026-04-10" },
        ],
      },
      pagadores,
      fazendas,
    })).toMatchObject({ erros: { geral: MSG_FIN_PARCELAS_SOMA } });
    const depois = validarReceitaManual({
      rascunho: aplicarModalidadeReceita(rascunhoValido(), "a_definir"),
      pagadores,
      fazendas,
    });
    expect(depois.ok).toBe(true);
    if (depois.ok) expect(depois.payload.parcelas).toBeUndefined();
    expect(pagadoresAtivosReceita(pagadores).map(p => p.id)).toEqual([4, 5]);
    expect(caminhoNovaPessoaReceita()).toContain(FINANCEIRO_PESSOAS_CADASTRO_PATH);
    expect(caminhoNovaPessoaReceita()).toContain(encodeURIComponent(FINANCEIRO_CONTAS_A_RECEBER_PATH));
    expect(caminhoNovaFazendaReceita()).toContain("/fazendas/cadastro?retorno=");
    expect(caminhoNovaFazendaReceita()).toContain(encodeURIComponent(FINANCEIRO_CONTAS_A_RECEBER_PATH));
    const guardado = rascunhoReceitaGuardado(JSON.stringify(rascunhoValido()));
    expect(guardado?.pessoaId).toBe("4");
    expect(rascunhoReceitaGuardado("{")).toBeNull();
    expect(completarReceitaComRetorno(rascunhoValido(), { fazendaId: "9" })).toMatchObject({
      pessoaId: "4",
      fazendaOrigemId: "9",
    });
    expect(retornoReceitaAplicavel({
      pessoaId: "",
      fazendaId: "9",
      pessoas: [],
      fazendas: [{ id: 3 }],
      pessoasProntas: true,
      fazendasProntas: false,
    })).toEqual({ esperar: true });
    expect(retornoReceitaAplicavel({
      pessoaId: "",
      fazendaId: "9",
      pessoas: [],
      fazendas: [{ id: 9 }],
      pessoasProntas: true,
      fazendasProntas: true,
    })).toEqual({ esperar: false, pessoaId: undefined, fazendaId: "9" });
    const antigo = rascunhoValido();
    delete (antigo as { categoriaId?: string }).categoriaId;
    expect(rascunhoReceitaGuardado(JSON.stringify(antigo))).toMatchObject({
      pessoaId: "4",
      categoriaId: "",
      rateio: false,
      partes: [],
    });
  });

  it("separa a receita por categoria e centro quando o rateio pede", () => {
    const categorias = [
      { id: 1, nome: "Pecuária", tipo: "entrada", categoriaPaiId: null, ativa: true },
      { id: 2, nome: "Venda de animais", tipo: "entrada", categoriaPaiId: 1, ativa: true },
      { id: 3, nome: "Arrendamento", tipo: "entrada", categoriaPaiId: null, ativa: true },
      { id: 4, nome: "Frete", tipo: "saida", categoriaPaiId: null, ativa: true },
      { id: 5, nome: "Antiga", tipo: "entrada", categoriaPaiId: null, ativa: false },
    ];
    const folhas = categoriasParaReceita(categorias);
    expect(folhas.map(item => item.id)).toEqual([3, 2]);
    expect(nomeCategoriaReceita(folhas[1], categorias)).toBe("Pecuária · Venda de animais");
    expect(categoriasParaReceita([
      { id: 1, nome: "Vendas de Animais", tipo: "entrada", categoriaPaiId: null, ativa: true },
      { id: 2, nome: "Bezerros", tipo: "entrada", categoriaPaiId: 1, ativa: true },
      { id: 3, nome: "Outras Receitas", tipo: "entrada", categoriaPaiId: null, ativa: true },
      { id: 4, nome: "Aluguel", tipo: "entrada", categoriaPaiId: 3, ativa: true },
    ]).map(item => item.id)).toEqual([2, 4]);
    expect(centrosParaReceita([
      { id: 7, nome: "Geral", fazendaId: null, ativo: true },
      { id: 8, nome: "Pasto Norte", fazendaId: 3, ativo: true },
      { id: 9, nome: "Outra fazenda", fazendaId: 2, ativo: true },
      { id: 10, nome: "Parado", fazendaId: null, ativo: false },
    ], "3").map(item => item.id)).toEqual([7, 8]);
    expect(contasParaReceita([
      { id: 1, nome: "Empresa", ativa: true, fazendaId: null },
      { id: 2, nome: "Caatinga", ativa: true, fazendaId: 3 },
      { id: 3, nome: "Brejo", ativa: true, fazendaId: 2 },
      { id: 4, nome: "Parada", ativa: false, fazendaId: 3 },
    ], "3").map(item => item.id)).toEqual([1, 2]);

    const semDivisao = { ...rascunhoValido(), categoriaId: "2", centroCustoId: "8" };
    expect(apropriacaoDaReceita(semDivisao)).toEqual([
      { valor: 3000, fazendaId: 3, categoriaId: 2, centroCustoId: 8 },
    ]);
    expect(apropriacaoDaReceita(rascunhoValido())).toEqual([]);

    const dividido = alternarRateioReceita(semDivisao, true);
    expect(dividido.partes).toEqual([{
      categoriaId: "2",
      centroCustoId: "8",
      valor: "3000,00",
      porcentagem: "100",
      ratearCentros: false,
      centros: [],
    }]);
    expect(validarReceitaManual({ rascunho: dividido, pagadores, fazendas }).ok).toBe(true);
    const comPorcentagem = definirPorcentagemDaParte(dividido.partes[0], "40", dividido.valorOriginal);
    expect(comPorcentagem.valor).toBe("1200,00");
    expect(comPorcentagem.porcentagem).toBe("40");
    const quebrado = {
      ...dividido,
      partes: [
        { ...dividido.partes[0], valor: "1000,00" },
        { ...dividido.partes[0], categoriaId: "", valor: "2000,00" },
      ],
    };
    expect(validarReceitaManual({ rascunho: quebrado, pagadores, fazendas })).toMatchObject({
      ok: false,
      erros: { geral: MSG_RECEITA_CATEGORIA },
    });
    const centrosQuebrados = alternarCentrosDaParte({ ...dividido.partes[0], valor: "3000,00" }, true);
    const rateado = {
      ...dividido,
      partes: [{
        ...centrosQuebrados,
        centros: [
          { centroCustoId: "8", valor: "1000,00" },
          { centroCustoId: "7", valor: "1000,00" },
        ],
      }],
    };
    expect(validarReceitaManual({ rascunho: rateado, pagadores, fazendas })).toMatchObject({
      ok: false,
      erros: { geral: MSG_RECEITA_CENTROS },
    });
    expect(apropriacaoDaReceita({
      ...rateado,
      partes: [{
        ...centrosQuebrados,
        centros: [
          { centroCustoId: "8", valor: "1000,00" },
          { centroCustoId: "7", valor: "2000,00" },
        ],
      }],
    })).toEqual([
      { valor: 1000, fazendaId: 3, categoriaId: 2, centroCustoId: 8 },
      { valor: 2000, fazendaId: 3, categoriaId: 2, centroCustoId: 7 },
    ]);
    const somaErrada = {
      ...dividido,
      partes: [{ categoriaId: "2", centroCustoId: "8", valor: "1000,00" }],
    };
    expect(validarReceitaManual({ rascunho: somaErrada, pagadores, fazendas })).toMatchObject({
      ok: false,
      erros: { geral: MSG_RECEITA_RATEIO },
    });
    expect(ajustarFazendaDaReceita(semDivisao, "2", [
      { id: 8, nome: "Pasto Norte", fazendaId: 3, ativo: true },
      { id: 9, nome: "Outra fazenda", fazendaId: 2, ativo: true },
    ])).toMatchObject({ fazendaOrigemId: "2", centroCustoId: "" });
    const contasDaTroca = [
      { id: 2, nome: "Caatinga", ativa: true, fazendaId: 3 },
      { id: 3, nome: "Brejo", ativa: true, fazendaId: 2 },
      { id: 1, nome: "Empresa", ativa: true, fazendaId: null },
    ];
    expect(ajustarFazendaDaReceita(
      { ...semDivisao, contaRecebimentoId: "2" },
      "2",
      [{ id: 8, nome: "Pasto Norte", fazendaId: 3, ativo: true }],
      contasDaTroca,
    )).toMatchObject({ fazendaOrigemId: "2", contaRecebimentoId: "" });
    expect(ajustarFazendaDaReceita(
      { ...semDivisao, contaRecebimentoId: "1" },
      "2",
      [{ id: 8, nome: "Pasto Norte", fazendaId: 3, ativo: true }],
      contasDaTroca,
    )).toMatchObject({ contaRecebimentoId: "1" });
  });

  it("a página de cadastro grava pelo V2 e o detalhe continua recebendo e estornando", () => {
    expect(cadastro).toContain("titulosCreateManual");
    expect(cadastro).toContain("rateioFalhou || complementoFalhou");
    expect(cadastro).toContain("caminhoListaApartirDaReceita(search)");
    expect(cadastro).toContain("idempotencyKey");
    expect(cadastro).toContain("novaChaveIdempotenciaTituloManual");
    expect(cadastro).toContain("Cadastrar Receita");
    expect(cadastro).toContain("Informações do lançamento");
    expect(cadastro).toContain('label="Fazenda"');
    expect(cadastro).not.toContain("Fazenda (opcional)");
    expect(cadastro).not.toContain("Sem fazenda");
    expect(cadastro).toContain('label="Cliente"');
    expect(cadastro).toContain("guardarRascunhoReceita");
    expect(cadastro).toContain("Cadastrar parceiro");
    expect(cadastro).not.toContain("Cadastrar pessoa");
    expect(cadastro).toContain("Cadastrar fazenda");
    expect(cadastro).toContain("Nenhum cadastro com esse nome.");
    expect(cadastro).toContain("FormDatePicker");
    expect(cadastro).toContain("minmax(0,1fr)_minmax(0,1fr)_180px");
    expect(cadastro.indexOf('label="Descrição"')).toBeLessThan(cadastro.indexOf('label="Centro de custo"'));
    expect(cadastro.indexOf('label="Centro de custo"')).toBeLessThan(cadastro.indexOf('label="Valor total"'));
    expect(cadastro.indexOf('label="Valor total"')).toBeLessThan(cadastro.indexOf('label="Categoria"'));
    expect(cadastro).not.toContain("sm:col-start-3");
    expect(cadastro.indexOf("minmax(0,1fr)_minmax(0,1fr)_180px")).toBeLessThan(cadastro.indexOf("sm:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)_minmax(0,1.2fr)]"));
    expect(cadastro).toContain('label="Forma de pagamento"');
    expect(cadastro).toContain('placeholder="Selecione"');
    expect(cadastro).not.toContain("Não informar");
    expect(cadastro).toContain('label="Conta de recebimento"');
    expect(cadastro).toContain("contasParaReceita");
    expect(cadastro).toContain("Escolher arquivo");
    expect(cadastro).toContain("lerArquivoEscolhido");
    expect(cadastro).not.toContain('className="sr-only"');
    expect(cadastro).toContain("Adicionar arquivo");
    expect(cadastro).toContain('label="Tipo de anexo"');
    expect(cadastro.split('side="top"').length - 1).toBe(2);
    expect(cadastro).toContain("TIPOS_ANEXO_RECEITA");
    expect(cadastro).toContain("Observações");
    expect(cadastro).toContain("Anexo");
    expect(cadastro).not.toContain(">Recebido<");
    expect(cadastro).toContain('label="Parcelamento"');
    expect(cadastro).toContain("À vista");
    expect(cadastro).toContain('value="1"');
    expect(cadastro).toContain("PARCELAS_RECEITA");
    expect(cadastro).toContain("Mais de 12x");
    expect(cadastro).toContain("Parcelas");
    expect(cadastro).toContain("sm:grid-cols-[52px_180px_180px_140px_minmax(120px,1fr)]");
    expect(cadastro).toContain(">R$<");
    expect(cadastro).toContain('placeholder="0,00"');
    expect(cadastro).toContain("Porcentagem da parcela");
    expect(porcentagemDaParcela("500,00", "1000,00")).toBe("50");
    expect(valorDaPorcentagemParcela("40", "1000,00")).toBe("400,00");
    const tresIguais = aplicarParcelamentoReceita({ ...rascunhoValido(), valorOriginal: "100,00" }, "3");
    const primeira = definirValorNaSequenciaReceita(tresIguais, 1, "40,00");
    expect(primeira.linhas.map(linha => linha.valor)).toEqual(["40,00", "30,00", "30,00"]);
    const segunda = definirValorNaSequenciaReceita(primeira, 2, "10,00");
    expect(segunda.linhas.map(linha => linha.valor)).toEqual(["40,00", "10,00", "50,00"]);
    expect(definirValorNaSequenciaReceita(segunda, 3, "1,00").linhas.map(linha => linha.valor)).toEqual(["40,00", "10,00", "1,00"]);
    expect(cadastro).toContain('label="Quantidade"');
    expect(cadastro).toContain("De {PARCELA_RECEITA_LIVRE} até {MAX_PARCELAS_RECEITA}");
    expect(cadastro).not.toContain("Definir vencimentos depois");
    expect(cadastro).not.toContain("Quantidade de parcelas");
    expect(cadastro).not.toContain("Recebimento único");
    expect(cadastro.indexOf('label="Parcelamento"')).toBeLessThan(cadastro.indexOf('"Vencimento"'));
    expect(cadastro.indexOf('"Vencimento"')).toBeLessThan(cadastro.indexOf('label="Forma de pagamento"'));
    expect(cadastro.indexOf('label="Forma de pagamento"')).toBeLessThan(cadastro.indexOf('label="Conta de recebimento"'));
    expect(cadastro).not.toContain("Condição de recebimento");
    expect(cadastro).toContain('label="Categoria"');
    expect(cadastro).toContain('label="Centro de custo"');
    expect(cadastro).toContain("Habilitar rateio");
    expect(cadastro).toContain("Adicionar categoria");
    expect(cadastro).toContain("Categoria e centro de custo");
    expect(cadastro).toContain("Restante do rateio");
    expect(cadastro).toContain('label="Porcentagem"');
    expect(cadastro).toContain("Ratear centros");
    expect(cadastro).toContain("caminhoRateioCentros");
    expect(cadastro).toContain("sm:grid-cols-[minmax(0,1fr)_150px_110px_minmax(0,1fr)_auto]");
    expect(cadastro).toContain("Fechar categoria");
    expect(cadastro).not.toContain("Ocultar centros");
    expect(cadastro).not.toContain("Adicionar centro");
    expect(cadastro).not.toContain("fixed inset-0");
    expect(rateio).toContain("Rateio de centro de custo");
    expect(rateio).toContain("Informações da categoria");
    expect(rateio).toContain("Listagem de centro de custo");
    expect(rateio).toContain("Adicionar linha");
    expect(rateio).toContain("centrosLivresNoRateio");
    expect(rateio).toContain("Total rateado");
    expect(rateio).toContain("CampoValor");
    expect(rateio).toContain("Concluir");
    expect(rateio).toContain("Voltar");
    expect(rateio).toContain("Abra o rateio a partir da receita.");
    expect(rateio).not.toContain("fixed inset-0");
    expect(rateio).not.toContain('role="dialog"');
    expect(caminhoRateioCentros(0, "?venc=hoje")).toBe("/financeiro/contas-a-receber/nova/rateio?venc=hoje&parte=0");
    expect(parteDoRateio("?parte=1")).toBe(1);
    expect(parteDoRateio("")).toBe(-1);
    const posRateio = rotas.indexOf("FINANCEIRO_CONTAS_A_RECEBER_RATEIO_PATH} component");
    const posNova = rotas.indexOf("FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH} component");
    expect(posRateio).toBeGreaterThan(-1);
    expect(posRateio).toBeLessThan(posNova);
    expect(cadastro).toContain("titulosApropriar");
    expect(cadastro).toContain("alternarRateioReceita");
    expect(cadastro).not.toContain('type="date"');
    expect(cadastro).toContain("Anexar boleto da parcela");
    expect(cadastro).toContain("anexosParcelas");
    expect(cadastro).toContain("Condição de pagamento");
    expect(cadastro.indexOf("Informações do lançamento")).toBeLessThan(cadastro.indexOf("Condição de pagamento"));
    expect(cadastro).toContain('h2 className="text-[#4ECDC4]"');
    expect(cadastro).not.toContain("MSG_RECEITA_SEM_CAIXA");
    expect(cadastro).toContain("Voltar");
    expect(page).toContain("caminhoNovaReceita");
    expect(page).toContain("titulosComplementoReceita");
    expect(page).toContain("Resumo do Lançamento");
    expect(page).not.toContain("titulosCreateManual");
    expect(page).not.toContain("liquidacaoReceber");
    expect(cadastro).not.toContain("trpc.financeiro.");
    expect(detalhe).toContain("liquidacaoReceber");
    expect(detalhe).toContain("liquidacaoEstornar");
    expect(detalhe).toContain("titulosDefinirParcelas");
    expect(nucleo).toContain("async function criarTituloNoTx");
    expect(nucleo).not.toContain("pessoa.tipo === \"cliente\"");
    expect(formaReceitaValida("pix")).toBe("pix");
    expect(formaReceitaValida("")).toBeNull();
    expect(formaReceitaValida("dinheiro vivo")).toBeNull();
    expect(nomeFormaReceita("boleto")).toBe("Boleto");
    expect(tipoAnexoReceitaValido("contrato")).toBe("contrato");
    expect(nomeTipoAnexoReceita("documento_cobranca")).toBe("Documento de Cobrança");
    expect(nomeTipoAnexoReceita("comprovante")).toBe("Comprovante");
    expect(tipoAnexoReceitaValido("comprovante")).toBe("comprovante");
    expect(tipoAnexoReceitaValido("nota")).toBeNull();
    expect(caminhoAnexoReceita("/manus-storage/receita_anexo_0123456789abcdef.pdf")).toBe(true);
    expect(caminhoAnexoReceita("/manus-storage/compra_doc_0123456789abcdef.pdf")).toBe(false);
    expect(rotuloParcelamentoReceita({ quantidade: 1, dataCompetencia: "2026-12-05", vencimento: "2026-12-05" })).toBe("À vista");
    expect(rotuloParcelamentoReceita({ quantidade: 1, dataCompetencia: "2026-12-05", vencimento: "2027-01-05" })).toBe("1x");
    expect(rotuloParcelamentoReceita({ quantidade: 3, dataCompetencia: "2026-12-05", vencimento: "2026-12-05" })).toBe("3x");
  });
});

describe("rateio sem categoria repetida", () => {
  it("junta as linhas da mesma categoria e recusa repetir no salvamento", () => {
    const juntas = juntarApropriacoesPorCategoria([
      { categoriaId: 7, centroCustoId: 4, valor: "1000.00" },
      { categoriaId: 7, centroCustoId: 4, valor: "250.00" },
      { categoriaId: 8, centroCustoId: 4, valor: "1250.00" },
    ]);
    expect(juntas).toEqual([
      { categoriaId: "7", centroCustoId: "4", valor: "1250,00" },
      { categoriaId: "8", centroCustoId: "4", valor: "1250,00" },
    ]);
    const rascunho = {
      ...rascunhoReceitaVazio("2026-12-04"),
      rateio: true,
      valorOriginal: "2500,00",
      partes: [
        parteRateioVazia("7", "4", "1000,00", "40"),
        parteRateioVazia("7", "4", "250,00", "10"),
        parteRateioVazia("8", "4", "1250,00", "50"),
      ],
    };
    expect(erroRateioReceita(rascunho)).toBe(MSG_RECEITA_CATEGORIA_UNICA);
    const livres = categoriasLivresNoRateio(
      [{ id: "7", nome: "Leite" }, { id: "8", nome: "Máquinas" }, { id: "9", nome: "Serviço" }],
      rascunho.partes,
      1,
    );
    expect(livres.map(opcao => opcao.id)).toEqual(["7", "9"]);
  });
});

describe("rateio sem centro repetido", () => {
  it("tira o centro já usado da lista e recusa salvar duas linhas iguais", () => {
    const centros = [
      { centroCustoId: "8", valor: "4000,00", porcentagem: "50" },
      { centroCustoId: "8", valor: "4000,00", porcentagem: "50" },
    ];
    expect(erroCentrosDaCategoria(centros, "8000,00")).toBe(MSG_RECEITA_CENTRO_UNICO);
    expect(centrosLivresNoRateio(
      [{ id: "8", nome: "Pecuária" }, { id: "9", nome: "Agricultura" }],
      centros,
      1,
    ).map(opcao => opcao.id)).toEqual(["8", "9"]);
    expect(centrosLivresNoRateio(
      [{ id: "8", nome: "Pecuária" }, { id: "9", nome: "Agricultura" }],
      [{ centroCustoId: "8", valor: "8000,00", porcentagem: "100" }, { centroCustoId: "", valor: "", porcentagem: "" }],
      1,
    ).map(opcao => opcao.id)).toEqual(["9"]);
    const rascunho = {
      ...rascunhoReceitaVazio("2026-12-04"),
      rateio: true,
      valorOriginal: "8000,00",
      partes: [{
        ...parteRateioVazia("7", "", "8000,00", "100"),
        ratearCentros: true,
        centros,
      }],
    };
    expect(erroRateioReceita(rascunho)).toBe(MSG_RECEITA_CENTRO_UNICO);
  });
});
