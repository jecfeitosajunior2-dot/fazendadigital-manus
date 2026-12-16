export const MSG_EXTRATO_BANCO_VAZIO = "Nenhuma linha do banco neste período.";
export const MSG_EXTRATO_BANCO_FORMATO = "Use um arquivo OFX ou CSV do banco.";
export const MSG_EXTRATO_BANCO_SEM_LINHA = "Não encontrei movimentação neste arquivo.";
export const MSG_EXTRATO_BANCO_CONTA = "Este arquivo é de outra conta. Não vou misturar com esta.";
export const MSG_EXTRATO_BANCO_SEM_NUMERO = "Não deu para comparar o número da conta. Confira se o arquivo é desta conta antes de importar.";
export const MSG_EXTRATO_BANCO_LINHA = "Não consegui ler uma linha do arquivo.";
export const MSG_EXTRATO_BANCO_PENDENTE_VAZIO = "Nenhuma conciliação pendente neste período.";
export const MSG_EXTRATO_BANCO_SEM_PAR = "Nenhum lançamento do sistema com esse valor.";
export const MSG_EXTRATO_BANCO_PAR = "Esse par não confere em valor, direção ou data.";
export const MSG_EXTRATO_BANCO_JA_LIGADO = "Esse lançamento já está conciliado.";

export type DirecaoExtratoBanco = "entrada" | "saida";
export type SituacaoContaArquivo = "confere" | "diverge" | "sem_numero";

export type ExtratoBancoLinha = {
  dataMovimento: string;
  direcao: DirecaoExtratoBanco;
  valor: string;
  descricao: string;
  chave: string;
};

export type ExtratoBancoLido = {
  formato: "ofx" | "csv";
  contaArquivo: string | null;
  linhas: ExtratoBancoLinha[];
};

export type ResumoExtratoBanco = {
  formato: "ofx" | "csv";
  total: number;
  novas: number;
  repetidas: number;
  de: string | null;
  ate: string | null;
  contaArquivo: string | null;
  contaSituacao: SituacaoContaArquivo;
  aviso: string | null;
};

const LIMITE_LINHAS = 2000;

function digitos(valor: string | null | undefined): string {
  return (valor ?? "").replace(/\D/g, "");
}

function chaveDe(base: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < base.length; i++) {
    const codigo = base.charCodeAt(i);
    a = Math.imul(a ^ codigo, 0x01000193);
    b = Math.imul(b ^ codigo, 0x811c9dc5);
  }
  const pedaco = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
  return `${pedaco(a)}${pedaco(b)}`;
}

function descricaoLimpa(valor: string): string {
  const texto = valor.replace(/\s+/g, " ").trim();
  return (texto || "Movimentação do banco").slice(0, 255);
}

function dataIso(bruto: string): string | null {
  const texto = bruto.trim();
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = texto.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const junto = texto.match(/^(\d{4})(\d{2})(\d{2})/);
  if (junto) return `${junto[1]}-${junto[2]}-${junto[3]}`;
  return null;
}

function valorNumero(bruto: string): number | null {
  let texto = bruto.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!texto) return null;
  let negativo = false;
  if (texto.startsWith("(") && texto.endsWith(")")) {
    negativo = true;
    texto = texto.slice(1, -1);
  }
  if (texto.startsWith("-")) {
    negativo = true;
    texto = texto.slice(1);
  } else if (texto.startsWith("+")) {
    texto = texto.slice(1);
  }
  const ultimaVirgula = texto.lastIndexOf(",");
  const ultimoPonto = texto.lastIndexOf(".");
  if (ultimaVirgula >= 0 && ultimoPonto >= 0) {
    texto = ultimaVirgula > ultimoPonto
      ? texto.replace(/\./g, "").replace(",", ".")
      : texto.replace(/,/g, "");
  } else if (ultimaVirgula >= 0) {
    texto = texto.replace(/\./g, "").replace(",", ".");
  }
  const n = Number(texto);
  if (!Number.isFinite(n) || n === 0) return null;
  return negativo ? -Math.abs(n) : Math.abs(n);
}

function valorTexto(n: number): string {
  return Math.abs(n).toFixed(2);
}

function atribuirChaves(linhas: Array<Omit<ExtratoBancoLinha, "chave"> & { identidade: string }>): ExtratoBancoLinha[] {
  const vistos = new Map<string, number>();
  return linhas.map(linha => {
    const ordem = vistos.get(linha.identidade) ?? 0;
    vistos.set(linha.identidade, ordem + 1);
    return {
      dataMovimento: linha.dataMovimento,
      direcao: linha.direcao,
      valor: linha.valor,
      descricao: linha.descricao,
      chave: chaveDe(`${linha.identidade}|${ordem}`),
    };
  });
}

