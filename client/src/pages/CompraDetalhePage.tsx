import { useMemo } from "react";
import { useLocation, useParams } from "wouter";
import AppLayout from "@/components/AppLayout";
import { CompraDocumentosSection } from "@/components/venda/VendaDocumentosSection";
import { formatDateBR } from "@/lib/date-utils";
import { COMPRA_VENDA_COMPRAS_PATH } from "@/lib/compraVendaCompradores";
import { contasAPagarDetalhePath } from "@/lib/contasAPagarListagem";
import { rotuloBrincoCompraDetalhe } from "@/lib/compraDetalheExport";
import { CONDICAO_RECEBIMENTO_VENDA_OPCOES } from "@/lib/novaVendaCondicao";
import { formatarMetricaPeso, formatarMetricaQuantidade, formatarMetricaValor } from "@/lib/compraVendaResumo";
import { cn } from "@/lib/utils";
import { recebimentosVisiveisNaSecao } from "@shared/compraRecebimentosListagem";
import { trpc } from "@/lib/trpc";

const FONTE_LISTA = "Inter, sans-serif";
const estiloTitulo = { fontFamily: FONTE_LISTA, fontSize: "24px", fontWeight: 600 } as const;
const estiloSecao = { fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 } as const;
const estiloResumo = { fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 400 } as const;

function money(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return formatarMetricaValor({ kind: "known", value });
}

function precosDosGruposDiferem(
  grupos: Array<{ precoUnitario?: number | null }> | undefined,
): boolean {
  const precos = (grupos ?? [])
    .map(grupo => grupo.precoUnitario)
    .filter((preco): preco is number => preco != null);
  if (precos.length < 2) return false;
  return precos.some(preco => preco !== precos[0]);
}

function peso(value: number | null | undefined): string {
  if (value == null || value <= 0) return "—";
  return formatarMetricaPeso({ kind: "known", value });
}

function qtd(value: number): string {
  return formatarMetricaQuantidade({ kind: "known", value });
}

function formatDateTimeBR(value: unknown): string {
  if (value == null || value === "") return "—";
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR");
}

function rotuloCondicao(condicao: string | null | undefined): string {
  return CONDICAO_RECEBIMENTO_VENDA_OPCOES.find(opcao => opcao.value === condicao)?.label ?? "—";
}

