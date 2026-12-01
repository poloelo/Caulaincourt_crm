import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';

/**
 * Restaure une sauvegarde à la place de la base courante.
 *
 *   npm run restauration -- chemin/vers/caulaincourt-AAAA-MM-JJ.sqlite
 *
 * L'API doit être arrêtée. Le script :
 *   1. vérifie que le fichier est une base SQLite intègre contenant le schéma
 *      du CRM — restaurer un fichier quelconque détruirait la base ;
 *   2. met la base courante de côté (…sqlite.avant-restauration) ;
 *   3. supprime les fichiers -wal / -shm de l'ancienne base : laissés en place,
 *      SQLite rejouerait l'ancien journal sur la base restaurée et la
 *      corromprait ;
 *   4. copie la sauvegarde à la place de la base.
 */
export function restaurer(source, cible = config.dbFile) {
  if (!source || !fs.existsSync(source)) throw new Error(`Fichier introuvable : ${source}`);

  const verif = new Database(source, { readonly: true, fileMustExist: true });
  try {
    const integrite = verif.pragma('integrity_check', { simple: true });
    if (integrite !== 'ok') throw new Error(`Sauvegarde corrompue (integrity_check : ${integrite}).`);
    const tables = new Set(verif.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
      .map((t) => t.name));
    for (const t of ['client', 'paire', 'rappel', 'utilisateur', '_migration']) {
      if (!tables.has(t)) throw new Error(`Ce fichier n'est pas une base du CRM (table « ${t} » absente).`);
    }
  } finally {
    verif.close();
  }

  fs.mkdirSync(path.dirname(cible), { recursive: true });
  const miseDeCote = `${cible}.avant-restauration`;
  if (fs.existsSync(cible)) fs.renameSync(cible, miseDeCote);
  for (const suffixe of ['-wal', '-shm']) fs.rmSync(`${cible}${suffixe}`, { force: true });

  const temporaire = `${cible}.restauration-en-cours`;
  fs.copyFileSync(source, temporaire);
  fs.renameSync(temporaire, cible);
  return { cible, miseDeCote: fs.existsSync(miseDeCote) ? miseDeCote : null };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { cible, miseDeCote } = restaurer(process.argv[2]);
    console.log(`[restauration] ${process.argv[2]} → ${cible}`);
    if (miseDeCote) console.log(`[restauration] ancienne base conservée : ${miseDeCote}`);
    console.log('[restauration] vous pouvez redémarrer l’API.');
  } catch (e) {
    console.error(`[restauration] ÉCHEC : ${e.message}`);
    process.exit(1);
  }
}