function tag(bloco: string, nome: string): string {
  const achado = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, "i"));
  return achado?.[1]?.trim() ?? "";
}

function lerOfx(texto: string): ExtratoBancoLido | { erro: string } {
  const contaArquivo = tag(texto, "ACCTID") || null;
  const blocos = texto.split(/<STMTTRN>/i).slice(1);
  const parciais: Array<Omit<ExtratoBancoLinha, "chave"> & { identidade: string }> = [];
  for (const bloco of blocos) {
    const data = dataIso(tag(bloco, "DTPOSTED"));
    const valor = valorNumero(tag(bloco, "TRNAMT"));
    if (!data || valor == null) continue;
    const descricao = descricaoLimpa(tag(bloco, "MEMO") || tag(bloco, "NAME"));
    const fitId = tag(bloco, "FITID");
    const direcao: DirecaoExtratoBanco = valor < 0 ? "saida" : "entrada";
    const valorFmt = valorTexto(valor);
    parciais.push({
      dataMovimento: data,
      direcao,
      valor: valorFmt,
      descricao,
      identidade: fitId ? `fit:${fitId}` : `${data}|${direcao}|${valorFmt}|${descricao.toLowerCase()}`,
    });
    if (parciais.length > LIMITE_LINHAS) return { erro: MSG_EXTRATO_BANCO_LINHA };
  }
  if (parciais.length === 0) return { erro: MSG_EXTRATO_BANCO_SEM_LINHA };
  return { formato: "ofx", contaArquivo, linhas: atribuirChaves(parciais) };
}

function separarColunas(linha: string, sep: string): string[] {
  const colunas: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (ch === '"') {
      if (aspas && linha[i + 1] === '"') {
        atual += '"';
        i += 1;
      } else {
        aspas = !aspas;
      }
    } else if (ch === sep && !aspas) {
      colunas.push(atual.trim());
      atual = "";
    } else {
      atual += ch;
    }
  }
  colunas.push(atual.trim());
  return colunas;
}