export default function CompraDetalhePage() {
  const params = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const id = Number(params.id);
  const { data, isLoading } = trpc.compras.get.useQuery(
    { id },
    { enabled: Number.isFinite(id) && id > 0 },
  );
  const { data: recebimentos = [] } = trpc.compras.listarRecebimentos.useQuery(
    { compraId: id },
    { enabled: Number.isFinite(id) && id > 0 },
  );
  const animaisFicha = useMemo(() => recebimentosVisiveisNaSecao(recebimentos), [recebimentos]);
  const cancelada = data?.status === "cancelado";

  return (
    <AppLayout>
      <button
        type="button"
        onClick={() => setLocation(COMPRA_VENDA_COMPRAS_PATH)}
        className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
      >
        <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">
          arrow_back
        </span>
        <span className="text-[13px]" style={{ fontFamily: FONTE_LISTA }}>Voltar</span>
      </button>

      {isLoading || !data ? (
        <div className="bg-white rounded shadow-sm border border-gray-100 p-8 text-center">
          <p className="text-[12px] text-gray-400">{isLoading ? "Carregando..." : "Compra não encontrada"}</p>
        </div>
      ) : (
        <div className="space-y-5 pb-10">
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-gray-900" style={estiloTitulo}>Compra {data.id}</h1>
              <span
                className={cn(
                  "inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium",
                  data.status === "concluido"
                    ? "bg-green-100 text-green-700"
                    : data.status === "cancelado"
                      ? "bg-gray-100 text-gray-600"
                      : "bg-amber-50 text-amber-800",
                )}
              >
                {data.statusComercialLabel}
              </span>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded shadow-sm">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-[#4ECDC4]" style={estiloSecao}>Dados da Compra</h2>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-[14px]" style={estiloResumo}>
              <div>
                <p className="text-[12px] text-gray-500">Fazenda de destino</p>
                <p className="font-medium text-gray-800">{data.fazendaNome || "—"}</p>
              </div>
              <div>
                <p className="text-[12px] text-gray-500">Data da compra</p>
                <p className="font-medium text-gray-800">{formatDateBR(data.data)}</p>
              </div>
              <div>
                <p className="text-[12px] text-gray-500">Fornecedor</p>
                <p className="font-medium text-gray-800">{data.fornecedor}</p>
              </div>
              <div>
                <p className="text-[12px] text-gray-500">Referência da compra</p>
                <p className="font-medium text-gray-800">{data.referencia || "—"}</p>
              </div>
              <div>
                <p className="text-[12px] text-gray-500">Forma de precificação</p>
                <p className="font-medium text-gray-800">{data.formaLabel}</p>
              </div>
              {data.financeiro?.tituloId ? (
                <div>
                  <p className="text-[12px] text-gray-500">Financeiro</p>
                  <button
                    type="button"
                    onClick={() => setLocation(contasAPagarDetalhePath(data.financeiro!.tituloId))}
                    className="font-medium text-[#0E7490] hover:underline"
                  >
                    Contas a pagar
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {cancelada ? (
            <div className="bg-white border border-gray-200 rounded shadow-sm">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="text-[#4ECDC4]" style={estiloSecao}>Cancelamento</h2>
              </div>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-[14px]" style={estiloResumo}>
                <div>
                  <p className="text-[12px] text-gray-500">Cancelada em</p>
                  <p className="font-medium text-gray-800">{formatDateTimeBR(data.canceladoEm)}</p>
                </div>
                <div>
                  <p className="text-[12px] text-gray-500">Cancelada por</p>
                  <p className="font-medium text-gray-800">{data.canceladoPorNome || "—"}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-[12px] text-gray-500">Motivo</p>
                  <p className="font-medium text-gray-800">{data.motivoCancelamento || "—"}</p>
                </div>
              </div>
            </div>
          ) : null}

          {data.grupos?.length ? (
            <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h2 className="text-[#4ECDC4]" style={estiloSecao}>Composição dos Animais</h2>
              </div>
              <table className="w-full text-[13px]">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-2 text-left text-[12px] font-medium text-gray-500">Categoria</th>
                    <th className="px-4 py-2 text-left text-[12px] font-medium text-gray-500">Sexo</th>
                    <th className="px-4 py-2 text-right text-[12px] font-medium text-gray-500">Quantidade</th>
                    <th className="px-4 py-2 text-right text-[12px] font-medium text-gray-500">Peso</th>
                    <th className="px-4 py-2 text-right text-[12px] font-medium text-gray-500">Preço</th>
                  </tr>
                </thead>
                <tbody>
                  {data.grupos.map(grupo => (
                    <tr key={grupo.id} className="border-t border-gray-50">
                      <td className="px-4 py-2 font-medium text-gray-800">{grupo.categoria}</td>
                      <td className="px-4 py-2 text-gray-600">{grupo.sexo === "femea" ? "Fêmea" : "Macho"}</td>
                      <td className="px-4 py-2 text-right text-gray-700 tabular-nums">{grupo.quantidade}</td>
                      <td className="px-4 py-2 text-right text-gray-700 tabular-nums">{peso(grupo.pesoTotal)}</td>
                      <td className="px-4 py-2 text-right text-gray-700 tabular-nums">
                        {grupo.precoUnitario != null
                          ? `${money(grupo.precoUnitario)}${data.formaPrecificacao === "cabeca" ? "/cabeça" : "/kg"}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="bg-white border border-gray-200 rounded shadow-sm">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-[#4ECDC4]" style={estiloSecao}>Valores da Aquisição</h2>
            </div>
            <div className="p-5">
              <div className="border border-gray-100 rounded-lg p-4 text-gray-700 space-y-1.5" style={estiloResumo}>
                <div className="flex justify-between gap-4">
                  <span>Animais</span>
                  <span className="font-medium tabular-nums">{qtd(data.identificacao.comprados)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>Peso</span>
                  <span className="tabular-nums">{peso(data.identificacao.pesoAdquirido)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>{precosDosGruposDiferem(data.grupos) ? "Preço médio" : "Preço"}</span>
                  <span className="tabular-nums">
                    {data.valores.precoUnitario != null
                      ? `${money(data.valores.precoUnitario)}${data.formaPrecificacao === "cabeca" ? "/cabeça" : "/kg"}`
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>Valor dos animais</span>
                  <span className="font-medium tabular-nums">{money(data.valores.valorAnimais)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>Frete</span>
                  <span className="tabular-nums">{money(data.valores.frete)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>Outros custos</span>
                  <span className="tabular-nums">{money(data.valores.outrosCustos)}</span>
                </div>
                <div className="flex justify-between gap-4 pt-2 border-t border-gray-100 text-gray-900 font-semibold">
                  <span>Custo total</span>
                  <span className="tabular-nums">{money(data.valores.custoTotal)}</span>
                </div>
                <div className="flex justify-between gap-4 text-gray-500 pt-1">
                  <span>Custo médio/cabeça</span>
                  <span className="tabular-nums">{money(data.valores.custoMedioCabeca)}</span>
                </div>
                <div className="flex justify-between gap-4 text-gray-500">
                  <span>Custo médio/kg</span>
                  <span className="tabular-nums">{money(data.valores.custoMedioKg)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded shadow-sm">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-[#4ECDC4]" style={estiloSecao}>Condições de pagamento</h2>
            </div>
            <div className="p-5 space-y-3 text-[14px]" style={estiloResumo}>
              <p className="font-medium text-gray-800">{rotuloCondicao(data.financeiro?.condicao)}</p>
              {data.financeiro?.parcelas?.length ? (
                <div className="border border-gray-100 rounded overflow-x-auto bg-white">
                  <table className="w-full text-[13px]">
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th className="px-3 py-2 text-left text-[12px] font-medium text-gray-500">Nº</th>
                        <th className="px-3 py-2 text-left text-[12px] font-medium text-gray-500">Vencimento</th>
                        <th className="px-3 py-2 text-right text-[12px] font-medium text-gray-500">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.financeiro.parcelas.map(parcela => (
                        <tr key={parcela.numero} className="border-t border-gray-50">
                          <td className="px-3 py-1.5 text-gray-700">{parcela.numero}</td>
                          <td className="px-3 py-1.5 text-gray-700">{formatDateBR(parcela.vencimento)}</td>
                          <td className="px-3 py-1.5 text-right text-gray-800 tabular-nums">{money(parcela.valorOriginal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded shadow-sm">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-[#4ECDC4]" style={estiloSecao}>Situação dos animais</h2>
            </div>
            <div className="p-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-gray-50 rounded-lg border border-gray-100 p-3">
                  <p className="text-[10px] uppercase text-gray-500">Comprados</p>
                  <p className="text-[22px] font-bold text-gray-800 tabular-nums">{qtd(data.identificacao.comprados)}</p>
                </div>
                <div className="bg-gray-50 rounded-lg border border-gray-100 p-3">
                  <p className="text-[10px] uppercase text-gray-500">Identificados</p>
                  <p className="text-[22px] font-bold text-gray-800 tabular-nums">{qtd(data.identificacao.identificados)}</p>
                </div>
                <div className="bg-gray-50 rounded-lg border border-gray-100 p-3">
                  <p className="text-[10px] uppercase text-gray-500">Pendentes</p>
                  <p className={cn(
                    "text-[22px] font-bold tabular-nums",
                    cancelada ? "text-gray-500" : "text-gray-800",
                  )}>
                    {qtd(data.identificacao.pendentes)}
                  </p>
                </div>
              </div>
              <div className="mt-3 text-[13px]">
                <p className="text-[12px] text-gray-500">Situação</p>
                <p className="font-medium text-gray-800">{data.identificacao.situacaoLabel}</p>
              </div>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="text-[#4ECDC4]" style={estiloSecao}>Animais da Compra</h2>
            </div>
            {animaisFicha.length === 0 ? (
              <p className="p-6 text-center text-[13px] text-gray-400">
                Nenhum animal identificado ainda.
              </p>
            ) : (
              <table className="w-full text-[13px]">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-2 text-left text-[12px] font-medium text-gray-500">Brinco</th>
                    <th className="px-4 py-2 text-left text-[12px] font-medium text-gray-500">Lote</th>
                    <th className="px-4 py-2 text-right text-[12px] font-medium text-gray-500">Peso de entrada</th>
                  </tr>
                </thead>
                <tbody>
                  {animaisFicha.map(animal => (
                    <tr key={animal.chaveLista} className="border-t border-gray-50">
                      <td className="px-4 py-2 font-medium text-gray-800">
                        {rotuloBrincoCompraDetalhe(animal)}
                      </td>
                      <td className="px-4 py-2 text-gray-600">{animal.loteNome || "—"}</td>
                      <td className="px-4 py-2 text-right text-gray-700">{peso(animal.pesoKg)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <CompraDocumentosSection
            compraId={data.id}
            documentos={data.documentos ?? []}
            somenteLeitura
          />
        </div>
      )}
    </AppLayout>
  );
}
