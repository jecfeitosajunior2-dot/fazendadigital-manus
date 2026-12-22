import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, Redirect } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CattleProvider } from "./contexts/CattleContext";
import { NotificationProvider } from "./contexts/NotificationContext";
import { AuthGuard, AppShell } from "./components/AppLayout";
import LoginPage from "./pages/LoginPage";
import AcessoContaPage from "./pages/AcessoContaPage";
import MinhaContaPage from "./pages/MinhaContaPage";
import DashboardPage from "./pages/DashboardPage";
import { AnimaisPage, EstoquePage } from "./pages/GenericPage";
import SubdivisoesPage from "./pages/SubdivisoesPage";
import {
  FarmsOverviewPage,
  FarmsListPage,
  HerdOverviewPage,
  QuickAccessPage,
  PurchasesPage,
  SalesPage,
} from "./pages/ModulePages";
import { COMPRA_VENDA_COMPRAS_PATH } from "./lib/compraVendaCompradores";
import { COMPRA_VENDA_COMPRADORES_LEGADO_PATH, FINANCEIRO_PESSOAS_PATH } from "./lib/pessoasListagem";
import NovaVendaPage from "./pages/NovaVendaPage";
import NovaCompraPage from "./pages/NovaCompraPage";
import CompraDetalhePage from "./pages/CompraDetalhePage";
import CompraDocumentosPage from "./pages/CompraDocumentosPage";
import CompraRecebimentoPage from "./pages/CompraRecebimentoPage";
import VendaDetalhePage from "./pages/VendaDetalhePage";
import { NewAnimalPage } from "./pages/NewAnimalPage";
import { EditAnimalPage } from "./pages/EditAnimalPage";
import { CattleDetailPageExpanded } from "./pages/CattleDetailPageExpanded";
import LotsManagementPage from "./pages/LotsManagementPage";
import MapaRebanhoPage from "./pages/MapaRebanhoPage";
import AlocacaoAnimaisPage from "./pages/AlocacaoAnimaisPage";
import { NewLotePage } from "./pages/LoteFormPage";
import EditLotePage from "./pages/EditLotePage";
import { SaudePage } from "./pages/ReproductionManagementPage";
import { FinanceiroRelatoriosPage } from "./pages/FinanceiroRelatoriosPage";
import FinancialPeoplePage from "./pages/FinancialPeoplePage";
import ContasAPagarPage from "./pages/ContasAPagarPage";
import ContasAPagarNovaPage from "./pages/ContasAPagarNovaPage";
import ContasAPagarRateioPage from "./pages/ContasAPagarRateioPage";
import ContasAPagarDetalhePage from "./pages/ContasAPagarDetalhePage";
import ContasAReceberPage from "./pages/ContasAReceberPage";
import ContasAReceberNovaPage from "./pages/ContasAReceberNovaPage";
import ContasAReceberRateioPage from "./pages/ContasAReceberRateioPage";
import ContasAReceberDetalhePage from "./pages/ContasAReceberDetalhePage";
import ContasAReceberParcelaPage from "./pages/ContasAReceberParcelaPage";
import ContasAReceberLancamentoPage from "./pages/ContasAReceberLancamentoPage";
import ContasFinanceirasV2Page from "./pages/ContasFinanceirasV2Page";
import ContasFinanceirasV2CadastroPage from "./pages/ContasFinanceirasV2CadastroPage";
import ContasFinanceirasV2ExtratoPage from "./pages/ContasFinanceirasV2ExtratoPage";
import { FINANCEIRO_CONTAS_A_PAGAR_PATH } from "./lib/contasAPagarListagem";
import { FINANCEIRO_CONTAS_A_PAGAR_NOVA_PATH, FINANCEIRO_CONTAS_A_PAGAR_RATEIO_PATH } from "./lib/contasAPagarDespesa";
import { FINANCEIRO_CONTAS_A_RECEBER_PATH } from "./lib/contasAReceberListagem";
import { FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH, FINANCEIRO_CONTAS_A_RECEBER_RATEIO_PATH } from "./lib/contasAReceberReceita";
import { FINANCEIRO_CONTAS_V2_NOVA_PATH, FINANCEIRO_CONTAS_V2_PATH } from "./lib/contasFinanceirasV2";
import NutricaoVisaoGeralPage from "./pages/NutricaoVisaoGeralPage";
import NutricaoDietasListPage from "./pages/NutricaoDietasListPage";
import NutricaoDietaFormPage from "./pages/NutricaoDietaFormPage";
import NutricaoDietaDetalhePage from "./pages/NutricaoDietaDetalhePage";
import NutricaoPlanejamentoListPage from "./pages/NutricaoPlanejamentoListPage";
import NutricaoPlanejamentoFormPage from "./pages/NutricaoPlanejamentoFormPage";
import NutricaoPlanejamentoDetalhePage from "./pages/NutricaoPlanejamentoDetalhePage";
import NutricaoFornecimentosListPage from "./pages/NutricaoFornecimentosListPage";
import NutricaoFornecimentoFormPage from "./pages/NutricaoFornecimentoFormPage";
import NutricaoFornecimentoDetalhePage from "./pages/NutricaoFornecimentoDetalhePage";
import NutricaoCochosListPage from "./pages/NutricaoCochosListPage";
import NutricaoCochoFormPage from "./pages/NutricaoCochoFormPage";
import NutricaoCochoDetalhePage from "./pages/NutricaoCochoDetalhePage";
import NutricaoCochoLeiturasListPage from "./pages/NutricaoCochoLeiturasListPage";
import NutricaoCochoLeituraFormPage from "./pages/NutricaoCochoLeituraFormPage";
import NutricaoCochoLeituraDetalhePage from "./pages/NutricaoCochoLeituraDetalhePage";
import NutricaoBatidasListPage from "./pages/NutricaoBatidasListPage";
import NutricaoBatidaFormPage from "./pages/NutricaoBatidaFormPage";
import NutricaoBatidaDetalhePage from "./pages/NutricaoBatidaDetalhePage";
import {
  ManejoRegistrosPage,
  ManejoFormPage,
  ManejoSessaoPage,
} from "./pages/ManejoPages";
import DiagnosticoAt05Page from "./pages/DiagnosticoAt05Page";
import DiagnosticoTruTestS3Page from "./pages/DiagnosticoTruTestS3Page";
import FarmRegistrationPage from "./pages/FarmRegistrationPage";
import FazendaFichaPage from "./pages/FazendaFichaPage";
import BenfeitoriasListPage from "./pages/BenfeitoriasListPage";
import BenfeitoriaRegistrationPage from "./pages/BenfeitoriaRegistrationPage";
import ProductRegistrationPage from "./pages/ProductRegistrationPage";
import MaquinaRegistrationPage from "./pages/MaquinaRegistrationPage";
import MaquinasListPage from "./pages/MaquinasListPage";
import AbastecimentoListPage from "./pages/AbastecimentoListPage";
import AbastecimentoFormPage from "./pages/AbastecimentoFormPage";
import InsumosVisaoGeralPage from "./pages/InsumosVisaoGeralPage";
import InsumosNovaMovimentacaoPage from "./pages/InsumosNovaMovimentacaoPage";
import InsumosHistoricoMovimentacaoPage from "./pages/InsumosHistoricoMovimentacaoPage";
import ManutencaoListPage from "./pages/ManutencaoListPage";
import ManutencaoFormPage from "./pages/ManutencaoFormPage";
import SemenEstoquePage from "./pages/SemenEstoquePage";
import SemenUtilizadoPage from "./pages/SemenUtilizadoPage";
import SemenEntradaResumoPage from "./pages/SemenEntradaResumoPage";
import CategoriasFinanceirasPage from "./pages/CategoriasFinanceirasPage";
import { CentrosCustoPendentePage } from "./pages/AdministrativoPendentePage";
import { MANEJO_REPRODUTIVO_PATH } from "./const";
import { SEMEN_CADASTRO_PATH, SEMEN_ESTOQUE_PATH, SEMEN_UTILIZADO_PATH } from "./lib/semenRoutes";

