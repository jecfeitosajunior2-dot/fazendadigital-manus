import { describe, expect, it } from "vitest";
import { classificarVinculos } from "./pastosExclusao";

describe("classificar vínculos da subdivisão", () => {
  it("libera quando lote, animal, troca, compra e cocho estão zerados", () => {
    expect(classificarVinculos([0, 0, 0, 0, 0, 0, 0])).toBe("livre");
  });

  it("segura quando qualquer contagem é maior que zero", () => {
    expect(classificarVinculos([1, 0, 0, 0, 0, 0, 0])).toBe("vinculo");
    expect(classificarVinculos([0, 0, 2, 0, 0, 0, 0])).toBe("vinculo");
    expect(classificarVinculos([0, 0, 0, 0, 0, 0, 1])).toBe("vinculo");
  });

  it("não libera quando uma conferência não pôde ser lida", () => {
    expect(classificarVinculos([0, null, 0])).toBe("inconclusa");
  });
});
