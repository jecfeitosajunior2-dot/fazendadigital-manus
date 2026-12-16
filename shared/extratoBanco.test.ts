import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MSG_EXTRATO_BANCO_CONTA,
  MSG_EXTRATO_BANCO_FORMATO,
  ehExtratoBancoLido,
  lerExtratoBanco,
  parExtratoConfere,
  resumirExtratoBanco,
  situacaoContaArquivo,
  sugerirConciliacao,
} from "./extratoBanco";

const OFX = `
<OFX>
<BANKACCTFROM>
<ACCTID>35000-1
</BANKACCTFROM>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261201120000
<TRNAMT>-12.50
<FITID>abc
<MEMO>Tarifa
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261205
<TRNAMT>100.00
<FITID>def
<NAME>Recebimento
</STMTTRN>
</OFX>
`;

const here = dirname(fileURLToPath(import.meta.url));

describe("extratoBanco", () => {
  it("lê OFX com conta, saída e entrada, e o mesmo arquivo gera as mesmas chaves", () => {
    const lido = lerExtratoBanco(OFX, "banco.ofx");
    expect(ehExtratoBancoLido(lido)).toBe(true);
    if (!ehExtratoBancoLido(lido)) return;
    expect(lido.formato).toBe("ofx");
    expect(lido.contaArquivo).toBe("35000-1");
    expect(lido.linhas.map(linha => [linha.dataMovimento, linha.direcao, linha.valor, linha.descricao])).toEqual([
      ["2026-12-01", "saida", "12.50", "Tarifa"],
      ["2026-12-05", "entrada", "100.00", "Recebimento"],
    ]);
    const deNovo = lerExtratoBanco(OFX, "banco.ofx");
    if (!ehExtratoBancoLido(deNovo)) throw new Error("releitura");
    expect(deNovo.linhas.map(linha => linha.chave)).toEqual(lido.linhas.map(linha => linha.chave));
  });

  it("lê CSV e não deixa a conta do arquivo em branco passar como conferida", () => {
    const csv = "data;descricao;valor\n01/12/2026;Tarifa;-10,00\n02/12/2026;Pix;1.234,56\n";
    const lido = lerExtratoBanco(csv, "extrato.csv");
    expect(ehExtratoBancoLido(lido)).toBe(true);
    if (!ehExtratoBancoLido(lido)) return;
    expect(lido.linhas.map(linha => [linha.direcao, linha.valor])).toEqual([
      ["saida", "10.00"],
      ["entrada", "1234.56"],
    ]);
    expect(situacaoContaArquivo("35000-1", lido.contaArquivo)).toBe("sem_numero");
    expect(situacaoContaArquivo("35000-1", "000350001")).toBe("confere");
    expect(situacaoContaArquivo("35000-1", "40137-4")).toBe("diverge");
  });

  it("resume linhas novas e recusa misturar outra conta", () => {
    const lido = lerExtratoBanco(OFX, "banco.ofx");
    if (!ehExtratoBancoLido(lido)) throw new Error("leitura");
    const resumo = resumirExtratoBanco(lido, "35000-1", new Set([lido.linhas[0].chave]));
    expect(resumo).toMatchObject({ total: 2, novas: 1, repetidas: 1, de: "2026-12-01", ate: "2026-12-05", contaSituacao: "confere", aviso: null });
    expect(resumirExtratoBanco(lido, "40137-4", new Set()).aviso).toBe(MSG_EXTRATO_BANCO_CONTA);
    expect(lerExtratoBanco("nada aqui", "nota.txt")).toEqual({ erro: MSG_EXTRATO_BANCO_FORMATO });
  });

  it("sugere o par do mesmo valor e não reaproveita lançamento já conciliado", () => {
    const banco = [
      { id: 1, dataMovimento: "2026-12-01", direcao: "saida", valor: "10.00" },
      { id: 2, dataMovimento: "2026-12-02", direcao: "saida", valor: "10.00" },
    ];
    const sistema = [
      { id: 8, dataMovimento: "2026-12-01", direcao: "saida", valor: "10.00" },
      { id: 9, dataMovimento: "2026-12-04", direcao: "saida", valor: "10.00" },
    ];
    expect(parExtratoConfere(banco[0], sistema[1])).toBe(false);
    expect([...sugerirConciliacao(banco, sistema, new Set([8])).entries()]).toEqual([[2, 9]]);
    expect([...sugerirConciliacao(banco, sistema, new Set()).entries()]).toEqual([[1, 8], [2, 9]]);
  });

  it("o saldo do núcleo não lê a tabela do banco", () => {
    const router = readFileSync(resolve(here, "../server/financeiroV2Router.ts"), "utf8");
    const nucleo = readFileSync(resolve(here, "../server/financeiroNucleo.ts"), "utf8");
    expect(router).toContain("extratoBancoImportar");
    expect(router).toContain("extratoBancoPrevia");
    expect(nucleo).not.toContain("financeiro_extrato_banco");
  });
});
