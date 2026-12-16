export const FORMAS_RECEITA = [
  { id: "pix", nome: "Pix" },
  { id: "boleto", nome: "Boleto" },
  { id: "transferencia", nome: "Transferência" },
  { id: "dinheiro", nome: "Dinheiro" },
  { id: "cheque", nome: "Cheque" },
  { id: "cartao", nome: "Cartão" },
] as const;

export type FormaReceitaId = (typeof FORMAS_RECEITA)[number]["id"];

export const TIPOS_ANEXO_RECEITA = [
  { id: "contrato", nome: "Contrato" },
  { id: "documento_fiscal", nome: "Documento Fiscal" },
  { id: "documento_cobranca", nome: "Documento de Cobrança" },
  { id: "comprovante", nome: "Comprovante" },
  { id: "outros", nome: "Outros" },
] as const;

export type TipoAnexoReceitaId = (typeof TIPOS_ANEXO_RECEITA)[number]["id"];

export const MAX_ANEXOS_RECEITA = 5;
export const MAX_BYTES_ANEXO_RECEITA = 8 * 1024 * 1024;

export const MSG_RECEITA_ANEXO_TIPO = "Anexe um PDF ou uma imagem.";
export const MSG_RECEITA_ANEXO_TAMANHO = "O anexo passa de 8 MB.";
export const MSG_RECEITA_COMPLEMENTO_NAO_ENTROU = "A receita foi salva, mas a forma de pagamento ou o anexo não entrou.";

const MIMES_ANEXO: Record<string, "pdf" | "jpg" | "png" | "webp"> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const ALIAS_MIME_ANEXO: Record<string, string> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-png": "image/png",
  "application/x-pdf": "application/pdf",
};

const MIME_POR_EXTENSAO_ANEXO: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function formaReceitaValida(valor: string | null | undefined): FormaReceitaId | null {
  const id = (valor ?? "").trim();
  const achada = FORMAS_RECEITA.find(item => item.id === id);
  return achada?.id ?? null;
}

export function nomeFormaReceita(valor: string | null | undefined): string {
  const id = formaReceitaValida(valor);
  return FORMAS_RECEITA.find(item => item.id === id)?.nome ?? "";
}

export function tipoAnexoReceitaValido(valor: string | null | undefined): TipoAnexoReceitaId | null {
  const id = (valor ?? "").trim();
  const achado = TIPOS_ANEXO_RECEITA.find(item => item.id === id);
  return achado?.id ?? null;
}

export function nomeTipoAnexoReceita(valor: string | null | undefined): string {
  const id = tipoAnexoReceitaValido(valor);
  return TIPOS_ANEXO_RECEITA.find(item => item.id === id)?.nome ?? "";
}

export function mimeAnexoReceita(mime: string | null | undefined, nome?: string | null): string {
  const declarado = (mime ?? "").split(";")[0].trim().toLowerCase();
  const alias = ALIAS_MIME_ANEXO[declarado] ?? declarado;
  if (MIMES_ANEXO[alias]) return alias;
  const trecho = (nome ?? "").trim().toLowerCase();
  const ponto = trecho.lastIndexOf(".");
  const ext = ponto >= 0 ? trecho.slice(ponto + 1) : "";
  return MIME_POR_EXTENSAO_ANEXO[ext] ?? "";
}

export function extensaoAnexoReceita(mime: string): "pdf" | "jpg" | "png" | "webp" | null {
  return MIMES_ANEXO[mimeAnexoReceita(mime)] ?? null;
}

export function erroAnexoReceita(mime: string, bytes: number): string | null {
  if (!extensaoAnexoReceita(mime)) return MSG_RECEITA_ANEXO_TIPO;
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_BYTES_ANEXO_RECEITA) return MSG_RECEITA_ANEXO_TAMANHO;
  return null;
}

export function caminhoAnexoReceita(storagePath: string): boolean {
  return /^\/manus-storage\/receita_anexo_[a-f0-9]{16}\.(pdf|jpg|png|webp)$/i.test(storagePath);
}

export function nomeAnexoReceita(nome: string): string {
  const limpo = nome.replace(/[\r\n\t\\/]+/g, " ").replace(/\s+/g, " ").trim();
  return (limpo || "anexo").slice(0, 180);
}
