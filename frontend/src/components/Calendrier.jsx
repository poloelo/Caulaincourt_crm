import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bouton } from './ui.jsx';
import {
  LIBELLE_TYPE_RAPPEL, LIBELLE_VISIBILITE, TON_TYPE_RAPPEL, formatNomClient, titreRappel,
} from '../lib/format.js';

const LIBELLE_STATUT_EVENEMENT = { honore: 'honoré', annule: 'annulé' };

/** Classe de pastille : forme carrée pour l'agenda, ronde pour les relances. */
const classePastille = (e) => (e.genre === 'evenement'
  ? `pastille pastille--evenement${e.statut && e.statut !== 'prevu' ? ' pastille--soldee' : ''}`
  : `pastille pastille--${TON_TYPE_RAPPEL[e.type] ?? 'libre'}`);

const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];

const decalerMois = (mois, delta) => {
  const [a, m] = mois.split('-').map(Number);
  const total = (a * 12) + (m - 1) + delta;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
};

const libelleMois = (mois) => {
  const [a, m] = mois.split('-').map(Number);
  return `${MOIS[m - 1]} ${a}`;
};

/**
 * Grille mensuelle des rappels et des événements.
 *
 * Le mois commence toujours un lundi : on complète la première et la dernière
 * semaine avec les jours débordants, grisés, pour garder une grille régulière.
 */
export default function Calendrier({ donnees, mois, onChangerMois, aujourdhui }) {
  const [jourSelectionne, setJourSelectionne] = useState(null);

  const semaines = useMemo(() => {
    const [annee, m] = mois.split('-').map(Number);
    const premier = new Date(Date.UTC(annee, m - 1, 1));
    // getUTCDay() : 0 = dimanche. On veut lundi = 0.
    const decalage = (premier.getUTCDay() + 6) % 7;
    const nbJours = new Date(Date.UTC(annee, m, 0)).getUTCDate();

    const cases = [];
    for (let i = 0; i < decalage; i += 1) cases.push(null);
    for (let j = 1; j <= nbJours; j += 1) {
      cases.push(`${mois}-${String(j).padStart(2, '0')}`);
    }
    while (cases.length % 7 !== 0) cases.push(null);

    return Array.from({ length: cases.length / 7 }, (_, i) => cases.slice(i * 7, (i + 1) * 7));
  }, [mois]);

  const parJour = useMemo(() => {
    const carte = new Map();
    const ajouter = (date, entree) => {
      if (!carte.has(date)) carte.set(date, []);
      carte.get(date).push(entree);
    };
    for (const r of donnees.rappels) ajouter(r.date, { genre: 'rappel', ...r });
    for (const e of donnees.evenements) ajouter(e.date, { genre: 'evenement', ...e });
    return carte;
  }, [donnees]);

  const detail = jourSelectionne ? (parJour.get(jourSelectionne) ?? []) : null;

  return (
    <div className="calendrier">
      <header className="calendrier__entete">
        <Bouton taille="petit" onClick={() => onChangerMois(decalerMois(mois, -1))}>←</Bouton>
        <h3>{libelleMois(mois)}</h3>
        <Bouton taille="petit" onClick={() => onChangerMois(decalerMois(mois, 1))}>→</Bouton>
        <Bouton taille="petit" onClick={() => onChangerMois(aujourdhui.slice(0, 7))}>Aujourd’hui</Bouton>
      </header>

      <div className="calendrier__grille">
        {JOURS.map((j) => <div className="calendrier__jour-entete" key={j}>{j}</div>)}

        {semaines.flat().map((date, index) => {
          if (!date) return <div className="calendrier__case calendrier__case--vide" key={`vide-${index}`} />;
          const entrees = parJour.get(date) ?? [];
          const numero = Number(date.slice(8));
          const classes = [
            'calendrier__case',
            date === aujourdhui ? 'calendrier__case--aujourdhui' : '',
            date === jourSelectionne ? 'calendrier__case--selection' : '',
            entrees.length ? 'calendrier__case--remplie' : '',
          ].filter(Boolean).join(' ');

          return (
            <button
              type="button"
              className={classes}
              key={date}
              onClick={() => setJourSelectionne(date === jourSelectionne ? null : date)}
            >
              <span className="calendrier__numero">{numero}</span>
              <span className="calendrier__pastilles">
                {entrees.slice(0, 4).map((e) => (
                  <span
                    key={`${e.genre}-${e.id}`}
                    className={classePastille(e)}
                    title={e.genre === 'evenement' ? e.titre : titreRappel(e)}
                  />
                ))}
                {entrees.length > 4 && <span className="calendrier__reste">+{entrees.length - 4}</span>}
              </span>
            </button>
          );
        })}
      </div>

      {/* Deux natures d'entrées, deux groupes : les relances (rappels, avec
          une file de traitement) et l'agenda (événements, simples repères). */}
      <div className="calendrier__legende">
        <span className="calendrier__legende-groupe">
          <span className="calendrier__legende-titre">Relances</span>
          <span><span className="pastille pastille--soin" /> Soin</span>
          <span><span className="pastille pastille--fournisseur" /> Fournisseur</span>
          <span><span className="pastille pastille--vip" /> VIP</span>
          <span><span className="pastille pastille--libre" /> Personnalisé</span>
        </span>
        <span className="calendrier__legende-groupe">
          <span className="calendrier__legende-titre">Agenda</span>
          <span><span className="pastille pastille--evenement" /> Événement / RDV</span>
        </span>
      </div>

      {detail && (
        <div className="calendrier__detail">
          <h4>
            {new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
              .format(new Date(`${jourSelectionne}T12:00:00`))}
          </h4>
          {detail.length === 0 ? (
            <p className="cellule__secondaire">Rien de prévu ce jour-là.</p>
          ) : (
            <ul className="calendrier__liste">
              {detail.map((e) => (
                <li key={`${e.genre}-${e.id}`}>
                  <span className={classePastille(e)} />
                  {e.genre === 'evenement' ? (
                    <span>
                      <strong>{e.heure ? `${e.heure} · ` : ''}{e.titre}</strong>
                      <span className="cellule__secondaire">
                        {' '}{e.boutique_nom} · {LIBELLE_VISIBILITE[e.visibilite] ?? '—'}
                        {LIBELLE_STATUT_EVENEMENT[e.statut] ? ` · ${LIBELLE_STATUT_EVENEMENT[e.statut]}` : ''}
                      </span>
                    </span>
                  ) : (
                    <span>
                      <strong>{LIBELLE_TYPE_RAPPEL[e.type]}</strong>
                      {' — '}
                      <Link to={`/clients/${e.client_id}`} className="lien-table">
                        {e.client_vip === 1 ? '⭐ ' : ''}{formatNomClient(e)}
                      </Link>
                      <span className="cellule__secondaire">
                        {e.modele_libelle ? ` · ${e.modele_libelle}` : ''}
                        {e.libelle && e.type === 'libre' ? ` · ${e.libelle}` : ''}
                      </span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
