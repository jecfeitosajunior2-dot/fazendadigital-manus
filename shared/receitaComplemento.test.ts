import { describe, expect, it } from "vitest";
import { MSG_RECEITA_ANEXO_TIPO, erroAnexoReceita, mimeAnexoReceita } from "./receitaComplemento";

describe("mimeAnexoReceita", () => {
  it("reconhece o arquivo pelo nome quando o navegador não manda o tipo", () => {
    expect(mimeAnexoReceita("", "boleto.pdf")).toBe("application/pdf");
    expect(mimeAnexoReceita("", "foto.JPG")).toBe("image/jpeg");
    expect(mimeAnexoReceita("application/octet-stream", "nota.png")).toBe("image/png");
    expect(erroAnexoReceita(mimeAnexoReceita("", "boleto.pdf"), 120)).toBeNull();
  });

  it("aceita o tipo image/jpg que o Windows manda no lugar de jpeg", () => {
    expect(mimeAnexoReceita("image/jpg", "foto.jpg")).toBe("image/jpeg");
    expect(erroAnexoReceita(mimeAnexoReceita("image/jpg", "foto.jpg"), 120)).toBeNull();
  });

  it("continua recusando arquivo que não é PDF nem imagem", () => {
    expect(mimeAnexoReceita("", "planilha.xlsx")).toBe("");
    expect(erroAnexoReceita(mimeAnexoReceita("", "planilha.xlsx"), 120)).toBe(MSG_RECEITA_ANEXO_TIPO);
  });
});
