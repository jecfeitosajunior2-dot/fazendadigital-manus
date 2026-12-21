import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MSG_EXTRATO_BANCO_CONTA,
  MSG_EXTRATO_BANCO_FORMATO,
  diaSeguinteExtrato,
  ehExtratoBancoLido,
  decodificarTextoExtrato,
  lerExtratoBanco,
  lerSaldoInicialExtrato,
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
    expect(resumo).toMatchObject({ total: 2, novas: 1, repetidas: 1, de: "2026-12-01", ate: "2026-12-05", contaSituacao: "confere", aviso: null, saldoFinal: null, dataSaldoFinal: "2026-12-05" });
    expect(resumirExtratoBanco(lido, "40137-4", new Set()).aviso).toBe(MSG_EXTRATO_BANCO_CONTA);
    expect(lerExtratoBanco("nada aqui", "nota.txt")).toEqual({ erro: MSG_EXTRATO_BANCO_FORMATO });
  });

  it("lê o saldo do fim do OFX e a conta passa a valer no dia seguinte", () => {
    const comSaldo = `${OFX.replace("</OFX>", "")}<LEDGERBAL>\n<BALAMT>1500.75\n<DTASOF>20261217\n</LEDGERBAL>\n</OFX>`;
    const lido = lerExtratoBanco(comSaldo, "banco.ofx");
    expect(ehExtratoBancoLido(lido)).toBe(true);
    if (!ehExtratoBancoLido(lido)) return;
    expect(lido.saldoFinal).toBe("1500.75");
    expect(lido.dataSaldoFinal).toBe("2026-12-17");
    expect(diaSeguinteExtrato("2026-12-17")).toBe("2026-12-18");
    expect(diaSeguinteExtrato("2026-12-31")).toBe("2027-01-01");
    expect(lerSaldoInicialExtrato("-1.016,02")).toBe(-1016.02);
    expect(lerSaldoInicialExtrato("0,00")).toBe(0);
    const csv = lerExtratoBanco("data;descricao;valor\n01/12/2026;Tarifa;-10,00\n", "extrato.csv");
    if (!ehExtratoBancoLido(csv)) throw new Error("csv");
    expect(csv.saldoFinal).toBeNull();
    expect(csv.dataSaldoFinal).toBe("2026-12-01");
  });

  it("lê o acento do OFX do Banco do Brasil em Windows-1252", () => {
    const cabeca = "OFXHEADER:100\nENCODING:USASCII\nCHARSET:1252\n<OFX><STMTTRN><DTPOSTED>20261204<TRNAMT>-20.00<FITID>1<MEMO>";
    const memo = new Uint8Array([0x54, 0x52, 0x41, 0x4e, 0x53, 0x46, 0x45, 0x52, 0xca, 0x4e, 0x43, 0x49, 0x41]);
    const cauda = "</STMTTRN></OFX>";
    const bytes = new Uint8Array([
      ...new TextEncoder().encode(cabeca),
      ...memo,
      ...new TextEncoder().encode(cauda),
    ]);
    const texto = decodificarTextoExtrato(bytes);
    expect(texto).toContain("TRANSFERÊNCIA");
    const lido = lerExtratoBanco(texto, "banco.ofx");
    expect(ehExtratoBancoLido(lido)).toBe(true);
    if (!ehExtratoBancoLido(lido)) return;
    expect(lido.linhas[0]?.descricao).toBe("TRANSFERÊNCIA");
    expect(decodificarTextoExtrato(new TextEncoder().encode("ENCODING:UTF-8\n<MEMO>COBRANÇA"))).toContain("COBRANÇA");
    expect(decodificarTextoExtrato(new Uint8Array([0x46, 0xc1, 0x43, 0x49, 0x4c]))).toBe("FÁCIL");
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
    expect(router).toContain("contaTemLinhasExtratoBanco");
    expect(router).toContain("!jaTinhaExtrato && saldoNumero != null");
    expect(router).toContain("extratoBancoNaoLancar");
    expect(router).toContain("naoLancarLinhaExtratoBanco");
    expect(router).toContain("extratoBancoVoltarPendente");
    expect(router).toContain("voltarLinhaExtratoBanco");
    expect(nucleo).not.toContain("financeiro_extrato_banco");
  });
});
