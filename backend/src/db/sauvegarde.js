import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { getDb } from './index.js';
import { config } from '../config.js';
import { aujourdhui } from '../utils/dates.js';

/**
 * Sauvegardes de la base SQLite.
 *
 * La base est un fichier unique : la perdre, c'est perdre tout l'historique
 * client. On utilise l'API de sauvegarde en ligne de SQLite (`db.backup`), qui
 * produit une copie cohérente même pendant que l'API écrit — copier le
 * fichier à la main en mode WAL peut donner une base corrompue.
 *
 * Fichiers produits : caulaincourt-AAAA-MM-JJ.sqlite (une par jour, la plus
 * récente du jour remplace la précédente), conservés `retentionJours` jours.
 */
const PREFIXE = 'caulaincourt-';
const MOTIF = /^caulaincourt-(\d{4}-\d{2}-\d{2})\.sqlite$/;

export async function sauvegarder({
  dossier = config.sauvegarde.dossier,
  retentionJours = config.sauvegarde.retentionJours,
  date = aujourdhui(),
} = {}) {
  fs.mkdirSync(dossier, { recursive: true });
  const cible = path.join(dossier, `${PREFIXE}${date}.sqlite`);
  const temporaire = `${cible}.partiel`;

  // Écriture dans un fichier temporaire puis renommage : une sauvegarde
  // interrompue ne remplace jamais une sauvegarde valide.
  await getDb().backup(temporaire);
  // La copie hérite du mode WAL de la base : on la repasse en journal
  // classique pour qu'elle reste un fichier unique, copiable tel quel.
  const copie = new Database(temporaire);
  copie.pragma('journal_mode = DELETE');
  copie.close();
  fs.renameSync(temporaire, cible);

  const supprimees = purgerAnciennes(dossier, retentionJours, date);
  return { fichier: cible, taille: fs.statSync(cible).size, supprimees };
}

export function purgerAnciennes(dossier, retentionJours, date = aujourdhui()) {
  const limite = new Date(Date.parse(`${date}T00:00:00Z`) - retentionJours * 86_400_000)
    .toISOString().slice(0, 10);
  const supprimees = [];
  for (const nom of fs.readdirSync(dossier)) {
    const m = nom.match(MOTIF);
    if (m && m[1] < limite) {
      fs.rmSync(path.join(dossier, nom));
      supprimees.push(nom);
    }
  }
  return supprimees;
}

export function listerSauvegardes(dossier = config.sauvegarde.dossier) {
  if (!fs.existsSync(dossier)) return [];
  return fs.readdirSync(dossier).filter((n) => MOTIF.test(n)).sort().reverse();
}

/** Délai (ms) jusqu'à la prochaine heure de sauvegarde « HH:MM » (heure du serveur). */
export function delaiAvantProchaine(heure, maintenant = new Date()) {
  const [h, m] = heure.split(':').map(Number);
  const prochaine = new Date(maintenant);
  prochaine.setHours(h, m, 0, 0);
  if (prochaine <= maintenant) prochaine.setDate(prochaine.getDate() + 1);
  return prochaine - maintenant;
}

/**
 * Planifie une sauvegarde quotidienne dans le process de l'API — pas de cron à
 * installer sur le serveur. Une sauvegarde est aussi faite au démarrage si
 * celle du jour manque (serveur éteint à l'heure prévue).
 */
export function planifierSauvegardes({ journal = console } = {}) {
  if (!config.sauvegarde.active) {
    journal.log('[sauvegarde] désactivée (SAUVEGARDE_ACTIVE=false)');
    return () => {};
  }

  let minuterie = null;
  const executer = async () => {
    try {
      const { fichier, taille, supprimees } = await sauvegarder();
      journal.log(`[sauvegarde] ${fichier} (${Math.round(taille / 1024)} Ko)`
        + `${supprimees.length ? ` — ${supprimees.length} ancienne(s) supprimée(s)` : ''}`);
    } catch (e) {
      journal.error('[sauvegarde] ÉCHEC :', e.message);
    }
  };
  const programmer = () => {
    minuterie = setTimeout(async () => { await executer(); programmer(); },
      delaiAvantProchaine(config.sauvegarde.heure));
    minuterie.unref?.();
  };

  if (!listerSauvegardes().includes(`${PREFIXE}${aujourdhui()}.sqlite`)) executer();
  programmer();
  journal.log(`[sauvegarde] quotidienne à ${config.sauvegarde.heure} dans ${config.sauvegarde.dossier}`
    + `, conservée ${config.sauvegarde.retentionJours} jours`);
  return () => clearTimeout(minuterie);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { fichier, taille } = await sauvegarder();
  console.log(`[sauvegarde] ${fichier} (${Math.round(taille / 1024)} Ko)`);
}
