/** Soma e avisos da lupa quando vários títulos fecham uma linha do banco. */

export function centavosConciliacao(valor: string | number | null | undefined): number {
  const n = Number(valor);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function linhaParcialNaConciliacao(linha: {
  valor: string | number;
  saldoAberto: number | null;
}): boolean {
  if (linha.saldoAberto == null) return false;
  const saldo = centavosConciliacao(linha.saldoAberto);
  if (saldo <= 0) return false;
  return saldo !== centavosConciliacao(linha.valor);
}

export function valorCaixaDaLinhaConciliacao(linha: {
  valor: string | number;
  saldoAberto: number | null;
}): number {
  if (linha.saldoAberto != null && centavosConciliacao(linha.saldoAberto) > 0) {
    return centavosConciliacao(linha.saldoAberto) / 100;
  }
  return centavosConciliacao(linha.valor) / 100;
}

export function somarCaixaConciliacao(
  linhas: readonly { valor: string | number; saldoAberto: number | null }[],
): number {
  const centavos = linhas.reduce((soma, linha) => soma + centavosConciliacao(valorCaixaDaLinhaConciliacao(linha)), 0);
  return centavos / 100;
}

export function avisoDaSelecaoConciliacao(input: {
  quantidade: number;
  diferenca: number;
  semParcela: boolean;
  parcial: boolean;
}): string {
  if (input.quantidade < 1) return "Marque o lançamento que fecha o valor do banco.";
  if (input.semParcela) return "Este lançamento não tem parcela para conciliar.";
  if (input.parcial) return "Este lançamento já foi baixado em parte.";
  if (input.diferenca !== 0) return "A diferença precisa ser zero para conciliar.";
  return "";
}
