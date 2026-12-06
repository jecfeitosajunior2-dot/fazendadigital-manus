/** Dinheiro do novo núcleo financeiro. Sempre trabalha em centavos inteiros. */

export function toCentavos(valor: number | string): number {
  const n = typeof valor === "string" ? Number(valor.replace(",", ".")) : valor;
  if (!Number.isFinite(n)) return NaN;
  return Math.round((n + Number.EPSILON) * 100);
}

export function fromCentavos(centavos: number): number {
  return Math.round(centavos) / 100;
}

export function parseDinheiro(valor: number | string): number | null {
  const c = toCentavos(valor);
  if (!Number.isFinite(c)) return null;
  return fromCentavos(c);
}

export function dinheiroPositivo(valor: number | string): boolean {
  const c = toCentavos(valor);
  return Number.isFinite(c) && c > 0;
}

export function dinheiroNaoNegativo(valor: number | string): boolean {
  const c = toCentavos(valor);
  return Number.isFinite(c) && c >= 0;
}

export function somarDinheiro(...valores: Array<number | string>): number {
  return fromCentavos(valores.reduce<number>((acc, v) => acc + toCentavos(v), 0));
}

export function subtrairDinheiro(a: number | string, b: number | string): number {
  return fromCentavos(toCentavos(a) - toCentavos(b));
}

export function dinheiroIgual(a: number | string, b: number | string): boolean {
  return toCentavos(a) === toCentavos(b);
}

/** Divide um total em partes iguais. O resto de centavos fica na última. */
export function centavosEmPartesIguais(totalCentavos: number, quantidade: number): number[] {
  const total = Math.round(totalCentavos);
  const qtd = Math.trunc(quantidade);
  if (!Number.isFinite(total) || total <= 0 || qtd < 1) return [];
  const base = Math.floor(total / qtd);
  const resto = total - base * qtd;
  return Array.from({ length: qtd }, (_, indice) => (indice === qtd - 1 ? base + resto : base));
}

/** Reparte o total novo na mesma proporção das partes atuais. A última fecha a conta. */
export function centavosNaProporcao(atuais: readonly number[], novoTotal: number): number[] {
  const total = Math.round(novoTotal);
  if (atuais.length === 0 || !Number.isFinite(total) || total <= 0) return [];
  if (atuais.length === 1) return [total];
  const soma = atuais.reduce((acc, valor) => acc + Math.round(valor), 0);
  if (soma <= 0) return centavosEmPartesIguais(total, atuais.length);
  let usado = 0;
  return atuais.map((valor, indice) => {
    if (indice === atuais.length - 1) return total - usado;
    const parte = Math.floor((Math.round(valor) * total) / soma);
    usado += parte;
    return parte;
  });
}

export function formatarDinheiroPersistido(valor: number | string): string {
  return fromCentavos(toCentavos(valor)).toFixed(2);
}
