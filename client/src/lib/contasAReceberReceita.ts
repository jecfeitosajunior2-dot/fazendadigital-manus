/**
 * Cadastro manual de receita (Contas a Receber).
 * Reusa a validação da despesa e titulosCreateManual com tipo receber.
 * Não recebe e não mexe no caixa.
 */

import { toCentavos } from "@shared/financeiroMoeda";
import { caminhoAnexoReceita, formaReceitaValida, nomeAnexoReceita, tipoAnexoReceitaValido } from "@shared/receitaComplemento";
import { MSG_FIN_FAZENDA_OBRIGATORIA } from "@shared/financeiroNucleo";
import { MAX_PARCELAS_CONDICAO, parseValorParcela, vencimentoISOValido } from "./contasAPagarCondicao";
import {
  MSG_DESPESA_DATA,
  MSG_DESPESA_DESCRICAO,
  MSG_DESPESA_FORNECEDOR,
  aplicarModalidadeDespesa,
  aplicarQuantidadeDespesa,
  fornecedoresAtivosDespesa,
  mensagemErroDespesaManual,
  rascunhoDespesaVazio,
  redistribuirParcelasDespesa,
  validarDespesaManual,
  type ErrosDespesaManual,
  type FazendaDespesaV2,
  type FornecedorDespesaV2,
  type ModalidadeDespesaManual,
  type PayloadDespesaManual,
  type RascunhoDespesaManual,
} from "./contasAPagarDespesa";
import { FINANCEIRO_CONTAS_A_RECEBER_PATH } from "./contasAReceberListagem";
import { FINANCEIRO_PESSOAS_CADASTRO_PATH } from "./pessoasListagem";

export const MSG_RECEITA_DESCRICAO = "Informe a descrição da receita.";
export const MSG_RECEITA_DATA = "Informe a data de emissão.";
export const MSG_RECEITA_PAGADOR = "Selecione o cliente.";
export const MSG_RECEITA_CADASTRADA = "Receita cadastrada. O recebimento é feito no detalhe.";
export const MSG_RECEITA_ERRO = "Não foi possível cadastrar a receita.";
export const MSG_RECEITA_OCUPADA = "Aguarde o cadastro em andamento.";
export const MSG_RECEITA_SEM_CAIXA = "A receita entra em aberto. Nada entra no caixa agora.";
export const MSG_RECEITA_RATEIO = "A soma do rateio tem de ser igual ao valor total.";
export const MSG_RECEITA_PARTE = "Informe a categoria ou o centro de custo de cada parte.";
export const MSG_RECEITA_CATEGORIA = "Informe a categoria de cada parte.";
export const MSG_RECEITA_CENTRO = "Informe o centro de custo de cada parte.";
export const MSG_RECEITA_CENTROS = "A soma dos centros tem de ser igual ao valor da categoria.";
export const MSG_RECEITA_RATEIO_NAO_ENTROU = "A receita foi salva, mas o rateio não entrou.";
export { MSG_RECEITA_COMPLEMENTO_NAO_ENTROU, FORMAS_RECEITA, nomeFormaReceita, MAX_ANEXOS_RECEITA, TIPOS_ANEXO_RECEITA, nomeTipoAnexoReceita } from "@shared/receitaComplemento";

/** Enquanto digita: o ponto vira vírgula, uma vírgula só e no máximo dois centavos. */
export function textoDigitandoValor(bruto: string): string {
  const semMoeda = bruto.replace(/R\$\s?/gi, "").replace(/\s/g, "");
  if (!semMoeda) return "";
  let base = semMoeda;
  if (base.includes(",") && base.includes(".")) base = base.replace(/\./g, "");
  else if (base.includes(".")) {
    const indice = base.indexOf(".");
    base = `${base.slice(0, indice)},${base.slice(indice + 1).replace(/\./g, "")}`;
  }
  let saida = "";
  let viuVirgula = false;
  let casas = 0;
  for (const char of base) {
    if (char >= "0" && char <= "9") {
      if (viuVirgula) {
        if (casas >= 2) continue;
        casas += 1;
      }
      saida += char;
      continue;
    }
    if (char === "," && !viuVirgula) {
      viuVirgula = true;
      saida += ",";
    }
  }
  return saida;
}

