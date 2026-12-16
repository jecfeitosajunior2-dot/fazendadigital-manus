import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, formControlFlatCls } from "@/components/FormFields";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { caminhoNovaDespesa, guardarRascunhoDespesa, lerRascunhoDespesaBruto } from "@/lib/contasAPagarDespesa";
import {
  MSG_RECEITA_CENTROS,
  centrosIniciaisDaParte,
  centrosLivresNoRateio,
  centrosParaReceita,
  concluirCentrosDaParte,
  definirPorcentagemDoCentro,
  definirValorDoCentro,
  erroCentrosDaCategoria,
  nomeCategoriaReceita,
  parteDoRateio,
  rascunhoReceitaGuardado,
  resumoCentrosDaCategoria,
  type CentroRateioReceita,
  type RascunhoReceitaManual,
} from "@/lib/contasAReceberReceita";
import { Campo, CampoBusca, CampoValor } from "./ContasAReceberNovaPage";

function nomeDaCategoria(
  id: string,
  todas: { id: number; nome: string; tipo: string; categoriaPaiId: number | null; ativa: boolean }[],
): string {
  const categoria = todas.find(item => String(item.id) === id);
  return categoria ? nomeCategoriaReceita(categoria, todas) : "Categoria não informada";
}

function caminhoVolta(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(bruto);
  params.delete("parte");
  const qs = params.toString();
  return caminhoNovaDespesa(qs ? `?${qs}` : "");
}

export default function ContasAPagarRateioPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const [rascunho] = useState<RascunhoReceitaManual | null>(() => rascunhoReceitaGuardado(lerRascunhoDespesaBruto()));
  const indice = parteDoRateio(search);
  const parte = rascunho && indice >= 0 ? rascunho.partes[indice] : undefined;
  const [centros, setCentros] = useState<CentroRateioReceita[]>(() => parte ? centrosIniciaisDaParte(parte) : []);
  const [aviso, setAviso] = useState<string | null>(null);
  const categoriasQuery = trpc.financeiroV2.categoriasList.useQuery(undefined, { enabled: Boolean(parte) });
  const centrosQuery = trpc.financeiroV2.centrosList.useQuery(undefined, { enabled: Boolean(parte) });
  const opcoes = useMemo(
    () => centrosParaReceita(centrosQuery.data ?? [], rascunho?.fazendaOrigemId).map(centro => ({
      id: String(centro.id),
      nome: centro.nome,
    })),
    [centrosQuery.data, rascunho?.fazendaOrigemId],
  );
  const voltar = () => setLocation(caminhoVolta(search));

  if (!rascunho || !parte) {
    return (
      <AppLayout>
        <div>
          <button
            type="button"
            onClick={voltar}
            className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
          >
            <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
            <span className="text-[13px]">Voltar</span>
          </button>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5">
            <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
              Rateio de centro de custo
            </h1>
            <p className="mt-3 text-[13px] text-gray-600">Abra o rateio a partir da despesa.</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  const resumo = resumoCentrosDaCategoria(centros, parte.valor);
  const atualizar = (posicao: number, centro: CentroRateioReceita) => {
    setAviso(null);
    setCentros(centros.map((item, i) => i === posicao ? centro : item));
  };
  const concluir = () => {
    const falha = erroCentrosDaCategoria(centros, parte.valor);
    if (falha) {
      setAviso(falha || MSG_RECEITA_CENTROS);
      return;
    }
    guardarRascunhoDespesa({
      ...rascunho,
      partes: rascunho.partes.map((item, posicao) => posicao === indice ? concluirCentrosDaParte(item, centros) : item),
    });
    setLocation(caminhoVolta(search));
  };

  return (
    <AppLayout>
      <div>
        <button
          type="button"
          onClick={voltar}
          className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        >
          <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
          <span className="text-[13px]">Voltar</span>
        </button>
        <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4">
          <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
            Rateio de centro de custo
          </h1>
        </div>
        <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4">
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Informações da categoria
          </h2>
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-gray-700" style={{ fontFamily: "Inter, sans-serif" }}>Categoria</span>
              <p className="text-[13px] text-gray-800">{nomeDaCategoria(parte.categoriaId, categoriasQuery.data ?? [])}</p>
            </div>
            <div className="text-right">
              <span className="mb-1.5 block text-[13px] font-medium text-gray-700" style={{ fontFamily: "Inter, sans-serif" }}>Valor da categoria</span>
              <p className="text-[13px] font-semibold text-gray-900">R$ {parte.valor || "0,00"}</p>
            </div>
          </div>
          <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
            Listagem de centro de custo
          </h2>
          <div className="space-y-3">
            {centros.map((centro, posicao) => (
              <div key={posicao} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_150px_110px_auto]">
                <Campo label="Centro de custo">
                  <CampoBusca
                    value={centro.centroCustoId}
                    placeholder="Digite o centro de custo"
                    opcoes={centrosLivresNoRateio(opcoes, centros, posicao)}
                    onChange={centroCustoId => atualizar(posicao, { ...centro, centroCustoId })}
                  />
                </Campo>
                <Campo label="Valor">
                  <CampoValor
                    value={centro.valor}
                    onChange={valor => atualizar(posicao, definirValorDoCentro(centro, valor, parte.valor))}
                  />
                </Campo>
                <Campo label="Porcentagem">
                  <div className={cn(formControlFlatCls, "flex items-center gap-1 bg-white")}>
                    <input
                      inputMode="decimal"
                      value={centro.porcentagem}
                      aria-label="Porcentagem do centro"
                      className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800"
                      onChange={evento => atualizar(posicao, definirPorcentagemDoCentro(centro, evento.target.value, parte.valor))}
                    />
                    <span className="text-[13px] text-gray-500">%</span>
                  </div>
                </Campo>
                {centros.length > 1 ? (
                  <button
                    type="button"
                    aria-label="Fechar linha"
                    className="h-[34px] text-[13px] font-semibold text-gray-500 hover:text-gray-800"
                    onClick={() => {
                      setAviso(null);
                      setCentros(centros.filter((_, i) => i !== posicao));
                    }}
                  >
                    X
                  </button>
                ) : <span />}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="text-[13px] font-semibold"
            style={{ color: FD_PRIMARY }}
            onClick={() => {
              setAviso(null);
              setCentros([...centros, { centroCustoId: "", valor: "", porcentagem: "" }]);
            }}
          >
            Adicionar linha
          </button>
          <div className="flex justify-end gap-8 border-t border-gray-100 pt-3 text-[13px] text-gray-700">
            <div className="text-right">
              <span className="block text-gray-500">Restante</span>
              <span>{resumo.restantePorcentagem || "0"}% · R$ {resumo.restante || "0,00"}</span>
            </div>
            <div className="text-right">
              <span className="block text-gray-500">Total rateado</span>
              <span className="font-semibold text-gray-900">R$ {resumo.totalRateado}</span>
            </div>
          </div>
          {aviso ? <p className="text-[12px] text-red-600">{aviso}</p> : null}
        </div>
        <div className="pt-4 flex justify-end gap-3">
          <button
            type="button"
            onClick={voltar}
            className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50"
            style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={concluir}
            className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90"
            style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
          >
            Concluir
          </button>
        </div>
      </div>
    </AppLayout>
  );
}
