import { Router } from 'express';
import { pool } from '../config/database.js';
import { frotasRoutes } from './frotas.routes.js';
import { funcionariosRoutes } from './funcionarios.routes.js';
import { importacoesOsRoutes } from './importacoes-os.routes.js';
import { obrasRoutes } from './obras.routes.js';
import { ordensServicoRoutes } from './ordens-servico.routes.js';
import { prefixosFrotaRoutes } from './prefixos-frota.routes.js';
import { relatoriosRoutes } from './relatorios.routes.js';
import { dashboardController } from '../controllers/dashboard.controller.js';
import { abastecimentoRoutes } from './abastecimento.routes.js';
import { abastecimentosImportRoutes } from './abastecimentos-import.routes.js';
import { authRoutes } from './auth.routes.js';
import { requireAuthentication } from '../middleware/authentication.js';
import { requireMutationOrigin } from '../middleware/origin-protection.js';
import { requirePasswordChangeComplete } from '../middleware/authorization.js';
import { adminUsersRoutes } from './admin-users.routes.js';
import { auditRoutes } from './audit.routes.js';
import { contabilidadeImportRoutes } from './contabilidade-import.routes.js';
import { manutencaoFinanceiraRoutes } from './manutencao-financeira.routes.js';
import { lotacaoRoutes } from './lotacao.routes.js';

export const routes = Router();
routes.use('/auth', authRoutes);
routes.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok', message: 'API OSGestor está funcionando.' });
});
routes.use(requireAuthentication, requirePasswordChangeComplete, (request, response, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return requireMutationOrigin(request, response, next);
  next();
});
routes.use('/admin/usuarios', adminUsersRoutes);
routes.use('/auditoria', auditRoutes);
routes.use('/obras', obrasRoutes);
routes.use('/funcionarios', funcionariosRoutes);
routes.use('/ordens-servico', ordensServicoRoutes);
routes.use('/prefixos-frota', prefixosFrotaRoutes);
routes.use('/frotas', frotasRoutes);
routes.use('/lotacoes', lotacaoRoutes);
routes.use('/relatorios', relatoriosRoutes);
routes.get('/dashboard/resumo', dashboardController);
routes.use('/importacoes-os', importacoesOsRoutes);
routes.use('/abastecimento', abastecimentoRoutes);
routes.use('/abastecimento/importacoes', abastecimentosImportRoutes);
routes.use('/contabilidade/importacoes', contabilidadeImportRoutes);
routes.use('/manutencao-financeira', manutencaoFinanceiraRoutes);

routes.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok', message: 'API OSGestor está funcionando.' });
});
routes.get('/health/database', async (_request, response) => {
  try {
    const result = await pool.query<{ now: Date }>('SELECT NOW() AS now');
    response.status(200).json({ status: 'ok', message: 'Banco de dados conectado.', databaseTime: result.rows[0]?.now ?? null });
  } catch (error) {
    console.error('Falha na verificação da conexão com o banco de dados.', error);
    response.status(500).json({ status: 'error', message: 'Não foi possível conectar ao banco de dados.' });
  }
});
