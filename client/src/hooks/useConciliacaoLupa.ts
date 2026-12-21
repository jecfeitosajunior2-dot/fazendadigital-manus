import { useMemo, useState } from "react";
import {
  contextoLupaDaQuery,
  intervaloBuscaConciliacao,
  type MovimentoExtratoV2,
} from "@/lib/caixaBancosV2";
import { trpc } from "@/lib/trpc";

export { avisoDaSelecaoConciliacao, somarCaixaConciliacao, linhaParcialNaConciliacao } from "@shared/conciliacaoLupaTitulos";

export function useConciliacaoLupa(search: string) {
  const contexto = contextoLupaDaQuery(search);
  const intervalo = contexto ? intervaloBuscaConciliacao(contexto.dataBanco) : null;
  const movimentosQuery = trpc.financeiroV2.movimentosExtrato.useQuery(
    { contaId: contexto?.contaId ?? 1, de: intervalo?.de, ate: intervalo?.ate },
    { enabled: Boolean(contexto) },
  );
  const vinculosQuery = trpc.financeiroV2.extratoBancoVinculos.useQuery(
    { contaId: contexto?.contaId ?? 1 },
    { enabled: Boolean(contexto) },
  );
  const conciliar = trpc.financeiroV2.extratoBancoConciliarTitulos.useMutation();
  const [erro, setErro] = useState("");
  const movimentos = ((movimentosQuery.data as { movimentos?: MovimentoExtratoV2[] } | undefined)?.movimentos ?? []);
  const ligados = useMemo(() => new Set(vinculosQuery.data ?? []), [vinculosQuery.data]);

  return {
    contexto,
    movimentos,
    ligados,
    carregando: Boolean(contexto) && (movimentosQuery.isLoading || vinculosQuery.isLoading),
    conciliando: conciliar.isPending,
    erro,
    setErro,
    conciliar,
  };
}
