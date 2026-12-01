import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const here = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(here, '..');

const isProd = process.env.NODE_ENV === 'production';

const SECRET_DEV = 'dev-secret-caulaincourt-ne-pas-utiliser-en-prod';

// Valeurs d'exemple connues : un secret copié tel quel depuis .env.example ou
// la doc permettrait à quiconque de forger un jeton admin.
const SECRETS_INTERDITS = new Set([SECRET_DEV, 'changez-cette-valeur', 'changeme', 'secret']);

/**
 * En production, le secret JWT doit être défini, long, et différent des
 * valeurs d'exemple. Exporté pour les tests.
 */
export function verifierSecretJwt(secret, { production = isProd } = {}) {
  if (!production) return;
  if (!secret) throw new Error('JWT_SECRET doit être défini en production.');
  if (SECRETS_INTERDITS.has(secret)) {
    throw new Error('JWT_SECRET vaut une valeur d’exemple : générez-en un avec « openssl rand -hex 32 ».');
  }
  if (secret.length < 32) {
    throw new Error('JWT_SECRET doit faire au moins 32 caractères (« openssl rand -hex 32 »).');
  }
}

verifierSecretJwt(process.env.JWT_SECRET);

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  dbFile: process.env.DB_FILE
    ? path.resolve(process.env.DB_FILE)
    : path.join(BACKEND_ROOT, 'data', 'caulaincourt.sqlite'),
  jwtSecret: process.env.JWT_SECRET ?? SECRET_DEV,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  // Le front est servi derrière nginx (même réseau Docker) : sans cette
  // confiance, toutes les requêtes semblent venir de l'IP du proxy et la
  // limitation des tentatives de connexion bloquerait tout le monde à la fois.
  trustProxy: process.env.TRUST_PROXY ?? 'loopback, uniquelocal',
  connexion: {
    // Échecs tolérés par couple (IP, email), puis par IP seule, sur la fenêtre.
    maxEchecsCompte: Number(process.env.LOGIN_MAX_ECHECS ?? 5),
    maxEchecsIp: Number(process.env.LOGIN_MAX_ECHECS_IP ?? 30),
    fenetreMinutes: Number(process.env.LOGIN_FENETRE_MINUTES ?? 15),
  },
  // Délais par défaut appliqués si la table regle_relance est vide.
  delaiSoinMoisParDefaut: Number(process.env.DELAI_SOIN_MOIS ?? 3),
  delaiFournisseurMoisParDefaut: Number(process.env.DELAI_FOURNISSEUR_MOIS ?? 3),
  sauvegarde: {
    active: process.env.SAUVEGARDE_ACTIVE !== 'false',
    dossier: process.env.SAUVEGARDE_DOSSIER
      ? path.resolve(process.env.SAUVEGARDE_DOSSIER)
      : path.join(BACKEND_ROOT, 'data', 'sauvegardes'),
    heure: process.env.SAUVEGARDE_HEURE ?? '03:00',
    retentionJours: Number(process.env.SAUVEGARDE_RETENTION_JOURS ?? 30),
  },
  seed: {
    motDePasseDemo: process.env.SEED_PASSWORD ?? 'caulaincourt',
    // Opt-in strict : le jeu de démonstration crée 30 clients fictifs aux noms
    // plausibles, indiscernables de vrais clients une fois la saisie commencée.
    // Il ne doit s'activer que si on l'a explicitement demandé — c'est ce
    // qu'annoncent le README et .env.example.
    jeuDeDonnees: process.env.SEED_DEMO === 'true',
  },
};
