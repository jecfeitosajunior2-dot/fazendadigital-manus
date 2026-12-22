import { useLocation, useParams } from "wouter";
import AppLayout from "@/components/AppLayout";
import { CompraDocumentosSection } from "@/components/venda/VendaDocumentosSection";
import { COMPRA_VENDA_COMPRAS_PATH } from "@/lib/compraVendaCompradores";
import { trpc } from "@/lib/trpc";

export default function CompraDocumentosPage() {
  const params = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const id = Number(params.id);
  const { data, isLoading } = trpc.compras.get.useQuery(
    { id },
    { enabled: Number.isFinite(id) && id > 0 },
  );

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
        <span className="text-[13px]">Voltar</span>
      </button>

      {isLoading || !data ? (
        <div className="bg-white rounded shadow-sm border border-gray-100 p-8 text-center">
          <p className="text-[12px] text-gray-400">{isLoading ? "Carregando..." : "Compra não encontrada"}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white rounded shadow-sm border border-gray-100 p-4">
            <h1 className="text-[15px] font-medium text-gray-800">Documentos da Compra {data.id}</h1>
            <p className="mt-2 text-[12px] text-gray-600">
              {data.fornecedor} · {data.fazendaNome || "—"}
            </p>
          </div>
          <CompraDocumentosSection compraId={data.id} documentos={data.documentos ?? []} />
        </div>
      )}
    </AppLayout>
  );
}
