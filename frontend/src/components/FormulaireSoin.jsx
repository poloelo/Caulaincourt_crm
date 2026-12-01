import { useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';
import { dateDuJour, dateLocaleIso, formatDate } from '../lib/format.js';

/**
 * Enregistrement d'un soin. L'API clôture le rappel de soin ouvert de la paire ;
 * comme le MVP ne régénère pas automatiquement le rappel suivant
 * (docs/DECISIONS.md #2), la case ci-dessous propose de le créer en un clic.
 */
export default function FormulaireSoin({ paire, delaiMois, onFermer, onEnregistre }) {
  const { estAdmin, utilisateur } = useAuth();
  const { typesSoin, boutiques } = useReferentiel();

  const dansNMois = (mois) => {
    const d = new Date(`${dateDuJour()}T12:00:00`);
    d.setMonth(d.getMonth() + mois);
    return dateLocaleIso(d);
  };

  const [form, setForm] = useState({
    type_soin: typesSoin[0] ?? '',
    date_realisee: dateDuJour(),
    notes: '',
    boutique_id: estAdmin ? (paire.boutique_vente_id ?? boutiques[0]?.id ?? '') : utilisateur.boutique_id,
  });
  const [planifier, setPlanifier] = useState(true);
  const [prochaineDate, setProchaineDate] = useState(dansNMois(delaiMois ?? 3));
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const maj = (champ) => (e) => setForm((f) => ({ ...f, [champ]: e.target.value }));

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const { soin, rappel_cloture: rappelCloture } = await api.creerSoin({
        paire_id: paire.id,
        type_soin: form.type_soin,
        date_realisee: form.date_realisee,
        notes: form.notes || null,
        boutique_id: Number(form.boutique_id),
      });

      // Le rappel suivant est créé après coup : l'ancien doit d'abord être
      // clôturé, sinon l'API refuse un second rappel « soin » ouvert.
      if (planifier) {
        await api.creerRappel({
          client_id: paire.client_id,
          paire_id: paire.id,
          type: 'soin',
          date_echeance: prochaineDate,
          commentaire: `Soin suivant après « ${form.type_soin} » du ${formatDate(form.date_realisee)}`,
        });
      }
      onEnregistre(soin, rappelCloture);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre="Enregistrer un soin" onFermer={onFermer}>
      <p className="modale__intro">
        {paire.modele_libelle}
        {paire.type_patine ? ` · ${paire.type_patine}` : ''}
        {paire.forme ? ` · forme ${paire.forme}` : ''}
        <br />
        Achetée le {formatDate(paire.date_achat)}
      </p>

      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>

        <div className="grille-form">
          <Champ label="Type de soin *">
            <input list="ref-types-soin" value={form.type_soin} onChange={maj('type_soin')} required />
            <datalist id="ref-types-soin">{typesSoin.map((v) => <option key={v} value={v} />)}</datalist>
          </Champ>

          <Champ label="Date de réalisation *">
            <input type="date" value={form.date_realisee} onChange={maj('date_realisee')} required />
          </Champ>

          {estAdmin && (
            <Champ label="Boutique">
              <select value={form.boutique_id} onChange={maj('boutique_id')}>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>

        <Champ label="Notes">
          <textarea rows="2" value={form.notes} onChange={maj('notes')} placeholder="Produits utilisés, état du cuir…" />
        </Champ>

        <label className="case">
          <input type="checkbox" checked={planifier} onChange={(e) => setPlanifier(e.target.checked)} />
          <span>Planifier le prochain rappel de soin</span>
        </label>

        {planifier && (
          <Champ label="Prochaine échéance" aide={`Par défaut : ${delaiMois ?? 3} mois après aujourd’hui.`}>
            <input type="date" value={prochaineDate} onChange={(e) => setProchaineDate(e.target.value)} />
          </Champ>
        )}

        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Enregistrer le soin'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
