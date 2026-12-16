import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
const BOTAO_NEUTRO =
  "rounded-full border-0 bg-gray-100 text-gray-800 shadow-none hover:bg-gray-200 hover:text-gray-900 focus-visible:ring-2 focus-visible:ring-gray-300 focus-visible:ring-offset-2";
const BOTAO_ACAO =
  "rounded-full text-white hover:opacity-95 focus-visible:ring-2 focus-visible:ring-offset-2";

export type AvisoExcluirParcela = {
  tituloId: number;
  parcelaId: number | null;
  nome: string;
  data: string | null;
  podeExcluir: boolean;
  alvo?: "parcela" | "lancamento";
};

type Props = {
  aviso: AvisoExcluirParcela | null;
  enviando?: boolean;
  onFechar: () => void;
  onConfirmar: () => void;
};

function Nome({ children }: { children: string }) {
  return <strong className="font-semibold text-gray-900">&quot;{children}&quot;</strong>;
}

export default function ParcelaReceberAvisos({ aviso, enviando = false, onFechar, onConfirmar }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ultimo = useRef<AvisoExcluirParcela | null>(null);
  if (aviso) ultimo.current = aviso;
  const atual = aviso ?? ultimo.current;
  const aberto = aviso != null;
  const pode = Boolean(atual?.podeExcluir);
  const lancamento = atual?.alvo === "lancamento";
  const nome = atual?.nome ?? "lançamento";
  const data = atual?.data ?? null;
  const quando = data ? `de ${data} ` : "";

  return (
    <AlertDialog open={aberto} onOpenChange={open => { if (!open && !enviando) onFechar(); }}>
      <AlertDialogContent
        className="max-w-[420px]"
        onOpenAutoFocus={event => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-gray-900">
            <span className="material-icons text-[22px] text-red-500">warning</span>
            {lancamento
              ? "Excluir lançamento"
              : pode ? "Excluir parcela" : "Não é possível excluir a parcela"}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-sm text-gray-600">
              {lancamento ? (
                <p>
                  O lançamento <Nome>{nome}</Nome> será excluído. Essa ação não poderá ser desfeita.
                </p>
              ) : (
                <p>
                  A parcela {quando}de <Nome>{nome}</Nome> {pode ? "será excluída." : "não pode ser excluída."}
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          {pode ? (
            <>
              <AlertDialogCancel
                ref={cancelRef}
                disabled={enviando}
                onClick={event => {
                  event.preventDefault();
                  if (!enviando) onFechar();
                }}
                className={BOTAO_NEUTRO}
                style={{ minHeight: 44 }}
              >
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={enviando}
                onClick={event => {
                  event.preventDefault();
                  if (!enviando) onConfirmar();
                }}
                className={`${BOTAO_ACAO} disabled:opacity-60`}
                style={{ minHeight: 44, backgroundColor: "#B91C1C" }}
              >
                {enviando ? "Aguarde..." : lancamento ? "Excluir lançamento" : "Excluir"}
              </AlertDialogAction>
            </>
          ) : (
            <AlertDialogAction
              ref={cancelRef}
              onClick={event => {
                event.preventDefault();
                onFechar();
              }}
              className={BOTAO_NEUTRO}
              style={{ minHeight: 44 }}
            >
              Entendi
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
