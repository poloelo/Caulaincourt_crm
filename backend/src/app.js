import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import { config } from './config.js';
import { authentifier, exigerMotDePasseAJour } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/erreurs.js';
import authRoutes from './routes/auth.js';
import clientsRoutes from './routes/clients.js';
import pairesRoutes from './routes/paires.js';
import commandesRoutes from './routes/commandes.js';
import soinsRoutes from './routes/soins.js';
import rappelsRoutes from './routes/rappels.js';
import referentielRoutes from './routes/referentiel.js';
import adminRoutes from './routes/admin.js';
import dashboardRoutes from './routes/dashboard.js';
import evenementsRoutes from './routes/evenements.js';
import stockRoutes from './routes/stock.js';
import notesRoutes from './routes/notes.js';

export function creerApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));
  if (config.env !== 'test') app.use(morgan('dev'));

  app.get('/api/sante', (_req, res) => {
    res.json({ ok: true, env: config.env, version: '0.1.0' });
  });

  app.use('/api/auth', authRoutes);

  // Tout le reste exige un JWT valide, et un mot de passe qui n'est plus le
  // mot de passe initial.
  const authentifie = [authentifier, exigerMotDePasseAJour];
  app.use('/api/dashboard', authentifie, dashboardRoutes);
  app.use('/api/clients', authentifie, clientsRoutes);
  app.use('/api/paires', authentifie, pairesRoutes);
  app.use('/api/commandes', authentifie, commandesRoutes);
  app.use('/api/soins', authentifie, soinsRoutes);
  app.use('/api/rappels', authentifie, rappelsRoutes);
  app.use('/api/evenements', authentifie, evenementsRoutes);
  app.use('/api/stock', authentifie, stockRoutes);
  app.use('/api/notes', authentifie, notesRoutes);
  app.use('/api/referentiel', authentifie, referentielRoutes);
  app.use('/api/admin', authentifie, adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
