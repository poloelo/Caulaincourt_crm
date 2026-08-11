import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const here = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(here, '..');

const isProd = process.env.NODE_ENV === 'production';

if (isProd && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET doit être défini en production.');
}

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  dbFile: process.env.DB_FILE
    ? path.resolve(process.env.DB_FILE)
    : path.join(BACKEND_ROOT, 'data', 'caulaincourt.sqlite'),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-caulaincourt-ne-pas-utiliser-en-prod',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  // Délais par défaut appliqués si la table regle_relance est vide.
  delaiSoinMoisParDefaut: Number(process.env.DELAI_SOIN_MOIS ?? 3),
  delaiFournisseurMoisParDefaut: Number(process.env.DELAI_FOURNISSEUR_MOIS ?? 3),
  seed: {
    motDePasseDemo: process.env.SEED_PASSWORD ?? 'caulaincourt',
    // Opt-in strict : le jeu de démonstration crée 30 clients fictifs aux noms
    // plausibles, indiscernables de vrais clients une fois la saisie commencée.
    // Il ne doit s'activer que si on l'a explicitement demandé — c'est ce
    // qu'annoncent le README et .env.example.
    jeuDeDonnees: process.env.SEED_DEMO === 'true',
  },
};
