/** Rotas de Compra e Venda. Compradores não entram no menu lateral. */
export const COMPRA_VENDA_VISAO_GERAL_PATH = "/compra-venda/visao-geral";
export const COMPRA_VENDA_COMPRAS_PATH = "/compra-venda/compras";
export const COMPRA_VENDA_COMPRA_NOVA_PATH = "/compra-venda/compras/nova";
export const COMPRA_VENDA_VENDA_NOVA_PATH = "/compra-venda/vendas/nova";
export const COMPRA_VENDA_VENDAS_PATH = "/compra-venda/vendas";

export function compraVendaVendaDetalhePath(id: number): string {
  return `/compra-venda/vendas/${id}`;
}

export function compraVendaCompraDetalhePath(id: number): string {
  return `/compra-venda/compras/${id}`;
}

export function compraVendaCompraEditarPath(id: number): string {
  return `/compra-venda/compras/${id}/editar`;
}

export function compraVendaCompraRecebimentoPath(id: number): string {
  return `/compra-venda/compras/${id}/recebimento`;
}

export function compraVendaCompraDocumentosPath(id: number): string {
  return `/compra-venda/compras/${id}/documentos`;
}

export function buildCompraVendaVisaoGeralRetorno(fazendaId?: string): string {
  const qs = new URLSearchParams();
  if (fazendaId) qs.set("fazendaId", fazendaId);
  const q = qs.toString();
  return `${COMPRA_VENDA_VISAO_GERAL_PATH}${q ? `?${q}` : ""}`;
}

export function comRetornoCompraVendaVisaoGeral(path: string, fazendaId?: string): string {
  const retorno = buildCompraVendaVisaoGeralRetorno(fazendaId);
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}retorno=${encodeURIComponent(retorno)}`;
}

export function isValidCompraVendaVisaoGeralRetorno(retorno: string): boolean {
  try {
    const url = new URL(retorno, "http://local");
    return url.pathname === COMPRA_VENDA_VISAO_GERAL_PATH;
  } catch {
    return false;
  }
}

export function parseRetornoCompraVendaVisaoGeral(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return isValidCompraVendaVisaoGeralRetorno(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export type PessoaCompradorOpcao = {
  id: number;
  nome: string;
};

/** Resolve o nome persistido em `vendas.comprador` a partir da pessoa selecionada. */
export function nomeCompradorPorId(
  pessoas: ReadonlyArray<PessoaCompradorOpcao>,
  compradorId: string,
): string {
  if (!compradorId.trim()) return "";
  const id = Number(compradorId);
  if (!Number.isFinite(id) || id <= 0) return "";
  return pessoas.find(p => p.id === id)?.nome.trim() ?? "";
}

export function opcoesComprador(
  pessoas: ReadonlyArray<PessoaCompradorOpcao>,
): Array<{ value: string; label: string }> {
  return pessoas.map(p => ({ value: String(p.id), label: p.nome }));
}