/** Ao sair do campo: milhar com ponto e sempre dois centavos. Vazio continua vazio. */
export function textoFormatadoValor(bruto: string): string {
  const digitado = textoDigitandoValor(bruto);
  if (!digitado || digitado === ",") return "";
  const [inteiroBruto = "", frac = ""] = digitado.split(",");
  const reais = inteiroBruto.replace(/^0+(?=\d)/, "") || "0";
  const centavos = `${frac}00`.slice(0, 2);
  const comMilhar = reais.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${comMilhar},${centavos}`;
}

export type PagadorReceitaV2 = FornecedorDespesaV2;
export type FazendaReceitaV2 = FazendaDespesaV2;
export type CentroRateioReceita = {
  centroCustoId: string;
  valor: string;
  porcentagem: string;
};

export type ParteRateioReceita = {
  categoriaId: string;
  centroCustoId: string;
  valor: string;
  porcentagem: string;
  ratearCentros: boolean;
  centros: CentroRateioReceita[];
};

export type AnexoReceitaRascunho = { nome: string; storagePath: string; tipo: string };

export type RascunhoReceitaManual = RascunhoDespesaManual & {
  categoriaId: string;
  centroCustoId: string;
  rateio: boolean;
  partes: ParteRateioReceita[];
  formaPagamento: string;
  contaRecebimentoId: string;
  anexos: AnexoReceitaRascunho[];
  aVista: boolean;
};

export type CategoriaReceitaOpcao = {
  id: number;
  nome: string;
  tipo: string;
  categoriaPaiId: number | null;
  ativa: boolean;
};

export type CentroReceitaOpcao = {
  id: number;
  nome: string;
  fazendaId: number | null;
  ativo: boolean;
};

export type ItemApropriacaoReceita = {
  valor: number;
  fazendaId: number;
  categoriaId: number | null;
  centroCustoId: number | null;
};
export type ErrosReceitaManual = ErrosDespesaManual;
export type ModalidadeReceitaManual = ModalidadeDespesaManual;
export type PayloadReceitaManual = Omit<PayloadDespesaManual, "tipo"> & { tipo: "receber" };

export function rascunhoReceitaVazio(dataCompetencia: string): RascunhoReceitaManual {
  return {
    ...rascunhoDespesaVazio(dataCompetencia),
    categoriaId: "",
    centroCustoId: "",
    rateio: false,
    partes: [],
    formaPagamento: "",
    contaRecebimentoId: "",
    anexos: [],
    aVista: true,
  };
}
export { novaChaveIdempotenciaTituloManual, PREFIXO_CHAVE_TITULO_MANUAL } from "./contasAPagarDespesa";
export function aplicarModalidadeReceita(
  rascunho: RascunhoReceitaManual,
  modalidade: ModalidadeReceitaManual,
): RascunhoReceitaManual {
  return aplicarModalidadeDespesa(rascunho, modalidade) as RascunhoReceitaManual;
}
export function aplicarQuantidadeReceita(rascunho: RascunhoReceitaManual, quantidade: number): RascunhoReceitaManual {
  return aplicarQuantidadeDespesa(rascunho, quantidade) as RascunhoReceitaManual;
}

export const PARCELAS_RECEITA = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export const PARCELA_RECEITA_LIVRE = 13;
export const MAX_PARCELAS_RECEITA = MAX_PARCELAS_CONDICAO;
export const OPCAO_PARCELAMENTO_MAIS = "mais";

export function opcaoParcelamentoReceita(rascunho: Pick<RascunhoReceitaManual, "modalidade" | "quantidade" | "aVista">): string {
  if (rascunho.modalidade === "parcelado" && (PARCELAS_RECEITA as readonly number[]).includes(rascunho.quantidade)) {
    return String(rascunho.quantidade);
  }
  if (rascunho.modalidade === "parcelado" && rascunho.quantidade >= PARCELA_RECEITA_LIVRE) return OPCAO_PARCELAMENTO_MAIS;
  return rascunho.aVista === false ? "1" : "avista";
}

export function vencimentoNoDiaReceita(rascunho: RascunhoReceitaManual): RascunhoReceitaManual {
  if (!rascunho.aVista) return rascunho;
  return {
    ...rascunho,
    linhas: rascunho.linhas.map(linha => (
      linha.numero === 1 ? { ...linha, vencimento: rascunho.dataCompetencia } : linha
    )),
  };
}

function manterPrimeiroVencimentoReceita(
  aplicado: RascunhoReceitaManual,
  anterior: RascunhoReceitaManual,
): RascunhoReceitaManual {
  if (aplicado.linhas.length > 0 || aplicado.modalidade === "a_definir") return aplicado;
  return {
    ...aplicado,
    linhas: [{
      numero: 1,
      valor: "",
      vencimento: anterior.linhas[0]?.vencimento || anterior.dataCompetencia,
    }],
  };
}

function somarMesesVencimento(iso: string, meses: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match || meses === 0) return iso;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const destino = new Date(ano, mes - 1 + meses, 1);
  const ultimo = new Date(destino.getFullYear(), destino.getMonth() + 1, 0).getDate();
  const diaFinal = Math.min(dia, ultimo);
  const mesFinal = String(destino.getMonth() + 1).padStart(2, "0");
  const diaTexto = String(diaFinal).padStart(2, "0");
  return `${destino.getFullYear()}-${mesFinal}-${diaTexto}`;
}

export function preencherVencimentosMensaisReceita(
  rascunho: RascunhoReceitaManual,
  anterior?: RascunhoReceitaManual,
): RascunhoReceitaManual {
  if (rascunho.modalidade !== "parcelado" || rascunho.linhas.length < 2) return rascunho;
  const primeiro = rascunho.linhas[0]?.vencimento?.trim() ?? "";
  if (!vencimentoISOValido(primeiro)) return rascunho;
  const primeiroAnterior = anterior?.linhas[0]?.vencimento?.trim() ?? "";
  const baseAnterior = vencimentoISOValido(primeiroAnterior) ? primeiroAnterior : "";
  return {
    ...rascunho,
    linhas: rascunho.linhas.map((linha, indice) => {
      if (indice === 0) return linha;
      const previsto = somarMesesVencimento(primeiro, indice);
      const atual = linha.vencimento?.trim() || anterior?.linhas[indice]?.vencimento?.trim() || "";
      const seguiaOMes = Boolean(baseAnterior) && atual === somarMesesVencimento(baseAnterior, indice);
      if (!atual || seguiaOMes) return { ...linha, vencimento: previsto };
      return { ...linha, vencimento: atual };
    }),
  };
}

export function definirPrimeiroVencimentoReceita(
  rascunho: RascunhoReceitaManual,
  vencimento: string,
): RascunhoReceitaManual {
  if (!vencimentoISOValido(vencimento)) return rascunho;
  return preencherVencimentosMensaisReceita({
    ...rascunho,
    linhas: rascunho.linhas.map(item => item.numero === 1 ? { ...item, vencimento } : item),
  }, rascunho);
}

function concluirParceladoReceita(
  aplicado: RascunhoReceitaManual,
  anterior: RascunhoReceitaManual,
): RascunhoReceitaManual {
  const comPrimeiro = manterPrimeiroVencimentoReceita(aplicado, anterior);
  const primeiro = comPrimeiro.linhas[0]?.vencimento
    ? comPrimeiro
    : {
      ...comPrimeiro,
      linhas: comPrimeiro.linhas.map((linha, indice) => (
        indice === 0 ? { ...linha, vencimento: anterior.dataCompetencia } : linha
      )),
    };
  return preencherVencimentosMensaisReceita(primeiro, anterior);
}

export function aplicarParcelamentoReceita(rascunho: RascunhoReceitaManual, opcao: string): RascunhoReceitaManual {
  if (opcao === "avista" || opcao === "unico" || opcao === "a_definir") {
    return vencimentoNoDiaReceita({ ...aplicarModalidadeReceita(rascunho, "unico"), aVista: true });
  }
  if (opcao === "1") {
    const unico = { ...aplicarModalidadeReceita(rascunho, "unico"), aVista: false };
    if (unico.linhas[0] && !unico.linhas[0].vencimento) {
      return {
        ...unico,
        linhas: unico.linhas.map((linha, indice) => (
          indice === 0 ? { ...linha, vencimento: rascunho.dataCompetencia } : linha
        )),
      };
    }
    return unico;
  }
  if (opcao === OPCAO_PARCELAMENTO_MAIS) return aplicarQuantidadeAcimaReceita(rascunho, PARCELA_RECEITA_LIVRE);
  const quantidade = Number(opcao);
  if (!(PARCELAS_RECEITA as readonly number[]).includes(quantidade)) return rascunho;
  const base = rascunho.modalidade === "parcelado" ? rascunho : aplicarModalidadeReceita(rascunho, "parcelado");
  return concluirParceladoReceita(
    { ...aplicarQuantidadeReceita(base, quantidade), aVista: false },
    rascunho,
  );
}

export function aplicarQuantidadeAcimaReceita(rascunho: RascunhoReceitaManual, quantidade: number): RascunhoReceitaManual {
  const qtd = Math.min(MAX_PARCELAS_RECEITA, Math.max(PARCELA_RECEITA_LIVRE, Math.trunc(quantidade) || PARCELA_RECEITA_LIVRE));
  const base = rascunho.modalidade === "parcelado" ? rascunho : aplicarModalidadeReceita(rascunho, "parcelado");
  return concluirParceladoReceita(
    { ...aplicarQuantidadeReceita(base, qtd), aVista: false },
    rascunho,
  );
}

export function redistribuirParcelasReceita(rascunho: RascunhoReceitaManual): RascunhoReceitaManual {
  const aplicado = manterPrimeiroVencimentoReceita(
    redistribuirParcelasDespesa(rascunho) as RascunhoReceitaManual,
    rascunho,
  );
  return preencherVencimentosMensaisReceita(aplicado, rascunho);
}
export const pagadoresAtivosReceita = fornecedoresAtivosDespesa;

export const FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH = `${FINANCEIRO_CONTAS_A_RECEBER_PATH}/nova`;
export const FINANCEIRO_CONTAS_A_RECEBER_RATEIO_PATH = `${FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH}/rateio`;

function queryListaReceber(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const origem = new URLSearchParams(bruto);
  const params = new URLSearchParams();
  for (const chave of ["venc", "de", "ate", "q"] as const) {
    const valor = origem.get(chave)?.trim() ?? "";
    if (valor) params.set(chave, valor);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function caminhoNovaReceita(search = ""): string {
  return `${FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH}${queryListaReceber(search)}`;
}

export function caminhoRateioCentros(indice: number, search = ""): string {
  const params = new URLSearchParams(queryListaReceber(search).replace(/^\?/, ""));
  params.set("parte", String(indice));
  return `${FINANCEIRO_CONTAS_A_RECEBER_RATEIO_PATH}?${params.toString()}`;
}

export function parteDoRateio(search: string): number {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const texto = new URLSearchParams(bruto).get("parte")?.trim() ?? "";
  if (!texto) return -1;
  const numero = Number(texto);
  return Number.isInteger(numero) && numero >= 0 ? numero : -1;
}


export function caminhoListaApartirDaReceita(search = ""): string {
  return `${FINANCEIRO_CONTAS_A_RECEBER_PATH}${queryListaReceber(search)}`;
}

export function caminhoNovaPessoaReceita(retorno = FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH): string {
  return `${FINANCEIRO_PESSOAS_CADASTRO_PATH}?retorno=${encodeURIComponent(retorno)}`;
}

export function caminhoNovaFazendaReceita(retorno = FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH): string {
  return `/fazendas/cadastro?retorno=${encodeURIComponent(retorno)}`;
}

const CHAVE_RASCUNHO_RECEITA = "fd.receita.rascunho";

function ehRascunhoReceita(valor: unknown): valor is RascunhoDespesaManual {
  if (!valor || typeof valor !== "object") return false;
  const rascunho = valor as RascunhoDespesaManual;
  return typeof rascunho.pessoaId === "string"
    && typeof rascunho.fazendaOrigemId === "string"
    && typeof rascunho.descricao === "string"
    && typeof rascunho.valorOriginal === "string"
    && typeof rascunho.dataCompetencia === "string"
    && typeof rascunho.observacoes === "string"
    && (rascunho.modalidade === "unico" || rascunho.modalidade === "parcelado" || rascunho.modalidade === "a_definir")
    && typeof rascunho.quantidade === "number"
    && Array.isArray(rascunho.linhas);
}

export function rascunhoReceitaGuardado(bruto: string | null): RascunhoReceitaManual | null {
  if (!bruto) return null;
  try {
    const valor = JSON.parse(bruto) as unknown;
    return ehRascunhoReceita(valor) ? completarCamposRateio(valor) : null;
  } catch {
    return null;
  }
}

export function guardarRascunhoReceita(rascunho: RascunhoReceitaManual): void {
  sessionStorage.setItem(CHAVE_RASCUNHO_RECEITA, JSON.stringify(rascunho));
}

export function lerRascunhoReceita(): RascunhoReceitaManual | null {
  if (typeof sessionStorage === "undefined") return null;
  return rascunhoReceitaGuardado(sessionStorage.getItem(CHAVE_RASCUNHO_RECEITA));
}

export function limparRascunhoReceita(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(CHAVE_RASCUNHO_RECEITA);
}

/** O cadastro novo (fazenda ou parceiro) substitui o campo que foi criar. O resto do rascunho fica. */
export function completarReceitaComRetorno(
  rascunho: RascunhoReceitaManual,
  retorno: { pessoaId?: string; fazendaId?: string },
): RascunhoReceitaManual {
  return {
    ...rascunho,
    ...(retorno.pessoaId ? { pessoaId: retorno.pessoaId } : {}),
    ...(retorno.fazendaId ? { fazendaOrigemId: retorno.fazendaId } : {}),
  };
}

export function retornoReceitaAplicavel(input: {
  pessoaId: string;
  fazendaId: string;
  pessoas: readonly { id: number }[];
  fazendas: readonly { id: number }[];
  pessoasProntas: boolean;
  fazendasProntas: boolean;
}): { esperar: true } | { esperar: false; pessoaId?: string; fazendaId?: string } {
  if ((input.pessoaId && !input.pessoasProntas) || (input.fazendaId && !input.fazendasProntas)) {
    return { esperar: true };
  }
  return {
    esperar: false,
    pessoaId: input.pessoaId && input.pessoas.some(pessoa => String(pessoa.id) === input.pessoaId) ? input.pessoaId : undefined,
    fazendaId: input.fazendaId && input.fazendas.some(fazenda => String(fazenda.id) === input.fazendaId) ? input.fazendaId : undefined,
  };
}

export function validarReceitaManual(input: {
  rascunho: RascunhoReceitaManual;
  pagadores: readonly PagadorReceitaV2[];
  fazendas: readonly FazendaReceitaV2[];
}): { ok: true; payload: PayloadReceitaManual } | { ok: false; erros: ErrosReceitaManual } {
  const resultado = validarDespesaManual({
    rascunho: input.rascunho,
    fornecedores: input.pagadores,
    fazendas: input.fazendas,
  });
  if (!resultado.ok) {
    const erros = { ...resultado.erros };
    if (erros.pessoaId === MSG_DESPESA_FORNECEDOR) erros.pessoaId = MSG_RECEITA_PAGADOR;
    if (erros.descricao === MSG_DESPESA_DESCRICAO) erros.descricao = MSG_RECEITA_DESCRICAO;
    if (erros.dataCompetencia === MSG_DESPESA_DATA) erros.dataCompetencia = MSG_RECEITA_DATA;
    if (!input.rascunho.fazendaOrigemId.trim()) erros.fazendaOrigemId = MSG_FIN_FAZENDA_OBRIGATORIA;
    const rateio = erroRateioReceita(input.rascunho);
    if (rateio) erros.geral = erros.geral ?? rateio;
    return { ok: false, erros };
  }
  if (resultado.payload.fazendaOrigemId == null) {
    return { ok: false, erros: { fazendaOrigemId: MSG_FIN_FAZENDA_OBRIGATORIA, linhas: {} } };
  }
  const rateio = erroRateioReceita(input.rascunho);
  if (rateio) return { ok: false, erros: { geral: rateio, linhas: {} } };
  return { ok: true, payload: { ...resultado.payload, tipo: "receber" } };
}

function completarCamposRateio(base: RascunhoDespesaManual): RascunhoReceitaManual {
  const extra = base as Partial<RascunhoReceitaManual>;
  const partes = Array.isArray(extra.partes)
    ? extra.partes.map(parte => ({
        categoriaId: String(parte?.categoriaId ?? ""),
        centroCustoId: String(parte?.centroCustoId ?? ""),
        valor: String(parte?.valor ?? ""),
        porcentagem: String(parte?.porcentagem ?? ""),
        ratearCentros: parte?.ratearCentros === true,
        centros: Array.isArray(parte?.centros)
          ? parte.centros.map(centro => ({
              centroCustoId: String(centro?.centroCustoId ?? ""),
              valor: String(centro?.valor ?? ""),
              porcentagem: String(centro?.porcentagem ?? ""),
            }))
          : [],
      }))
    : [];
  const anexos = Array.isArray(extra.anexos)
    ? extra.anexos
      .filter(anexo => caminhoAnexoReceita(String(anexo?.storagePath ?? "")))
      .slice(0, 5)
      .map(anexo => ({
        nome: nomeAnexoReceita(String(anexo?.nome ?? "")),
        storagePath: String(anexo.storagePath),
        tipo: tipoAnexoReceitaValido(anexo?.tipo) ?? "outros",
      }))
    : [];
  return {
    ...base,
    categoriaId: String(extra.categoriaId ?? ""),
    centroCustoId: String(extra.centroCustoId ?? ""),
    rateio: extra.rateio === true,
    partes,
    formaPagamento: formaReceitaValida(extra.formaPagamento) ?? "",
    contaRecebimentoId: /^\d+$/.test(String(extra.contaRecebimentoId ?? "")) ? String(extra.contaRecebimentoId) : "",
    anexos,
    aVista: extra.aVista === true || (extra.aVista !== false && base.modalidade !== "parcelado" && (base.linhas[0]?.vencimento ?? "") === base.dataCompetencia),
  };
}

export function nomeCategoriaReceita(categoria: CategoriaReceitaOpcao, todas: CategoriaReceitaOpcao[]): string {
  const pai = categoria.categoriaPaiId == null ? null : todas.find(item => item.id === categoria.categoriaPaiId);
  return pai ? `${pai.nome} · ${categoria.nome}` : categoria.nome;
}

/** Folhas de entrada ativas. Pai com filhos fica de fora; pai sem filho pode entrar. */
export function categoriasParaReceita(lista: CategoriaReceitaOpcao[]): CategoriaReceitaOpcao[] {
  const entrada = lista.filter(item => item.ativa && item.tipo === "entrada");
  const comFilho = new Set(entrada.map(item => item.categoriaPaiId).filter((id): id is number => id != null));
  return entrada
    .filter(item => !comFilho.has(item.id))
    .sort((a, b) => nomeCategoriaReceita(a, entrada).localeCompare(nomeCategoriaReceita(b, entrada), "pt-BR"));
}

/** Centros ativos da fazenda e os que valem para qualquer fazenda. */
export function centrosParaReceita(lista: CentroReceitaOpcao[], fazendaId: string): CentroReceitaOpcao[] {
  const fazenda = Number(fazendaId);
  return lista
    .filter(item => item.ativo && (item.fazendaId == null || item.fazendaId === fazenda))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function parteRateioVazia(
  categoriaId = "",
  centroCustoId = "",
  valor = "",
  porcentagem = "",
): ParteRateioReceita {
  return { categoriaId, centroCustoId, valor, porcentagem, ratearCentros: false, centros: [] };
}

function textoDeCentavos(centavos: number): string {
  const negativo = centavos < 0;
  const absoluto = Math.abs(centavos);
  const reais = Math.floor(absoluto / 100);
  const resto = absoluto % 100;
  return `${negativo ? "-" : ""}${reais},${String(resto).padStart(2, "0")}`;
}

function textoDePorcentagem(valorCentavos: number, totalCentavos: number): string {
  const centesimos = Math.round((valorCentavos * 10000) / totalCentavos);
  const negativo = centesimos < 0;
  const absoluto = Math.abs(centesimos);
  const inteiro = Math.trunc(absoluto / 100);
  const frac = absoluto % 100;
  const texto = frac === 0 ? String(inteiro) : `${inteiro},${String(frac).padStart(2, "0")}`;
  return negativo ? `-${texto}` : texto;
}

function centesimosDaPorcentagem(raw: string): number | null {
  const normal = raw.trim().replace("%", "").replace(/\s/g, "").replace(",", ".");
  if (!normal || !/^\d+(\.\d+)?$/.test(normal)) return null;
  const numero = Number(normal);
  if (!Number.isFinite(numero) || numero <= 0 || numero > 100) return null;
  return Math.round(numero * 100);
}

function centavosDaPorcentagem(raw: string, totalCentavos: number): number | null {
  const centesimos = centesimosDaPorcentagem(raw);
  if (centesimos == null) return null;
  return Math.round((totalCentavos * centesimos) / 10000);
}

function idOpcional(valor: string): number | null {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : null;
}

function centavosDaLinha(raw: string): number | null {
  const parsed = parseValorParcela(raw);
  if (!parsed.ok) return null;
  const centavos = toCentavos(parsed.valor);
  return Number.isFinite(centavos) && centavos > 0 ? centavos : null;
}

export function porcentagemDaParcela(valor: string, totalRaw: string): string {
  const total = centavosDaLinha(totalRaw);
  const centavos = centavosDaLinha(valor);
  if (total == null || centavos == null) return "";
  return textoDePorcentagem(centavos, total);
}

export function valorDaPorcentagemParcela(porcentagem: string, totalRaw: string): string | null {
  const total = centavosDaLinha(totalRaw);
  if (total == null) return null;
  const centavos = centavosDaPorcentagem(porcentagem, total);
  if (centavos == null || centavos <= 0) return null;
  return textoDeCentavos(centavos);
}

function centavosInformados(raw: string): number | null {
  const positivos = centavosDaLinha(raw);
  if (positivos != null) return positivos;
  const texto = raw.trim().replace(/\s/g, "");
  if (/^0+(?:,0{1,2})?$/.test(texto)) return 0;
  return null;
}

export function definirValorNaSequenciaReceita(
  rascunho: RascunhoReceitaManual,
  numero: number,
  valor: string,
): RascunhoReceitaManual {
  const linhas = rascunho.linhas.map(item => item.numero === numero ? { ...item, valor } : item);
  const base = { ...rascunho, linhas };
  if (rascunho.modalidade !== "parcelado" || linhas.length < 2) return base;
  const indice = linhas.findIndex(item => item.numero === numero);
  if (indice < 0 || indice === linhas.length - 1) return base;
  const total = centavosDaLinha(rascunho.valorOriginal);
  const editada = centavosInformados(valor);
  if (total == null || editada == null) return base;
  let usado = editada;
  for (const item of linhas.slice(0, indice)) {
    const centavos = centavosInformados(item.valor);
    if (centavos == null) return base;
    usado += centavos;
  }
  const seguintes = linhas.length - indice - 1;
  const restante = Math.max(0, total - usado);
  const cota = Math.floor(restante / seguintes);
  const sobra = restante - cota * seguintes;
  return {
    ...base,
    linhas: linhas.map((item, posicao) => {
      if (posicao <= indice) return item;
      const centavos = cota + (posicao === linhas.length - 1 ? sobra : 0);
      return { ...item, valor: textoDeCentavos(centavos) };
    }),
  };
}

function centroCabeNaFazenda(centro: CentroReceitaOpcao, fazendaId: string): boolean {
  return centro.ativo && (centro.fazendaId == null || String(centro.fazendaId) === fazendaId);
}

export function ajustarFazendaDaReceita(
  rascunho: RascunhoReceitaManual,
  fazendaOrigemId: string,
  centros: readonly CentroReceitaOpcao[],
): RascunhoReceitaManual {
  const cabe = (centroId: string) => {
    if (!centroId) return "";
    const centro = centros.find(item => String(item.id) === centroId);
    if (!centro) return centroId;
    return centroCabeNaFazenda(centro, fazendaOrigemId) ? centroId : "";
  };
  return {
    ...rascunho,
    fazendaOrigemId,
    centroCustoId: cabe(rascunho.centroCustoId),
    partes: rascunho.partes.map(parte => ({
      ...parte,
      centroCustoId: cabe(parte.centroCustoId),
      centros: (parte.centros ?? []).map(centro => ({ ...centro, centroCustoId: cabe(centro.centroCustoId) })),
    })),
  };
}

export function definirValorDaParte(parte: ParteRateioReceita, valor: string, totalRaw: string): ParteRateioReceita {
  const total = centavosDaLinha(totalRaw);
  const centavos = centavosDaLinha(valor);
  return {
    ...parte,
    valor,
    porcentagem: total != null && centavos != null ? textoDePorcentagem(centavos, total) : "",
  };
}

export function definirPorcentagemDaParte(
  parte: ParteRateioReceita,
  porcentagem: string,
  totalRaw: string,
): ParteRateioReceita {
  const total = centavosDaLinha(totalRaw);
  const centavos = total == null ? null : centavosDaPorcentagem(porcentagem, total);
  return {
    ...parte,
    porcentagem,
    valor: centavos == null ? parte.valor : textoDeCentavos(centavos),
  };
}

export function definirValorDoCentro(
  centro: CentroRateioReceita,
  valor: string,
  totalRaw: string,
): CentroRateioReceita {
  const total = centavosDaLinha(totalRaw);
  const centavos = centavosDaLinha(valor);
  return {
    ...centro,
    valor,
    porcentagem: total != null && centavos != null ? textoDePorcentagem(centavos, total) : "",
  };
}

export function definirPorcentagemDoCentro(
  centro: CentroRateioReceita,
  porcentagem: string,
  totalRaw: string,
): CentroRateioReceita {
  const total = centavosDaLinha(totalRaw);
  const centavos = total == null ? null : centavosDaPorcentagem(porcentagem, total);
  return {
    ...centro,
    porcentagem,
    valor: centavos == null ? centro.valor : textoDeCentavos(centavos),
  };
}

export function centrosIniciaisDaParte(parte: ParteRateioReceita): CentroRateioReceita[] {
  if (parte.ratearCentros && parte.centros.length > 0) {
    return parte.centros.map(centro => definirValorDoCentro(centro, centro.valor, parte.valor));
  }
  return [definirValorDoCentro(
    { centroCustoId: parte.centroCustoId, valor: parte.valor, porcentagem: "" },
    parte.valor,
    parte.valor,
  )];
}

export function resumoCentrosDaCategoria(centros: readonly CentroRateioReceita[], totalRaw: string): {
  restante: string;
  restantePorcentagem: string;
  totalRateado: string;
} {
  const total = centavosDaLinha(totalRaw);
  const soma = centros.reduce((acumulado, centro) => acumulado + (centavosDaLinha(centro.valor) ?? 0), 0);
  if (total == null) {
    return { restante: "", restantePorcentagem: "", totalRateado: textoDeCentavos(soma) };
  }
  const restante = total - soma;
  return {
    restante: textoDeCentavos(restante),
    restantePorcentagem: textoDePorcentagem(restante, total),
    totalRateado: textoDeCentavos(soma),
  };
}

export function erroCentrosDaCategoria(centros: readonly CentroRateioReceita[], totalRaw: string): string | null {
  const total = centavosDaLinha(totalRaw);
  if (total == null || centros.length === 0) return MSG_RECEITA_CENTROS;
  let soma = 0;
  for (const centro of centros) {
    const valor = centavosDaLinha(centro.valor);
    if (valor == null) return MSG_RECEITA_CENTROS;
    if (!idOpcional(centro.centroCustoId)) return MSG_RECEITA_CENTRO;
    soma += valor;
  }
  return soma === total ? null : MSG_RECEITA_CENTROS;
}

export function concluirCentrosDaParte(parte: ParteRateioReceita, centros: CentroRateioReceita[]): ParteRateioReceita {
  if (centros.length <= 1) {
    return {
      ...parte,
      ratearCentros: false,
      centroCustoId: centros[0]?.centroCustoId ?? "",
      centros: [],
    };
  }
  return {
    ...parte,
    ratearCentros: true,
    centroCustoId: centros[0]?.centroCustoId ?? "",
    centros,
  };
}

export function alternarCentrosDaParte(parte: ParteRateioReceita, ligado: boolean): ParteRateioReceita {
  if (!ligado) {
    const primeiro = parte.centros[0];
    return {
      ...parte,
      ratearCentros: false,
      centroCustoId: primeiro?.centroCustoId || parte.centroCustoId,
    };
  }
  if (parte.centros.length > 0) return { ...parte, ratearCentros: true };
  return {
    ...parte,
    ratearCentros: true,
    centros: [{ centroCustoId: parte.centroCustoId, valor: parte.valor, porcentagem: parte.valor ? "100" : "" }],
  };
}

export function alternarRateioReceita(rascunho: RascunhoReceitaManual, ligado: boolean): RascunhoReceitaManual {
  if (!ligado) return { ...rascunho, rateio: false };
  if (rascunho.partes.length > 0) return { ...rascunho, rateio: true };
  return {
    ...rascunho,
    rateio: true,
    partes: [parteRateioVazia(rascunho.categoriaId, rascunho.centroCustoId, rascunho.valorOriginal, rascunho.valorOriginal ? "100" : "")],
  };
}

export function erroRateioReceita(rascunho: RascunhoReceitaManual): string | null {
  if (!rascunho.rateio) return null;
  const total = centavosDaLinha(rascunho.valorOriginal);
  if (total == null) return null;
  if (rascunho.partes.length === 0) return MSG_RECEITA_RATEIO;
  let soma = 0;
  for (const parte of rascunho.partes) {
    const valor = centavosDaLinha(parte.valor);
    if (valor == null) return MSG_RECEITA_RATEIO;
    if (!idOpcional(parte.categoriaId)) return MSG_RECEITA_CATEGORIA;
    if (parte.ratearCentros) {
      if (parte.centros.length === 0) return MSG_RECEITA_CENTROS;
      let somaCentros = 0;
      for (const centro of parte.centros) {
        const valorCentro = centavosDaLinha(centro.valor);
        if (valorCentro == null) return MSG_RECEITA_CENTROS;
        if (!idOpcional(centro.centroCustoId)) return MSG_RECEITA_CENTRO;
        somaCentros += valorCentro;
      }
      if (somaCentros !== valor) return MSG_RECEITA_CENTROS;
    }
    soma += valor;
  }
  return soma === total ? null : MSG_RECEITA_RATEIO;
}

export function apropriacaoDaReceita(rascunho: RascunhoReceitaManual): ItemApropriacaoReceita[] {
  const fazendaId = Number(rascunho.fazendaOrigemId);
  if (!Number.isInteger(fazendaId) || fazendaId <= 0) return [];
  if (rascunho.rateio) {
    return rascunho.partes.flatMap(parte => {
      const categoriaId = idOpcional(parte.categoriaId);
      if (parte.ratearCentros) {
        return parte.centros.flatMap(centro => {
          const parsed = parseValorParcela(centro.valor);
          if (!parsed.ok) return [];
          return [{
            valor: parsed.valor,
            fazendaId,
            categoriaId,
            centroCustoId: idOpcional(centro.centroCustoId),
          }];
        });
      }
      const parsed = parseValorParcela(parte.valor);
      if (!parsed.ok) return [];
      return [{
        valor: parsed.valor,
        fazendaId,
        categoriaId,
        centroCustoId: idOpcional(parte.centroCustoId),
      }];
    });
  }
  const categoriaId = idOpcional(rascunho.categoriaId);
  const centroCustoId = idOpcional(rascunho.centroCustoId);
  if (!categoriaId && !centroCustoId) return [];
  const parsed = parseValorParcela(rascunho.valorOriginal);
  if (!parsed.ok) return [];
  return [{ valor: parsed.valor, fazendaId, categoriaId, centroCustoId }];
}

export function mensagemErroReceitaManual(codigo?: string, detalhe?: string): string {
  const texto = mensagemErroDespesaManual(codigo, detalhe);
  if (texto.includes("despesa")) return texto.replace("despesa", "receita");
  return texto === "Não foi possível cadastrar a despesa." ? MSG_RECEITA_ERRO : texto;
}