function RedirectTo({ to }: { to: string }) {
  return <Redirect to={to} />;
}

function RedirectReproducaoLegado() {
  return <Redirect to={MANEJO_REPRODUTIVO_PATH} replace />;
}

function RedirectPainelControle() {
  return <Redirect to="/admin/overview" replace />;
}

function RedirectAdministrativoFazendas() {
  return <Redirect to="/fazendas/lista-fazendas" replace />;
}

function ProtectedRoutes() {
  return (
    <Switch>
      <Route path="/admin/overview" component={DashboardPage} />
      <Route path="/conta/minha" component={MinhaContaPage} />
      <Route path="/conta/acessos" component={AcessoContaPage} />

      {/* Quick Access */}
      <Route path="/primeiro-uso/help" component={QuickAccessPage} />

      {/* Farms — iRancho + FD */}
      <Route path="/fazendas/visao-geral" component={FarmsOverviewPage} />
      <Route path="/fazendas/benfeitorias" component={BenfeitoriasListPage} />
      <Route path="/fazendas/benfeitorias/cadastro" component={BenfeitoriaRegistrationPage} />
      <Route path="/fazendas/lista-fazendas" component={FarmsListPage} />
      <Route path="/fazendas/ficha" component={FazendaFichaPage} />
      <Route path="/fazendas/cadastro" component={FarmRegistrationPage} />
      <Route path="/fazendas/subdivisoes" component={SubdivisoesPage} />

      {/* Administrativo */}
      <Route path="/administrativo/visao-geral" component={RedirectAdministrativoFazendas} />
      <Route path="/administrativo/categorias-financeiras" component={CategoriasFinanceirasPage} />
      <Route path="/administrativo/centros-de-custos/cadastro" component={CentrosCustoPendentePage} />
      <Route path="/administrativo/centros-de-custos" component={CentrosCustoPendentePage} />
      <Route path="/benfeitorias/visao-geral" component={() => <RedirectTo to="/fazendas/benfeitorias" />} />
      <Route path="/benfeitorias/lista-benfeitorias" component={() => <RedirectTo to="/fazendas/benfeitorias" />} />

      {/* Herd */}
      <Route path="/rebanho/visao-geral" component={HerdOverviewPage} />
      <Route path="/rebanho/lista-animais" component={AnimaisPage} />
      <Route path="/rebanho/mapa-rebanho" component={MapaRebanhoPage} />
      <Route path="/rebanho/alocacao-animais" component={AlocacaoAnimaisPage} />
      <Route path="/rebanho/lotes" component={LotsManagementPage} />
      <Route path="/rebanho/novo-lote" component={NewLotePage} />
      <Route path="/rebanho/editar-lote" component={EditLotePage} />
      <Route path="/rebanho/detalhes-animal" component={CattleDetailPageExpanded} />
      <Route path="/rebanho/novo-animal" component={NewAnimalPage} />
      <Route path="/rebanho/editar-animal" component={EditAnimalPage} />

      {/* Manejo */}
      <Route path="/manejo/visao-geral" component={() => <RedirectTo to="/manejo/registros" />} />
      <Route path="/manejo/registros/sessao" component={ManejoSessaoPage} />
      <Route path="/manejo/registros/cadastro" component={ManejoFormPage} />
      <Route path="/manejo/registros" component={ManejoRegistrosPage} />
      <Route path="/manejos/meus" component={() => <RedirectTo to="/manejo/registros" />} />
      <Route path="/manejos/listar" component={() => <RedirectTo to="/manejo/registros" />} />
      <Route path="/manejos/criar" component={() => <RedirectTo to="/manejo/registros/cadastro" />} />
      <Route path="/manejos/basicos" component={() => <RedirectTo to="/manejo/registros" />} />

      {/* POC temporária — Diagnóstico AT05 (Web Serial). Sem item de menu. */}
      <Route path="/diagnostico/at05" component={DiagnosticoAt05Page} />
      {/* POC temporária — Tru-Test S3 via Web Bluetooth BLE. Sem item de menu. */}
      <Route path="/diagnostico/trutest-s3" component={DiagnosticoTruTestS3Page} />

      {/* Insumos */}
      <Route path="/insumos/visao-geral" component={() => <InsumosVisaoGeralPage />} />
      <Route path="/insumos/lista-produtos" component={EstoquePage} />
      <Route path="/insumos/estoque" component={() => <RedirectTo to="/insumos/lista-produtos" />} />
      <Route path="/insumos/movimentacao" component={() => <InsumosVisaoGeralPage variant="movimentacao" />} />
      <Route path="/insumos/nova-movimentacao" component={InsumosNovaMovimentacaoPage} />
      <Route path="/insumos/historico-produto" component={InsumosHistoricoMovimentacaoPage} />
      <Route path="/insumos/cadastro" component={ProductRegistrationPage} />
      <Route path="/insumos/entradas" component={() => <RedirectTo to="/insumos/movimentacao" />} />
      <Route path="/insumos/saidas" component={() => <RedirectTo to="/insumos/movimentacao" />} />

      {/* Machinery */}
      <Route path="/maquinas/visao-geral" component={MaquinasListPage} />
      <Route path="/maquinas/cadastro" component={MaquinaRegistrationPage} />
      <Route path="/maquinas/lista-maquinas" component={() => <RedirectTo to="/maquinas/visao-geral" />} />
      <Route path="/maquinas/abastecimento/cadastro" component={AbastecimentoFormPage} />
      <Route path="/maquinas/abastecimento" component={AbastecimentoListPage} />
      <Route path="/maquinas/manutencao/cadastro" component={ManutencaoFormPage} />
      <Route path="/maquinas/manutencao" component={ManutencaoListPage} />

      {/* Reprodução — Sêmen utilizado (Fase 1). Rotas antigas de estoque ficam fora do menu. */}
      <Route path="/reproducao/semen-utilizado/:key" component={SemenUtilizadoPage} />
      <Route path="/reproducao/semen-utilizado" component={SemenUtilizadoPage} />
      <Route path={SEMEN_CADASTRO_PATH} component={() => <Redirect to={SEMEN_UTILIZADO_PATH} replace />} />
      <Route path="/reproducao/estoque-semen/entrada/:movimentacaoId" component={SemenEntradaResumoPage} />
      <Route path="/reproducao/estoque-semen/:id" component={SemenEstoquePage} />
      <Route path="/reproducao/estoque-semen" component={SemenEstoquePage} />
      <Route path="/reproducao/semen" component={() => <RedirectTo to={SEMEN_ESTOQUE_PATH} />} />

      {/* Reprodução legada — redireciona para Manejo → Reprodutivo */}
      <Route path="/reproducao" component={RedirectReproducaoLegado} />
      <Route path="/reproducao/visao-geral" component={RedirectReproducaoLegado} />
      <Route path="/reproducao/protocolos" component={RedirectReproducaoLegado} />
      <Route path="/reproducao/embrioes" component={RedirectReproducaoLegado} />
      <Route path="/reproducao/*" component={RedirectReproducaoLegado} />
      <Route path="/saude/registros" component={SaudePage} />

      {/* Nutrition */}
      <Route path="/nutricao/visao-geral" component={NutricaoVisaoGeralPage} />
      <Route path="/nutricao/planejamento/novo" component={NutricaoPlanejamentoFormPage} />
      <Route path="/nutricao/planejamento/:id/editar" component={NutricaoPlanejamentoFormPage} />
      <Route path="/nutricao/planejamento/:id" component={NutricaoPlanejamentoDetalhePage} />
      <Route path="/nutricao/planejamento" component={NutricaoPlanejamentoListPage} />
      <Route path="/nutricao/dietas/nova" component={NutricaoDietaFormPage} />
      <Route path="/nutricao/dietas/:id/editar" component={NutricaoDietaFormPage} />
      <Route path="/nutricao/dietas/:id" component={NutricaoDietaDetalhePage} />
      <Route path="/nutricao/dietas" component={NutricaoDietasListPage} />
      <Route path="/nutricao/fornecimentos/novo" component={NutricaoFornecimentoFormPage} />
      <Route path="/nutricao/fornecimentos/:id" component={NutricaoFornecimentoDetalhePage} />
      <Route path="/nutricao/fornecimentos" component={NutricaoFornecimentosListPage} />
      <Route path="/nutricao/cochos/leituras/nova" component={NutricaoCochoLeituraFormPage} />
      <Route path="/nutricao/cochos/leituras/:id/editar" component={NutricaoCochoLeituraFormPage} />
      <Route path="/nutricao/cochos/leituras/:id" component={NutricaoCochoLeituraDetalhePage} />
      <Route path="/nutricao/cochos/leituras" component={NutricaoCochoLeiturasListPage} />
      <Route path="/nutricao/cochos/novo" component={NutricaoCochoFormPage} />
      <Route path="/nutricao/cochos/:id/editar" component={NutricaoCochoFormPage} />
      <Route path="/nutricao/cochos/:id" component={NutricaoCochoDetalhePage} />
      <Route path="/nutricao/cochos" component={NutricaoCochosListPage} />
      <Route path="/nutricao/batidas/nova" component={NutricaoBatidaFormPage} />
      <Route path="/nutricao/batidas/:id" component={NutricaoBatidaDetalhePage} />
      <Route path="/nutricao/batidas" component={NutricaoBatidasListPage} />

      {/* Purchase and Sale */}
      <Route path="/compra-venda/visao-geral" component={() => <RedirectTo to={COMPRA_VENDA_COMPRAS_PATH} />} />
      <Route path="/compra-venda/compras/nova" component={NovaCompraPage} />
      <Route path="/compra-venda/compras/:id/editar" component={NovaCompraPage} />
      <Route path="/compra-venda/compras/:id/recebimento" component={CompraRecebimentoPage} />
      <Route path="/compra-venda/compras/:id/documentos" component={CompraDocumentosPage} />
      <Route path="/compra-venda/compras/:id" component={CompraDetalhePage} />
      <Route path="/compra-venda/compras" component={PurchasesPage} />
      <Route path="/compra-venda/vendas/nova" component={NovaVendaPage} />
      <Route path={COMPRA_VENDA_COMPRADORES_LEGADO_PATH} component={() => <RedirectTo to={FINANCEIRO_PESSOAS_PATH} />} />
      <Route path="/compra-venda/vendas/:id" component={VendaDetalhePage} />
      <Route path="/compra-venda/vendas" component={SalesPage} />

      {/* Financial */}
      <Route path="/financeiro/visao-geral" component={() => <RedirectTo to={FINANCEIRO_CONTAS_V2_PATH} />} />
      <Route path={FINANCEIRO_CONTAS_A_PAGAR_RATEIO_PATH} component={ContasAPagarRateioPage} />
      <Route path={FINANCEIRO_CONTAS_A_PAGAR_NOVA_PATH} component={ContasAPagarNovaPage} />
      <Route path={`${FINANCEIRO_CONTAS_A_PAGAR_PATH}/:id/parcela/:parcelaId`} component={ContasAReceberParcelaPage} />
      <Route path={`${FINANCEIRO_CONTAS_A_PAGAR_PATH}/:id/lancamento`} component={ContasAReceberLancamentoPage} />
      <Route path={`${FINANCEIRO_CONTAS_A_PAGAR_PATH}/:id`} component={ContasAPagarDetalhePage} />
      <Route path={FINANCEIRO_CONTAS_A_PAGAR_PATH} component={ContasAPagarPage} />
      <Route path={FINANCEIRO_CONTAS_A_RECEBER_RATEIO_PATH} component={ContasAReceberRateioPage} />
      <Route path={FINANCEIRO_CONTAS_A_RECEBER_NOVA_PATH} component={ContasAReceberNovaPage} />
      <Route path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id/parcela/:parcelaId`} component={ContasAReceberParcelaPage} />
      <Route path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id/lancamento`} component={ContasAReceberLancamentoPage} />
      <Route path={`${FINANCEIRO_CONTAS_A_RECEBER_PATH}/:id`} component={ContasAReceberDetalhePage} />
      <Route path={FINANCEIRO_CONTAS_A_RECEBER_PATH} component={ContasAReceberPage} />
      <Route path={FINANCEIRO_CONTAS_V2_NOVA_PATH} component={ContasFinanceirasV2CadastroPage} />
      <Route path={`${FINANCEIRO_CONTAS_V2_PATH}/:id/editar`} component={ContasFinanceirasV2CadastroPage} />
      <Route path={`${FINANCEIRO_CONTAS_V2_PATH}/:id/extrato`} component={ContasFinanceirasV2ExtratoPage} />
      <Route path={FINANCEIRO_CONTAS_V2_PATH} component={ContasFinanceirasV2Page} />
      <Route path="/financeiro/contas" component={() => <RedirectTo to={FINANCEIRO_CONTAS_V2_PATH} />} />
      <Route path="/financeiro/movimentacao" component={() => <RedirectTo to={FINANCEIRO_CONTAS_V2_PATH} />} />
      <Route path="/financeiro/categorias" component={() => <RedirectTo to={FINANCEIRO_CONTAS_V2_PATH} />} />
      <Route path="/financeiro/pessoas/cadastro" component={FinancialPeoplePage} />
      <Route path="/financeiro/pessoas" component={FinancialPeoplePage} />
      <Route path="/financeiro/relatorios" component={FinanceiroRelatoriosPage} />

      {/* Relatórios independentes (fictícios) — fora de circulação. Arquivo da tela antiga permanece sem rota. */}
      <Route path="/relatorios/visao-geral" component={RedirectPainelControle} />
      <Route path="/relatorios/gerenciais" component={RedirectPainelControle} />
      <Route path="/relatorios/evolucao" component={RedirectPainelControle} />
      <Route path="/relatorios/reprodutivos" component={RedirectPainelControle} />
      <Route path="/relatorios/operacionais" component={RedirectPainelControle} />

      <Route path="/simulacoes/visao-geral" component={RedirectPainelControle} />
      <Route path="/simulacoes/confinamento" component={RedirectPainelControle} />
      <Route path="/simulacoes/semi-confinamento" component={RedirectPainelControle} />

      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={() => <Redirect to="/entrar" />} />
      <Route path="/entrar" component={LoginPage} />
      <Route>
        {() => (
          <AuthGuard>
            <AppShell>
              <ProtectedRoutes />
            </AppShell>
          </AuthGuard>
        )}
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <NotificationProvider>
          <CattleProvider>
            <TooltipProvider>
              <Toaster />
              <Router />
            </TooltipProvider>
          </CattleProvider>
        </NotificationProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