function indiceCabecalho(cabecalho: string[], nomes: string[]): number {
  const normal = cabecalho.map(item => item.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
  return normal.findIndex(item => nomes.includes(item));
}

function lerCsv(texto: string): ExtratoBancoLido | { erro: string } {
  const linhas = texto.split(/\r?\n/).map(linha => linha.trim()).filter(Boolean);
  if (linhas.length === 0) return { erro: MSG_EXTRATO_BANCO_SEM_LINHA };
  const sep = (linhas[0].match(/;/g)?.length ?? 0) >= (linhas[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const primeira = separarColunas(linhas[0], sep);
  const temCabecalho = indiceCabecalho(primeira, ["data", "date"]) >= 0;
  const corpo = temCabecalho ? linhas.slice(1) : linhas;
  const colData = temCabecalho ? indiceCabecalho(primeira, ["data", "date"]) : 0;
  const colDescricao = temCabecalho ? indiceCabecalho(primeira, ["descricao", "historico", "memo", "name"]) : 1;
  const colValor = temCabecalho ? indiceCabecalho(primeira, ["valor", "amount", "quantia"]) : 2;
  const colTipo = temCabecalho ? indiceCabecalho(primeira, ["tipo", "trntype"]) : -1;
  if (colData < 0 || colValor < 0) return { erro: MSG_EXTRATO_BANCO_FORMATO };
  const parciais: Array<Omit<ExtratoBancoLinha, "chave"> & { identidade: string }> = [];
  for (const linha of corpo) {
    const cols = separarColunas(linha, sep);
    const data = dataIso(cols[colData] ?? "");
    let valor = valorNumero(cols[colValor] ?? "");
    if (!data || valor == null) return { erro: MSG_EXTRATO_BANCO_LINHA };
    const tipo = (cols[colTipo] ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (/(debito|saida|^d$)/.test(tipo)) valor = -Math.abs(valor);
    if (/(credito|entrada|^c$)/.test(tipo)) valor = Math.abs(valor);
    const descricao = descricaoLimpa(colDescricao >= 0 ? cols[colDescricao] ?? "" : "");
    const direcao: DirecaoExtratoBanco = valor < 0 ? "saida" : "entrada";
    const valorFmt = valorTexto(valor);
    parciais.push({
      dataMovimento: data,
      direcao,
      valor: valorFmt,
      descricao,
      identidade: `${data}|${direcao}|${valorFmt}|${descricao.toLowerCase()}`,
    });
    if (parciais.length > LIMITE_LINHAS) return { erro: MSG_EXTRATO_BANCO_LINHA };
  }
  if (parciais.length === 0) return { erro: MSG_EXTRATO_BANCO_SEM_LINHA };
  return { formato: "csv", contaArquivo: null, linhas: atribuirChaves(parciais) };
}

export function lerExtratoBanco(texto: string, nomeArquivo: string): ExtratoBancoLido | { erro: string } {
  const bruto = texto.replace(/^\uFEFF/, "").trim();
  if (!bruto) return { erro: MSG_EXTRATO_BANCO_SEM_LINHA };
  if (/<OFX|<STMTTRN/i.test(bruto)) return lerOfx(bruto);
  if (/\.csv$/i.test(nomeArquivo) || bruto.includes(";") || bruto.includes(",")) return lerCsv(bruto);
  return { erro: MSG_EXTRATO_BANCO_FORMATO };
}

export function situacaoContaArquivo(
  numeroConta: string | null | undefined,
  contaArquivo: string | null,
): SituacaoContaArquivo {
  const nossa = digitos(numeroConta);
  const arquivo = digitos(contaArquivo);
  if (nossa.length < 4 || arquivo.length < 4) return "sem_numero";
  if (nossa === arquivo || nossa.endsWith(arquivo) || arquivo.endsWith(nossa)) return "confere";
  return "diverge";
}

export function resumirExtratoBanco(
  lido: ExtratoBancoLido,
  numeroConta: string | null | undefined,
  chavesExistentes: ReadonlySet<string>,
): ResumoExtratoBanco {
  const datas = lido.linhas.map(linha => linha.dataMovimento).sort();
  const repetidas = lido.linhas.filter(linha => chavesExistentes.has(linha.chave)).length;
  const contaSituacao = situacaoContaArquivo(numeroConta, lido.contaArquivo);
  return {
    formato: lido.formato,
    total: lido.linhas.length,
    novas: lido.linhas.length - repetidas,
    repetidas,
    de: datas[0] ?? null,
    ate: datas[datas.length - 1] ?? null,
    contaArquivo: lido.contaArquivo,
    contaSituacao,
    aviso: contaSituacao === "diverge"
      ? MSG_EXTRATO_BANCO_CONTA
      : contaSituacao === "sem_numero"
        ? MSG_EXTRATO_BANCO_SEM_NUMERO
        : null,
  };
}

export function ehExtratoBancoLido(valor: ExtratoBancoLido | { erro: string }): valor is ExtratoBancoLido {
  return !("erro" in valor);
}

export type ItemConciliavel = {
  id: number;
  dataMovimento: string;
  direcao: string;
  valor: string;
};

export function centavosExtrato(valor: string | number): number {
  const n = Number(valor);
  if (!Number.isFinite(n)) return Number.NaN;
  return Math.round(n * 100);
}

function diasEntre(a: string, b: string): number {
  const inicio = Date.parse(`${a}T00:00:00`);
  const fim = Date.parse(`${b}T00:00:00`);
  if (!Number.isFinite(inicio) || !Number.isFinite(fim)) return 99;
  return Math.abs(inicio - fim) / 86_400_000;
}

export function parExtratoConfere(banco: ItemConciliavel, sistema: ItemConciliavel): boolean {
  if (banco.direcao !== sistema.direcao) return false;
  if (centavosExtrato(banco.valor) !== centavosExtrato(sistema.valor)) return false;
  return diasEntre(banco.dataMovimento, sistema.dataMovimento) <= 2;
}

export function sugerirConciliacao(
  banco: readonly ItemConciliavel[],
  sistema: readonly ItemConciliavel[],
  movimentosJaLigados: ReadonlySet<number>,
): Map<number, number> {
  const usados = new Set<number>(movimentosJaLigados);
  const pares = new Map<number, number>();
  const ordem = [...banco].sort((a, b) => a.dataMovimento.localeCompare(b.dataMovimento) || a.id - b.id);
  for (const linha of ordem) {
    const candidatos = sistema
      .filter(item => !usados.has(item.id) && parExtratoConfere(linha, item))
      .sort((a, b) => diasEntre(a.dataMovimento, linha.dataMovimento) - diasEntre(b.dataMovimento, linha.dataMovimento) || a.id - b.id);
    const escolhido = candidatos[0];
    if (!escolhido) continue;
    usados.add(escolhido.id);
    pares.set(linha.id, escolhido.id);
  }
  return pares;
}
