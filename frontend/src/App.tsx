import { Route, Routes } from 'react-router-dom'
import { AppLayout } from './layouts/AppLayout'
import { AbastecimentosEspeciaisPage, AbastecimentosPontosPage, AbastecimentosTerceirosPage } from './pages/AbastecimentosCadastrosPage'
import { AbastecimentosEntradasPage } from './pages/AbastecimentosEntradasPage'
import { AbastecimentosImportarPoliFrotaPage } from './pages/AbastecimentosImportarPoliFrotaPage'
import { AbastecimentosHistoricoPage } from './pages/AbastecimentosHistoricoPage'
import { AbastecimentosRelatoriosPage } from './pages/AbastecimentosRelatoriosPage'
import { AbastecimentosEntradasRelatorioPage } from './pages/AbastecimentosEntradasRelatorioPage'
import { AbastecimentosConsumoFrotaPage } from './pages/AbastecimentosConsumoFrotaPage'
import { DashboardPage } from './pages/DashboardPage'
import { FrotasPage } from './pages/FrotasPage'
import { FuncionariosPage } from './pages/FuncionariosPage'
import { ImportarOsPage } from './pages/ImportarOsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ObrasPage } from './pages/ObrasPage'
import { OrdensServicoPage } from './pages/OrdensServicoPage'
import { RelatoriosPage } from './pages/RelatoriosPage'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { LoginPage } from './pages/LoginPage'
import { PasswordChangeRoute, ProtectedRoute, PublicRoute } from './components/RouteGuards'
import { AdminUsersPage } from './pages/AdminUsersPage'
import { AdminRoute } from './components/AdminRoute'
import { isDemoMode } from './services/api'
import { ImportarContabilidadePage } from './pages/ImportarContabilidadePage'
import { ManutencaoFinanceiraPage } from './pages/ManutencaoFinanceiraPage'
import { LotacaoFrotasPage } from './pages/LotacaoFrotasPage'

export default function App() {
  return <Routes>
    <Route element={<PublicRoute />}><Route path="/login" element={<LoginPage />} /></Route>
    <Route element={<PasswordChangeRoute />}><Route path="/alterar-senha" element={<ChangePasswordPage />} /></Route>
    <Route element={<ProtectedRoute />}>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        {isDemoMode && <Route path="dashboard" element={<DashboardPage />} />}
        <Route path="ordens-servico" element={<OrdensServicoPage />} />
        <Route path="obras" element={<ObrasPage />} />
        <Route path="funcionarios" element={<FuncionariosPage />} />
        <Route path="frotas" element={<FrotasPage />} />
        <Route path="relatorios" element={<RelatoriosPage />} />
        <Route path="manutencao" element={<ManutencaoFinanceiraPage />} />
        <Route path="importar-contabilidade" element={<ImportarContabilidadePage />} />
        <Route path="lotacoes" element={<LotacaoFrotasPage />} />
        <Route path="importar-os" element={<ImportarOsPage />} />
        <Route path="abastecimentos/historico" element={<AbastecimentosHistoricoPage />} />
        <Route path="abastecimentos/relatorios" element={<AbastecimentosRelatoriosPage />} />
        <Route path="abastecimentos/relatorios/consumo-frota" element={<AbastecimentosConsumoFrotaPage />} />
        <Route path="abastecimentos/relatorios/entradas" element={<AbastecimentosEntradasRelatorioPage />} />
        <Route path="abastecimentos/entradas" element={<AbastecimentosEntradasPage />} />
        <Route path="abastecimentos/pontos" element={<AbastecimentosPontosPage />} />
        <Route path="abastecimentos/terceiros" element={<AbastecimentosTerceirosPage />} />
        <Route path="abastecimentos/destinacoes-especiais" element={<AbastecimentosEspeciaisPage />} />
        <Route path="abastecimentos/importar-polifrota" element={<AbastecimentosImportarPoliFrotaPage />} />
        <Route element={<AdminRoute />}><Route path="admin/usuarios" element={<AdminUsersPage />} /></Route>
        {isDemoMode && <Route element={<AdminRoute />}><Route path="usuarios" element={<AdminUsersPage />} /></Route>}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  </Routes>
}
