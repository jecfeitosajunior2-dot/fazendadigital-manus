import { describe, expect, it } from "vitest";
import { deveRecusarLancamento, movimentoEstoqueExigeFazendaAtiva } from "./fazendaSituacao";

describe("lançamento em fazenda inativa", () => {
  it("recusa só a fazenda inativa", () => {
    expect(deveRecusarLancamento("inativo")).toBe(true);
    expect(deveRecusarLancamento("ativo")).toBe(false);
    expect(deveRecusarLancamento(null)).toBe(false);
    expect(deveRecusarLancamento(undefined)).toBe(false);
  });

  it("estoque novo exige fazenda ativa e a saída não", () => {
    expect(movimentoEstoqueExigeFazendaAtiva("Compra", 10)).toBe(true);
    expect(movimentoEstoqueExigeFazendaAtiva("Ajuste de entrada", 2)).toBe(true);
    expect(movimentoEstoqueExigeFazendaAtiva("Ajuste de saída", -2)).toBe(true);
    expect(movimentoEstoqueExigeFazendaAtiva("Consumo interno", -5)).toBe(false);
  });
});
