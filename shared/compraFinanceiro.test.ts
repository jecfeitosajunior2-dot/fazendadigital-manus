import { describe, expect, it } from "vitest";
import {
  MSG_COMPRA_CONDICAO_A_PRAZO,
  MSG_COMPRA_CONDICAO_PARCELADO,
  origemFinanceiraCompraAnimais,
  validarCondicaoPagamentoCompra,
} from "./compraFinanceiro";

describe("condição de pagamento da compra", () => {
  it("à vista sem parcela usa a data da compra", () => {
    const r = validarCondicaoPagamentoCompra({
      data: "2026-12-22",
      valorTotal: 32487.5,
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.condicao).toBe("a_vista");
      expect(r.parcelas).toEqual([
        { numero: 1, vencimento: "2026-12-22", valorOriginal: 32487.5 },
      ]);
    }
  });

  it("a prazo exige uma parcela", () => {
    expect(validarCondicaoPagamentoCompra({
      data: "2026-12-22",
      valorTotal: 100,
      condicao: "a_prazo",
      parcelas: [],
    })).toEqual({ ok: false, message: MSG_COMPRA_CONDICAO_A_PRAZO });
  });

  it("parcelado exige duas parcelas que somam o total", () => {
    expect(validarCondicaoPagamentoCompra({
      data: "2026-12-22",
      valorTotal: 100,
      condicao: "parcelado",
      parcelas: [{ numero: 1, vencimento: "2026-12-22", valorOriginal: 100 }],
    })).toEqual({ ok: false, message: MSG_COMPRA_CONDICAO_PARCELADO });

    const r = validarCondicaoPagamentoCompra({
      data: "2026-12-22",
      valorTotal: 100,
      condicao: "parcelado",
      parcelas: [
        { numero: 1, vencimento: "2026-12-22", valorOriginal: 40 },
        { numero: 2, vencimento: "2027-01-22", valorOriginal: 60 },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it("origem do título aponta para a compra", () => {
    expect(origemFinanceiraCompraAnimais(15)).toEqual({
      ok: true,
      origemTipo: "compra_animais",
      origemId: 15,
      origemItemChave: "principal",
    });
  });
});
