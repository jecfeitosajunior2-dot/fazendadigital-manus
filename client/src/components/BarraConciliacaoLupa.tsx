import { formatCurrencyBrl } from "@/lib/utils";

function textoValor(valor: number): string {
  const texto = formatCurrencyBrl(String(Math.round(Math.abs(valor) * 100)));
  return valor < 0 ? `−${texto}` : texto;
}

export function VoltarConciliacao({ onVoltar }: { onVoltar: () => void }) {
  return (
    <button
      type="button"
      onClick={onVoltar}
      className="inline-flex min-h-[44px] items-center gap-1 text-[14px] text-gray-700"
      style={{ fontFamily: "'Inter', sans-serif", fontWeight: 600 }}
    >
      <span className="material-icons text-[20px]">arrow_back</span>
      Voltar
    </button>
  );
}

export function BarraConciliacaoLupa({
  valorBanco,
  valorSelecionado,
  diferenca,
  aviso,
  conciliando,
  podeConciliar,
  onConciliar,
}: {
  valorBanco: number;
  valorSelecionado: number;
  diferenca: number;
  aviso: string;
  conciliando: boolean;
  podeConciliar: boolean;
  onConciliar: () => void;
}) {
  const item = "min-w-[140px] text-center";
  const rotulo = "text-[12px] text-gray-500";
  const numero = "text-[16px] font-semibold tabular-nums";
  const traco = (chave: string) => (
    <span key={chave} aria-hidden className="pb-0.5 text-[20px] font-semibold leading-none text-gray-400">–</span>
  );
  return (
    <div className="sticky bottom-0 z-20 mt-4 border-t border-gray-200 bg-white px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end justify-start gap-3">
          <div className={item}>
            <p className={rotulo}>Valor do lançamento bancário</p>
            <p className={numero} style={{ color: "#172033" }}>{textoValor(valorBanco)}</p>
          </div>
          <div className="flex items-end gap-3">
            {traco("banco")}
            <div className={item}>
              <p className={rotulo}>Valor selecionado</p>
              <p className={numero} style={{ color: "#16A34A" }}>{textoValor(valorSelecionado)}</p>
            </div>
          </div>
          <div className="flex items-end gap-3">
            {traco("selecionado")}
            <div className={item}>
              <p className={rotulo}>Diferença</p>
              <p className={numero} style={{ color: diferenca === 0 ? "#16A34A" : "#D97706" }}>{textoValor(diferenca)}</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onConciliar}
          disabled={!podeConciliar || conciliando}
          className="min-h-[44px] rounded px-4 text-[14px] font-semibold text-white disabled:opacity-40"
          style={{ backgroundColor: "#16A34A", fontFamily: "'Inter', sans-serif" }}
        >
          {conciliando ? "Conciliando..." : "Conciliar"}
        </button>
      </div>
      {aviso ? <p className="mt-2 text-[13px] text-gray-600">{aviso}</p> : null}
    </div>
  );
}
