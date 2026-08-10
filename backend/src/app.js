import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import { config } from './config.js';
import { authentifier } from './middleware/auth.js';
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

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));
  if (config.env !== 'test') app.use(morgan('dev'));

  app.get('/api/sante', (_req, res) => {
    res.json({ ok: true, env: config.env, version: '0.1.0' });
  });

  app.use('/api/auth', authRoutes);

  // Tout le reste exige un JWT valide.
  app.use('/api/dashboard', authentifier, dashboardRoutes);
  app.use('/api/clients', authentifier, clientsRoutes);
  app.use('/api/paires', authentifier, pairesRoutes);
  app.use('/api/commandes', authentifier, commandesRoutes);
  app.use('/api/soins', authentifier, soinsRoutes);
  app.use('/api/rappels', authentifier, rappelsRoutes);
  app.use('/api/evenements', authentifier, evenementsRoutes);
  app.use('/api/stock', authentifier, stockRoutes);
  app.use('/api/notes', authentifier, notesRoutes);
  app.use('/api/referentiel', authentifier, referentielRoutes);
  app.use('/api/admin', authentifier, adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
