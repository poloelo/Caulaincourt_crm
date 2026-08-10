import fs from 'node:fs';
import { config } from '../config.js';
import { closeDb } from './index.js';
import { runSeed } from './seed.js';

/** Supprime la base (et ses fichiers WAL) puis rejoue migrations + seed. */
closeDb();
for (const suffixe of ['', '-wal', '-shm']) {
  const fichier = `${config.dbFile}${suffixe}`;
  if (fs.existsSync(fichier)) {
    fs.unlinkSync(fichier);
    console.log(`[reset] supprimé ${fichier}`);
  }
}
runSeed();
